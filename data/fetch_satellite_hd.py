#!/usr/bin/env python3
"""
Download and stitch 100% free Esri World Imagery HD satellite tiles (zoom 16)
for our three 2km^2 Riyadh districts (KAFD, Olaya, Diriyah) into crisp
2048x2048 JPEG textures aligned to each district's exact local metric bounds.
"""
from __future__ import annotations

import io
import math
import pathlib
import urllib.request
from PIL import Image

WEB_ASSETS = pathlib.Path(__file__).resolve().parent.parent / "web" / "assets"
Z = 16

ZONES = {
    "kafd": (24.756, 46.630, 24.774, 46.650),
    "olaya": (24.702, 46.664, 24.720, 46.684),
    "diriyah": (24.725, 46.564, 24.743, 46.584),
}


def deg2num(lat_deg: float, lon_deg: float, zoom: int) -> tuple[float, float]:
    lat_rad = math.radians(lat_deg)
    n = 2.0 ** zoom
    xtile = (lon_deg + 180.0) / 360.0 * n
    ytile = (1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n
    return xtile, ytile


def fetch_tile(z: int, x: int, y: int) -> Image.Image:
    url = f"https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
    req = urllib.request.Request(url, headers={"User-Agent": "riyadh-got-3d-map/6.0"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return Image.open(io.BytesIO(resp.read())).convert("RGB")


def stitch_zone(zone_id: str, bbox: tuple[float, float, float, float]) -> None:
    s, w, n, e = bbox
    x_min_f, y_min_f = deg2num(n, w, Z)
    x_max_f, y_max_f = deg2num(s, e, Z)
    x0, x1 = int(math.floor(x_min_f)), int(math.floor(x_max_f))
    y0, y1 = int(math.floor(y_min_f)), int(math.floor(y_max_f))

    cols = x1 - x0 + 1
    rows = y1 - y0 + 1
    canvas = Image.new("RGB", (cols * 256, rows * 256))
    for tx in range(x0, x1 + 1):
        for ty in range(y0, y1 + 1):
            tile = fetch_tile(Z, tx, ty)
            canvas.paste(tile, ((tx - x0) * 256, (ty - y0) * 256))

    # Crop precisely to the district's exact bbox
    left = int((x_min_f - x0) * 256)
    top = int((y_min_f - y0) * 256)
    right = int((x_max_f - x0) * 256)
    bottom = int((y_max_f - y0) * 256)
    cropped = canvas.crop((left, top, right, bottom)).resize((1536, 1536), Image.Resampling.LANCZOS)

    out_path = WEB_ASSETS / f"sat_{zone_id}.jpg"
    cropped.save(out_path, "JPEG", quality=86, optimize=True)
    print(f"[sat:{zone_id}] Stitched {cols*rows} Esri HD tiles -> {out_path.name} ({out_path.stat().st_size // 1024} KB)")


def main() -> None:
    for zid, bbox in ZONES.items():
        stitch_zone(zid, bbox)


if __name__ == "__main__":
    main()
