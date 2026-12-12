// The stage behind scripts/readme-images.mjs: a line-up of avatars posed
// from the shared clips, on one floor with soft contact shadows, rendered on
// demand. Driven from Node through `window.stage`; nothing animates by itself.
//
//   stage.setup({ width, height, radius, plain, floorShadow })   size the frame
//   await stage.setCast([{ id, lod, clip, at, x, z, turn, timeScale }])
//   stage.setCamera({ position, target, fov })
//   stage.pose(t, loop)   poses every avatar at t seconds and renders
//
// A cast member plays `clip` from `at` seconds (`once`: one time, holding
// the first and last frames, else looping), `timeScale` times as fast. With `loop` (seconds), the
// last `seam` seconds blend into the pose `loop` seconds earlier, so frame
// `loop` equals frame 0 and a recording of [0, loop) repeats without a jump.

import { AvatarAnimator, clipSetUrl, clipSkeletonFor, loadAvatar, loadClipSet } from 'rocketbox-threejs';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { HorizontalBlurShader } from 'three/addons/shaders/HorizontalBlurShader.js';
import { VerticalBlurShader } from 'three/addons/shaders/VerticalBlurShader.js';

const frame = document.getElementById('frame');
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(devicePixelRatio);
renderer.setClearColor(0x000000, 0);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
const room = new RoomEnvironment();
scene.environment = pmrem.fromScene(room, 0.04).texture;
scene.environmentIntensity = 0.55;
room.dispose();
pmrem.dispose();

// The demo's "studio" lighting, with a wider, softer shadow for a line-up.
const key = new THREE.DirectionalLight(0xfff1e0, 2.2);
key.position.set(2.5, 6, 4);
key.castShadow = true;
key.shadow.mapSize.set(4096, 4096);
key.shadow.camera.left = key.shadow.camera.bottom = -6;
key.shadow.camera.right = key.shadow.camera.top = 6;
key.shadow.camera.near = 1;
key.shadow.camera.far = 20;
key.shadow.radius = 6;
key.shadow.blurSamples = 16;
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.02;
const rim = new THREE.DirectionalLight(0xc8dcff, 1.4);
rim.position.set(-3, 3.5, -4);
const hemi = new THREE.HemisphereLight(0xdde6ff, 0x3a3229, 0.45);
scene.add(key, rim, hemi);

// The floor shows only its shadows: the backdrop is the page's CSS.
const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.28 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

// ---------- contact shadows (after three.js's webgl_shadow_contact) ----------

const CONTACT = { width: 14, depth: 6, height: 0.45, darkness: 2.2, opacity: 0.75, blur: 2.2, size: 2048 };
const contact = new THREE.Group();
contact.position.y = 0.001;
scene.add(contact);
const targetA = new THREE.WebGLRenderTarget(CONTACT.size, Math.round((CONTACT.size * CONTACT.depth) / CONTACT.width));
const targetB = targetA.clone();
targetA.texture.generateMipmaps = targetB.texture.generateMipmaps = false;
const contactGeometry = new THREE.PlaneGeometry(CONTACT.width, CONTACT.depth).rotateX(Math.PI / 2);
const contactPlane = new THREE.Mesh(
  contactGeometry,
  new THREE.MeshBasicMaterial({ map: targetA.texture, opacity: CONTACT.opacity, transparent: true, depthWrite: false }),
);
contactPlane.renderOrder = 1;
contactPlane.scale.y = -1;
contact.add(contactPlane);
const blurPlane = new THREE.Mesh(contactGeometry);
blurPlane.visible = false;
contact.add(blurPlane);
const contactCamera = new THREE.OrthographicCamera(
  -CONTACT.width / 2,
  CONTACT.width / 2,
  CONTACT.depth / 2,
  -CONTACT.depth / 2,
  0,
  CONTACT.height,
);
contactCamera.rotation.x = Math.PI / 2;
contact.add(contactCamera);
const depthMaterial = new THREE.MeshDepthMaterial({ depthTest: false, depthWrite: false });
depthMaterial.onBeforeCompile = (shader) => {
  shader.uniforms.darkness = { value: CONTACT.darkness };
  shader.fragmentShader = `uniform float darkness;\n${shader.fragmentShader.replace(
    'gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );',
    'gl_FragColor = vec4( vec3( 0.0 ), ( 1.0 - fragCoordZ ) * darkness );',
  )}`;
};
const blurH = new THREE.ShaderMaterial({ ...HorizontalBlurShader, uniforms: THREE.UniformsUtils.clone(HorizontalBlurShader.uniforms), depthTest: false });
const blurV = new THREE.ShaderMaterial({ ...VerticalBlurShader, uniforms: THREE.UniformsUtils.clone(VerticalBlurShader.uniforms), depthTest: false });

function blurContact(amount) {
  blurPlane.visible = true;
  blurPlane.material = blurH;
  blurH.uniforms.tDiffuse.value = targetA.texture;
  blurH.uniforms.h.value = amount / 256;
  renderer.setRenderTarget(targetB);
  renderer.render(blurPlane, contactCamera);
  blurPlane.material = blurV;
  blurV.uniforms.tDiffuse.value = targetB.texture;
  blurV.uniforms.v.value = (amount / 256) * (CONTACT.width / CONTACT.depth);
  renderer.setRenderTarget(targetA);
  renderer.render(blurPlane, contactCamera);
  blurPlane.visible = false;
}

function renderContact() {
  contactPlane.visible = false;
  floor.visible = false;
  scene.overrideMaterial = depthMaterial;
  renderer.setRenderTarget(targetA);
  renderer.clear();
  renderer.render(scene, contactCamera);
  scene.overrideMaterial = null;
  blurContact(CONTACT.blur);
  blurContact(CONTACT.blur * 0.4);
  renderer.setRenderTarget(null);
  contactPlane.visible = true;
  floor.visible = floor.material.opacity > 0;
}

// ---------- cast ----------

const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 60);
let cast = []; // { avatar, mixer, a, b, member }
const clipSets = new Map();
const clipSet = (skeleton) => {
  if (!clipSets.has(skeleton)) clipSets.set(skeleton, loadClipSet(clipSetUrl(skeleton, './animations/')));
  return clipSets.get(skeleton);
};
let genders = null;

async function setCast(members) {
  genders ??= fetch('./report.json')
    .then((r) => r.json())
    .then((r) => new Map(r.avatars.map((a) => [a.name, a.gender])));
  const gender = await genders;
  for (const c of cast) {
    scene.remove(c.avatar.scene);
    c.animator.dispose();
    c.avatar.dispose();
  }
  cast = await Promise.all(
    members.map(async (member) => {
      const avatar = await loadAvatar({ id: member.id, lod: member.lod ?? 'mid', baseUrl: './' }, { castShadow: true, receiveShadow: true });
      const set = await clipSet(clipSkeletonFor(avatar) ?? (gender.get(member.id) === 'male' ? 'male' : 'female'));
      const animator = new AvatarAnimator(avatar, { inPlace: true });
      const clip = set.clipFor(member.clip ?? 'idle', avatar) ?? set.clipFor('idle', avatar);
      const bound = animator.bind(clip, true);
      // Two actions of the same clip, for the loop seam.
      const a = animator.mixer.clipAction(bound);
      const b = animator.mixer.clipAction(bound.clone());
      for (const action of [a, b]) {
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.play();
      }
      avatar.scene.position.set(member.x ?? 0, 0, member.z ?? 0);
      avatar.scene.rotation.y = THREE.MathUtils.degToRad(member.turn ?? 0);
      scene.add(avatar.scene);
      return { avatar, animator, a, b, member, duration: bound.duration };
    }),
  );
  renderer.compile(scene, camera);
  return cast.map((c) => ({ id: c.member.id, duration: c.duration }));
}

const wrap = (t, d) => ((t % d) + d) % d;

function pose(t, loop = 0, seam = 0.8) {
  for (const { animator, a, b, member, duration } of cast) {
    const speed = member.timeScale ?? 1;
    const at = member.at ?? 0;
    let w = 0;
    if (loop > 0 && t > loop - seam) {
      const f = (t - (loop - seam)) / seam;
      w = f * f * (3 - 2 * f);
    }
    // `once`: play the clip one time, holding its first and last frames
    const place = member.once ? (x) => Math.min(Math.max(x, 0), duration - 1e-4) : (x) => wrap(x, duration);
    a.time = place(at + t * speed);
    b.time = place(at + (t - loop) * speed);
    a.setEffectiveWeight(1 - w);
    b.setEffectiveWeight(w);
    a.enabled = true;
    b.enabled = w > 0;
    animator.mixer.update(0);
  }
  scene.updateMatrixWorld(true);
  renderContact();
  renderer.render(scene, camera);
}

function setCamera({ position, target, fov = 24 }) {
  camera.fov = fov;
  camera.position.set(...position);
  camera.lookAt(new THREE.Vector3(...target));
  camera.updateProjectionMatrix();
}

// `plain`: no backdrop (a transparent PNG); `floorShadow`: the cast
// shadow's strength (0 keeps only the contact shadow under the feet).
function setup({ width, height, radius = 0, plain = false, floorShadow = 0.28 }) {
  floor.material.opacity = floorShadow;
  floor.visible = floorShadow > 0;
  frame.style.width = `${width}px`;
  frame.style.height = `${height}px`;
  frame.classList.toggle('round', radius > 0);
  frame.style.setProperty('--radius', `${radius}px`);
  frame.classList.toggle('plain', plain);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

function setOverlay(html) {
  document.getElementById('overlay').innerHTML = html;
}

/** Each avatar's bounding box in screen pixels (CSS px), to check for clipping. */
function bounds() {
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  const { width, height } = frame.getBoundingClientRect();
  return cast.map(({ avatar, member }) => {
    box.setFromObject(avatar.scene, true);
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < 8; i++) {
      v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(camera);
      const x = ((v.x + 1) / 2) * width;
      const y = ((1 - v.y) / 2) * height;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    return { id: member.id, x0, y0, x1, y1, top: box.max.y, minY: box.min.y };
  });
}

window.stage = { setup, setCast, setCamera, pose, setOverlay, bounds };
document.body.dataset.ready = 'stage';
