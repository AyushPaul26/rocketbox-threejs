// Tests for the showcase helpers: node --test demo/avatars.test.mjs

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterAvatars, groupMorphs, mergeAvatars, morphLabel, resolveRequest, snippet } from './avatars.js';

const catalog = [
  { id: 'Female_Adult_01', category: 'adults', gender: 'female', age: 'adult', profession: null },
  { id: 'Male_Child_01', category: 'children', gender: 'male', age: 'child', profession: null },
  { id: 'Police_Male_01', category: 'professions', gender: 'male', age: 'adult', profession: 'Police' },
];
const lods = (...names) => Object.fromEntries(names.map((n) => [n, { file: `x.${n}.glb` }]));
const report = {
  avatars: [
    { name: 'Police_Male_01', category: 'Professions', lods: lods('mid', 'low') },
    { name: 'Female_Adult_01', category: 'Adults', lods: lods('high', 'mid', 'low', 'full') },
    { name: 'Chef_Female_09', category: 'Professions', lods: lods('low') },
  ],
};

test('mergeAvatars keeps only converted avatars, in catalogue order, with metadata', () => {
  const avatars = mergeAvatars(catalog, report);
  assert.deepEqual(avatars.map((a) => a.id), ['Female_Adult_01', 'Police_Male_01', 'Chef_Female_09']);
  assert.equal(avatars[1].profession, 'Police');
  assert.deepEqual(avatars[0].lods, ['high', 'mid', 'low', 'full']);
  // Not in the catalogue: guessed from the name.
  assert.deepEqual(
    { gender: avatars[2].gender, profession: avatars[2].profession, category: avatars[2].category },
    { gender: 'female', profession: 'Chef', category: 'professions' },
  );
  assert.deepEqual(mergeAvatars(catalog, null), []);
});

test('filterAvatars matches facets and every search word', () => {
  const avatars = mergeAvatars(catalog, report);
  assert.deepEqual(filterAvatars(avatars, { gender: 'male' }).map((a) => a.id), ['Police_Male_01']);
  assert.deepEqual(filterAvatars(avatars, { q: 'police male' }).map((a) => a.id), ['Police_Male_01']);
  assert.deepEqual(filterAvatars(avatars, { q: 'police female' }), []);
  assert.equal(filterAvatars(avatars, { q: '', profession: '' }).length, 3);
  assert.deepEqual(filterAvatars(avatars, { profession: 'none' }).map((a) => a.id), ['Female_Adult_01']);
  assert.deepEqual(filterAvatars(avatars, { profession: 'Chef' }).map((a) => a.id), ['Chef_Female_09']);
  assert.deepEqual(filterAvatars(avatars, { age: 'child' }), []);
});

test('resolveRequest falls back for unknown avatars and levels', () => {
  const avatars = mergeAvatars(catalog, report);
  assert.deepEqual(resolveRequest(avatars, 'Nope', 'mid'), { avatar: null, lod: null });
  assert.equal(resolveRequest(avatars, 'Female_Adult_01', 'zzz').lod, 'mid');
  assert.equal(resolveRequest(avatars, 'Female_Adult_01', 'full').lod, 'full');
  assert.equal(resolveRequest(avatars, 'Chef_Female_09', null).lod, 'low');
});

test('morph names group and read as labels', () => {
  assert.equal(morphLabel('AK_25_JawOpen'), 'Jaw open');
  assert.equal(morphLabel('AA_VI_10_aa'), 'aa');
  assert.equal(morphLabel('SR_01_Cheek_Puff_Left'), 'Cheek puff left');
  const groups = groupMorphs(['AK_25_JawOpen', 'AA_VI_13_O', '_Neutral', 'AU_01_InnerBrowRaiser']);
  assert.deepEqual(groups.map((g) => [g.key, g.names]), [
    ['visemes', ['AA_VI_13_O']],
    ['arkit', ['AK_25_JawOpen']],
    ['facs', ['AU_01_InnerBrowRaiser']],
  ]);
});

test('snippet uses the typed ref for mid and low, a URL otherwise', () => {
  assert.match(snippet('Male_Adult_01', 'low'), /loadAvatar\(\{ id: 'Male_Adult_01', lod: 'low'/);
  assert.match(snippet('Male_Adult_01', 'high'), /loadAvatar\('\/avatars\/Male_Adult_01\.high\.glb'\)/);
});
