import {
  AnimationClip,
  Frustum,
  Matrix4,
  type Object3D,
  PerspectiveCamera,
  Quaternion,
  QuaternionKeyframeTrack,
  Raycaster,
  type SkinnedMesh,
  Vector3,
  VectorKeyframeTrack,
} from 'three';
import { describe, expect, it } from 'vitest';
import { type Avatar, AvatarAnimator } from '../lib/index.js';
import { loadFixture } from './fixture.js';

const q = (angle: number) => new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), angle).toArray();

/** A walk that travels: the root goes 2 units along local X and 1 along local Y, and stays there. */
function walkClip(): AnimationClip {
  return new AnimationClip('walk', 1, [
    new VectorKeyframeTrack('Bip01.position', [0, 0.5, 1], [0, 0, 1, 1, 0.5, 1.1, 2, 1, 1]),
    new QuaternionKeyframeTrack('Bip01 Spine.quaternion', [0, 1], [...q(0), ...q(1)]),
  ]);
}

/** Where the skin puts a vertex now, in world space. */
function vertexWorld(mesh: SkinnedMesh, index: number): Vector3 {
  return mesh.getVertexPosition(index, new Vector3()).applyMatrix4(mesh.matrixWorld);
}

function pose(avatar: Avatar): void {
  avatar.scene.updateMatrixWorld(true);
  for (const mesh of avatar.skinnedMeshes) mesh.skeleton.update();
}

/** A 30° camera 6 units beside the avatar's vertices, looking at their middle; and its frustum. */
function sideFrustum(avatar: Avatar): Frustum {
  pose(avatar);
  const middle = new Vector3();
  let count = 0;
  for (const mesh of avatar.skinnedMeshes) {
    for (let i = 0; i < mesh.geometry.getAttribute('position').count; i++, count++) middle.add(vertexWorld(mesh, i));
  }
  middle.divideScalar(count);
  const camera = new PerspectiveCamera(30, 1, 0.05, 100);
  camera.position.copy(middle).add(new Vector3(0, 0, 6));
  camera.lookAt(middle);
  camera.updateMatrixWorld(true);
  return new Frustum().setFromProjectionMatrix(
    new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  );
}

/** What the renderer asks for every mesh it is about to draw. */
function drawn(avatar: Avatar, frustum: Frustum): boolean[] {
  return avatar.skinnedMeshes.map((mesh) => frustum.intersectsObject(mesh));
}

describe('AvatarAnimator bounds', () => {
  it.each([false, true])(
    'a walk that travels stays inside a side camera (Bip01 as armature: %s)',
    async (bip01AsArmature) => {
      const avatar = await loadFixture({ bip01AsArmature });
      const animator = new AvatarAnimator(avatar, { fade: 0 });
      // the first frame, at rest: three takes a skinned mesh's bounding sphere here
      expect(drawn(avatar, sideFrustum(avatar))).toEqual([true, true]);
      animator.play(walkClip(), { loop: false });
      animator.update(1);
      expect(avatar.scene.getObjectByName('Bip01')?.position.toArray()).toEqual([2, 1, 1]);
      expect(drawn(avatar, sideFrustum(avatar))).toEqual([true, true]);
    },
  );

  it('without the bounds, three keeps the spheres of the first frame and culls the avatar', async () => {
    const avatar = await loadFixture();
    const animator = new AvatarAnimator(avatar, { fade: 0, bounds: false });
    expect(avatar.skinnedMeshes.map((mesh) => mesh.boundingSphere)).toEqual([null, null]);
    expect(drawn(avatar, sideFrustum(avatar))).toEqual([true, true]);
    animator.play(walkClip(), { loop: false });
    animator.update(1);
    // the body's sphere stayed where the walk began
    expect(drawn(avatar, sideFrustum(avatar))).toContain(false);
  });

  it('follows an avatar that is moved, turned and scaled as a whole', async () => {
    const avatar = await loadFixture();
    avatar.scene.position.set(30, 2, -10);
    avatar.scene.rotation.y = 1;
    avatar.scene.scale.setScalar(2.5);
    const animator = new AvatarAnimator(avatar, { fade: 0 });
    expect(drawn(avatar, sideFrustum(avatar))).toEqual([true, true]);
    animator.play(walkClip(), { loop: false });
    animator.update(1);
    expect(drawn(avatar, sideFrustum(avatar))).toEqual([true, true]);
  });

  it.each([false, true])('holds every vertex in every pose (Bip01 as armature: %s)', async (bip01AsArmature) => {
    const avatar = await loadFixture({ bip01AsArmature });
    const animator = new AvatarAnimator(avatar);
    const bones: Object3D[] = [...(avatar.skeleton?.bones ?? [])];
    const root = avatar.scene.getObjectByName('Bip01');
    if (root && !bones.includes(root)) bones.push(root);
    // a fixed sequence, so a failure repeats
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const vertex = new Vector3();
    let worst = 0;
    for (let round = 0; round < 200; round++) {
      for (const bone of bones) {
        bone.quaternion.set(random() - 0.5, random() - 0.5, random() - 0.5, random() - 0.5).normalize();
      }
      root?.position.set(random() * 8 - 4, random() * 8 - 4, random() * 8 - 4);
      animator.update(0);
      pose(avatar);
      for (const mesh of avatar.skinnedMeshes) {
        const sphere = mesh.boundingSphere;
        expect(sphere).not.toBeNull();
        for (let i = 0; i < mesh.geometry.getAttribute('position').count; i++) {
          mesh.getVertexPosition(i, vertex);
          worst = Math.max(worst, vertex.distanceTo(sphere.center) / sphere.radius);
        }
      }
    }
    expect(worst).toBeLessThanOrEqual(1);
    expect(worst).toBeGreaterThan(0.5); // and the spheres are no larger than they need to be
  });

  it('a Raycaster finds the avatar where the walk took it', async () => {
    const avatar = await loadFixture();
    const animator = new AvatarAnimator(avatar, { fade: 0 });
    const [body] = avatar.skinnedMeshes;
    if (!body) throw new Error('no mesh');
    const target = () => {
      pose(avatar);
      const middle = new Vector3();
      for (let i = 0; i < 3; i++) middle.add(vertexWorld(body, i));
      return middle.divideScalar(3);
    };
    const hits = () => {
      const aim = target();
      const from = aim.clone().add(new Vector3(0.3, 0.2, 5));
      return new Raycaster(from, aim.sub(from).normalize()).intersectObject(body).length;
    };
    expect(hits()).toBe(1); // three takes the sphere here when the animator does not keep it
    animator.play(walkClip(), { loop: false });
    animator.update(1);
    expect(hits()).toBe(1);
  });

  it('gives each clone its own spheres', async () => {
    const avatar = await loadFixture();
    const copy = avatar.clone();
    const first = new AvatarAnimator(avatar, { fade: 0 });
    const second = new AvatarAnimator(copy, { fade: 0 });
    second.play(walkClip(), { loop: false });
    second.update(1);
    first.update(1);
    const [mesh] = avatar.skinnedMeshes;
    const [copied] = copy.skinnedMeshes;
    expect(copied?.boundingSphere).not.toBe(mesh?.boundingSphere);
    expect(copied?.boundingSphere.radius).toBeCloseTo(mesh?.boundingSphere.radius ?? NaN, 6);
    expect(copied?.boundingSphere.center.distanceTo(mesh?.boundingSphere.center ?? new Vector3())).toBeGreaterThan(2);
    expect(drawn(copy, sideFrustum(copy))).toEqual([true, true]);
  });

  it('dispose hands the spheres back to three', async () => {
    const avatar = await loadFixture();
    const animator = new AvatarAnimator(avatar);
    expect(avatar.skinnedMeshes.every((mesh) => mesh.boundingSphere !== null)).toBe(true);
    animator.dispose();
    expect(avatar.skinnedMeshes.map((mesh) => mesh.boundingSphere)).toEqual([null, null]);
  });
});
