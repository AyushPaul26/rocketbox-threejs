# Levels of detail and file sizes

Each avatar is written as `<Name>.<level>.glb`, in four levels. All figures
on this page were measured on the three trial avatars (`Female_Adult_01`,
`Male_Adult_01`, `Business_Female_01`) and come from
[docs/phase1.md](https://github.com/ch-bas/rocketbox-threejs/blob/main/docs/phase1.md)
and `out/report.json`. Sizes are in MB of 1,048,576 bytes, as the pipeline
prints them.

## The four levels

| Level  | Textures | Mesh | Face shapes | Size (trial avatars) |
| ------ | -------- | ---- | ----------: | -------------------: |
| `mid`  | 1024 px  | full, 7,440 to 8,966 triangles | 67 | 1.08 to 1.19 MB |
| `low`  | 512 px   | simplified, 4,481 to 5,262 triangles | 67 | 0.51 to 0.54 MB |
| `full` | 1024 px  | full | 175 | 1.50 to 1.64 MB |
| `high` | 2048 px  | full | 67 | see below |

- **`mid`** is the default, and what `loadAvatar` loads when no level is given.
- **`low`** is for crowds and phones.
- **`full`** is `mid` with all 175 upstream face shapes, for research and VR
  face trackers (see [Face shapes](Face-shapes)).
- **`high`** has 2048 px textures. The pipeline on `main` writes it on every
  run, but it is not meant to be part of the default download set. It was
  measured at 3.42 to 3.76 MB with all 175 face shapes, before the default
  files dropped to 67; a 67-shape `high` has not been measured in the docs
  yet.

The loader's `AvatarRef` and `avatarLod` know `mid` and `low`; load `high` and
`full` by URL.

## Per avatar

The current files (ARKit and viseme shapes in `mid` and `low`):

| Avatar | mid (67 shapes) | low (67) | full (175) |
| --- | --: | --: | --: |
| Female_Adult_01 | 1.19 MB | 0.54 MB | 1.64 MB |
| Male_Adult_01 | 1.08 MB | 0.52 MB | 1.50 MB |
| Business_Female_01 | 1.12 MB | 0.51 MB | 1.57 MB |

Triangles and vertices (the face-shape selection does not change these):

| Avatar | mid triangles | mid vertices | low triangles | low vertices |
| --- | --: | --: | --: | --: |
| Female_Adult_01 | 8,732 | 5,563 | 5,160 | 3,520 |
| Male_Adult_01 | 7,440 | 4,803 | 4,481 | 3,162 |
| Business_Female_01 | 8,966 | 6,119 | 5,262 | 3,973 |

Every level has 80 bones and 7 texture maps (for these avatars).

For scale, Blender's unoptimised export with 2048 px PNG textures is 35.85 to
40.69 MB per avatar.

## Where the bytes go

**Textures.** Seven WebP maps per avatar: colour, normal and roughness for the
body and the head, plus one RGBA colour map for hair and eyelashes. At `mid`
they come to 0.72 to 0.79 MB, at `low` 0.19 to 0.23 MB. The maps of
`Female_Adult_01` at `mid`:

| Map | Size |
| --- | --: |
| opacity colour (hair, lashes; the alpha keeps it large) | 305 KB |
| body normal | 132 KB |
| head normal | 131 KB |
| body colour | 103 KB |
| head colour | 99 KB |
| body roughness | 14 KB |
| head roughness | 28 KB |

Profession avatars have more maps upstream (helmets, equipment and so on: up to
24 per avatar), so their files will be larger. That will be measured in
phase 2.

**Geometry.** Mostly morph targets. Keeping 67 face shapes instead of 175
dropped the geometry from about 0.85 MB to 0.39 MB at `mid` and from 0.67 MB
to 0.31 MB at `low`. With all 175 shapes, the morph targets were about half of
a `mid` file and three quarters of a `low` one.

**Compression on the wire.** A server that gzips `.glb` files saves roughly
another 28% at `mid` and 45% at `low` (measured on the 175-shape files, before
the face-shape change). meshopt data is built to be compressed again, so
serve `.glb` with gzip or brotli where you can.

## How the levels are made

Upstream ships one mesh level (`hipoly`), so the levels differ mainly by
texture size, and `low` also simplifies the mesh:

| Level | Texture size | Simplify | Face shapes |
| --- | --- | --- | --- |
| `high` | 2048 | no | the build's selection (ARKit + visemes by default) |
| `mid` | 1024 | no | the build's selection |
| `low` | 512 | `weld`, then `simplify` (meshoptimizer, ratio 0.5, error 0.002) | the build's selection |
| `full` | 1024 | no | all |

The simplify step asks meshoptimizer for half the triangles within an error
of 0.002; it removed 41% of the triangles on the trial avatars. Skin weights
and morph targets follow the simplified mesh. `low` holds up at face distance
in the screenshots, but extreme face shapes on the simplified mesh (jaw open
with the tongue out, an eye closed) have only been spot-checked.

Textures are resized and encoded as WebP, quality 85 for colour and roughness
and 90 for normal maps. See [[How the conversion works]] for the rest of the
steps.

## GPU memory

File size is not GPU memory. At `mid`, the seven 1024 px maps take about
39 MB of VRAM uncompressed (RGBA8 with mipmaps). With 175 face shapes, the
morph texture three.js builds for the head and hair was another ~15 MB per
avatar; the default files carry 67 of the 175 shapes, and the morph data
shrinks in the same ratio. Clones share both (see
[[Materials and rendering tips]]).

## Estimates for all 115 avatars

Coming in phase 2. The estimate from the trial avatars (average times 115;
children may be a little smaller, professions with extra maps larger):

| Level | 115 avatars |
| --- | --: |
| `mid` | about 130 MB |
| `low` | about 60 MB |
| `full` | about 180 MB |

## Choosing a level

- **One or a few avatars, normal viewing distance:** `mid`.
- **Crowds, phones, or avatars mostly seen from afar:** `low`, or `mid` and
  `low` together with `avatarLod` so close avatars get the better textures.
  Each copy is a separate download and a separate skeleton.
- **Face close-ups on large screens:** `high`, if you build it.
- **FACS, SRanipal or the Headbox shapes** (research, VR face trackers):
  `full`, or a custom build with `--morphs` (see [Face shapes](Face-shapes)).
- **No face animation at all:** a build that keeps fewer shapes is smaller;
  `--morphs` takes a list of sets, at least one.
