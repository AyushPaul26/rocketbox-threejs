"""Convert one Microsoft Rocketbox animation FBX into a glTF clip that plays on
the converted avatars.

Run with Blender, without its window:

    Blender -b -P pipeline/convert-anim.py -- \
        --input  cache/Animations/xy/f_walk_neutral_01.max.fbx \
        --rig    cache/Adults/Female_Adult_01/Export/Female_Adult_01.fbx \
        --name   walk \
        --output out/animations/raw/female/walk.glb \
        [--report out/animations/raw/female/walk.json]

Approach: the clip is transferred onto a reference avatar's own rig, cleaned
exactly as convert.py cleans it, and only that rig and its action are
exported. So the clip's bones, units, axes and rest pose are those of the
converted avatars by construction, and the glTF exporter writes the same
node names and local frames it wrote for them.

1. The reference avatar FBX (`--rig`, Female_Adult_01 for the female clips,
   Male_Adult_01 for the male ones) is imported without animation, its
   meshes are deleted, and the armature's import transform (0.01 scale, -90
   degree turn, pelvis height) is applied: the `Bip01` root becomes an
   identity node in metres, as in convert.py.
2. The animation FBX is imported as a second armature. In it, `Bip01` is the
   armature object and carries the Biped's centre of mass motion (location and
   heading, keyed in centimetres under the 0.01 scale); the bones carry the
   rest.
3. Every bone of the reference rig copies the world rotation of the bone of
   the same name, and `Bip01 Pelvis` also its world location. World space on
   both sides means each bone's resulting local rotation (relative to its
   parent) is the one the animation rig had, whatever the two rigs' rest
   poses, and the pelvis position comes out in metres in the avatar's frame.
4. The constraints are baked to one key per frame at 30 fps (visual keying),
   and the rig with this one action is exported (sampled, nothing optimised
   away). pipeline/build-anims.mjs then trims and merges the clips.

The report gives the frame range, the pelvis path (start, end, lowest and
highest point), the ground-plane travel and the reference rig's rest pelvis
height, which the runtime uses to scale the pelvis track to other bodies.
"""

import argparse
import json
import math
import os
import sys

import bpy
from mathutils import Matrix

FPS = 30


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser(prog="convert-anim.py")
    p.add_argument("--input", required=True, help="the animation FBX")
    p.add_argument("--rig", required=True, help="the reference avatar FBX whose rig receives the clip")
    p.add_argument("--name", required=True, help="clip name in the glTF, e.g. walk")
    p.add_argument("--output", required=True, help="GLB to write")
    p.add_argument("--report", help="JSON file with facts about the clip")
    return p.parse_args(argv)


def log(*a):
    print("[convert-anim]", *a, flush=True)


def import_fbx(path, anim):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=path, use_anim=anim, automatic_bone_orientation=False,
                             ignore_leaf_bones=False, use_image_search=False)
    return [o for o in bpy.data.objects if o not in before]


def reference_rig(path):
    """The avatar's armature as convert.py leaves it: identity root, metres."""
    objs = import_fbx(path, anim=False)
    arms = [o for o in objs if o.type == "ARMATURE"]
    if len(arms) != 1:
        raise SystemExit(f"expected one armature in {path}, got {len(arms)}")
    arm = arms[0]
    for o in objs:
        if o is not arm:
            bpy.data.objects.remove(o, do_unlink=True)
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)
    arm.animation_data_clear()
    for pb in arm.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)
    bpy.ops.object.select_all(action="DESELECT")
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    arm.name = "Bip01"
    arm.data.name = "Bip01"
    return arm


def animation_rig(path):
    objs = import_fbx(path, anim=True)
    arms = [o for o in objs if o.type == "ARMATURE"]
    if len(arms) != 1:
        raise SystemExit(f"expected one armature in {path}, got {len(arms)}")
    src = arms[0]
    src.name = "Source"
    action = src.animation_data.action if src.animation_data else None
    if action is None:
        raise SystemExit(f"no action on the armature of {path}")
    lo, hi = (int(round(v)) for v in action.frame_range)
    return src, objs, lo, hi


def constrain(dst, src):
    """dst bones follow src bones of the same name in world space."""
    missing = []
    for pb in dst.pose.bones:
        if pb.name not in src.pose.bones:
            missing.append(pb.name)
            continue
        c = pb.constraints.new("COPY_ROTATION")
        c.target, c.subtarget = src, pb.name
        c.target_space = c.owner_space = "WORLD"
        c.mix_mode = "REPLACE"
        if pb.parent is None:  # Bip01 Pelvis: the travel
            c = pb.constraints.new("COPY_LOCATION")
            c.target, c.subtarget = src, pb.name
            c.target_space = c.owner_space = "WORLD"
    return missing


def bake(dst, lo, hi):
    bpy.ops.object.select_all(action="DESELECT")
    dst.select_set(True)
    bpy.context.view_layer.objects.active = dst
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.select_all(action="SELECT")
    bpy.ops.nla.bake(frame_start=lo, frame_end=hi, step=1, only_selected=True, visual_keying=True,
                     clear_constraints=True, use_current_action=False, clean_curves=False,
                     bake_types={"POSE"}, channel_types={"LOCATION", "ROTATION"})
    bpy.ops.object.mode_set(mode="OBJECT")
    return dst.animation_data.action


def pelvis_path(dst, lo, hi):
    """World positions of the pelvis and the lowest foot point over the clip."""
    sc = bpy.context.scene
    pts, feet = [], []
    for f in range(lo, hi + 1):
        sc.frame_set(f)
        pts.append(tuple(dst.matrix_world @ dst.pose.bones["Bip01 Pelvis"].head))
        low = min((dst.matrix_world @ dst.pose.bones[n].head).z
                  for n in ("Bip01 L Toe0", "Bip01 R Toe0", "Bip01 L Foot", "Bip01 R Foot")
                  if n in dst.pose.bones)
        feet.append(low)
    return pts, feet


def export(path):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    have = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    opts = dict(
        filepath=path,
        export_format="GLB",
        export_yup=True,
        export_skins=True,
        export_def_bones=False,
        export_leaf_bone=False,
        export_rest_position_armature=True,
        export_reset_pose_bones=True,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_frame_range=True,
        export_frame_step=1,
        export_force_sampling=True,
        export_optimize_animation_size=False,
        export_anim_slide_to_zero=True,
        export_anim_single_armature=True,
        export_morph=False,
        export_materials="NONE",
        export_cameras=False,
        export_lights=False,
        export_extras=False,
    )
    bpy.ops.export_scene.gltf(**{k: v for k, v in opts.items() if k in have})


def main():
    args = parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.fps, sc.render.fps_base = FPS, 1.0

    dst = reference_rig(os.path.abspath(args.rig))
    rest_pelvis = (dst.matrix_world @ dst.data.bones["Bip01 Pelvis"].head_local).z
    src, src_objs, lo, hi = animation_rig(os.path.abspath(args.input))
    sc.frame_start, sc.frame_end = lo, hi
    missing = constrain(dst, src)
    if missing:
        log(f"warning: {len(missing)} bones not in the animation: {missing[:6]}")

    action = bake(dst, lo, hi)
    action.name = args.name
    for o in src_objs:
        bpy.data.objects.remove(o, do_unlink=True)
    for a in list(bpy.data.actions):
        if a is not action:
            bpy.data.actions.remove(a)

    pts, feet = pelvis_path(dst, lo, hi)
    export(args.output)
    log(f"wrote {args.output}: frames {lo}-{hi}")

    if args.report:
        # Blender -Y is glTF +Z (forward); Blender X is glTF X; Blender Z is glTF Y.
        to_gltf = lambda p: [round(p[0], 4), round(p[2], 4), round(-p[1], 4)]
        start, end = pts[0], pts[-1]
        report = {
            "source": os.path.basename(args.input),
            "rig": os.path.basename(args.rig),
            "name": args.name,
            "frames": hi - lo + 1,
            "fps": FPS,
            "duration": round((hi - lo) / FPS, 4),
            "restPelvisHeight": round(rest_pelvis, 4),
            "pelvisStart": to_gltf(start),
            "pelvisEnd": to_gltf(end),
            "pelvisMinHeight": round(min(p[2] for p in pts), 4),
            "pelvisMaxHeight": round(max(p[2] for p in pts), 4),
            "travel": round(math.hypot(end[0] - start[0], end[1] - start[1]), 4),
            "lowestFoot": round(min(feet), 4),
            "highestLowFoot": round(max(feet), 4),
            "missingBones": missing,
        }
        with open(args.report, "w") as f:
            json.dump(report, f, indent=2)


main()
