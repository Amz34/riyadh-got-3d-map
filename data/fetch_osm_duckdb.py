#!/usr/bin/env python3
"""
Fetch OpenStreetMap building footprints for three 2km^2 Riyadh districts
(KAFD, Olaya/Kingdom Centre, Diriyah/At-Turaif), filter & impute heights via DuckDB,
and export clean GeoJSON + telemetry stats.
"""
from __future__ import annotations

import json
import math
import pathlib
import re
import time
import urllib.parse
import urllib.request
from typing import Any

import duckdb

ROOT = pathlib.Path(__file__).resolve().parent

ZONES: dict[str, dict[str, Any]] = {
    "kafd": {
        "name": "KAFD (King Abdullah Financial District)",
        "bbox": (24.756, 46.630, 24.774, 46.650),  # ~2km x 2km
        "center": (24.765, 46.640),
        "default_height": 42.0,
        "max_height": 385.0,
        "scale_boost": 1.6,
    },
    "olaya": {
        "name": "Olaya & Kingdom Centre",
        "bbox": (24.702, 46.664, 24.720, 46.684),
        "center": (24.711, 46.674),
        "default_height": 28.0,
        "max_height": 302.0,
        "scale_boost": 1.35,
    },
    "diriyah": {
        "name": "Diriyah & At-Turaif Heritage",
        "bbox": (24.725, 46.564, 24.743, 46.584),
        "center": (24.734, 46.574),
        "default_height": 9.5,
        "max_height": 28.0,
        "scale_boost": 0.7,
    },
}

OVERPASS_MIRRORS = [
    "https://overpass-api.de/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]


def parse_height(tags: dict[str, Any]) -> float | None:
    raw = tags.get("height") or tags.get("building:height")
    if raw:
        m = re.search(r"(\d+(?:\.\d+)?)", str(raw))
        if m:
            val = float(m.group(1))
            if 2.0 <= val <= 600.0:
                return val
    levels = tags.get("building:levels")
    if levels:
        m = re.search(r"(\d+(?:\.\d+)?)", str(levels))
        if m:
            val = float(m.group(1)) * 3.8
            if 3.0 <= val <= 500.0:
                return val
    return None


def fetch_overpass(bbox: tuple[float, float, float, float]) -> dict[str, Any]:
    s, w, n, e = bbox
    query = f"""
    [out:json][timeout:45];
    (
      way["building"]({s},{w},{n},{e});
    );
    out body;
    >;
    out skel qt;
    """
    data = urllib.parse.urlencode({"data": query}).encode("utf-8")
    last_err: Exception | None = None
    for url in OVERPASS_MIRRORS:
        try:
            req = urllib.request.Request(
                url,
                data=data,
                headers={"User-Agent": "riyadh-got-3d-map/1.0 (+https://github.com/Amz34/riyadh-got-3d-map)"},
            )
            with urllib.request.urlopen(req, timeout=50) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except Exception as exc:
            last_err = exc
            time.sleep(1.5)
    raise RuntimeError(f"All Overpass mirrors failed: {last_err}")


def latlon_to_meters(lat: float, lon: float, clat: float, clon: float) -> tuple[float, float]:
    lat_m = 111_320.0
    lon_m = 111_320.0 * math.cos(math.radians(clat))
    return (lon - clon) * lon_m, (lat - clat) * lat_m


def polygon_area(pts: list[tuple[float, float]]) -> float:
    if len(pts) < 3:
        return 0.0
    area = 0.0
    for i in range(len(pts)):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % len(pts)]
        area += x1 * y2 - x2 * y1
    return abs(area) * 0.5


def process_zone(zone_id: str, cfg: dict[str, Any]) -> dict[str, Any]:
    print(f"[{zone_id}] Fetching OSM buildings from Overpass...")
    raw = fetch_overpass(cfg["bbox"])
    nodes: dict[int, tuple[float, float]] = {}
    ways: list[dict[str, Any]] = []
    for el in raw.get("elements", []):
        if el.get("type") == "node":
            nodes[el["id"]] = (el["lat"], el["lon"])
        elif el.get("type") == "way" and "nodes" in el:
            ways.append(el)

    clat, clon = cfg["center"]
    rows: list[tuple[Any, ...]] = []
    for w in ways:
        coords_ll: list[list[float]] = []
        coords_m: list[tuple[float, float]] = []
        for nid in w["nodes"]:
            if nid in nodes:
                lat, lon = nodes[nid]
                coords_ll.append([round(lon, 6), round(lat, 6)])
                coords_m.append(latlon_to_meters(lat, lon, clat, clon))
        if len(coords_m) < 4:
            continue
        if coords_ll[0] != coords_ll[-1]:
            coords_ll.append(coords_ll[0])
            coords_m.append(coords_m[0])
        area = polygon_area(coords_m[:-1])
        if area < 16.0 or area > 250_000.0:
            continue
        cx = sum(p[0] for p in coords_m[:-1]) / (len(coords_m) - 1)
        cy = sum(p[1] for p in coords_m[:-1]) / (len(coords_m) - 1)
        tags = w.get("tags", {})
        h_raw = parse_height(tags)
        btype = str(tags.get("building", "yes"))
        name = str(tags.get("name:en") or tags.get("name") or "")
        rows.append((
            int(w["id"]),
            name,
            btype,
            float(area),
            float(cx),
            float(cy),
            h_raw,
            json.dumps(coords_ll),
        ))

    con = duckdb.connect(":memory:")
    con.execute(
        """
        CREATE TABLE raw_buildings (
            osm_id BIGINT,
            name VARCHAR,
            btype VARCHAR,
            area_m2 DOUBLE,
            cx DOUBLE,
            cy DOUBLE,
            raw_height DOUBLE,
            coords_json VARCHAR
        )
        """
    )
    con.executemany("INSERT INTO raw_buildings VALUES (?, ?, ?, ?, ?, ?, ?, ?)", rows)

    # Deduplicate + deterministic height imputation in DuckDB
    default_h = float(cfg["default_height"])
    max_h = float(cfg["max_height"])
    boost = float(cfg["scale_boost"])

    cleaned = con.execute(
        f"""
        WITH dedup AS (
            SELECT DISTINCT ON (osm_id) *
            FROM raw_buildings
            ORDER BY osm_id
        ),
        enriched AS (
            SELECT
                osm_id,
                name,
                btype,
                ROUND(area_m2, 1) AS area_m2,
                ROUND(cx, 2) AS cx,
                ROUND(cy, 2) AS cy,
                ROUND(SQRT(cx*cx + cy*cy), 2) AS dist_m,
                ROUND(
                    LEAST(
                        {max_h},
                        GREATEST(
                            4.5,
                            COALESCE(
                                raw_height,
                                CASE
                                    WHEN btype IN ('skyscraper', 'tower') THEN {default_h} * 2.8
                                    WHEN btype IN ('commercial', 'office', 'hotel') THEN {default_h} * 1.45
                                    WHEN btype IN ('mosque', 'civic', 'public') THEN {default_h} * 0.9
                                    ELSE ({default_h} * 0.45) + (SQRT(area_m2) * 0.35 * {boost})
                                END
                            )
                        )
                    ),
                    1
                ) AS height_m,
                coords_json
            FROM dedup
        )
        SELECT * FROM enriched
        ORDER BY dist_m ASC
        """
    ).fetchall()

    stats_row = con.execute(
        f"""
        WITH dedup AS (SELECT DISTINCT ON (osm_id) * FROM raw_buildings ORDER BY osm_id)
        SELECT
            COUNT(*) AS cnt,
            ROUND(AVG(area_m2), 1) AS avg_area,
            ROUND(SUM(area_m2), 1) AS total_area,
            COUNT(raw_height) AS tagged_heights
        FROM dedup
        """
    ).fetchone()

    features = []
    max_obs_h = 0.0
    for r in cleaned:
        osm_id, name, btype, area_m2, cx, cy, dist_m, height_m, coords_json = r
        max_obs_h = max(max_obs_h, height_m)
        features.append(
            {
                "type": "Feature",
                "properties": {
                    "osm_id": osm_id,
                    "name": name,
                    "building": btype,
                    "area_m2": area_m2,
                    "cx": cx,
                    "cy": cy,
                    "dist_m": dist_m,
                    "height_m": height_m,
                },
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [json.loads(coords_json)],
                },
            }
        )

    out_geo = ROOT / f"riyadh_{zone_id}.geojson"
    out_geo.write_text(
        json.dumps(
            {
                "type": "FeatureCollection",
                "metadata": {
                    "zone": zone_id,
                    "name": cfg["name"],
                    "bbox": cfg["bbox"],
                    "center": cfg["center"],
                    "building_count": len(features),
                    "max_height_m": max_obs_h,
                },
                "features": features,
            }
        ),
        encoding="utf-8",
    )
    print(f"[{zone_id}] Saved {len(features)} buildings (max height {max_obs_h}m) -> {out_geo.name}")
    return {
        "zone": zone_id,
        "name": cfg["name"],
        "bbox": cfg["bbox"],
        "center": cfg["center"],
        "building_count": int(stats_row[0]),
        "avg_area_m2": float(stats_row[1] or 0.0),
        "total_footprint_m2": float(stats_row[2] or 0.0),
        "osm_tagged_heights": int(stats_row[3] or 0),
        "max_height_m": max_obs_h,
    }


def main() -> None:
    all_stats = {}
    for zid, cfg in ZONES.items():
        all_stats[zid] = process_zone(zid, cfg)
        time.sleep(1.0)
    stats_path = ROOT / "riyadh_stats.json"
    stats_path.write_text(json.dumps(all_stats, indent=2), encoding="utf-8")
    print(f"Wrote telemetry summary -> {stats_path}")


if __name__ == "__main__":
    main()
