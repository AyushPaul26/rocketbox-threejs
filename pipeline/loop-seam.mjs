// Closing the seam of a looping clip: the last key should be the first one
// again, so a loop wraps without a jump. Rocketbox's loops come close but not
// exactly (up to 1.4 degrees on a bone), so the build measures the seam and
// spreads the correction over the last few frames.
//
// Pure functions on flat key arrays (4 floats a key for quaternions, 3 for
// vectors), used by build-anims.mjs and tested in loop-seam.test.mjs.

/** Frames over which a loop's seam is spread. */
export const LOOP_BLEND_FRAMES = 4;

const dot4 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];

const normalize4 = (q) => {
  const n = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
};

const key4 = (values, i) => normalize4([values[4 * i], values[4 * i + 1], values[4 * i + 2], values[4 * i + 3]]);

/** Angle in degrees between two unit quaternions (as rotations: q and -q are the same). */
export function quatAngleDeg(a, b) {
  const s = dot4(a, b) < 0 ? -1 : 1;
  // 4·atan2(|a−b|, |a+b|) stays accurate near 0, where 2·acos(dot) does not.
  const diff = Math.hypot(a[0] - s * b[0], a[1] - s * b[1], a[2] - s * b[2], a[3] - s * b[3]);
  const sum = Math.hypot(a[0] + s * b[0], a[1] + s * b[1], a[2] + s * b[2], a[3] + s * b[3]);
  return (4 * Math.atan2(diff, sum) * 180) / Math.PI;
}

/** The seam of a quaternion track: degrees between its last key and its first. */
export function rotationSeamDeg(values) {
  const n = values.length / 4;
  if (n < 2) return 0;
  return quatAngleDeg(key4(values, 0), key4(values, n - 1));
}

/** The seam of a vector track: the largest gap between last and first key on the given components. */
export function vectorSeam(values, components = [0, 1, 2]) {
  const n = values.length / 3;
  if (n < 2) return 0;
  return Math.max(...components.map((c) => Math.abs(values[3 * (n - 1) + c] - values[c])));
}

const multiply = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];

/** slerp(identity, q, t) for a unit quaternion q with w >= 0. */
function partial(q, t) {
  const w = Math.min(1, Math.max(-1, q[3]));
  const angle = Math.acos(w); // half angle
  const sin = Math.sin(angle);
  if (sin < 1e-9) return [q[0] * t, q[1] * t, q[2] * t, 1];
  const k = Math.sin(t * angle) / sin;
  return normalize4([q[0] * k, q[1] * k, q[2] * k, Math.cos(t * angle)]);
}

/**
 * A copy of a quaternion track whose last key is its first: the rotation
 * from the last key to the first is applied in growing parts (slerp weights
 * 1/frames … 1) to the last `frames` keys, so the motion stays the clip's
 * own and only the seam is spread. Shorter tracks come back unchanged.
 */
export function closeRotationLoop(values, frames = LOOP_BLEND_FRAMES) {
  const out = Float32Array.from(values);
  const n = values.length / 4;
  if (n < frames + 2) return out;
  const first = key4(values, 0);
  let last = key4(values, n - 1);
  if (dot4(first, last) < 0) last = last.map((v) => -v);
  // correction · last = first
  let fix = multiply(first, [-last[0], -last[1], -last[2], last[3]]);
  if (fix[3] < 0) fix = fix.map((v) => -v);
  fix = normalize4(fix);
  for (let k = 1; k <= frames; k++) {
    const i = n - 1 - frames + k;
    const q = normalize4(multiply(partial(fix, k / frames), key4(values, i)));
    out.set(q, 4 * i);
  }
  // the last key becomes the first exactly, on the side of the key before it
  const prev = key4(out, n - 2);
  const s = dot4(prev, first) < 0 ? -1 : 1;
  out.set(
    first.map((v) => s * v),
    4 * (n - 1),
  );
  return out;
}

/**
 * A copy of a vector track whose last key matches the first on the given
 * components, the gap spread linearly over the last `frames` keys. A walk
 * closes its height only (`[1]`): its travel is the point of it.
 */
export function closeVectorLoop(values, components = [0, 1, 2], frames = LOOP_BLEND_FRAMES) {
  const out = Float32Array.from(values);
  const n = values.length / 3;
  if (n < frames + 2) return out;
  for (const c of components) {
    const gap = values[c] - values[3 * (n - 1) + c];
    for (let k = 1; k <= frames; k++) {
      const i = n - 1 - frames + k;
      out[3 * i + c] = values[3 * i + c] + (gap * k) / frames;
    }
    out[3 * (n - 1) + c] = values[c];
  }
  return out;
}
