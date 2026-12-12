import { AvatarAnimator, avatarLod, loadAvatar } from 'rocketbox-threejs';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// Where the .glb files are served from: ?base=<url>, else VITE_AVATAR_BASE,
// else ./avatars/ (public/avatars/ in this project).
const AVATAR_BASE =
  new URLSearchParams(location.search).get('base') ?? import.meta.env.VITE_AVATAR_BASE ?? './avatars/';
const AVATAR = 'Male_Adult_01';
const CROWD = 20;
const LOW_BEYOND = 12; // metres: the low level shows beyond this distance

// --- renderer, scene, camera -------------------------------------------------

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping;
document.body.append(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x20242c);
const pmrem = new THREE.PMREMGenerator(renderer);
const room = new RoomEnvironment();
const environment = pmrem.fromScene(room, 0.04).texture;
scene.environment = environment;
scene.environmentIntensity = 0.6;
const sun = new THREE.DirectionalLight(0xffffff, 2);
sun.position.set(2, 4, 3);
scene.add(sun);
const ground = new THREE.Mesh(new THREE.CircleGeometry(40, 48), new THREE.MeshStandardMaterial({ color: 0x3a3f48 }));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 200);
camera.position.set(2.5, 2.2, 5.5);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1.2, -4);
controls.update();

const status = document.getElementById('status');

// --- a stand-in clip ---------------------------------------------------------

// The converted avatars carry no animation; shared clips come with phase 3.
// Until then, this builds a small "look around" clip on the Biped bones. Any
// clip whose tracks say "Bip01 …" plays the same way through AvatarAnimator.
function lookAroundClip(avatar) {
  avatar.scene.updateMatrixWorld(true);
  const times = [0, 1.5, 3, 4.5, 6];
  const turns = [
    ['Bip01 Head', new THREE.Vector3(0, 1, 0), [0, 0.45, 0, -0.45, 0]],
    ['Bip01 Spine1', new THREE.Vector3(0, 0, 1), [0, 0.04, 0, -0.04, 0]],
  ];
  const tracks = [];
  for (const [name, worldAxis, angles] of turns) {
    const bone = avatar.getBone(name); // finds GLTFLoader's "Bip01_Head"
    if (!bone) continue;
    // The turn is about a world axis; express it in the bone's own frame.
    const axis = worldAxis.clone().applyQuaternion(bone.getWorldQuaternion(new THREE.Quaternion()).invert());
    const values = angles.flatMap((angle) =>
      bone.quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(axis, angle)).toArray(),
    );
    tracks.push(new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, times, values));
  }
  return new THREE.AnimationClip('look-around', 6, tracks);
}

// --- load, clone, animate ----------------------------------------------------

const people = []; // { group, mid, low, animators }
let templates = []; // the loaded originals, never shown: clones share their GPU data
let disposed = false;

async function mount() {
  const [mid, low] = await Promise.all([
    loadAvatar({ id: AVATAR, lod: 'mid', baseUrl: AVATAR_BASE }),
    loadAvatar({ id: AVATAR, lod: 'low', baseUrl: AVATAR_BASE }),
  ]);
  templates = [mid, low];
  if (disposed) return unmount();

  // Hair and lashes are alpha-blended: the materials are shared by every clone.
  for (const avatar of templates) {
    avatar.scene.traverse((object) => {
      if (object.isMesh && object.material.transparent) {
        object.material.alphaTest = 0.02;
        object.renderOrder = 1;
      }
    });
  }

  const clip = lookAroundClip(mid);

  for (let i = 0; i < CROWD; i++) {
    // Each clone has its own bones and face weights; geometry and textures are shared.
    const person = { group: new THREE.Group(), mid: mid.clone(), low: low.clone() };
    person.group.add(person.mid.scene, person.low.scene);
    const row = Math.floor(i / 4);
    const column = i % 4;
    person.group.position.set((column - 1.5) * 1.6 + (row % 2) * 0.5, 0, -row * 6);
    person.group.rotation.y = (Math.random() - 0.5) * 0.6;
    scene.add(person.group);

    // A different face on every copy.
    const smile = Math.random();
    for (const copy of [person.mid, person.low]) {
      copy.setMorph('AK_44_MouthSmileLeft', smile);
      copy.setMorph('AK_45_MouthSmileRight', smile);
      copy.setMorph('AK_03_BrowInnerUp', Math.random() * 0.6);
    }

    // One animator per copy: each level has its own skeleton.
    person.animators = [person.mid, person.low].map((copy) => {
      const animator = new AvatarAnimator(copy, { fade: 0.3 });
      animator.play(clip).time = Math.random() * clip.duration;
      return animator;
    });
    people.push(person);
  }
  document.body.dataset.ready = 'true';
}

const timer = new THREE.Timer();
timer.connect(document); // no jump in time after the tab was hidden
function frame(time) {
  timer.update(time);
  const delta = timer.getDelta();
  const shown = { mid: 0, low: 0 };
  for (const person of people) {
    const level = avatarLod(camera, person.group, { mid: person.mid, low: person.low }, { low: LOW_BEYOND, hysteresis: 0.1 });
    shown[level]++;
    // Animate only the copy that shows.
    person.animators[level === 'mid' ? 0 : 1].update(delta);
  }
  if (people.length) status.textContent = `${people.length} people: ${shown.mid} mid, ${shown.low} low (beyond ${LOW_BEYOND} m)`;
  controls.update();
  renderer.render(scene, camera);
  window.__exampleInfo = { ...shown, ...renderer.info.memory };
}

// --- clean-up ----------------------------------------------------------------

// Free everything: the animators, every clone, then the originals (the last
// users of the shared geometry and textures), then the renderer.
function unmount() {
  disposed = true;
  renderer.setAnimationLoop(null);
  for (const person of people) {
    for (const animator of person.animators) animator.dispose();
    person.mid.dispose();
    person.low.dispose();
    person.group.removeFromParent();
  }
  people.length = 0;
  for (const avatar of templates) avatar.dispose();
  templates = [];
  ground.geometry.dispose();
  ground.material.dispose();
  environment.dispose();
  room.dispose();
  pmrem.dispose();
  timer.dispose();
  controls.dispose();
  window.__exampleInfo = { ...renderer.info.memory, disposed: true };
  renderer.dispose();
  status.textContent = 'Disposed.';
}

document.getElementById('unmount').addEventListener('click', unmount, { once: true });
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
// With Vite's hot reload, the old module cleans up before the new one runs.
import.meta.hot?.dispose(unmount);

renderer.setAnimationLoop(frame);
mount().catch((error) => {
  status.textContent = `Could not load ${AVATAR}: ${error.message ?? error}`;
  console.error(error);
});
