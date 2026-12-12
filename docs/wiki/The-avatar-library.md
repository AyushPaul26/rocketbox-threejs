# The avatar library

What the upstream Microsoft Rocketbox repository holds at the commit this
project pins (`0943055d`, in `pipeline/upstream.json`). The numbers come from
`pipeline/avatars.json` and `pipeline/animations.json`, which
`pipeline/catalog.mjs` writes from the GitHub API without downloading any
asset, and from the phase 2 build of all 115 avatars. The full write-ups are
[docs/catalog.md](https://github.com/ch-bas/rocketbox-threejs/blob/main/docs/catalog.md)
and [docs/phase2.md](https://github.com/ch-bas/rocketbox-threejs/blob/main/docs/phase2.md).

All 115 avatars are converted, in four levels each (see
[[Levels of detail and file sizes]]).

![All 115 avatars at the mid level](https://raw.githubusercontent.com/ch-bas/rocketbox-threejs/main/docs/phase2/contact-sheet.jpg)

## Counts

115 avatars, each with a body FBX, a facial FBX (body plus facial
blendshapes), a PNG preview and its TGA textures.

| Category    | Female |   Male |   Total |
| ----------- | -----: | -----: | ------: |
| Adults      |     19 |     21 |      40 |
| Children    |      2 |      2 |       4 |
| Professions |     20 |     51 |      71 |
| **All**     | **41** | **74** | **115** |

Age groups: 111 adults and 4 children (only the `Children` folder).

Professions, from the name prefix: Business 11, Fire 10, Construction 9,
Medical 8, Military 8, Police 8, Sports 6, Pilot 5, Security 2, and one each
of Chef, Delivery, Gardener and Wood.

## Naming

Avatar ids are the upstream folder names, and the converted files keep them:

| Category | Pattern | Examples |
| --- | --- | --- |
| Adults | `Female_Adult_NN`, `Male_Adult_NN` | `Female_Adult_01` to `_17`, `Male_Adult_01` to `_21` |
| Adults (exception) | `Female_Party_NN` | `Female_Party_01`, `Female_Party_02` |
| Children | `<Gender>_Child_NN` | `Female_Child_01`, `Male_Child_02` |
| Professions | `<Profession>_<Gender>_NN` | `Business_Female_01`, `Fire_Male_07`, `Wood_Male_01` |

Inside a file, meshes and materials use a short upstream code instead of the
id: `f001` for `Female_Adult_01`, `m002` for `Male_Adult_01`, `f014` for
`Business_Female_01`. On most adults the mesh is called
`<code>_hipoly_81_bones_opacity` and the materials `<code>_body`,
`<code>_head` and `<code>_opacity`; profession avatars add materials such as
`<code>_equipment` or `<code>_pistol`, and some have no `_opacity` material.
The names are upstream's, typos included (Police_Male_03's `m172_equpiment`).

## Metadata

`pipeline/avatars.json` has one record per avatar. The fields that describe
the person:

| Field | Values | Where it comes from |
| --- | --- | --- |
| `id` | `Female_Adult_01`, … | the folder name |
| `category` | `adults`, `children`, `professions` | the parent folder |
| `gender` | `female`, `male` | `Female` or `Male` in the name |
| `age` | `adult`, `child` | `child` only for the `Children` folder |
| `profession` | `Business`, `Fire`, …, or `null` | the name prefix, in `Professions` only |

Each record also lists the source files with their sizes and content hashes
(`sha`, the git blob sha1; `lfsOid` for a file in Git LFS, of which there are
none at this commit): `body`, `facial`, `thumbnail`, every texture with its
map type (`color`, `normal`, `specular`, `opacity`, `wrinkle-normal`), the
body part it belongs to and its inferred pixel size, and `totals`. The
downloader checks each file against them.

The release manifest, `index.json` (see [[Building from source]]), carries
the same id, category, gender, age and profession, plus the bone count and
each level's file, size and sha256. The metadata is guessed from names and folders; it
says nothing about ethnicity, body type or clothing.

## Textures per avatar

All maps are TGA, most of them 2048×2048. Per avatar there are 3 to 24 maps
(median 7). Ordinary avatars have body, head and opacity (hair and lashes)
materials, each with colour, normal and specular maps. Professions add
helmets, equipment, tools, weapons and masks, with their own maps.

| Dimensions | Count |
| ---------- | ----: |
| 2048×2048  |   774 |
| 2048×1024  |    71 |
| 1024×1024  |    82 |
| 1024×512   |     8 |
| 512×512    |    41 |
| 512×256    |    10 |

## Source sizes

MB and GB here are 2^20 and 2^30 bytes.

| What | Files | Size |
| --- | ---: | ---: |
| Body FBX | 115 | 64.7 MB |
| Facial FBX | 115 | 225.5 MB |
| TGA textures | 986 | 9.91 GB |
| PNG previews | 115 | 50.0 MB |
| **Downloaded** (the above) | **1,331** | **10.24 GB** |
| Animations (all variants, not downloaded) | 471 | 1,395 MB |

Converted, the whole library is 129.1 MB at `mid` and 59.0 MB at `low`.

## Known upstream oddities

Only the first item is in the `anomalies` list of `avatars.json`; the others
are documented here and in
[docs/phase2.md](https://github.com/ch-bas/rocketbox-threejs/blob/main/docs/phase2.md#upstream-problems-found).

- `Professions/Female_Party_01` and `Professions/Female_Party_02` hold only a
  stray `<Name>_facial.fbx`, with no body FBX and no textures. The complete
  avatars are under `Adults/`; the catalogue lists them once, there. Not
  downloaded or converted.
- `Adults/Female_Adult_16` (a burqa) is a simpler model: a single material
  (`f204_color`, `_normal`, `_specular`) instead of the usual body, head and
  opacity split, 4,344 triangles, and a 53-bone rig without face bones, but
  the usual 175 face shapes.
- `Police_Female_01` and `Police_Male_02` have a 64-bone rig: 16 mouth and
  cheek bones are missing, `Bip01 MNose` among them (see [[Rig and animation]]).
- `Adults/Female_Adult_01` has an extra `f001_head_normal_wrinkle.tga` with a
  Unity `WrinklesNormal.shader` and `head.mat` (a wrinkle-map blend);
  `Male_Adult_02` has a similar `m003_head_normal - wr.tga`. The pipeline does
  not use wrinkle maps.
- The FBX files point their textures at
  `D:/temp/Humans/with_opacity_version/<code>/textures/…`, so an FBX importer
  finds none of them. The pipeline loads the maps from `Textures/` by name.
- The mesh name says `hipoly`, but there are no `midpoly` or `lowpoly` meshes
  in these folders. The `low` level is simplified by meshoptimizer instead
  (see [[Levels of detail and file sizes]]).
- The FBX files carry a one-frame "Take 001" that equals the bind pose, so it
  holds no animation.
- Texture names that differ from the material name on 11 avatars (Military
  `*_color_acu`, Medical `*_body_color_blue`, Chef `f110_head_*_a`), and
  Police_Male_03's material `m172_equpiment`, whose maps are spelt
  `m172_equipment_*`. The pipeline follows the names the FBX references.
- Medical_Male_03's FBX references `m153_stetoskop_specular.tga`, which is not
  in the repository; the stethoscope gets a flat roughness.
- Police_Male_03 ships a second, unused texture set (12 `m156_*` maps).
- Five meshes hold 2 to 5 loose vertices (deleted by the pipeline).
- Sports_Male_02 and Sports_Male_03 stand 16 mm into the ground.
- 62 avatars have no separate hair material: short hair is painted on the
  head, or a helmet or cap covers it.

## Rigs

All avatars use a 3ds Max Biped with the same bone names. 112 have 80 bones;
Female_Adult_16 has 53 and Police_Female_01 and Police_Male_02 have 64, with
face bones missing. Bone lengths and the A-pose arm angle differ per body.
See [[Rig and animation]].

## Animations

The upstream repository also has 471 FBX clips in three variants (`static`,
`xy`, `xyz`), authored per rig (`f_` for the female skeleton, `m_` for the
male one). They are not converted yet; see [[Rig and animation]] and
[[Roadmap]].
