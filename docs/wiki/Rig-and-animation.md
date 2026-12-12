# Rig and animation

## The Biped skeleton

Every Rocketbox avatar is rigged with a 3ds Max Biped, with the same bone
names on every avatar. 112 of the 115 have the full rig of 80 bones:

| Part | Bones |
| --- | --: |
| Spine and head: `Bip01 Pelvis`, `Bip01 Spine`, `Spine1`, `Spine2`, `Neck`, `Head` | 6 |
| Face: `Bip01 REye`, `LEye`, `MJaw`, `MTongue`, `MUpperLip`, `RMouthCorner`, `REyeBlinkTop`, `RInnerEyebrow`, `MNose`, … | 28 |
| Each arm: `Clavicle`, `UpperArm`, `Forearm`, `Hand`, and 15 finger bones (`Bip01 L Finger0` to `Finger42`) | 2 × 19 |
| Each leg: `Thigh`, `Calf`, `Foot`, `Toe0` | 2 × 4 |
| **Total** | **80** |

Side bones are named `Bip01 L …` and `Bip01 R …`; the face bones use `L`, `R`
and `M` (middle) run into the name (`Bip01 LEye`, `Bip01 MJaw`). Each vertex
has at most 4 bone weights.

### Rigs without face bones

Three avatars have fewer bones:

| Avatar | Bones | Missing |
| --- | --: | --- |
| Female_Adult_16 | 53 | the face bones (no eye, jaw or nose bones) |
| Police_Female_01 | 64 | 16 mouth and cheek bones, `Bip01 MNose` among them; `Bip01 MJaw` and the eye and brow bones are there |
| Police_Male_02 | 64 | as Police_Female_01 |

All three still carry the usual face shapes, so `setMorph` works on them. Code
that looks up face bones must allow for their absence: `avatar.getBone(name)`
returns `undefined` for a bone the rig lacks, and `AvatarAnimator` drops the
tracks of a clip that animate missing bones and plays the rest (the loader's
tests cover this).

```ts
const jaw = avatar.getBone('Bip01 MJaw');
if (jaw) jaw.rotation.z += 0.1; // undefined on Female_Adult_16
```

### `Bip01` is a node, not a bone

The mesh name says 81 bones. The 81st, `Bip01` itself, became the armature
object in Blender and is the root node of the converted file: a plain
`Object3D` with an identity transform. The bones start at `Bip01 Pelvis`. As usual for a Biped, the thighs hang
from `Bip01 Spine`, not from the pelvis.

```
Bip01                         (root node, identity)
├── Bip01 Pelvis              (first bone)
│   └── Bip01 Spine
│       ├── Bip01 Spine1 → Bip01 Spine2 → Bip01 Neck
│       │       ├── Bip01 Head → face bones
│       │       ├── Bip01 L Clavicle → arm → hand → fingers
│       │       └── Bip01 R Clavicle → …
│       ├── Bip01 L Thigh → Calf → Foot → Toe0
│       └── Bip01 R Thigh → …
├── <code>_hipoly_81_bones_opacity          (head + hair/lashes, with face shapes)
└── <code>_hipoly_81_bones_opacity_static   (body, no face shapes)
```

Because of this, `avatar.getBone('Bip01')` returns `undefined`; use
`avatar.scene.getObjectByName('Bip01')` for the root node.
`AvatarAnimator` handles both layouts on its own.

### Spaces become underscores

GLTFLoader sanitises node names: `Bip01 L Thigh` becomes `Bip01_L_Thigh`, and
the original is kept in `userData.name`. FBXLoader and other tools may keep
the space or add a prefix (`Armature|Bip01 Pelvis`, `mixamorig:Hips`).

The loader matches names through `boneKey`, which drops a prefix up to the
last `|` or `:`, lowercases, and treats runs of spaces, underscores and dashes
alike:

```ts
import { boneKey } from 'rocketbox-threejs';

boneKey('Bip01_L_Thigh'); // 'bip01 l thigh'
boneKey('Armature|Bip01 L Thigh'); // 'bip01 l thigh'

avatar.getBone('Bip01 Head'); // finds the node GLTFLoader named Bip01_Head
```

If you write animation tracks or look bones up by hand with
`getObjectByName`, use the underscore names.

### Axes and units

The bones keep the Biped's own axes: the conversion does not reorient them.
That is deliberate, so the skeleton matches the Rocketbox animation FBX files
bone for bone. The model as a whole is in metres, with the feet on y = 0, the
avatar facing +Z, and an identity root.

## The rest pose

The rest (bind) pose is the Biped A-pose. The upper arms hang 40.9 to 43.9
degrees below horizontal across the 115 avatars (`upperArmBelowHorizontalDeg`
in `out/raw/<Name>.json`). Bone lengths also differ from body to body.

So clips should be applied as local bone rotations, as the Rocketbox clips
are, and not by forcing every avatar into one common rest pose. That is what
`AvatarAnimator` does by default (see `rootPositionOnly` below).

## AvatarAnimator

`AvatarAnimator` wraps an `AnimationMixer` for one avatar and plays clips with
crossfades.

```ts
import { AvatarAnimator } from 'rocketbox-threejs';

const animator = new AvatarAnimator(avatar, {
  fade: 0.3, // default crossfade, seconds
  inPlace: false, // default for play()
  rootPositionOnly: true, // position tracks only on the root nodes
  rootBone: 'Bip01', // the node that carries the walk
});

animator.play(clip, { fade: 0.5, loop: true, inPlace: true, timeScale: 1, restart: false });
// each frame:
animator.update(delta);
```

What it does to a clip (`animator.bind(clip)`, cached per clip and per
`inPlace` value; the source clip is not changed):

1. **Retargets by name.** Each track's node name is matched to the avatar's
   bones with `boneKey`, so `Bip01 L Thigh.quaternion` (3ds Max, FBXLoader)
   plays on the `Bip01_L_Thigh` node. Tracks for bones the avatar lacks are
   dropped, so one clip plays on the 80-bone rig and on the 53- and 64-bone
   ones. A track for a non-bone node is kept when a node of that name
   exists (a face-shape track on a mesh, for example).
2. **Keeps this avatar's proportions.** With `rootPositionOnly` (the default),
   position tracks stay only on the root nodes: the `rootBone` node (`Bip01`)
   and the skeleton's top bone (`Bip01 Pelvis` in the converted files). Every
   other bone keeps its own length. Set it to `false` to apply every position
   track.
3. **Holds the walk in place** with `inPlace`: the root's horizontal travel is
   held at the first frame while its vertical bob is kept. "Up" is worked out
   in the root's parent space, so a rig that is Z-up inside (as in 3ds Max)
   still works.

Playing the clip that is already playing does nothing unless you pass
`restart: true`. `loop: false` plays once and holds the last frame.
`stop(fade?)` fades out; `dispose()` stops everything and uncaches the
mixer's bindings.

What retargeting by name does **not** do: it does not convert between
different skeletons (a Mixamo clip has other bones and other rest axes), and
it does not convert units. It is meant for clips made on the Rocketbox Biped.

## In-place locomotion

For walking around a scene you usually want the clip to animate the legs
while your code moves the avatar:

```ts
animator.play(walkClip, { inPlace: true });

const timer = new Timer(); // from 'three'; Clock is deprecated since r187
renderer.setAnimationLoop((time) => {
  timer.update(time);
  const delta = timer.getDelta();
  avatar.scene.position.addScaledVector(direction, speed * delta); // your path
  animator.update(delta);
  renderer.render(scene, camera);
});
```

To stop the feet sliding, move the avatar at the speed the clip was made for:
measure the root's travel between the first and last keyframe of the original
clip, divided by its duration.

## The upstream animations

The Rocketbox repository has 471 FBX clips, authored per rig (`f_` for the
female skeleton, `m_` for the male one), in three variants. Each clip exists in
exactly one variant:

| Variant | Clips | Root motion | Main contents |
| --- | --: | --- | --- |
| `static` | 326 | extracted on all axes: the clip plays in place | idle 74, sit 70, interaction 58, listen 42, talk 36, gesture 31, dance 9, crouch 6 |
| `xy` | 71 | horizontal motion kept, vertical extracted | locomotion 68, crouch 2, gesture 1 |
| `xyz` | 74 | full motion kept, height too | locomotion 30, sit 24, talk 14, interaction 3, idle 2, dance 1 |

The categories are guessed from file names. Walking and running exist only in
`xy`; sitting down, standing up and turns only in `xyz`. There is no
lying-down or sleeping clip.

How the variants fit three.js:

- **`static`** for idles, gestures, conversations, props and sitting loops:
  they loop without drifting, and your code places the avatar.
- **`xy`** for walks and runs: play with `inPlace: true`, move the avatar in
  code at the clip's own speed.
- **`xyz`** for sit-down, stand-up and turns: either let the root move and
  commit its final offset to the object when the clip ends (then switch to the
  matching `static` loop), or hold only the horizontal part so the hips lower
  onto the seat.

[docs/catalog.md](https://github.com/ch-bas/rocketbox-threejs/blob/main/docs/catalog.md#shortlist-for-a-house-or-walkthrough-app)
has a shortlist of 25 clips for a house or walkthrough app.

## What is planned

None of the upstream clips are converted yet, and the converted avatar files
carry no animation (`avatar.animations` is empty). Phase 3 is planned to
convert a set of shared clips for both rigs from the Rocketbox animation
files. Until then:

- the loader can play any `AnimationClip` with Biped bone names;
- loading the upstream animation FBX files directly (with `FBXLoader`) has not
  been tested with the converted avatars. Their sources are in centimetres
  under a scaled and turned armature, while the converted avatars are in
  metres with an identity root, so at least the root position tracks would
  need rescaling. Converting the clips is the job of phase 3.

See [[Roadmap]].
