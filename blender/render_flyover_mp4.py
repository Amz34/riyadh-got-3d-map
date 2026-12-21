#!/usr/bin/env python3
"""
Render a deterministic 15-second (360 frames @ 24fps, 1280x720) 3D GoT-style
rise-from-ground orbital flyover MP4 from the packed Riyadh KAFD OSM mesh.
"""
from __future__ import annotations

import json
import math
import pathlib
import subprocess
import sys

from PIL import Image, ImageDraw

W, H = 1280, 720
FPS = 24
FRAMES = 360  # 15.0 seconds


def project(x: float, y: float, z: float, angle: float, pitch: float, dist: float, fov: float = 950.0):
    ca, sa = math.cos(angle), math.sin(angle)
    rx = x * ca - z * sa
    rz = x * sa + z * ca
    cp, sp = math.cos(pitch), math.sin(pitch)
    ry = y * cp - rz * sp
    rz2 = y * sp + rz * cp + dist
    if rz2 < 20.0:
        return None
    scale = fov / rz2
    sx = W * 0.5 + rx * scale
    sy = H * 0.54 - ry * scale
    return (sx, sy, rz2)


def main():
    in_path = pathlib.Path(sys.argv[1])
    out_path = pathlib.Path(sys.argv[2])
    data = json.loads(in_path.read_text(encoding="utf-8"))
    buildings = data["buildings"]

    cmd = [
        "ffmpeg", "-y",
        "-f", "rawvideo",
        "-vcodec", "rawvideo",
        "-s", f"{W}x{H}",
        "-pix_fmt", "rgb24",
        "-r", str(FPS),
        "-i", "-",
        "-c:v", "libx264",
        "-pix_fmt", "yuv420p",
        "-preset", "fast",
        "-crf", "22",
        "-movflags", "+faststart",
        str(out_path),
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    assert proc.stdin is not None

    for f in range(FRAMES):
        t = f / (FRAMES - 1)
        angle = math.radians(-30.0 + 135.0 * t)
        pitch = math.radians(32.0 - 8.0 * math.sin(t * math.pi))
        dist = 1250.0 - 220.0 * math.sin(t * math.pi)

        img = Image.new("RGB", (W, H), (30, 24, 18))
        draw = ImageDraw.Draw(img)

        # Ground parchment grid
        for g in range(-900, 901, 150):
            p1 = project(g, 0, -900, angle, pitch, dist)
            p2 = project(g, 0, 900, angle, pitch, dist)
            if p1 and p2:
                draw.line([(p1[0], p1[1]), (p2[0], p2[1])], fill=(66, 54, 38), width=1)
            q1 = project(-900, 0, g, angle, pitch, dist)
            q2 = project(900, 0, g, angle, pitch, dist)
            if q1 and q2:
                draw.line([(q1[0], q1[1]), (q2[0], q2[1])], fill=(66, 54, 38), width=1)

        # Painter's algorithm sort (back to front)
        draw_list = []
        for b in buildings:
            local = max(0.0, min(1.0, (t - b["s"]) / 0.28))
            eased = 1.0 - (1.0 - local) ** 3
            cur_h = b["h"] * eased
            if cur_h < 0.5:
                continue
            pts = b["p"]
            cx = sum(p[0] for p in pts) / len(pts)
            cz = sum(p[1] for p in pts) / len(pts)
            pc = project(cx, cur_h * 0.5, cz, angle, pitch, dist)
            if pc:
                draw_list.append((pc[2], b, cur_h))

        draw_list.sort(key=lambda item: -item[0])

        for _, b, cur_h in draw_list:
            pts = b["p"]
            base_2d = []
            top_2d = []
            ok = True
            for px, pz in pts:
                pb = project(px, 0.0, pz, angle, pitch, dist)
                pt = project(px, cur_h, pz, angle, pitch, dist)
                if not pb or not pt:
                    ok = False
                    break
                base_2d.append((pb[0], pb[1]))
                top_2d.append((pt[0], pt[1]))
            if not ok or len(top_2d) < 3:
                continue

            if b["h"] >= 80.0:
                wall_c = (176, 134, 62)
                roof_c = (218, 174, 88)
                edge_c = (94, 68, 28)
            elif b["h"] >= 28.0:
                wall_c = (146, 114, 70)
                roof_c = (184, 148, 94)
                edge_c = (82, 62, 36)
            else:
                wall_c = (120, 96, 66)
                roof_c = (152, 126, 88)
                edge_c = (70, 54, 34)

            n = len(pts)
            for i in range(n):
                j = (i + 1) % n
                quad = [base_2d[i], base_2d[j], top_2d[j], top_2d[i]]
                draw.polygon(quad, fill=wall_c, outline=edge_c)
            draw.polygon(top_2d, fill=roof_c, outline=edge_c)

        # Minimal telemetry bar
        draw.rectangle([(24, 20), (470, 62)], fill=(22, 17, 13), outline=(180, 140, 72))
        draw.text(
            (38, 34),
            f"RIYADH KAFD 2KM2  |  {len(buildings)} OSM BUILDINGS  |  T+{t*15.0:04.1f}s / 15.0s",
            fill=(238, 214, 168),
        )

        proc.stdin.write(img.tobytes())

    proc.stdin.close()
    rc = proc.wait()
    if rc != 0:
        raise RuntimeError(f"ffmpeg failed with exit code {rc}")
    print(f"[flyover] Rendered {FRAMES} frames ({FRAMES/FPS:.1f}s) -> {out_path}")


if __name__ == "__main__":
    main()
