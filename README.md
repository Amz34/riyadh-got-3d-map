# Riyadh GoT 3D Map (`KAFD · Olaya · Diriyah`)

Interactive 3D architectural cartography and 15-second animated rise-from-ground flyover for three 2 km² Riyadh districts, powered by OpenStreetMap, DuckDB, Rust, Blender `bpy`, and Three.js WebGL.

- **Live Preview**: [https://amz34.github.io/riyadh-got-3d-map/](https://amz34.github.io/riyadh-got-3d-map/)
- **Districts**: KAFD (King Abdullah Financial District), Olaya & Kingdom Centre, Diriyah & At-Turaif Heritage
- **Themes**: GoT Parchment & Bronze · Dark Obsidian & Gold Telemetry

## Architecture
1. **OSM + DuckDB (`data/fetch_osm_duckdb.py`)**: Queries OpenStreetMap Overpass API for 2 km² bounding boxes, deduplicates footprints in DuckDB, and deterministically imputes heights from `height`, `building:levels`, and footprint geometry.
2. **Rust Extruder (`rust-extruder/`)**: Fast Cargo CLI (`riyadh-osm-extrude`) that projects WGS84 polygons to local metric coordinates, computes volumetric telemetry, and emits compact JSON meshes with normalized clockwork rise-from-ground wave timings.
3. **Blender `bpy` (`blender/generate_riyadh_got.py`)**: Parameterized headless Blender script (`--input`, `--theme got|obsidian`, `--frames 360 --fps 24`, `--output`) that extrudes building footprints with staggered `scale.z` keyframes and renders a 15-second orbital flyover.
4. **WebGL Viewer (`web/`)**: Interactive Three.js scene with district switching, dual themes, rise-from-ground timeline scrubber, embedded 15s MP4 flyover player, and one-click Blender `.py` download.
5. **Enterprise Infra (`infra/`, `.github/workflows/`)**: Automated GitHub Actions CI/CD to GitHub Pages, guardrails-clean n8n weekly refresh workflow (`infra/n8n-riyadh-pipeline.json`), and Notion sync metadata (`infra/notion-sync-payload.json`).
