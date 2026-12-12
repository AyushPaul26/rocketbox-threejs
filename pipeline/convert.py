"""Convert one Microsoft Rocketbox avatar from FBX to glTF (GLB).

Run with Blender, without its window:

    Blender -b -P pipeline/convert.py -- \
        --input  cache/Adults/Female_Adult_01/Export \
        --name   Female_Adult_01 \
        --output out/raw/Female_Adult_01.glb \
        [--report out/raw/Female_Adult_01.json] [--alpha blend|clip]

The input folder is an avatar's `Export` folder; its textures are read from
the sibling `Textures` folder. The facial FBX (`<Name>_facial.fbx`, body plus
facial blendshapes) is used when present, else the plain `<Name>.fbx`.

What the script does to the 3ds Max export:

* materials are rebuilt from the textures on disk (the FBX points at
  `D:/temp/...` paths): colour, normal map, and the specular map turned into
  a roughness map; the base colour factor is white, so the texture is not
  multiplied by the diffuse colour Max stored;
* the hair/eyelash material (`*_opacity`) takes its alpha from the opacity
  texture, is double-sided and fully rough, so it does not shine like glass;
  body and head are opaque with alpha 1, so nothing fades out;
* the armature object's 0.01 scale and -90 degree turn and the mesh's parent
  offset are applied, so the root is an identity node in metres, the avatar
  stands on the origin and faces +Z in glTF. The rest pose is the bind pose
  (the 3ds Max Biped A-pose); the one-frame "Take 001" is dropped;
* skin weights are limited to 4 per vertex and normalised; the two unused
  vertex colour layers are removed;
* shape keys are kept and exported as morph targets (with normals).
"""

import argparse
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser(prog="convert.py")
    p.add_argument("--input", required=True, help="the avatar's Export folder")
    p.add_argument("--name", required=True, help="avatar name, e.g. Female_Adult_01")
    p.add_argument("--output", required=True, help="GLB to write")
    p.add_argument("--report", help="JSON file with what was found in the FBX")
    p.add_argument("--alpha", choices=("blend", "clip"), default="blend",
                   help="alpha mode of the hair/eyelash material")
    p.add_argument("--no-roughness", action="store_true",
                   help="drop the specular maps instead of turning them into roughness")
    return p.parse_args(argv)


def log(*a):
    print("[convert]", *a, flush=True)


# --------------------------------------------------------------------------- import

def import_fbx(folder, name):
    facial = os.path.join(folder, f"{name}_facial.fbx")
    plain = os.path.join(folder, f"{name}.fbx")
    src = facial if os.path.exists(facial) else plain
    if not os.path.exists(src):
        raise SystemExit(f"no FBX for {name} in {folder}")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    # Keep the Biped's own bone axes (no automatic orientation), so the
    # skeleton matches the Rocketbox animation FBX files bone for bone.
    bpy.ops.import_scene.fbx(filepath=src, use_anim=False, automatic_bone_orientation=False,
                             ignore_leaf_bones=False, use_image_search=False)
    return src


# --------------------------------------------------------------------------- inspection

def describe(arm, meshes, src):
    info = {"source": os.path.basename(src), "objects": [], "meshes": [], "materials": []}
    for o in bpy.data.objects:
        info["objects"].append({"name": o.name, "type": o.type})
    for o in meshes:
        m = o.data
        sk = [k.name for k in m.shape_keys.key_blocks[1:]] if m.shape_keys else []
        info["meshes"].append({
            "name": o.name,
            "vertices": len(m.vertices),
            "triangles": sum(len(p.vertices) - 2 for p in m.polygons),
            "materials": [s.material.name for s in o.material_slots if s.material],
            "uvLayers": [u.name for u in m.uv_layers],
            "shapeKeys": sk,
        })
    for mat in bpy.data.materials:
        tex = []
        if mat.node_tree:
            for n in mat.node_tree.nodes:
                if n.type == "TEX_IMAGE" and n.image:
                    tex.append(n.image.filepath.replace("\\", "/").split("/")[-1])
        info["materials"].append({"name": mat.name, "textures": tex})
    info["bones"] = [b.name for b in arm.data.bones] if arm else []
    return info


def lod_levels(meshes):
    """Rocketbox names its meshes <id>_<hipoly|midpoly|lowpoly>_<n>_bones[_opacity]."""
    found = {}
    for o in meshes:
        for lvl in ("hipoly", "midpoly", "lowpoly", "ultralowpoly"):
            if f"_{lvl}_" in o.name.lower():
                found.setdefault(lvl, []).append(o.name)
    return found


# --------------------------------------------------------------------------- rig

def clean_rig(arm, meshes):
    """Apply the object transforms so the armature root is identity, in metres."""
    for o in list(bpy.data.objects):
        o.animation_data_clear()
        if o.type == "EMPTY":  # "Bip01 Footsteps" in the plain FBX
            bpy.data.objects.remove(o, do_unlink=True)
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)
    for pb in arm.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)

    before = {o.name: rest_vertices(o) for o in meshes}

    for o in meshes:
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw

    bpy.ops.object.select_all(action="DESELECT")
    for o in [arm, *meshes]:
        o.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    for o in meshes:
        o.parent = arm
        o.matrix_parent_inverse = Matrix.Identity(4)
        mods = [m for m in o.modifiers if m.type == "ARMATURE"]
        if not mods:
            mods = [o.modifiers.new("Armature", "ARMATURE")]
        mods[0].object = arm

    worst = 0.0
    for o in meshes:
        after = rest_vertices(o)
        worst = max(worst, float(np.abs(after - before[o.name]).max()))
    log(f"rest pose check: deformed vertices moved at most {worst:.2e} m")
    return worst


def rest_vertices(o):
    deps = bpy.context.evaluated_depsgraph_get()
    ev = o.evaluated_get(deps)
    me = ev.to_mesh()
    mw = np.array(o.matrix_world)
    co = np.empty(len(me.vertices) * 3, dtype=np.float64)
    me.vertices.foreach_get("co", co)
    ev.to_mesh_clear()
    co = co.reshape(-1, 3)
    return co @ mw[:3, :3].T + mw[:3, 3]


def rig_facts(arm, meshes):
    """Numbers to compare the rest pose across avatars."""
    b = arm.data.bones

    def head(n):
        return arm.matrix_world @ b[n].head_local

    ua, fa = head("Bip01 L UpperArm"), head("Bip01 L Forearm")
    arm_angle = math.degrees(math.atan2(ua.z - fa.z, math.hypot(fa.x - ua.x, fa.y - ua.y)))
    nose, neck = head("Bip01 MNose"), head("Bip01 Neck")
    pts = np.concatenate([rest_vertices(o) for o in meshes])
    return {
        "upperArmBelowHorizontalDeg": round(arm_angle, 1),
        "pelvisHeight": round(head("Bip01 Pelvis").z, 3),
        "height": round(float(pts[:, 2].max()), 3),
        "minZ": round(float(pts[:, 2].min()), 3),
        # Blender -Y is glTF +Z: a negative value means the face points to +Z.
        "noseForwardBlenderY": round(nose.y - neck.y, 3),
    }


def limit_weights(meshes):
    worst = 0
    for o in meshes:
        m = o.data
        # Max exports two unused vertex colour layers; no material reads them.
        while m.color_attributes:
            m.color_attributes.remove(m.color_attributes[0])
        worst = max([worst, *[len(v.groups) for v in m.vertices]])
        bpy.ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
        bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
    return worst


# --------------------------------------------------------------------------- materials

def load_image(path, colorspace):
    img = bpy.data.images.load(path, check_existing=True)
    img.colorspace_settings.name = colorspace
    return img


def roughness_from_specular(spec_path, name, tmpdir):
    """The specular map holds specular reflectance (mean ~0.04, like F0).
    Turn it into roughness: matte where it is dark, glossier where it is bright
    (lips, eyes, nails). Stored in G of a metallicRoughness texture, B = 0."""
    out = os.path.join(tmpdir, f"{name}_roughness.png")
    src = bpy.data.images.load(spec_path)
    w, h = src.size
    px = np.empty(w * h * 4, dtype=np.float32)
    src.pixels.foreach_get(px)
    spec = px.reshape(-1, 4)[:, 0]
    rough = np.clip(0.85 - spec * 1.1, 0.3, 0.9)
    rgba = np.empty((w * h, 4), dtype=np.float32)
    rgba[:, 0] = 1.0
    rgba[:, 1] = rough
    rgba[:, 2] = 0.0
    rgba[:, 3] = 1.0
    img = bpy.data.images.new(f"{name}_roughness", w, h, alpha=False)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = out
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(src)
    return img


def rebuild_material(mat, texdir, tmpdir, alpha_mode, use_roughness):
    """<id>_body / <id>_head: opaque skin and clothes; <id>_opacity: hair, lashes."""
    base = mat.name  # e.g. f001_body
    kind = base.rsplit("_", 1)[-1]
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    bsdf.inputs["Base Color"].default_value = (1, 1, 1, 1)  # never tint the texture
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Alpha"].default_value = 1.0
    bsdf.inputs["Specular IOR Level"].default_value = 0.5  # glTF default F0 0.04
    bsdf.inputs["Emission Strength"].default_value = 0.0
    used = []

    def tex(fname, colorspace):
        path = os.path.join(texdir, fname)
        if not os.path.exists(path):
            return None
        node = nt.nodes.new("ShaderNodeTexImage")
        node.image = load_image(path, colorspace)
        node.image.name = os.path.splitext(fname)[0]  # the glTF image name
        used.append(fname)
        return node

    color = tex(f"{base}_color.tga", "sRGB")
    if color:
        nt.links.new(color.outputs["Color"], bsdf.inputs["Base Color"])
    else:
        log(f"warning: no colour texture for {base}")

    if kind == "opacity":
        if color:
            nt.links.new(color.outputs["Alpha"], bsdf.inputs["Alpha"])
        bsdf.inputs["Roughness"].default_value = 1.0
        mat.use_backface_culling = False
        mat.surface_render_method = "BLENDED" if alpha_mode == "blend" else "DITHERED"
        if alpha_mode == "clip" and color:
            # The exporter reads a "1 - (alpha < cutoff)" graph as MASK, cutoff 0.5.
            lt = nt.nodes.new("ShaderNodeMath")
            lt.operation = "LESS_THAN"
            lt.inputs[1].default_value = 0.5
            inv = nt.nodes.new("ShaderNodeMath")
            inv.operation = "SUBTRACT"
            inv.inputs[0].default_value = 1.0
            nt.links.new(color.outputs["Alpha"], lt.inputs[0])
            nt.links.new(lt.outputs[0], inv.inputs[1])
            nt.links.new(inv.outputs[0], bsdf.inputs["Alpha"])
    else:
        mat.use_backface_culling = True
        mat.surface_render_method = "DITHERED"
        normal = tex(f"{base}_normal.tga", "Non-Color")
        if normal:
            nm = nt.nodes.new("ShaderNodeNormalMap")
            nt.links.new(normal.outputs["Color"], nm.inputs["Color"])
            nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
        spec_path = os.path.join(texdir, f"{base}_specular.tga")
        if use_roughness and os.path.exists(spec_path):
            node = nt.nodes.new("ShaderNodeTexImage")
            node.image = roughness_from_specular(spec_path, base, tmpdir)
            sep = nt.nodes.new("ShaderNodeSeparateColor")
            nt.links.new(node.outputs["Color"], sep.inputs["Color"])
            nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
            used.append(f"{base}_specular.tga -> roughness")
        else:
            bsdf.inputs["Roughness"].default_value = 0.7
    return used


# --------------------------------------------------------------------------- export

def export(path):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    have = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    opts = dict(
        filepath=path,
        export_format="GLB",
        export_yup=True,
        export_apply=False,  # keep the armature modifier: it becomes the skin
        export_skins=True,
        export_influence_nb=4,
        export_all_influences=False,
        export_def_bones=False,
        export_leaf_bone=False,
        export_rest_position_armature=True,
        export_reset_pose_bones=True,
        export_morph=True,
        export_morph_normal=True,
        export_morph_tangent=False,
        export_morph_animation=False,
        export_animations=False,
        export_tangents=False,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_cameras=False,
        export_lights=False,
        export_extras=False,
    )
    bpy.ops.export_scene.gltf(**{k: v for k, v in opts.items() if k in have})


def main():
    args = parse_args()
    folder = os.path.abspath(args.input)
    texdir = os.path.join(os.path.dirname(folder), "Textures")
    tmpdir = os.path.join(os.path.dirname(os.path.abspath(args.output)), f"{args.name}.tex")
    os.makedirs(tmpdir, exist_ok=True)

    src = import_fbx(folder, args.name)
    arms = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    if len(arms) != 1 or not meshes:
        raise SystemExit(f"expected one armature and some meshes, got {len(arms)} and {len(meshes)}")
    arm = arms[0]
    report = describe(arm, meshes, src)
    report["lodLevels"] = lod_levels(meshes)
    report["importedArmatureTransform"] = {
        "location": [round(v, 4) for v in arm.location],
        "rotationDeg": [round(math.degrees(v), 2) for v in arm.rotation_euler],
        "scale": [round(v, 4) for v in arm.scale],
    }

    report["restPoseMaxError"] = clean_rig(arm, meshes)
    report["rig"] = rig_facts(arm, meshes)
    report["maxInfluencesBefore"] = limit_weights(meshes)

    report["materialTextures"] = {}
    for mat in {s.material for o in meshes for s in o.material_slots if s.material}:
        report["materialTextures"][mat.name] = rebuild_material(
            mat, texdir, tmpdir, args.alpha, not args.no_roughness)

    export(args.output)
    log(f"wrote {args.output}")
    if args.report:
        with open(args.report, "w") as f:
            json.dump(report, f, indent=2)


main()
