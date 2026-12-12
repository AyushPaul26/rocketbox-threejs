import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// A few face shapes: ARKit ("AK_") and visemes ("AA_VI_"), in every file.
// The `full` files also carry FACS ("AU_"), SRanipal ("SR_") and extras ("HB_").
const FACE_SLIDERS = [
  ['AK_25_JawOpen', 'Jaw open'],
  ['AK_44_MouthSmileLeft', 'Smile left'],
  ['AK_45_MouthSmileRight', 'Smile right'],
  ['AK_09_EyeBlinkLeft', 'Blink left'],
  ['AK_10_EyeBlinkRight', 'Blink right'],
  ['AK_03_BrowInnerUp', 'Brows up'],
  ['AK_01_BrowDownLeft', 'Brow down left'],
  ['AA_VI_13_O', 'Viseme O'],
];

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const canvas = $('scene');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: params.has('shot') });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2a2e33);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;

const key = new THREE.DirectionalLight(0xfff1e0, 2.2);
key.position.set(1.5, 3, 2.5);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
key.shadow.camera.left = key.shadow.camera.bottom = -1.5;
key.shadow.camera.right = key.shadow.camera.top = 1.5;
key.shadow.bias = -0.0005;
key.shadow.normalBias = 0.02;
scene.add(key);
const rim = new THREE.DirectionalLight(0xc8dcff, 1.4);
rim.position.set(-2, 2.5, -2.5);
scene.add(rim);
scene.add(new THREE.HemisphereLight(0xdde6ff, 0x3a3229, 0.4));

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(1.6, 64),
  new THREE.MeshStandardMaterial({ color: 0x3b4046, roughness: 0.9 }),
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
camera.position.set(0.6, 1.45, 3.6);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.95, 0);
controls.enableDamping = true;
controls.minDistance = 0.4;
controls.maxDistance = 8;

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
let report = null;
let current = null; // { root, morphMeshes }
let loadToken = 0;

function resize() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

const fmtMB = (n) => `${(n / 1024 / 1024).toFixed(2)} MB`;

function showStats(entry, lod, root, ms) {
  let tris = 0;
  root.traverse((o) => {
    if (o.isMesh) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
  });
  const s = entry.lods[lod];
  const rows = [
    ['File', s.file],
    ['File size', fmtMB(s.bytes)],
    ['  gzipped', fmtMB(s.gzipBytes)],
    ['  textures', fmtMB(s.textureBytes)],
    ['  geometry', fmtMB(s.otherBytes)],
    ['Triangles', tris.toLocaleString('en-GB')],
    ['Bones', s.bones],
    ['Morph targets', s.morphTargets],
    ['Textures', `${s.textures.length} × ${s.textures[0].width} ${s.textures[0].mimeType.split('/')[1]}`],
    ['Load', `${Math.round(ms)} ms`],
  ];
  $('stats').replaceChildren(...rows.flatMap(([k, v]) => {
    const dt = document.createElement('dt');
    dt.textContent = k;
    const dd = document.createElement('dd');
    dd.textContent = v;
    return [dt, dd];
  }));
}

function buildSliders(morphMeshes) {
  const names = morphMeshes[0] ? Object.keys(morphMeshes[0].morphTargetDictionary) : [];
  const box = $('morphs');
  box.replaceChildren();
  for (const [name, label] of FACE_SLIDERS) {
    if (!names.includes(name)) continue;
    const row = document.createElement('label');
    row.className = 'morph';
    row.textContent = label;
    const input = document.createElement('input');
    input.type = 'range';
    input.min = '0';
    input.max = '1';
    input.step = '0.01';
    input.value = String(Number(params.get(name) ?? 0));
    input.dataset.morph = name;
    input.addEventListener('input', () => setMorph(name, Number(input.value)));
    row.append(input);
    box.append(row);
    setMorph(name, Number(input.value));
  }
}

function setMorph(name, value) {
  for (const mesh of current?.morphMeshes ?? []) {
    const i = mesh.morphTargetDictionary[name];
    if (i !== undefined) mesh.morphTargetInfluences[i] = value;
  }
}

// Frame the whole body, or the face with ?view=face, or the back of the head with ?view=back.
function frame(root) {
  const box = new THREE.Box3().setFromObject(root);
  const top = box.max.y;
  if (params.get('view') === 'face') {
    controls.target.set(0, top - 0.12, 0);
    camera.position.set(0.12, top - 0.08, 0.72);
  } else if (params.get('view') === 'back') {
    controls.target.set(0, top - 0.15, 0);
    camera.position.set(-0.35, top + 0.05, -0.85);
  } else {
    controls.target.set(0, top * 0.53, 0);
    camera.position.set(0.9, top * 0.72, 3.9);
  }
  controls.update();
}

async function load() {
  const name = $('avatar').value;
  const lod = $('lod').value;
  const entry = report.avatars.find((a) => a.name === name);
  const token = ++loadToken;
  document.body.dataset.ready = '';
  const t0 = performance.now();
  const gltf = await loader.loadAsync(`./${entry.lods[lod].file}`);
  if (token !== loadToken) return;
  if (current) {
    scene.remove(current.root);
    current.root.traverse((o) => {
      if (o.isMesh) {
        o.geometry.dispose();
        for (const m of [o.material].flat()) {
          for (const v of Object.values(m)) if (v?.isTexture) v.dispose();
          m.dispose();
        }
      }
    });
  }
  const root = gltf.scene;
  const morphMeshes = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    if (o.morphTargetDictionary) morphMeshes.push(o);
    if (o.material.transparent) {
      // Hair and lashes: write depth for the solid parts so cards sort better.
      o.material.alphaTest = 0.02;
      o.renderOrder = 1;
    }
  });
  scene.add(root);
  current = { root, morphMeshes };
  frame(root);
  buildSliders(morphMeshes);
  showStats(entry, lod, root, performance.now() - t0);
  const url = new URL(location.href);
  url.searchParams.set('avatar', name);
  url.searchParams.set('lod', lod);
  history.replaceState(null, '', url);
  renderer.compile(scene, camera);
  requestAnimationFrame(() => requestAnimationFrame(() => { document.body.dataset.ready = name; }));
}

async function init() {
  report = await (await fetch('./report.json')).json();
  const avatarSel = $('avatar');
  for (const a of report.avatars) avatarSel.append(new Option(`${a.name} (${a.category})`, a.name));
  const lodSel = $('lod');
  for (const lod of Object.keys(report.avatars[0].lods)) {
    lodSel.append(new Option(`${lod}: ${report.lods[lod].texture} px textures`, lod));
  }
  if (params.get('avatar')) avatarSel.value = params.get('avatar');
  lodSel.value = params.get('lod') ?? (report.lods.mid ? 'mid' : lodSel.value);
  avatarSel.addEventListener('change', load);
  lodSel.addEventListener('change', load);
  $('reset').addEventListener('click', () => {
    for (const input of document.querySelectorAll('#morphs input')) {
      input.value = '0';
      setMorph(input.dataset.morph, 0);
    }
  });
  resize();
  await load();
}

renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
});

init().catch((err) => {
  $('stats').textContent = `Could not load: ${err.message}. Run "npm run build" first.`;
  console.error(err);
});
