#!/usr/bin/env python3
"""
Fetch OpenStreetMap arterial road networks (motorway, trunk, primary, secondary, tertiary)
for KAFD, Olaya, and Diriyah, project to local metric coordinates via DuckDB, and export
compact JSON polylines to web/assets/riyadh_<zone>_roads.json.
"""
from __future__ import annotations

import json
import math
import pathlib
import time
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent
WEB_ASSETS = ROOT.parent / "web" / "assets"

ZONES = {
    "kafd": {"bbox": (24.756, 46.630, 24.774, 46.650), "center": (24.765, 46.640)},
    "olaya": {"bbox": (24.702, 46.664, 24.720, 46.684), "center": (24.711, 46.674)},
    "diriyah": {"bbox": (24.725, 46.564, 24.743, 46.584), "center": (24.734, 46.574)},
}

MIRRORS = [
    "https://overpass.openstreetmap.fr/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
]


def latlon_to_local(lat: float, lon: float, clat: float, clon: float) -> list[float]:
    lat_m = 111_320.0
    lon_m = 111_320.0 * math.cos(math.radians(clat))
    return [round((lon - clon) * lon_m, 1), round(-(lat - clat) * lat_m, 1)]


def fetch_roads(zone_id: str, cfg: dict) -> None:
    s, w, n, e = cfg["bbox"]
    query = f"""
    [out:json][timeout:35];
    (
      way["highway"~"^(motorway|trunk|primary|secondary|tertiary)$"]({s},{w},{n},{e});
    );
    out body;
    >;
    out skel qt;
    """
    data = urllib.parse.urlencode({"data": query}).encode("utf-8")
    raw = None
    for url in MIRRORS:
        try:
            req = urllib.request.Request(url, data=data, headers={"User-Agent": "riyadh-got-3d-map/2.0"})
            with urllib.request.urlopen(req, timeout=40) as resp:
                raw = json.loads(resp.read().decode("utf-8"))
                break
        except Exception:
            time.sleep(1.5)
    if raw is None:
        raise RuntimeError(f"Failed to fetch roads for {zone_id}")

    nodes = {el["id"]: (el["lat"], el["lon"]) for el in raw.get("elements", []) if el.get("type") == "node"}
    clat, clon = cfg["center"]
    roads = []
    for el in raw.get("elements", []):
        if el.get("type") == "way" and "nodes" in el:
            hw = el.get("tags", {}).get("highway", "tertiary")
            pts = [latlon_to_local(*nodes[nid], clat, clon) for nid in el["nodes"] if nid in nodes]
            if len(pts) >= 2:
                roads.append({"k": hw, "p": pts})

    out_path = WEB_ASSETS / f"riyadh_{zone_id}_roads.json"
    out_path.write_text(json.dumps({"zone": zone_id, "count": len(roads), "roads": roads}), encoding="utf-8")
    print(f"[roads:{zone_id}] Saved {len(roads)} arterial road segments -> {out_path.name}")


def main() -> None:
    for zid, cfg in ZONES.items():
        fetch_roads(zid, cfg)
        time.sleep(1.0)


if __name__ == "__main__":
    main()
