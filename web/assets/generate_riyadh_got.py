#!/usr/bin/env python3
"""
Blender bpy script: Riyadh GoT 3D Map Extrusion & 15s Rise-from-Ground Flyover.

Usage:
  blender --background --python blender/generate_riyadh_got.py -- \
    --input web/assets/riyadh_kafd.json \
    --theme got \
    --frames 360 --fps 24 \
    --output web/assets/riyadh_kafd_blender_15s.mp4
"""
import argparse
import json
import math
import sys

import bpy
import bmesh
from mathutils import Vector


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True, help="Packed district JSON from rust-extruder")
    parser.add_argument("--theme", choices=["got", "obsidian"], default="got")
    parser.add_argument("--frames", type=int, default=360)
    parser.add_argument("--fps", type=int, default=24)
    parser.add_argument("--res-x", type=int, default=1280)
    parser.add_argument("--res-y", type=int, default=720)
    parser.add_argument("--output", required=True, help="Output MP4 path")
    return parser.parse_args(argv)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_material(name: str, rgba: tuple, metallic: float = 0.2, roughness: float = 0.5, emission=None):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Roughness"].default_value = roughness
        if emission and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = emission
            bsdf.inputs["Emission Strength"].default_value = 0.6
    return mat


def create_extruded_building(name: str, pts: list, height: float, mat, start_frame: int, rise_frames: int):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)

    bm = bmesh.new()
    verts_bottom = [bm.verts.new((p[0], -p[1], 0.0)) for p in pts]
    try:
        face = bm.faces.new(verts_bottom)
        geom = bmesh.ops.extrude_face_region(bm, geom=[face])
        extruded_verts = [e for e in geom["geom"] if isinstance(e, bmesh.types.BMVert)]
        bmesh.ops.translate(bm, vec=Vector((0.0, 0.0, height)), verts=extruded_verts)
    except ValueError:
        bm.free()
        bpy.data.objects.remove(obj, do_unlink=True)
        return None

    bm.to_mesh(mesh)
    bm.free()
    obj.data.materials.append(mat)

    # Animated rise-from-ground keyframes (Z scale 0.001 -> 1.0)
    obj.scale = (1.0, 1.0, 0.001)
    obj.keyframe_insert(data_path="scale", index=2, frame=max(1, start_frame))
    obj.scale = (1.0, 1.0, 1.0)
    obj.keyframe_insert(data_path="scale", index=2, frame=start_frame + rise_frames)
    return obj


def main():
    args = parse_args()
    with open(args.input, "r", encoding="utf-8") as f:
        data = json.load(f)

    clear_scene()
    scene = bpy.context.scene
    scene.frame_start = 1
    scene.frame_end = args.frames
    scene.render.fps = args.fps
    scene.render.resolution_x = args.res_x
    scene.render.resolution_y = args.res_y
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "FFMPEG"
    scene.render.ffmpeg.format = "MPEG4"
    scene.render.ffmpeg.codec = "H264"
    scene.render.ffmpeg.constant_rate_factor = "MEDIUM"
    scene.render.filepath = args.output

    # Fast headless render engine
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "MATERIAL"

    # Theme palette
    if args.theme == "got":
        ground_mat = make_material("GroundParchment", (0.76, 0.67, 0.50, 1.0), metallic=0.05, roughness=0.85)
        low_mat = make_material("Sandstone", (0.64, 0.52, 0.36, 1.0), metallic=0.15, roughness=0.6)
        high_mat = make_material("BronzeTower", (0.72, 0.53, 0.24, 1.0), metallic=0.75, roughness=0.3)
        bg_color = (0.14, 0.11, 0.08, 1.0)
    else:
        ground_mat = make_material("GroundObsidian", (0.04, 0.05, 0.08, 1.0), metallic=0.2, roughness=0.7)
        low_mat = make_material("SlateBlock", (0.10, 0.14, 0.22, 1.0), metallic=0.4, roughness=0.4)
        high_mat = make_material("GoldTelemetry", (0.92, 0.72, 0.25, 1.0), metallic=0.85, roughness=0.2, emission=(0.95, 0.75, 0.2, 1.0))
        bg_color = (0.02, 0.03, 0.05, 1.0)

    world = bpy.data.worlds.new("World")
    scene.world = world
    world.color = bg_color[:3]

    # Ground plane (2.4km x 2.4km)
    bpy.ops.mesh.primitive_plane_add(size=2400.0, location=(0.0, 0.0, -0.5))
    bpy.context.active_object.data.materials.append(ground_mat)

    # Buildings (cap at 1200 tallest/closest for fast headless render)
    buildings = data.get("buildings", [])
    buildings_sorted = sorted(buildings, key=lambda b: (-b["h"], b["d"]))[:1200]
    rise_span = int(args.frames * 0.55)
    rise_dur = max(18, int(args.frames * 0.14))

    for i, b in enumerate(buildings_sorted):
        mat = high_mat if b["h"] >= 45.0 else low_mat
        start_f = 1 + int(b.get("s", 0.0) * rise_span)
        create_extruded_building(f"bldg_{b['id']}_{i}", b["p"], b["h"], mat, start_f, rise_dur)

    # Sun light
    light_data = bpy.data.lights.new(name="Sun", type="SUN")
    light_data.energy = 4.0
    light_obj = bpy.data.objects.new(name="Sun", object_data=light_data)
    bpy.context.collection.objects.link(light_obj)
    light_obj.rotation_euler = (math.radians(45), math.radians(15), math.radians(35))

    # Orbital flyover camera
    cam_data = bpy.data.cameras.new("FlyoverCam")
    cam_data.lens = 32.0
    cam_data.clip_end = 10000.0
    cam_obj = bpy.data.objects.new("FlyoverCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    target = bpy.data.objects.new("CamTarget", None)
    bpy.context.collection.objects.link(target)
    target.location = (0.0, 0.0, 60.0)
    track = cam_obj.constraints.new(type="TRACK_TO")
    track.target = target
    track.track_axis = "TRACK_NEGATIVE_Z"
    track.up_axis = "UP_Y"

    radius = 950.0
    for f in range(1, args.frames + 1, 12):
        t = (f - 1) / max(1, args.frames - 1)
        angle = math.radians(-35.0 + 140.0 * t)
        r = radius * (1.05 - 0.25 * math.sin(t * math.pi))
        z = 460.0 - 160.0 * math.sin(t * math.pi)
        cam_obj.location = (r * math.cos(angle), r * math.sin(angle), z)
        cam_obj.keyframe_insert(data_path="location", frame=f)

    bpy.ops.render.render(animation=True)
    print(f"[blender] Rendered {args.frames} frames -> {args.output}")


if __name__ == "__main__":
    main()
