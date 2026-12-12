# Levels of detail and file sizes

Each avatar is written as `<Name>.<level>.glb`, in four levels, and all four
are built for every avatar and released. All figures on this page were
measured on the 115 converted avatars and come from `out/report.json` and
`out/release/index.json`, written up in
[docs/phase2.md](https://github.com/ch-bas/rocketbox-threejs/blob/main/docs/phase2.md).
Sizes are in MB of 2^20 (1,048,576) bytes, as the pipeline prints them.

## The four levels

| Level  | Textures | Mesh | Face shapes | Per avatar | Average |
| ------ | -------- | ---- | ----------: | ---------: | ------: |
| `high` | 2048 px  | full, 4,344 to 15,517 triangles | 67 | 1.16 to 7.24 MB | 3.12 MB |
| `mid`  | 1024 px  | full, 4,344 to 15,517 triangles | 67 | 0.37 to 2.15 MB | 1.12 MB |
| `low`  | 512 px   | simplified, 2,172 to 10,891 triangles | 67 | 0.16 to 0.96 MB | 0.51 MB |
| `full` | 1024 px  | full, 4,344 to 15,517 triangles | 175 | 0.47 to 2.79 MB | 1.61 MB |

- **`mid`** is the default, and what `loadAvatar` loads when no level is given.
- **`low`** is for crowds and phones.
- **`high`** has 2048 px textures, for face close-ups on large screens.
- **`full`** is `mid` with all 175 upstream face shapes, for research and VR
  face trackers (see [Face shapes](Face-shapes)).

The loader's `AvatarRef` takes all four (`lod: 'high' | 'mid' | 'low' |
'full'`); `avatarLod` switches between the two copies you give it.

## The whole library

| Level | Avatars | Total | gzip | Textures | Geometry + JSON |
| --- | --: | --: | --: | --: | --: |
| `high` | 115 | 358.5 MB | 331.2 MB | 311.8 MB | 46.7 MB |
| `mid` | 115 | 129.1 MB | 102.4 MB | 82.4 MB | 46.7 MB |
| `low` | 115 | 59.0 MB | 37.9 MB | 23.2 MB | 35.8 MB |
| `full` | 115 | 185.3 MB | 117.6 MB | 82.4 MB | 102.9 MB |

The smallest avatar at every level is Female_Adult_16 (one material, three
maps, 4,344 triangles). The largest is Police_Female_01 at `high` and `mid`,
Fire_Female_01 at `low` and Military_Male_01 at `full`. The median at `mid` is
Construction_Male_06, 1.10 MB. Armed and equipped professions are the largest:
they carry up to 24 maps, against 7 for most adults.

The release zips hold the same files: `rocketbox-threejs-high.zip` 331.3 MB,
`rocketbox-threejs-mid.zip` 102.4 MB, `rocketbox-threejs-low.zip` 38.0 MB and
`rocketbox-threejs-full.zip` 117.6 MB (see [[Getting started]]).

## The trial avatars

The three avatars of phase 1, as built now:

| Avatar | high | mid | low | full |
| --- | --: | --: | --: | --: |
| Female_Adult_01 | 3.34 MB | 1.22 MB | 0.55 MB | 1.77 MB |
| Male_Adult_01 | 3.03 MB | 1.12 MB | 0.53 MB | 1.61 MB |
| Business_Female_01 | 3.24 MB | 1.16 MB | 0.53 MB | 1.72 MB |

Triangles and vertices (the face-shape selection does not change these):

| Avatar | mid triangles | mid vertices | low triangles | low vertices |
| --- | --: | --: | --: | --: |
| Female_Adult_01 | 8,732 | 5,563 | 5,160 | 3,520 |
| Male_Adult_01 | 7,440 | 4,803 | 4,481 | 3,162 |
| Business_Female_01 | 8,966 | 6,119 | 5,262 | 3,973 |

Each has 7 texture maps and 80 bones. Across the library, 112 avatars have 80
bones, Female_Adult_16 has 53, and Police_Female_01 and Police_Male_02 have 64
(see [[Rig and animation]]).

For scale, Blender's unoptimised export with 2048 px PNG textures is 15.84 to
81.93 MB per avatar.

## Where the bytes go

**Textures.** WebP maps: colour, normal and roughness per material, plus one
RGBA colour map for hair and eyelashes where the avatar has them. Every level
keeps all of an avatar's maps (3 to 24). At `mid` the textures are 82.4 of the
129.1 MB. The maps of `Female_Adult_01` at `mid`, measured in phase 1:

| Map | Size |
| --- | --: |
| opacity colour (hair, lashes; the alpha keeps it large) | 305 KB |
| body normal | 132 KB |
| head normal | 131 KB |
| body colour | 103 KB |
| head colour | 99 KB |
| body roughness | 14 KB |
| head roughness | 28 KB |

**Geometry.** Mostly morph targets: 46.7 MB for all 115 avatars at `mid` with
67 face shapes, 102.9 MB at `full` with 175. In phase 1, keeping 67 shapes
instead of 175 dropped a trial avatar's geometry at `mid` from about 0.85 MB
to 0.39 MB.

**Compression on the wire.** Over the whole library, a server that gzips
`.glb` files saves another 21% at `mid`, 36% at `low`, 37% at `full` and 8% at
`high`, whose bytes are mostly WebP and already compressed. meshopt data is
built to be compressed again, so serve `.glb` with gzip or brotli where you
can.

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
of 0.002. It stops at the error bound and at UV and material seams, so `low`
keeps 50 to 75% of the triangles, 62% over the whole library. Skin weights and
morph targets follow the simplified mesh. `low` keeps helmets, visors, glasses
and headwear intact in the screenshots; extreme face shapes on the simplified
mesh (jaw open with the tongue out, an eye closed) were checked on 8 avatars,
not on all of them.

Textures are resized and encoded as WebP, quality 85 for colour and roughness
and 90 for normal maps. See [[How the conversion works]] for the rest of the
steps.

## GPU memory

File size is not GPU memory. At `mid`, seven 1024 px maps take about 39 MB of
VRAM uncompressed (RGBA8 with mipmaps). With 175 face shapes, the morph
texture three.js builds for the head and hair was another ~15 MB per avatar;
the default files carry 67 of the 175 shapes, and the morph data shrinks in
the same ratio. Clones share both (see [[Materials and rendering tips]]).

## Choosing a level

- **One or a few avatars, normal viewing distance:** `mid`.
- **Crowds, phones, or avatars mostly seen from afar:** `low`, or `mid` and
  `low` together with `avatarLod` so close avatars get the better textures.
  Each copy is a separate download and a separate skeleton.
- **Face close-ups on large screens:** `high`.
- **FACS, SRanipal or the Headbox shapes** (research, VR face trackers):
  `full`, or a custom build with `--morphs` (see [Face shapes](Face-shapes)).
- **No face animation at all:** a build that keeps fewer shapes is smaller;
  `--morphs` takes a list of sets, at least one.
