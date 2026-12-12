// MediaPipe Face Landmarker blendshape names -> the avatar's face shapes.
//
// MediaPipe reports the ARKit blendshape names (plus "_neutral"); the avatars
// carry the same 52 shapes with a number and a capital first letter. The
// table is written out in full so it can be read, copied and edited (to
// exaggerate a shape, say, or to drive a different rig).

/** @type {Readonly<Record<string, string>>} */
export const MEDIAPIPE_TO_AVATAR = Object.freeze({
  browDownLeft: 'AK_01_BrowDownLeft',
  browDownRight: 'AK_02_BrowDownRight',
  browInnerUp: 'AK_03_BrowInnerUp',
  browOuterUpLeft: 'AK_04_BrowOuterUpLeft',
  browOuterUpRight: 'AK_05_BrowOuterUpRight',
  cheekPuff: 'AK_06_CheekPuff',
  cheekSquintLeft: 'AK_07_CheekSquintLeft',
  cheekSquintRight: 'AK_08_CheekSquintRight',
  eyeBlinkLeft: 'AK_09_EyeBlinkLeft',
  eyeBlinkRight: 'AK_10_EyeBlinkRight',
  eyeLookDownLeft: 'AK_11_EyeLookDownLeft',
  eyeLookDownRight: 'AK_12_EyeLookDownRight',
  eyeLookInLeft: 'AK_13_EyeLookInLeft',
  eyeLookInRight: 'AK_14_EyeLookInRight',
  eyeLookOutLeft: 'AK_15_EyeLookOutLeft',
  eyeLookOutRight: 'AK_16_EyeLookOutRight',
  eyeLookUpLeft: 'AK_17_EyeLookUpLeft',
  eyeLookUpRight: 'AK_18_EyeLookUpRight',
  eyeSquintLeft: 'AK_19_EyeSquintLeft',
  eyeSquintRight: 'AK_20_EyeSquintRight',
  eyeWideLeft: 'AK_21_EyeWideLeft',
  eyeWideRight: 'AK_22_EyeWideRight',
  jawForward: 'AK_23_JawForward',
  jawLeft: 'AK_24_JawLeft',
  jawOpen: 'AK_25_JawOpen',
  jawRight: 'AK_26_JawRight',
  mouthClose: 'AK_27_MouthClose',
  mouthDimpleLeft: 'AK_28_MouthDimpleLeft',
  mouthDimpleRight: 'AK_29_MouthDimpleRight',
  mouthFrownLeft: 'AK_30_MouthFrownLeft',
  mouthFrownRight: 'AK_31_MouthFrownRight',
  mouthFunnel: 'AK_32_MouthFunnel',
  mouthLeft: 'AK_33_MouthLeft',
  mouthLowerDownLeft: 'AK_34_MouthLowerDownLeft',
  mouthLowerDownRight: 'AK_35_MouthLowerDownRight',
  mouthPressLeft: 'AK_36_MouthPressLeft',
  mouthPressRight: 'AK_37_MouthPressRight',
  mouthPucker: 'AK_38_MouthPucker',
  mouthRight: 'AK_39_MouthRight',
  mouthRollLower: 'AK_40_MouthRollLower',
  mouthRollUpper: 'AK_41_MouthRollUpper',
  mouthShrugLower: 'AK_42_MouthShrugLower',
  mouthShrugUpper: 'AK_43_MouthShrugUpper',
  mouthSmileLeft: 'AK_44_MouthSmileLeft',
  mouthSmileRight: 'AK_45_MouthSmileRight',
  mouthStretchLeft: 'AK_46_MouthStretchLeft',
  mouthStretchRight: 'AK_47_MouthStretchRight',
  mouthUpperUpLeft: 'AK_48_MouthUpperUpLeft',
  mouthUpperUpRight: 'AK_49_MouthUpperUpRight',
  noseSneerLeft: 'AK_50_NoseSneerLeft',
  noseSneerRight: 'AK_51_NoseSneerRight',
  // MediaPipe does not report tongueOut (ARKit does): AK_52 stays at 0 here.
  tongueOut: 'AK_52_TongueOut',
  // "_neutral" has no avatar shape and is skipped.
});

/**
 * The same shape for the other side of the face: eyeBlinkLeft <-> eyeBlinkRight,
 * mouthLeft <-> mouthRight. MediaPipe's Left and Right are the person's own,
 * like ARKit's; swap them when the avatar should move like a mirror image.
 */
export function otherSide(name) {
  if (name.endsWith('Left')) return `${name.slice(0, -4)}Right`;
  if (name.endsWith('Right')) return `${name.slice(0, -5)}Left`;
  return name;
}
