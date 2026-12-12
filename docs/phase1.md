# Phase 1: three avatars, FBX to glTF

Phase 1 converts three Rocketbox avatars to optimised glTF for three.js,
shows them in a demo page and measures their size, so the whole library
(115 avatars) can be planned.

Trial avatars (from `pipeline/upstream.json`, upstream commit `0943055`):
`Adults/Female_Adult_01`, `Adults/Male_Adult_01`,
`Professions/Business_Female_01`.

Tools: Blender 5.3.1 (glTF exporter 5.3.43), Node 24, glTF-Transform 4.5.1,
meshoptimizer 1.3.0, sharp 0.35.6, three.js r187.

| Body | Face (smile, brows up) | Back (hair) |
|---|---|---|
| ![](phase1/Female_Adult_01.mid.jpg) | ![](phase1/Female_Adult_01.mid-face.jpg) | ![](phase1/Female_Adult_01.mid-back.jpg) |
| ![](phase1/Male_Adult_01.mid.jpg) | ![](phase1/Male_Adult_01.mid-face.jpg) | ![](phase1/Male_Adult_01.mid-back.jpg) |
| ![](phase1/Business_Female_01.mid.jpg) | ![](phase1/Business_Female_01.mid-face.jpg) | ![](phase1/Business_Female_01.mid-back.jpg) |

Screenshots: the `mid` level in the demo, headless Chromium on the GPU
(ANGLE Metal, Apple M3 Pro), `npm run screenshots`.

## What is in the FBX

Each avatar ships two FBX files in `Export/`, both FBX 7700 from 3ds Max:

| File | Size (Female_Adult_01) | Content |
|---|--:|---|
| `<Name>.fbx` | 0.6 MB | armature, one mesh, a `Bip01 Footsteps` helper, a two-frame "Take 001" |
| `<Name>_facial.fbx` | 2.2 MB | the same armature and mesh, plus 175 shape keys; one-frame "Take 001" |

The meshes in both files are identical (same vertex and triangle counts), so
the pipeline uses the facial file and only falls back to the plain one.

**Meshes and LOD levels.** One mesh per avatar, named
`<id>_hipoly_81_bones_opacity` (`f001`, `m002`, `f014`). **There are no
midpoly or lowpoly levels in these FBX files**: only `hipoly`. (The mesh name
suggests other levels existed in Microsoft's own sources; the repository at
this commit does not carry them in these avatar folders.) So the levels of detail below
differ by texture size, and `low` is simplified by meshoptimizer.

| Avatar | Vertices (Blender) | glTF vertices | Triangles |
|---|--:|--:|--:|
| Female_Adult_01 | 4,734 | 5,563 | 8,732 |
| Male_Adult_01 | 4,025 | 4,803 | 7,440 |
| Business_Female_01 | 4,822 | 6,119 | 8,966 |

(glTF splits vertices along UV seams and material borders.)

**Materials.** Three per avatar, one primitive each:

- `<id>_body`: clothes, hands, legs; `<id>_body_color/normal/specular.tga`;
- `<id>_head`: face, scalp, eyes, mouth; `<id>_head_color/normal/specular.tga`;
- `<id>_opacity`: hair cards and eyelashes; one RGBA `<id>_opacity_color.tga`
  (colour plus alpha).

All maps are 2048 x 2048 TGA (24-bit, the opacity map 32-bit). The FBX
points at `D:/temp/Humans/with_opacity_version/<id>/textures/...`, so the
importer finds nothing; the script loads the maps from `Textures/` by name.
Female_Adult_01 also has `f001_head_normal_wrinkle.tga` with a Unity
`WrinklesNormal.shader` and `head.mat` (a wrinkle-map blend); not used.

The specular maps hold specular reflectance: mean 0.04 (the usual F0 of
skin and cloth), up to 0.4 to 1.0 in small areas (lips, eyes, buttons).

**Skeleton.** A 3ds Max Biped. 80 bones, the same names and order in all three
avatars: `Bip01 Pelvis`, `Bip01 Spine`, `Spine1`, `Spine2`, `Neck`, `Head`,
28 face bones (`Bip01 REye`, `LEye`, `MJaw`, `MTongue`, `MUpperLip`,
`RMouthCorner`, `REyeBlinkTop`, `RInnerEyebrow`, `MNose`, ...), clavicles,
arms, hands, 15 finger bones per hand (`Bip01 L Finger0` to `Finger42`),
thighs, calves, feet, `Toe0`. The 81st bone of the mesh name, `Bip01` itself,
becomes the armature object (the glTF root node). At most 4 weights per
vertex in the source.

The armature object is imported with scale 0.01 (centimetres) and a -90
degree turn about Z, at the pelvis height. The rest (bind) pose is an A-pose:
upper arms 42 to 44 degrees below horizontal (42.3 for both women, 43.9 for
the man). The single animation frame equals the bind pose (largest bone
deviation 3e-4), so it carries no information.

**Morph targets.** 175 shape keys (plus Basis), the same names in all three,
in five naming sets:

| Prefix | Count | What |
|---|--:|---|
| `AA_VI_00_Sil` to `AA_VI_14_U` | 15 | visemes (Oculus/OVR lip-sync set) |
| `AK_01_BrowDownLeft` to `AK_52_TongueOut` | 52 | ARKit blendshapes |
| `AU_01_InnerBrowRaiser` to `AU_64_EyesDown` | 48 | FACS action units, some with L/R |
| `HB_01_L_Jaw` to `HB_14_NosetrilInflated` | 17 | jaw, tongue and nostril extras |
| `SR_01_Cheek_Puff_Left` to `SR_42_Tongue_LongStep1` | 42 | SRanipal (Vive facial tracker) |
| `_Neutral` | 1 | a no-op |

The targets move only the head primitive (173 targets with motion, 879 of
1,921 vertices on Female_Adult_01) and the eyelashes in the opacity primitive
(47 targets, 180 of 680 vertices). The body primitive never moves.

## What the pipeline fixes

`pipeline/convert.py` (Blender, headless):

1. **Textures multiplied by a diffuse colour.** Every material is rebuilt
   from the textures on disk with a white base colour factor, so the colour
   map is not tinted by the diffuse colour Max stored.
2. **Hair that shines like glass.** The `_opacity` material takes colour and
   alpha from the opacity map, is double-sided, metallic 0 and roughness 1.
   Alpha mode is `BLEND` by default, `MASK` (cutoff 0.5) with `--alpha clip`.
   Specular stays at the glTF default rather than being lowered through
   `KHR_materials_specular`, which would turn the material into a
   MeshPhysicalMaterial in three.js for little visible gain.
3. **"Fade" materials going transparent.** Body and head are `OPAQUE` with
   alpha 1; the colour map's alpha is never wired. Nothing fades out.
4. **Normal maps** are wired as tangent-space normal maps (OpenGL Y+, as
   glTF expects; no flip needed). No tangents are exported: three.js derives
   them in the shader.
5. **Specular to roughness.** Cheap, so it is done:
   `roughness = clamp(0.85 - 1.1 * specular, 0.3, 0.9)`, written to the G
   channel of a metallicRoughness map per material. It costs 14 to 28 KB per
   map at 1024. Matte skin and cloth, glossier lips and eyes.
6. **Rest pose.** The animation is dropped, pose bones are cleared, and the
   armature's scale, turn and offset are applied (the mesh is unparented,
   both transforms applied, then reparented without an inverse). The root
   node is identity, units are metres, the feet are on y = 0 (the lowest
   vertex is within 5 mm of it: -4.6 mm on Female_Adult_01) and the avatar
   faces +Z. Deformed vertices move at most 5e-7 m through all of this. The
   Biped's own bone axes are kept (no automatic bone orientation), so the
   skeleton matches the Rocketbox animation FBX files bone for bone.
7. **Skin weights** limited to 4 per vertex and normalised. The two unused
   vertex colour layers Max exports are removed.
8. **Shape keys** exported as morph targets with normals, names in
   `mesh.extras.targetNames` (three.js reads them into
   `morphTargetDictionary`).

`pipeline/build.mjs` (glTF-Transform) then, per level:

- `dedup`, `prune`;
- **moves the body primitive into a mesh of its own without morph targets**
  (same skin). glTF makes all primitives of a mesh share the target list, and
  three.js would upload a morph texture for the body's ~3,000 vertices x 175
  targets, about 16 MB of GPU memory per avatar, plus 0.25 MB of file;
- `low` only: `weld` and `simplify` (meshoptimizer, ratio 0.5, error 0.002):
  41% fewer triangles; skin weights and morph targets follow;
- textures resized and encoded to WebP (quality 85, normal maps 90);
- `meshopt`: reorder, quantize (positions 14 bits and normals 10 bits in
  16-bit integers, UVs 12 bits, weights 8 bits, morph targets too; glTF-Transform
  compensates in the node and skin transforms), `EXT_meshopt_compression`
  and `KHR_mesh_quantization`. UVs outside [0, 1] stay float.

`sparse` accessors were tried for the mostly-zero morph targets and dropped:
they made the uncompressed file bigger (11.2 MB against 8.8 MB, the normal
deltas are tiny noise everywhere) and gained nothing after meshopt.

## Sizes

`out/report.json`, produced by `npm run build`. **These are phase 1 sizes,
before the face-set change (all 175 shapes in every level, see the update at
the end) and before the morph-normal fix of phase 2; the current sizes of
all 115 avatars are in [phase2.md](phase2.md).** "raw" is Blender's export
(2048 PNG, no compression). "Geometry + JSON" is the file minus the images;
the JSON chunk alone is about 0.28 MB, mostly the accessors of 175 targets x 2
primitives x 2 attributes. "gzip" is what a server that compresses `.glb`
sends.

| Avatar | LOD | File | gzip | Textures | Geometry + JSON | Triangles | Vertices | Bones | Morphs | Texture maps |
|---|---|--:|--:|--:|--:|--:|--:|--:|--:|---|
| Female_Adult_01 | raw | 39.31 MB | 31.68 MB | 30.59 MB | 8.72 MB | 8732 | 5563 | 80 | 175 | 7 x 2048 png |
| Female_Adult_01 | high | 3.76 MB | 3.29 MB | 2.91 MB | 0.85 MB | 8732 | 5563 | 80 | 175 | 7 x 2048 webp |
| Female_Adult_01 | mid | 1.64 MB | 1.18 MB | 0.79 MB | 0.85 MB | 8732 | 5563 | 80 | 175 | 7 x 1024 webp |
| Female_Adult_01 | low | 0.90 MB | 0.50 MB | 0.23 MB | 0.67 MB | 5160 | 3520 | 80 | 175 | 7 x 512 webp |
| Male_Adult_01 | raw | 35.85 MB | 29.15 MB | 28.32 MB | 7.53 MB | 7440 | 4803 | 80 | 175 | 7 x 2048 png |
| Male_Adult_01 | high | 3.42 MB | 2.98 MB | 2.63 MB | 0.79 MB | 7440 | 4803 | 80 | 175 | 7 x 2048 webp |
| Male_Adult_01 | mid | 1.50 MB | 1.07 MB | 0.72 MB | 0.79 MB | 7440 | 4803 | 80 | 175 | 7 x 1024 webp |
| Male_Adult_01 | low | 0.87 MB | 0.48 MB | 0.22 MB | 0.66 MB | 4481 | 3162 | 80 | 175 | 7 x 512 webp |
| Business_Female_01 | raw | 40.69 MB | 32.99 MB | 31.61 MB | 9.09 MB | 8966 | 6119 | 80 | 175 | 7 x 2048 png |
| Business_Female_01 | high | 3.65 MB | 3.20 MB | 2.80 MB | 0.86 MB | 8966 | 6119 | 80 | 175 | 7 x 2048 webp |
| Business_Female_01 | mid | 1.57 MB | 1.12 MB | 0.72 MB | 0.86 MB | 8966 | 6119 | 80 | 175 | 7 x 1024 webp |
| Business_Female_01 | low | 0.89 MB | 0.48 MB | 0.19 MB | 0.70 MB | 5262 | 3973 | 80 | 175 | 7 x 512 webp |

The seven maps per avatar at `mid` (Female_Adult_01): opacity colour 305 KB
(the alpha keeps it large), body and head normal 132 and 131 KB, body and
head colour 103 and 99 KB, roughness 14 and 28 KB.

Where the bytes go: at `mid` the morph targets are about 29% of the file,
at `low` 37%. Without morph normals the geometry drops by ~40%
(864 KB to 501 KB, measured before the body split).

Run time: about 5 s of Blender and 1 to 2 s of optimisation per avatar and
level on an M3 Pro.

### Why WebP and not KTX2

WebP gives the smallest download, every browser three.js supports decodes it,
and GLTFLoader reads it (`EXT_texture_webp`) with no extra decoder; only
meshopt needs `MeshoptDecoder`, a small module that ships with three.js. KTX2
(Basis ETC1S / UASTC) needs the `toktx` binary, which is not installed here
and was out of scope to download, and its gain is GPU memory, not file size:
an ETC1S file is usually larger than WebP at the same quality.

GPU memory matters for crowds: at `mid` the seven 1024 maps take about 39 MB
of VRAM uncompressed (RGBA8 with mipmaps), against roughly 5 to 10 MB as
transcoded KTX2. The morph texture three.js builds for the face (head plus
hair primitives, 175 targets, position and normal) is another ~15 MB per
avatar, more than the textures at `low`.

## Problems left

- **No mesh levels upstream.** `low` is a meshoptimizer simplification of
  `hipoly`. It holds up at face distance in the screenshots, but extreme face
  shapes (jaw open plus tongue, eye closed) on the simplified mesh were only
  spot-checked.
- **Hair sorting.** Hair cards are `BLEND`; three.js sorts by object, not by
  card, so some angles may show cards drawn in the wrong order. The demo adds
  `alphaTest = 0.02` and draws the hair last. `--alpha clip` gives hard,
  order-free hair edges instead; which looks better should be decided on
  more avatars (long hair, beards).
- **Morph target weight.** 175 targets in five overlapping naming sets make
  up most of the file and the face's GPU morph texture. Most apps need one
  set (ARKit 52 plus 15 visemes).
- **The wrinkle normal map** of Female_Adult_01 (and any like it) is not used.
- **Specular to roughness** is a heuristic tuned by eye on three avatars.
- **Bone names have spaces** (`Bip01 L Thigh`). GLTFLoader sanitises node
  names (`Bip01_L_Thigh`; the original is kept in `userData.name`), so
  animation tracks and the loader must use the sanitised names.
- **A-pose per body.** All share the Biped A-pose and bone axes, but arm
  angles and bone lengths differ per body (42.3 against 43.9 degrees), so
  animations should be applied as local rotations (as the Rocketbox FBX
  animations are), not as a forced common rest pose.
- **UVs outside [0, 1]** on some primitives keep float32 UVs (glTF-Transform
  skips quantizing them).
- Tooling: `npm audit` reports 4 moderate advisories in the CLI's `glob` and
  `minimatch` (development only). Playwright is pinned to 1.65.1 because its
  Chromium build was already cached and downloading browsers was out of
  scope.

## Recommendation for phase 2

**Levels to ship:** `mid` (1024 textures, full mesh) as the default and
`low` (512 textures, simplified mesh) for crowds and phones. Keep `high`
(2048) out of the default set; build it on request. Consider shipping morph
targets as an option: a `low` without morphs, or with only ARKit plus visemes,
would be well under half its size.

> Phase 2 went another way: the build writes all four levels for every
> avatar, and the release has one zip per level, `high` included. `low`
> keeps 50 to 75% of the triangles (62% overall). See [phase2.md](phase2.md).

**Texture format:** WebP now. Add KTX2 (ETC1S colour, UASTC normal maps) as
a later option for scenes with many avatars, once `toktx` is part of the
toolchain, because it cuts GPU memory four to eight times.

**Estimated total for 115 avatars** (an estimate made before the face-set
change, kept for the record; measured totals are in [phase2.md](phase2.md);
average of the three trial avatars
times 115; children may be a little smaller):

| Level | Per avatar | 115 avatars | 115 gzipped |
|---|--:|--:|--:|
| high | 3.61 MB | ~415 MB | ~363 MB |
| mid | 1.57 MB | ~181 MB | ~129 MB |
| low | 0.89 MB | ~102 MB | ~56 MB |
| mid + low | 2.46 MB | ~283 MB | ~185 MB |

**Hosting:** GitHub release assets for the `.glb` files, not npm.

- Release assets take up to 2 GB per file with no total cap, keep the
  binaries out of git history (as the README promises) and can be versioned
  per release (one archive per level, plus the single files).
- npm suits the small loader in `src/`, not 280 MB of assets: every install
  would pull every avatar, and the npm CDNs (jsDelivr, unpkg) are not made
  for packages this large. Even one package per level would be over 100 MB.
- Release download URLs redirect and are not meant for hot-linking from
  pages, so a browser app should copy the files it needs to its own host,
  or use a GitHub Pages copy of the `mid` and `low` sets (under the 1 GB
  Pages limit) for the demo. Serve `.glb` with gzip or brotli where possible:
  meshopt data is built to be compressed again, and the files shrink by
  another 28% (`mid`) to 45% (`low`).

## Update: face-shape sets

The default files now keep only the ARKit shapes (52) and the visemes (15);
a fourth file per avatar, `full`, keeps all 175 at `mid` texture size. Measured
on the three trial avatars:

| Avatar | mid (67 shapes) | low (67) | full (175) | mid before |
|---|--:|--:|--:|--:|
| Female_Adult_01 | 1.19 MB | 0.54 MB | 1.64 MB | 1.64 MB |
| Male_Adult_01 | 1.08 MB | 0.52 MB | 1.50 MB | 1.50 MB |
| Business_Female_01 | 1.12 MB | 0.51 MB | 1.57 MB | 1.57 MB |

Geometry drops from about 0.85 MB to 0.39 MB at `mid` and from 0.67 MB to
0.31 MB at `low`; the GPU morph data shrinks in the same ratio (67/175).
Estimated for all 115 avatars (measured in [phase2.md](phase2.md)): `mid` about 130 MB, `low` about 60 MB, `full`
about 180 MB. The demo's "Frown" slider (FACS `AU_04`) became the ARKit
"Brow down left" so it works on every file.
