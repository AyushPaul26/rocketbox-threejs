// node --test pipeline/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closeRotationLoop, closeVectorLoop, quatAngleDeg, rotationSeamDeg, vectorSeam } from './loop-seam.mjs';

const DEG = Math.PI / 180;
const aroundY = (deg) => [0, Math.sin((deg * DEG) / 2), 0, Math.cos((deg * DEG) / 2)];
const aroundX = (deg) => [Math.sin((deg * DEG) / 2), 0, 0, Math.cos((deg * DEG) / 2)];
const key = (values, i) => Array.from(values.slice(4 * i, 4 * i + 4));

/** A swing around Y that should loop, ending `seam` degrees (around X) away from its start. */
function swing(frames, seam) {
  const out = [];
  for (let i = 0; i < frames; i++) {
    const y = aroundY(30 * Math.sin((2 * Math.PI * i) / (frames - 1)));
    const x = aroundX((seam * i) / (frames - 1));
    // x · y
    out.push(
      x[3] * y[0] + x[0] * y[3] + x[1] * y[2] - x[2] * y[1],
      x[3] * y[1] - x[0] * y[2] + x[1] * y[3] + x[2] * y[0],
      x[3] * y[2] + x[0] * y[1] - x[1] * y[0] + x[2] * y[3],
      x[3] * y[3] - x[0] * y[0] - x[1] * y[1] - x[2] * y[2],
    );
  }
  return new Float32Array(out);
}

test('rotationSeamDeg measures the last key against the first, q and -q alike', () => {
  const v = new Float32Array([...aroundY(0), ...aroundY(10), ...aroundY(1.5).map((x) => -x)]);
  assert.ok(Math.abs(rotationSeamDeg(v) - 1.5) < 1e-3);
  assert.ok(quatAngleDeg(aroundY(0), aroundY(0)) === 0);
});

test('closeRotationLoop closes the seam within 0.05° and only touches the last 4 keys', () => {
  const v = swing(37, 1.4);
  assert.ok(rotationSeamDeg(v) > 1.3);
  const closed = closeRotationLoop(v, 4);
  assert.ok(rotationSeamDeg(closed) < 0.05, `seam ${rotationSeamDeg(closed)}`);
  assert.deepEqual(Array.from(closed.slice(0, 4 * 32)), Array.from(v.slice(0, 4 * 32)));
  // the correction grows by a quarter a frame: no step bigger than the seam's share
  for (let i = 33; i < 37; i++) {
    const moved = quatAngleDeg(key(closed, i), key(v, i));
    assert.ok(Math.abs(moved - (1.4 * (i - 32)) / 4) < 0.1, `key ${i} moved ${moved}`);
  }
  for (let i = 0; i < 37 * 4; i += 4) {
    assert.ok(Math.abs(Math.hypot(...closed.slice(i, i + 4)) - 1) < 1e-6);
  }
});

test('closeRotationLoop leaves a short track alone', () => {
  const v = swing(5, 2);
  assert.deepEqual(Array.from(closeRotationLoop(v, 4)), Array.from(v));
});

test('closeVectorLoop closes the chosen components and keeps the travel', () => {
  const n = 10;
  const v = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) v.set([0.01 * i, 0.9 + (i === n - 1 ? 0.0005 : 0), 0.15 * i], 3 * i);
  const closed = closeVectorLoop(v, [1], 4);
  assert.equal(vectorSeam(closed, [1]), 0);
  assert.equal(closed[3 * (n - 1) + 2], v[3 * (n - 1) + 2]); // the travel stays
  assert.equal(closed[3 * (n - 1)], v[3 * (n - 1)]);
  assert.ok(vectorSeam(closeVectorLoop(v), [0, 1, 2]) === 0);
});
