import { useEffect, useRef, useState } from 'react';
import { type Avatar, AvatarAnimator, type ClipSet, type ClipSkeleton, clipSetUrl, clipSkeletonFor, loadAvatar, loadClipSet } from 'rocketbox-threejs';
import {
  Box3,
  CircleGeometry,
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  Timer,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AVATAR_BASE, type AvatarRow } from './avatars';

/** The clip buttons: a clip name, and whether its travel is held in place. */
export const CLIPS = [
  { id: 'idle', label: 'Idle', name: 'idle', inPlace: false },
  { id: 'wave', label: 'Wave', name: 'wave', inPlace: false },
  { id: 'talk', label: 'Talk', name: 'talk', inPlace: false },
  { id: 'walk', label: 'Walk in place', name: 'walk', inPlace: true },
] as const;
export type ClipId = (typeof CLIPS)[number]['id'];

// The two clip sets are animation data only (no GPU memory): loaded once,
// shared by every avatar of that skeleton.
const clipSets = new Map<ClipSkeleton, Promise<ClipSet>>();
function clipSet(skeleton: ClipSkeleton): Promise<ClipSet> {
  let set = clipSets.get(skeleton);
  if (!set) {
    set = loadClipSet(clipSetUrl(skeleton, `${AVATAR_BASE}animations/`));
    set.catch(() => clipSets.delete(skeleton)); // try again next time
    clipSets.set(skeleton, set);
  }
  return set;
}

interface Shown {
  avatar: Avatar;
  animator: AvatarAnimator;
  clips: ClipSet;
}

interface Stage {
  scene: Scene;
  camera: PerspectiveCamera;
  controls: OrbitControls;
  shown: Shown | null;
}

function play(shown: Shown, clipId: ClipId, fade = 0.4) {
  const entry = CLIPS.find((c) => c.id === clipId) ?? CLIPS[0];
  const clip = shown.clips.clipFor(entry.name, shown.avatar); // hip track scaled to this body
  if (clip) shown.animator.play(clip, { fade, inPlace: entry.inPlace });
}

/** Frames the whole body, further back on narrow (portrait) canvases. */
function frame(stage: Stage, avatar: Avatar) {
  const top = new Box3().setFromObject(avatar.scene).max.y;
  const fit = Math.min(1.5, Math.max(1, 0.75 / Math.max(0.3, stage.camera.aspect)));
  stage.controls.target.set(0, top * 0.56, 0);
  stage.camera.position.set(1.1 * fit, top * 0.75, 4.9 * fit);
  stage.controls.update();
}

/**
 * A three.js viewer of one avatar at the `mid` level: studio lights, orbit
 * controls, and the shared clips played with AvatarAnimator. The previous
 * avatar is disposed as soon as the next one is on screen.
 */
export function AvatarViewer({ row, clipId }: { row: AvatarRow | null; clipId: ClipId }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<Stage | null>(null);
  const clipRef = useRef(clipId);
  clipRef.current = clipId;
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The renderer, scene, lights and render loop: made once, freed on unmount.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const shot = new URLSearchParams(location.search).has('shot');
    const renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: shot });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.toneMapping = NeutralToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;

    const scene = new Scene();
    scene.background = new Color(0x23272c);
    const pmrem = new PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    const environment = pmrem.fromScene(room, 0.04).texture;
    scene.environment = environment;
    scene.environmentIntensity = 0.55;
    room.dispose();
    pmrem.dispose();

    // Studio lights: a warm key that casts the shadow, a cool rim, a soft fill.
    const key = new DirectionalLight(0xfff1e0, 2.2);
    key.position.set(1.5, 3, 2.5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = key.shadow.camera.bottom = -1.5;
    key.shadow.camera.right = key.shadow.camera.top = 1.5;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.02;
    const rim = new DirectionalLight(0xc8dcff, 1.4);
    rim.position.set(-2, 2.5, -2.5);
    const fill = new HemisphereLight(0xdde6ff, 0x3a3229, 0.4);
    scene.add(key, rim, fill);

    const ground = new Mesh(new CircleGeometry(1.6, 64), new MeshStandardMaterial({ color: 0x363b42, roughness: 0.9 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    const camera = new PerspectiveCamera(30, 1, 0.05, 50);
    camera.position.set(0.9, 1.3, 3.9);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.minDistance = 0.6;
    controls.maxDistance = 8;
    controls.maxPolarAngle = Math.PI * 0.55;
    controls.target.set(0, 0.95, 0);

    const stage: Stage = { scene, camera, controls, shown: null };
    stageRef.current = stage;

    const resize = () => {
      const w = Math.max(1, canvas.clientWidth);
      const h = Math.max(1, canvas.clientHeight);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    const timer = new Timer();
    timer.connect(document); // no jump in time after the tab was hidden
    renderer.setAnimationLoop((time) => {
      timer.update(time);
      stage.shown?.animator.update(timer.getDelta());
      controls.update();
      renderer.render(scene, camera);
      // GPU memory counts, for checking that switching avatars frees them.
      (window as { __exampleInfo?: object }).__exampleInfo = { ...renderer.info.memory };
    });

    return () => {
      renderer.setAnimationLoop(null);
      observer.disconnect();
      timer.dispose();
      if (stage.shown) {
        stage.shown.animator.dispose();
        stage.shown.avatar.dispose();
        stage.shown = null;
      }
      stageRef.current = null;
      controls.dispose();
      ground.geometry.dispose();
      ground.material.dispose();
      environment.dispose();
      renderer.dispose();
    };
  }, []);

  // The selected avatar: loaded, given its clip set, then swapped in.
  const id = row?.id ?? null;
  const gender = row?.gender ?? null;
  const name = row?.name ?? '';
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setLoading(name);
    setError(null);
    (async () => {
      const avatar = await loadAvatar({ id, lod: 'mid', baseUrl: AVATAR_BASE }, { castShadow: true });
      if (cancelled) return avatar.dispose(); // another row was picked meanwhile
      let clips: ClipSet;
      try {
        // Children match neither skeleton: they take the set of their gender.
        clips = await clipSet(clipSkeletonFor(avatar) ?? (gender === 'male' ? 'male' : 'female'));
      } catch (err) {
        avatar.dispose();
        throw err;
      }
      const stage = stageRef.current;
      if (cancelled || !stage) return avatar.dispose();
      const animator = new AvatarAnimator(avatar, { fade: 0.4 });
      const next: Shown = { avatar, animator, clips };
      play(next, clipRef.current, 0);
      animator.update(0); // pose before the first frame, so the rest pose never shows
      if (stage.shown) {
        stage.shown.animator.dispose();
        stage.shown.avatar.dispose(); // also takes it out of the scene
      }
      stage.shown = next;
      stage.scene.add(avatar.scene);
      frame(stage, avatar);
      setLoading(null);
      document.body.dataset.avatar = id;
    })().catch((err: unknown) => {
      if (cancelled) return;
      console.error(`Could not load ${id}:`, err);
      setLoading(null);
      setError(`Could not load ${name}.`);
    });
    return () => {
      cancelled = true;
    };
  }, [id, gender, name]);

  // A clip button: crossfade on the avatar shown now.
  useEffect(() => {
    const shown = stageRef.current?.shown;
    if (shown) play(shown, clipId);
  }, [clipId]);

  return (
    <div className="viewer-stage">
      <canvas ref={canvasRef} className="viewer-canvas" aria-label={row ? `3D view of ${row.name}` : '3D view'} />
      {loading && (
        <div className="viewer-note" role="status">
          <span className="spinner" aria-hidden="true" /> Loading {loading}…
        </div>
      )}
      {error && (
        <div className="viewer-note viewer-error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}
