// The showcase shell: a gallery of avatar cards and, for ?avatar=…, the 3D
// viewer. The viewer (and three.js) loads only when first opened.

import catalog from 'virtual:catalog';
import { DEFAULT_LOD, NO_PROFESSION, facets, filterAvatars, mergeAvatars, resolveRequest } from './avatars.js';

const $ = (id) => document.getElementById(id);
const FILTER_KEYS = ['q', 'age', 'gender', 'profession'];

let avatars = [];
let viewer = null; // the viewer module's handle, once loaded
let viewerLoading = null;
let lastCardId = null;

const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

function viewerHref(id, lod) {
  const params = new URLSearchParams();
  params.set('avatar', id);
  if (lod && lod !== DEFAULT_LOD) params.set('lod', lod);
  return `?${params}`;
}

// ---------- gallery ----------

function fillSelect(select, values, label = cap) {
  for (const v of values) select.append(new Option(label(v), v));
}

function tag(text, kind) {
  const span = document.createElement('span');
  span.className = `tag tag-${kind}`;
  span.textContent = text;
  return span;
}

function avatarTags(a) {
  const tags = [tag(cap(a.age), 'age')];
  if (a.gender) tags.push(tag(cap(a.gender), 'gender'));
  if (a.profession) tags.push(tag(a.profession, 'profession'));
  return tags;
}

function card(a) {
  const li = document.createElement('li');
  li.dataset.id = a.id;
  const link = document.createElement('a');
  link.className = 'avatar-card';
  link.href = viewerHref(a.id);
  link.dataset.id = a.id;

  const frame = document.createElement('div');
  frame.className = 'thumb';
  const img = document.createElement('img');
  img.loading = 'lazy';
  img.decoding = 'async';
  img.width = 256;
  img.height = 144;
  img.alt = '';
  img.addEventListener('error', () => frame.classList.add('thumb-missing'), { once: true });
  img.src = `./thumbs/${encodeURIComponent(a.id)}.webp`;
  frame.append(img);

  const body = document.createElement('div');
  body.className = 'card-body';
  const title = document.createElement('h2');
  title.className = 'card-title';
  title.textContent = a.name;
  const id = document.createElement('p');
  id.className = 'card-id';
  id.textContent = a.id;
  const tags = document.createElement('p');
  tags.className = 'tags';
  tags.append(...avatarTags(a));
  body.append(title, id, tags);
  link.append(frame, body);
  li.append(link);
  return li;
}

function readFilter() {
  const form = $('filters');
  return Object.fromEntries(FILTER_KEYS.map((k) => [k, form.elements[k].value.trim()]));
}

function applyFilter() {
  const shown = new Set(filterAvatars(avatars, readFilter()).map((a) => a.id));
  for (const li of $('grid').children) li.hidden = !shown.has(li.dataset.id);
  const n = shown.size;
  $('count').textContent =
    n === avatars.length ? `${n} avatars` : `${n} of ${avatars.length} avatars`;
  $('empty').hidden = n > 0;
}

function buildGallery() {
  const f = facets(avatars);
  fillSelect($('f-age'), f.age);
  fillSelect($('f-gender'), f.gender);
  if (avatars.some((a) => !a.profession)) $('f-profession').append(new Option('Everyday (none)', NO_PROFESSION));
  fillSelect($('f-profession'), f.profession, (v) => v);
  $('grid').replaceChildren(...avatars.map(card));
  const form = $('filters');
  form.addEventListener('input', applyFilter);
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('reset', () => setTimeout(applyFilter));
  $('empty-clear').addEventListener('click', () => {
    form.reset();
    $('q').focus();
  });
  $('grid').addEventListener('click', (e) => {
    const link = e.target.closest('a.avatar-card');
    if (!link || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(link.getAttribute('href'));
  });
  applyFilter();
}

// ---------- routing ----------

// Changes the URL and shows what it asks for. `replace` swaps the history
// entry (level changes); the returned promise settles when the view is shown.
function navigate(href, { replace = false } = {}) {
  if (replace) history.replaceState(null, '', href);
  else history.pushState(null, '', href);
  return route();
}

async function ensureViewer() {
  viewerLoading ??= import('./viewer.js').then((m) => m.createViewer({ avatars, navigate, avatarTags, viewerHref }));
  viewer = await viewerLoading;
  return viewer;
}

// Analytics (GoatCounter, no cookies, no personal data). GoatCounter counts
// the first page load itself; every later view is counted here: the gallery,
// each avatar at each level. Buttons, filters, face sliders and animation
// picks (`anim:<clip>`, also when a category chip starts its first clip,
// which counts `anim-cat:<category>` too) count as events.
// Free text (the search box) is never sent, only that a search happened.
let countedPath = null;
function countVisit(avatar, lod) {
  const path = avatar ? `${location.pathname}?avatar=${avatar.id}&lod=${lod}` : location.pathname;
  const title = avatar ? `${avatar.name} (${lod}) · rocketbox-threejs` : 'Gallery · rocketbox-threejs';
  if (countedPath !== null && path !== countedPath) window.goatcounter?.count?.({ path, title });
  countedPath = path;
}

function countEvent(name) {
  window.goatcounter?.count?.({ path: name, title: name, event: true });
}

const EVENT_BUTTONS = {
  talk: 'talk',
  rotate: 'auto-rotate',
  reset: 'reset-face',
  copy: 'copy-code',
  prev: 'previous',
  next: 'next',
  'anim-loop': 'anim-loop',
  'anim-inplace': 'anim-in-place',
  'anim-pause': 'anim-pause',
};
document.addEventListener('click', (e) => {
  const el = e.target.closest('button[id], a[id]');
  if (el && Object.hasOwn(EVENT_BUTTONS, el.id)) countEvent(EVENT_BUTTONS[el.id]);
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.id === 'lighting') countEvent(`lighting:${el.value}`);
  else if (el.name === 'clip') countEvent(`anim:${el.value}`);
  else if (el.name === 'anim-cat') {
    // A category chip plays its first clip: the viewer's own change handler
    // (on the chip, so before this one) has checked that clip's chip.
    countEvent(`anim-cat:${el.value}`);
    const clip = document.querySelector('input[name="clip"]:checked');
    if (clip) countEvent(`anim:${clip.value}`);
  }
  else if (el.id === 'anim-fade') countEvent(`anim-fade:${el.value}`);
  else if (el.dataset.morph) countEvent(`face:${el.dataset.morph}`);
  else if (el.closest('#filters')) countEvent(el.name === 'q' ? 'search' : `filter:${el.name}:${el.value || 'all'}`);
});

async function route() {
  const params = new URLSearchParams(location.search);
  const wanted = params.get('avatar');
  const { avatar, lod } = resolveRequest(avatars, wanted, params.get('lod'));
  countVisit(avatar, lod);
  if (!avatar) {
    if (wanted !== null) {
      // An unknown avatar: back to the gallery, without the bad parameter.
      history.replaceState(null, '', location.pathname);
    }
    showGallery();
    return;
  }
  if (params.get('lod') !== null && params.get('lod') !== lod) {
    params.set('lod', lod);
    history.replaceState(null, '', `?${params}`);
  }
  const fromGallery = !$('gallery').hidden;
  $('gallery').hidden = true;
  $('viewer').hidden = false;
  if (fromGallery && document.body.dataset.app === 'ready') $('viewer-title').focus({ preventScroll: true });
  document.body.dataset.view = 'viewer';
  document.title = `${avatar.name} · rocketbox-threejs`;
  lastCardId = avatar.id;
  try {
    const v = await ensureViewer();
    await v.show(avatar, lod, params);
  } catch (err) {
    console.error(err);
    const box = $('error');
    if (box.hidden) {
      box.textContent = `Could not open the viewer: ${err.message}`;
      box.hidden = false;
    }
  }
}

function showGallery() {
  viewer?.hide();
  $('viewer').hidden = true;
  $('gallery').hidden = false;
  document.body.dataset.view = 'gallery';
  document.title = 'rocketbox-threejs: Rocketbox avatars for three.js';
  if (lastCardId) {
    // Back from the viewer: focus the card that opened it.
    const link = $('grid').querySelector(`a[data-id="${CSS.escape(lastCardId)}"]`);
    lastCardId = null;
    if (link) {
      link.focus({ preventScroll: true });
      link.scrollIntoView({ block: 'center' });
    }
  }
}

// ---------- start ----------

async function init() {
  let report = null;
  try {
    const res = await fetch('./report.json');
    if (!res.ok) throw new Error(`report.json: HTTP ${res.status}`);
    report = await res.json();
  } catch (err) {
    console.error(err);
  }
  avatars = mergeAvatars(catalog, report);
  if (avatars.length === 0) {
    $('count').textContent = 'No converted avatars found. Run "npm run build" to make them.';
  }
  buildGallery();
  for (const id of ['home-link', 'back']) {
    $(id).addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      if (document.body.dataset.view !== 'gallery') navigate(location.pathname);
    });
  }
  // The header's Examples link: from the viewer, back to the gallery without a reload.
  $('examples-link').addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || document.body.dataset.view === 'gallery') return;
    e.preventDefault();
    lastCardId = null; // land on the examples, not on the card that opened the viewer
    navigate(`${location.pathname}#examples`).then(() => $('examples').scrollIntoView());
  });
  addEventListener('popstate', route);
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || document.body.dataset.view !== 'viewer' || e.defaultPrevented) return;
    const t = e.target;
    if (t instanceof HTMLElement && t.closest('input:not([type=range]):not([type=radio]), select, textarea')) return;
    navigate(location.pathname);
  });
  await route();
  document.body.dataset.app = 'ready';
}

init().catch((err) => {
  console.error(err);
  $('count').textContent = `Something went wrong: ${err.message}`;
});
