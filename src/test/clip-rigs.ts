/**
 * The reference rigs as the animation build measured them: a copy of the
 * `skeletons` part of `out/animations/index.json` (pipeline/build-anims.mjs).
 * clips.test.ts checks the library's constants against it, and this copy
 * against the built file when out/ is there. Update it with a rebuild that
 * changes the rigs.
 */
export const CLIP_RIGS = {
  female: { rig: 'Female_Adult_01', restPelvisHeight: 0.9233, legLength: 0.8344 },
  male: { rig: 'Male_Adult_01', restPelvisHeight: 0.8952, legLength: 0.8023 },
} as const;
