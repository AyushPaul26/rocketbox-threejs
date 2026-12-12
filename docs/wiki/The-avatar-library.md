# The avatar library

What the upstream Microsoft Rocketbox repository holds at the commit this
project pins (`0943055d`, in `pipeline/upstream.json`). The numbers come from
`pipeline/avatars.json` and `pipeline/animations.json`, which
`pipeline/catalog.mjs` writes from the GitHub API without downloading any
asset. The full write-up is
[docs/catalog.md](https://github.com/ch-bas/rocketbox-threejs/blob/main/docs/catalog.md).

> Today only the three trial avatars are converted. Converting all 115 is
> coming in phase 2.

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
`Business_Female_01`. The mesh is called `<code>_hipoly_81_bones_opacity` and
the materials `<code>_body`, `<code>_head` and `<code>_opacity`.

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

Each record also lists the source files and their sizes: `body`, `facial`,
`thumbnail`, every texture with its map type (`color`, `normal`, `specular`,
`opacity`, `wrinkle-normal`), the body part it belongs to and its inferred
pixel size, and `totals`. The metadata is guessed from names and folders; it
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

| What | Files | Size |
| --- | ---: | ---: |
| Body FBX | 115 | 64.7 MB |
| Facial FBX | 115 | 225.5 MB |
| TGA textures | 986 | 9.91 GB |
| PNG previews | 115 | 50.0 MB |
| Animations (all variants) | 471 | 1,395 MB |

## Known upstream oddities

- `Professions/Female_Party_01` and `Professions/Female_Party_02` hold only a
  stray `<Name>_facial.fbx`, with no body FBX and no textures. The complete
  avatars are under `Adults/`; the catalogue lists them once, there. These two
  are the only entries in the `anomalies` list of `avatars.json`.
- `Adults/Female_Adult_16` has a single material (`f204_color`, `_normal`,
  `_specular`) instead of the usual body, head and opacity split.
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

## Rigs

All avatars use a 3ds Max Biped with the same 80 bone names. Bone lengths and
the A-pose arm angle differ per body. See [[Rig and animation]].

## Animations

The upstream repository also has 471 FBX clips in three variants (`static`,
`xy`, `xyz`), authored per rig (`f_` for the female skeleton, `m_` for the
male one). They are not converted yet; see [[Rig and animation]] and
[[Roadmap]].
