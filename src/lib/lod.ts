import { type Camera, type Object3D, Vector3 } from 'three';
import { Avatar } from './avatar.js';

export interface AvatarLodDistances {
  /** Beyond this distance (world units, metres for these avatars) the low level shows. */
  low: number;
  /**
   * A band around `low`, as a fraction of it, inside which the level does not
   * change, so an avatar at the threshold does not flicker. Default 0.1.
   */
  hysteresis?: number;
}

const cameraPosition = new Vector3();
const anchorPosition = new Vector3();

function objectOf(target: Avatar | Object3D): Object3D {
  return target instanceof Avatar ? target.scene : target;
}

/**
 * Shows the `mid` or `low` copy of an avatar by its distance to the camera,
 * and hides the other. Call it each frame (or less often); it returns the
 * level showing. The near copy may be any level (`high`, `full`) loaded into
 * the `mid` slot; the function only switches between the two it is given. `avatar` is what the distance is measured to: usually the
 * group both copies sit in, or the mid copy itself.
 *
 * Both copies keep their own skeleton: animate both, or the shown one.
 */
export function avatarLod(
  camera: Camera,
  avatar: Avatar | Object3D,
  levels: { mid: Avatar | Object3D; low: Avatar | Object3D },
  distances: AvatarLodDistances | number,
): 'mid' | 'low' {
  const { low: threshold, hysteresis = 0.1 } = typeof distances === 'number' ? { low: distances } : distances;
  const mid = objectOf(levels.mid);
  const low = objectOf(levels.low);

  camera.getWorldPosition(cameraPosition);
  objectOf(avatar).getWorldPosition(anchorPosition);
  const distance = cameraPosition.distanceTo(anchorPosition);

  const showingLow = low.visible && !mid.visible;
  const band = Math.max(0, hysteresis) * threshold;
  const useLow = showingLow ? distance > threshold - band : distance > threshold + band;

  mid.visible = !useLow;
  low.visible = useLow;
  return useLow ? 'low' : 'mid';
}
