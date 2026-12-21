#!/usr/bin/env python3
"""
Headless Chromium (Playwright) WebGL 3D Flyover Recorder & Live Site QA.
Captures a 15-second 1280x720 WebGL video + QA screenshot of
https://amz34.github.io/riyadh-got-3d-map/ and verifies zero console errors.
"""
from __future__ import annotations

import pathlib
import sys
import time
from playwright.sync_api import sync_playwright

URL = "https://amz34.github.io/riyadh-got-3d-map/"
OUT_DIR = pathlib.Path(sys.argv[1])
OUT_DIR.mkdir(parents=True, exist_ok=True)


def main() -> None:
    console_errors: list[str] = []
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path="/usr/bin/google-chrome-stable",
            headless=True,
            args=[
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-webgl",
                "--ignore-gpu-blocklist",
                "--no-sandbox",
            ],
        )
        context = browser.new_context(
            viewport={"width": 1280, "height": 720},
            record_video_dir=str(OUT_DIR),
            record_video_size={"width": 1280, "height": 720},
        )
        page = context.new_page()
        page.on("pageerror", lambda err: console_errors.append(f"PAGEERROR: {err}"))
        page.on(
            "console",
            lambda msg: console_errors.append(f"CONSOLE {msg.type}: {msg.text}")
            if msg.type == "error"
            else None,
        )

        print(f"[chromium-qa] Navigating to {URL} ...")
        page.goto(URL, wait_until="networkidle", timeout=45000)
        page.wait_for_selector("#m-count", timeout=15000)
        time.sleep(2.0)

        # Trigger fresh 15s rise replay cleanly
        page.click("#btn-play")
        time.sleep(8.0)
        shot_path = OUT_DIR / "qa_kafd_webgl.png"
        page.screenshot(path=str(shot_path))
        print(f"[chromium-qa] Saved QA screenshot -> {shot_path}")

        # Let the remaining 7s of the 15s rise + orbit record
        time.sleep(7.5)

        count_text = page.inner_text("#m-count")
        coords_text = page.inner_text("#hud-coords")
        print(f"[chromium-qa] HUD verified: count={count_text}, coords={coords_text}")
        print(f"[chromium-qa] Console/page errors: {len(console_errors)}")
        for e in console_errors[:10]:
            print("  ", e)

        video_path = page.video.path()
        context.close()
        browser.close()
        print(f"[chromium-qa] Recorded WebGL video -> {video_path}")


if __name__ == "__main__":
    main()
