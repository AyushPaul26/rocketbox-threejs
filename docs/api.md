# API reference

The `rocketbox-threejs` package (source in `src/lib/`) loads the converted Rocketbox avatars into three.js, drives their face shapes, plays clips on their Biped skeleton and switches between detail levels.

```ts
import {
  Avatar,
  AvatarAnimator,
  avatarFromGltf,
  avatarLod,
  avatarUrl,
  boneKey,
  defaultAvatarLoader,
  loadAvatar,
} from 'rocketbox-threejs';
```

`three` (r160 or later) is a peer dependency. The package is ES modules only and has no side effects on import.

- [Loading](#loading): `loadAvatar`, `avatarFromGltf`, `avatarUrl`, `defaultAvatarLoader`
- [`Avatar`](#avatar)
- [`AvatarAnimator`](#avataranimator)
- [`avatarLod`](#avatarlod)
- [`boneKey`](#bonekey)
- [Types](#types)

## Loading

### `loadAvatar(source, options?)`

```ts
function loadAvatar(source: string | AvatarRef, options?: LoadAvatarOptions): Promise<Avatar>;
```

Loads an avatar file and wraps it in an [`Avatar`](#avatar).

- `source`: a URL, or an [`AvatarRef`](#avatarref) (`{ id, lod?, baseUrl? }`) that resolves through [`avatarUrl`](#avatarurlref).
- `options.loader`: a `GLTFLoader` of your own, for example one with a `LoadingManager`. It must have the meshopt decoder set (`loader.setMeshoptDecoder(MeshoptDecoder)`), because every converted file uses `EXT_meshopt_compression`. When left out, [`defaultAvatarLoader()`](#defaultavatarloader) is used.
- `options.onProgress`: passed to `GLTFLoader.loadAsync`.
- `options.castShadow`, `options.receiveShadow`, `options.hair`: see [`AvatarOptions`](#avataroptions).

If loading fails, the error names the URL and keeps the loader's error as `cause`. Check that your host serves a glTF file at that path. Some hosts serve their HTML page for missing files.

```ts
const avatar = await loadAvatar({ id: 'Female_Adult_01', lod: 'mid', baseUrl: '/avatars' });
scene.add(avatar.scene);

// The `full` level, with all 175 face shapes:
const full = await loadAvatar({ id: 'Female_Adult_01', lod: 'full', baseUrl: '/avatars' });

// Any file by URL:
const same = await loadAvatar('/avatars/Female_Adult_01.full.glb');
```

### `avatarFromGltf(gltf, options?)`

```ts
function avatarFromGltf(
  gltf: { scene: Object3D; animations?: readonly AnimationClip[] } | GLTF,
  options?: AvatarOptions,
): Avatar;
```

Wraps a glTF you loaded yourself (or anything with a `scene`). It takes ownership: from then on the returned `Avatar` owns the scene's geometries, materials and textures and frees them in `dispose()`. A second handle on the same scene shares them with the first: they are freed when the last handle or clone is disposed.

Wrap only a glTF that nothing else holds on to. A loader cache such as drei's `useGLTF` hands the same scene to every caller, and the avatar's `dispose()` would free textures and geometry that the cache, and everything else that took the scene from it, still use. Load with `loadAvatar` (or a `GLTFLoader` of your own) instead, and share copies with `clone()`.

### `avatarUrl(ref)`

```ts
function avatarUrl(ref: AvatarRef): string;
```

The file URL for an avatar: `<baseUrl>/<id>.<lod>.glb`. `lod` defaults to `mid`, and any other value than `high`, `mid`, `low` or `full` throws (so `loadAvatar` rejects before loading anything); the `id` must be nonempty and is URL-encoded. A missing or empty `baseUrl` gives a relative file name. The file name goes after the directory and before any query or fragment.

```ts
avatarUrl({ id: 'Male_Adult_01' }); // 'Male_Adult_01.mid.glb'
avatarUrl({ id: 'Male_Adult_01', lod: 'low', baseUrl: 'https://cdn.example.com/rb/' });
// 'https://cdn.example.com/rb/Male_Adult_01.low.glb'
```

### `defaultAvatarLoader()`

```ts
function defaultAvatarLoader(): GLTFLoader;
```

The loader `loadAvatar` uses when none is given: one shared `GLTFLoader` with three's `MeshoptDecoder` set. It is created on first use.

## `Avatar`

One avatar in the scene. Create it with `loadAvatar` or `avatarFromGltf`, or copy one with `clone()`; the constructor is protected and throws when called any other way.

| Property | Type | |
|---|---|---|
| `scene` | `Object3D` | The avatar's root object. Add it to your scene. |
| `skeleton` | `Skeleton \| null` | The first skinned mesh's skeleton; `null` when the file has no skin. |
| `skinnedMeshes` | `readonly SkinnedMesh[]` | Every skinned mesh, one per material, on one set of bones: usually the body (no face shapes), the head and the hair/eyelashes; profession avatars add their equipment. |
| `morphs` | `ReadonlyMap<string, readonly MorphBinding[]>` | Face shapes by name, each with every mesh and morph index that carries it. |
| `animations` | `readonly AnimationClip[]` | Clips stored in the file itself. The converted avatars have none. |
| `disposed` | `boolean` (getter) | `true` after `dispose()`. |

### `getBone(name)`

```ts
getBone(name: string): Bone | undefined;
```

The bone of that name, matched through [`boneKey`](#bonekey): spaces, underscores and dashes count alike, case is ignored, and a `prefix:` or `prefix|` is dropped. `avatar.getBone('Bip01 Head')` finds the node GLTFLoader names `Bip01_Head`.

It returns `undefined` when the rig has no such bone. Not every rig has the face bones: Female_Adult_16 has 53 bones and no face bones, Police_Female_01 and Police_Male_02 have 64 and no `Bip01 MNose`; the other 112 avatars have
80. Check the result before using it.

`getBone('Bip01')` returns `undefined` on every converted avatar: `Bip01` is the root node of the file, a plain `Object3D`, not a bone (the bones start at `Bip01 Pelvis`). Get the root with `avatar.scene.getObjectByName('Bip01')`.

### `setMorph(name, weight)`

```ts
setMorph(name: string, weight: number): boolean;
```

Sets a face shape on every mesh that has it (head, hair/eyelashes, …). Returns `false` when no mesh has a shape of that name, or the avatar is disposed. Names are the file's own, such as `AK_25_JawOpen` or `AA_VI_13_O`; the list is `[...avatar.morphs.keys()]`.

### `getMorph(name)`

```ts
getMorph(name: string): number | undefined;
```

A face shape's weight, read from the first mesh that has it, or `undefined` when there is no such shape.

### `resetMorphs()`

```ts
resetMorphs(): void;
```

Sets every face shape to 0.

### `clone()`

```ts
clone(): Avatar;
```

A second copy with its own bones and face weights (three's `SkeletonUtils.clone`). Geometries, materials and textures are shared and reference counted: they are freed when the last copy is disposed. Throws when the avatar is already disposed.

### `dispose()`

```ts
dispose(): void;
```

Removes `scene` from its parent and disposes the skeletons' bone textures. The geometries, materials and textures are disposed too, unless a clone still uses them. Calling it twice does nothing.

## `AvatarAnimator`

Plays clips on one avatar with crossfades. Tracks are matched to bones by [`boneKey`](#bonekey), so a clip whose tracks say `Bip01 L Thigh` (3ds Max, FBXLoader) plays on the `Bip01_L_Thigh` node GLTFLoader created.

```ts
new AvatarAnimator(target: Avatar | Object3D, options?: AvatarAnimatorOptions);
```

`target` is an `Avatar` or any object whose descendants are the bones.

Quaternion tracks set a bone's rotation outright; they are not added to the rest pose. A hand-made clip must therefore start from the bones' rest quaternions and turn them from there (for example `bone.quaternion.clone().multiply(turn)`, read before anything plays), or the bones snap to the identity rotation, which on a Biped rig twists the limbs. Clips converted from the Rocketbox animation files already hold full rotations. A rig that lacks some bones (the face bones on Female_Adult_16, Police_Female_01 and Police_Male_02) works too: tracks for the missing bones are dropped (see `bind`), and a `rootBone` the rig does not have is ignored.

[`AvatarAnimatorOptions`](#avataranimatoroptions):

| Option | Default | |
|---|---|---|
| `rootBone` | `'Bip01'` | The node that carries the walk (root motion). It may be a bone or a plain node. The skeleton's top bone counts as a root too. |
| `inPlace` | `false` | Default for `play`: hold the root's horizontal travel, keep its vertical bob. |
| `fade` | `0.3` | Default crossfade, in seconds. |
| `rootPositionOnly` | `true` | Keep position tracks only on the root nodes, so every bone keeps this avatar's own lengths. `false` applies every position track. |

| Property | Type | |
|---|---|---|
| `mixer` | `AnimationMixer` | The mixer, on `root`. |
| `root` | `Object3D` | `avatar.scene`, or the object given. |
| `current` | `AnimationAction \| null` (getter) | The action playing (or fading in) now. |

### `play(clip, options?)`

```ts
play(clip: AnimationClip, options?: PlayOptions): AnimationAction;
```

Binds the clip (see `bind`) and plays it, crossfading from what plays now. The animator runs the crossfades itself, in `update`: each action fades from the weight it has at that moment, so a crossfade that interrupts another does not snap, and a clip that is still fading out is taken back where it is, without starting over. Actions are stopped once they have faded out.

Starting a clip over crossfades as well: with `restart`, or when a play-once clip that has finished is played again, the pose on screen fades to the clip's first frame over `fade`, and the weights of the running actions keep adding up to 1. The mixer has one action per clip, and an action cannot fade into its own first frame, so the new run is a second action on a copy of the bound clip (same tracks, no keyframes copied; the copies are reused). The action `play` returns, and `current`, is therefore not always the one an earlier `play` of the same clip returned, and its `getClip()` may be a copy of what `bind` returns. With `fade: 0` a restart cuts, on the clip's own action. The mixer's `finished` and `loop` events come from the new run only: the old run is held where it is if it would reach its end or wrap while it fades out.

| [`PlayOptions`](#playoptions) | Default | |
|---|---|---|
| `fade` | the animator's `fade` | Crossfade time in seconds; `0` cuts. |
| `loop` | the clip's own `loop` (`true` when the clip carries none) | `false` plays once and holds the last frame. |
| `inPlace` | the animator's `inPlace` | Hold the root's horizontal travel. |
| `timeScale` | `1` | Playback speed. |
| `restart` | `false` | Start from the first frame when this clip is already playing, crossfading from the pose it is in; otherwise playing it again changes nothing, `loop` and `timeScale` included. |

### `bind(clip, inPlace?)`

```ts
bind(clip: AnimationClip, inPlace?: boolean): AnimationClip;
```

The clip rewritten for this avatar: track names point at its bones (by uuid when a bone's name holds a character track paths reserve, `[ ] . : /`), tracks for bones it lacks are dropped (a track for a non-bone node is kept when a node of that name exists, such as a face-shape track on a mesh), position tracks stay only on the root nodes unless `rootPositionOnly` is `false`, and with `inPlace` the root's horizontal travel is held at the first frame. Tracks without a node name (`.morphTargetInfluences[…]`) are kept as they are. The rewritten tracks share the source clip's keyframe arrays; only an in-place root position track gets values of its own. "Up" for `inPlace` is taken from the pose the avatar is in when the animator is made, its rest pose on a freshly loaded avatar. The result is cached per clip and per `inPlace` value; the source clip is not changed.

### `stop(fade?)`

```ts
stop(fade?: number): void;
```

Fades the current action out over `fade` seconds (the animator's `fade` when left out), or stops it at once with `0`.

### `update(delta)`

```ts
update(delta: number): void;
```

Runs the crossfades and advances the mixer. Call it once per frame with the seconds since the last. three's `Timer` measures them (`Clock` is deprecated since r187):

```ts
import { Timer } from 'three';

const timer = new Timer();
timer.connect(document); // no jump in time after the tab was hidden
renderer.setAnimationLoop((time) => {
  timer.update(time);
  animator.update(timer.getDelta());
  renderer.render(scene, camera);
});
```

### `dispose()`

```ts
dispose(): void;
```

Stops every action and uncaches the mixer's bindings. The avatar is not touched.

## `avatarLod`

```ts
type LodTarget = Object3D | { readonly scene: Object3D };

function avatarLod(
  camera: Camera,
  avatar: LodTarget,
  levels: { mid: LodTarget; low: LodTarget },
  distances: AvatarLodDistances | number,
): 'mid' | 'low';
```

Shows the `mid` or the `low` copy of an avatar by its distance to the camera and hides the other (it sets `visible`). Call it each frame, or less often. It returns the level that is showing. It always switches between the two copies it is given; the near copy may be any level (`high` or `full`, say) passed as `mid`.

- `avatar`: what the distance is measured to, usually the group both copies sit in, or the `mid` copy.
- `distances`: the distance beyond which `low` shows (world units; the avatars are in metres), or [`AvatarLodDistances`](#avatarloddistances) `{ low, hysteresis? }`. `hysteresis` (default `0.1`) is a band around `low`, as a fraction of it, inside which the level does not change, so an avatar at the threshold does not flicker.

Each copy keeps its own skeleton: animate both, or the one showing.

`avatarLod` sets `visible` on both copies on every call, so to hide the avatar, hide the group they sit in, not the copies. A negative or NaN distance throws a `RangeError` (`Infinity` keeps the `mid` copy), and `hysteresis` is clamped to 0 to 0.9.

## `boneKey`

```ts
function boneKey(name: string): string;
```

One key for a bone name, whatever wrote it. Drops a prefix up to the last `|` or `:` (`mixamorig:Hips`, `Armature|Bip01 Pelvis`), trims, lowercases, and turns runs of spaces, underscores and dashes into one space.

```ts
boneKey('Bip01_L_Thigh'); // 'bip01 l thigh'
boneKey('Armature|Bip01 L Thigh'); // 'bip01 l thigh'
```

## Types

### `AvatarLodLevel`

```ts
type AvatarLodLevel = 'high' | 'mid' | 'low' | 'full';
```

The levels the pipeline writes for every avatar, as `<id>.<lod>.glb`:

| Level | Textures | Mesh | Face shapes |
|---|---|---|--:|
| `high` | 2048 px | full | 67 |
| `mid` | 1024 px | full | 67 |
| `low` | 512 px | simplified (50 to 75% of the triangles) | 67 |
| `full` | 1024 px | full | 175 |

`AvatarRef.lod` takes any of them; `mid` is the default.

### `AvatarRef`

```ts
interface AvatarRef {
  id: string; // file name without the suffix, such as 'Business_Female_01'
  lod?: AvatarLodLevel; // 'high' | 'mid' | 'low' | 'full'; 'mid' when left out
  baseUrl?: string; // folder or URL the files are served from; the page's own folder when left out
}
```

### `AvatarOptions`

```ts
interface AvatarOptions {
  castShadow?: boolean; // set on every mesh; left as loaded when undefined
  receiveShadow?: boolean; // set on every mesh; left as loaded when undefined
  hair?: HairOptions | false; // see below; false leaves the materials as loaded
}

interface HairOptions {
  alphaTest?: number; // default 0.02
  renderOrder?: number; // default 1
}
```

`hair` sets up the alpha-blended materials (hair cards, eyelashes, glasses) when the avatar is wrapped: each gets `material.alphaTest` (the clear texels are cut, so they no longer hide what is behind), and each mesh that uses one gets `renderOrder` (drawn after the opaque body). It is on by default; pass `hair: false` to keep the files' own settings, or other values. Clones share the materials, so changing `alphaTest` on one copy later changes it on all.

### `LoadAvatarOptions`

```ts
interface LoadAvatarOptions extends AvatarOptions {
  loader?: GLTFLoader;
  onProgress?: (event: ProgressEvent) => void;
}
```

### `MorphBinding`

```ts
interface MorphBinding {
  readonly mesh: Mesh;
  readonly index: number; // index into mesh.morphTargetInfluences
}
```

### `AvatarAnimatorOptions`

```ts
interface AvatarAnimatorOptions {
  rootBone?: string;
  inPlace?: boolean;
  fade?: number;
  rootPositionOnly?: boolean;
}
```

### `PlayOptions`

```ts
interface PlayOptions {
  fade?: number;
  loop?: boolean;
  inPlace?: boolean;
  timeScale?: number;
  restart?: boolean;
}
```

### `AvatarLodDistances`

```ts
interface AvatarLodDistances {
  low: number;
  hysteresis?: number;
}
```

### `ClipSetSource`

What [`clipSetFromGltf`](#loadclipseturl-options) reads of a loaded glTF; the object GLTFLoader returns fits. On three before r180 the clips' info comes from `parser.json`, matched to each clip by name, so a filtered or reordered `animations` list is fine; without `parser` those clips have no info there.

```ts
interface ClipSetSource {
  scene: Object3D;
  animations: readonly AnimationClip[];
  parser?: { json?: { animations?: readonly { name?: string; extras?: unknown }[] } };
}
```

## Clip sets

The shared animation clips (phase 3, [phase3.md](phase3.md)) come as one GLB per skeleton: `rocketbox-anims-female.glb` and `rocketbox-anims-male.glb`.

```ts
import { AvatarAnimator, clipSetUrl, clipSkeletonFor, loadClipSet } from 'rocketbox-threejs';

// Children match neither skeleton: fall back to their gender. `record` is
// the avatar's entry in the release's index.json.
const isMale = record.gender === 'male';
const clips = await loadClipSet(clipSetUrl(clipSkeletonFor(avatar) ?? (isMale ? 'male' : 'female'), '/animations/'));
new AvatarAnimator(avatar).play(clips.clipFor('idle', avatar)!);
```

### `loadClipSet(url, options?)`

Loads a clip file and returns a `ClipSet`. `options.loader` is your own GLTFLoader (it needs the meshopt decoder); one with it is made when left out. `clipSetFromGltf(gltf)` does the same for a file you loaded yourself: pass the whole object GLTFLoader returns (on three before r180 the clips' info is read from its `parser.json`; see `clipInfo`).

### `clipSetUrl(skeleton, baseUrl?)`

`<baseUrl>rocketbox-anims-<skeleton>.glb`; `baseUrl` defaults to `./animations/`.

### `clipSkeletonFor(avatar)`

`'female'` or `'male'` when the avatar is built on that clip set's skeleton (leg length within 0.5 % of the reference rig's), else `null` (children: choose by gender). Four women use the male skeleton (`Police_Female_01`, `Fire_Female_01` to `03`).

### `ClipSet`

| Member | What |
| --- | --- |
| `names` | clip names in file order |
| `get(name)` | the clip as stored |
| `info(name)` | its `ClipInfo`, or null |
| `clipFor(name, avatar)` | the clip with its pelvis track scaled to the avatar (cached; the stored clip when no scaling is needed) |
| `scaleFor(avatar)` | that scale: the avatar's hip height over the rig's |
| `skeleton`, `restPelvisHeight`, `rest` | the rig the clips were made on |

### `clipInfo(clip)`

What the build stored on a clip (`clip.userData`): `category`, `loop`, `rootMotion` (`'none'`, `'xy'` or `'xyz'`), `speed` (m/s, `xy` clips) and `source`. Null for a clip from elsewhere.

The info is in the file as glTF extras. GLTFLoader copies them to `clip.userData` from three r180; on r160 to r179 `loadClipSet` and `clipSetFromGltf` copy them, so the result is the same on every supported three. A clip you take from a `GLTFLoader` result yourself on those versions has no info until it has been through `clipSetFromGltf`.

### `restMeasures(avatar)`

`{ legLength, hipHeight }` of the bind pose, in metres, read from the skin (unchanged while the avatar plays), or null without `Bip01 Pelvis`, `Bip01 L Foot` and `Bip01 L Toe0`.

### `scaleRootMotion(clip, scale)`

A copy of the clip with the `Bip01 Pelvis` translation (and `speed`) scaled. Only that track is new: the copy shares every other track, and the key times, with the source.
