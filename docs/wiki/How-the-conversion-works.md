# How the conversion works

The pipeline has two programs:

1. `pipeline/convert.py` runs inside Blender, without its window, and turns
   one avatar's FBX and TGA files into a raw GLB.
2. `pipeline/build.mjs` runs in Node. It calls Blender for each avatar, then
   optimises the raw GLB into the four levels with glTF-Transform,
   meshoptimizer and sharp, and writes a size report.

This page describes the pipeline as it is on `main`, where it builds the three
trial avatars listed in `pipeline/upstream.json`. Building the whole library
and packaging release downloads are coming in phase 2.

```mermaid
flowchart TD
    subgraph SRC["Sources: cache/Category/Name/"]
        FBX["Export/Name_facial.fbx<br/>or Name.fbx"]
        TGA["Textures/*.tga<br/>2048 px colour, normal, specular"]
    end

    subgraph BL["convert.py (Blender)"]
        B1["Import the FBX<br/>Biped bone axes kept"]
        B2["Clean the rig<br/>drop the take, apply scale 0.01 and the -90 degree turn"]
        B3["Limit skin weights to 4, normalise<br/>remove unused vertex colours"]
        B4["Rebuild the materials from the TGAs<br/>specular map to roughness"]
        B5["Export GLB<br/>skin, morph targets with normals"]
        B1 --> B2 --> B3 --> B4 --> B5
    end

    RAW["out/raw/Name.glb + Name.json"]

    subgraph GT["build.mjs (glTF-Transform), once per level"]
        G1["Keep the chosen face-shape sets"]
        G2["dedup, prune"]
        G3["Split the body into a mesh without morph targets"]
        G4["low only: weld, simplify"]
        G5["Resize textures, encode WebP"]
        G6["meshopt: reorder, quantise, compress"]
        G1 --> G2 --> G3 --> G4 --> G5 --> G6
    end

    OUT["out/Name.high, .mid, .low, .full.glb"]
    REP["out/report.json"]

    FBX --> B1
    TGA --> B4
    B5 --> RAW --> G1
    G6 --> OUT --> REP
```

## 1. FBX import

Each avatar ships two FBX files (FBX 7700, from 3ds Max) in `Export/`:

| File | Size (Female_Adult_01) | Content |
| --- | --: | --- |
| `<Name>.fbx` | 0.6 MB | armature, one mesh, a `Bip01 Footsteps` helper, a two-frame "Take 001" |
| `<Name>_facial.fbx` | 2.2 MB | the same armature and mesh, plus 175 shape keys; a one-frame "Take 001" |

The meshes in both are identical, so the script imports the facial file and
falls back to the plain one only when there is no facial file. It imports
with `automatic_bone_orientation=False`, which keeps the Biped's own bone
axes, so the skeleton still matches the Rocketbox animation files bone for
bone. Animation import is off, and the importer's image search is off
(see below).

The script checks that it got exactly one armature and at least one mesh, and
records what it found (objects, meshes, vertex and triangle counts, materials,
shape keys, bones, mesh LOD names) for the report.

## 2. The 3ds Max material fixes

The FBX materials do not survive the trip to glTF as they are. Every material
is rebuilt from the textures on disk:

| Problem in the FBX | What the script does | Why |
| --- | --- | --- |
| Texture paths point at `D:/temp/Humans/with_opacity_version/…` | Loads `<material>_color.tga`, `_normal.tga`, `_specular.tga` from the avatar's `Textures/` folder by name | The importer finds nothing at those paths |
| The colour map is multiplied by the diffuse colour Max stored | Base colour factor is white | Otherwise every texture comes out tinted |
| Hair cards shine like glass | The `_opacity` material takes colour and alpha from its RGBA map, is double-sided, metallic 0 and roughness 1 | Hair cards and lashes should be matte |
| Body and head use "fade" settings and go transparent | Body and head are opaque with alpha 1; the colour map's alpha is never wired | Nothing on the body should fade out |
| No roughness map | Specular map turned into roughness (below) | Matte skin and cloth, glossier lips and eyes |

**Hair alpha.** The `_opacity` material is `BLEND` by default. With
`--alpha clip` (a `convert.py` option) it becomes `MASK` with a cutoff of 0.5.
See [[Materials and rendering tips]] for the trade-off.

**Normal maps** are wired as tangent-space normal maps. They are OpenGL Y+,
as glTF expects, so no flip is needed. No tangents are exported: three.js
derives them in the shader.

**Specular to roughness.** The specular maps hold specular reflectance: mean
0.04 (the usual F0 of skin and cloth), up to 0.4 to 1.0 in small areas such as
lips, eyes and buttons. The script turns them into roughness:

```
roughness = clamp(0.85 - 1.1 × specular, 0.3, 0.9)
```

written to the G channel of a metallicRoughness map per material (B, the
metallic channel, is 0). It costs 14 to 28 KB per map at 1024 px. The formula
is a heuristic tuned by eye on three avatars. `--no-roughness` skips it and
sets a flat roughness of 0.7 instead.

Specular stays at the glTF default. Lowering it through
`KHR_materials_specular` would turn the material into a
`MeshPhysicalMaterial` in three.js for little visible gain.

## 3. Rest pose and units

The FBX armature imports with scale 0.01 (centimetres), a -90 degree turn
about Z, and an offset at the pelvis height. The script:

1. clears all animation data and actions (the one-frame take equals the bind
   pose, with a largest bone deviation of 3e-4), and removes the
   `Bip01 Footsteps` helper;
2. resets every pose bone, so the rest pose is the bind pose: the Biped
   A-pose;
3. unparents the meshes, applies the armature's and the meshes' scale,
   rotation and location, then reparents the meshes without a parent inverse;
4. checks the result: deformed vertices moved at most 5e-7 m through all of
   this.

The root node is then an identity transform, units are metres, the feet are on
y = 0 and the avatar faces +Z in glTF. The skin weights are limited to 4 per
vertex and normalised, and the two unused vertex-colour layers Max exports are
removed.

## 4. GLB export

Blender's glTF exporter writes the GLB with:

- Y up, the skin from the armature modifier, 4 influences per vertex, no extra
  leaf bones, the armature in its rest position;
- the shape keys as morph targets **with normals** (no tangents), and their
  names in `mesh.extras.targetNames`, which three.js reads into
  `morphTargetDictionary`;
- no animations, cameras, lights or tangents;
- the textures as 2048 px PNG.

This raw file is 35.85 to 40.69 MB for the trial avatars. A JSON file next to
it records what was found in the FBX and the rig facts (arm angle, height,
facing).

## 5. glTF-Transform, per level

`build.mjs` reads the raw GLB once per level (`high`, `mid`, `low`, `full`)
and runs these steps.

### Keep the chosen face shapes

`high`, `mid` and `low` keep the sets chosen with `--morphs` (ARKit and
visemes by default); `full` keeps all 175. Targets are removed on every
primitive, with the mesh's `targetNames` and weights kept in step. See
[Face shapes](Face-shapes).

### `dedup`, `prune`

Remove duplicate accessors, textures and materials, and anything unused.

### Split the static body

The face shapes never move the body primitive. But glTF gives every primitive
of a mesh the same morph-target list, so the body carries 175 targets of
zeros. three.js would upload a morph texture for the body's ~3,000 vertices
× 175 targets: about 16 MB of GPU memory per avatar, plus 0.25 MB of file.

The pipeline finds the primitives whose targets are all still (every position
delta under 0.01 mm and every normal delta under 1e-3, which is export noise),
moves them into a second mesh without targets, and puts that mesh on a new
node with the same skin and transform. In the output, `<code>_hipoly_…` holds
the head and the hair/lashes with face shapes, and `…_static` holds the body.

### `weld` and `simplify` (`low` only)

meshoptimizer simplification with a ratio of 0.5 and an error of 0.002. On the
trial avatars it removed 41% of the triangles. Skin weights and morph targets
follow. Upstream has no lower mesh levels to use instead.

### WebP textures

Textures are resized to the level's size (2048, 1024 or 512 px) and encoded
as WebP with sharp: quality 90 for normal maps, 85 for colour and roughness.
Why WebP and not KTX2 is in the [[FAQ]].

### meshopt and quantisation

`meshopt` (level `medium`) reorders the geometry, quantises it and compresses
it with `EXT_meshopt_compression`:

| Attribute | Bits |
| --- | --: |
| positions | 14 (in 16-bit integers) |
| normals | 10 (in 16-bit integers) |
| UVs | 12 |
| skin weights | 8 |

Morph targets are quantised too, and glTF-Transform compensates in the node
and skin transforms. The file declares `KHR_mesh_quantization`. UVs outside
[0, 1] stay float. A final `prune` removes what the steps left unused.

Sparse accessors were tried for the mostly-zero morph targets and dropped:
they made the uncompressed file bigger (11.2 MB against 8.8 MB, because the
normal deltas are tiny noise everywhere) and gained nothing after meshopt.

Every output file uses three extensions: `EXT_meshopt_compression`,
`EXT_texture_webp` and `KHR_mesh_quantization`.

## 6. The report

`out/report.json` records, for each avatar, what was found in the FBX and,
for the raw file and each level:

- `bytes` and `gzipBytes` (gzip level 9, what a server that gzips `.glb`
  sends);
- `textureBytes` and `otherBytes` (geometry and JSON);
- `triangles`, `vertices`, `bones`, `morphTargets` and `morphTargetNames`;
- every texture with its name, format, size in pixels and bytes;
- the glTF extensions used.

The build also prints the same numbers as a table. With `--only`, the other
avatars' entries are kept from the last run. Measured sizes are on
[[Levels of detail and file sizes]].

## Time

About 5 s of Blender and 1 to 2 s of optimisation per avatar and level, on an
Apple M3 Pro.
