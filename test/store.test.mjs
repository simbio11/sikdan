import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, memoryBackend, exportBackup, importBackup } from '../js/store.js';
import { makeIngredient } from '../js/model.js';

test('store: 불러오기, 바꾸기, 저장, 다시 불러오기', async () => {
  const backend = memoryBackend();
  const store = createStore(backend);
  await store.init();
  let seen = 0;
  store.subscribe(() => seen++);
  await store.update((s) => ({
    ...s,
    ingredients: [makeIngredient({ name: '두부', qty: 1, unit: '모' }, '2026-12-11')],
  }));
  assert.equal(seen, 1);
  assert.equal(store.get().ingredients.length, 1);

  const again = createStore(backend);
  await again.init();
  assert.equal(again.get().ingredients[0].name, '두부');
});

test('store: 저장소가 망가져도 빈 상태로 시작', async () => {
  const broken = { load: async () => { throw new Error('x'); }, save: async () => {} };
  const store = createStore(broken);
  const s = await store.init();
  assert.deepEqual(s.ingredients, []);
});

test('backup: 키는 기본으로 빼고, 가져올 때 지금 키 유지', async () => {
  const store = createStore(memoryBackend());
  await store.init();
  await store.update((s) => ({ ...s, settings: { ...s.settings, aiKey: 'secret' }, memos: [{ id: 'm', title: '카레' }] }));
  const text = exportBackup(store.get());
  assert.ok(!text.includes('secret'));
  const restored = importBackup(text, store.get());
  assert.equal(restored.memos[0].title, '카레');
  assert.equal(restored.settings.aiKey, 'secret');
  assert.ok(exportBackup(store.get(), { includeKey: true }).includes('secret'));
});

test('backup: 엉뚱한 파일은 거절', () => {
  assert.throws(() => importBackup('{"hello":1}', null), /백업 파일이 아니에요/);
  assert.throws(() => importBackup('not json', null));
});

test('store: 고칠 때마다 updatedAt, 받아 온 기록은 시각을 그대로', async () => {
  const backend = memoryBackend();
  const store = createStore(backend);
  await store.init();
  assert.equal(store.get().updatedAt, undefined);
  await store.update((s) => ({ ...s, memos: [] }));
  const first = store.get().updatedAt;
  assert.match(first, /^\d{4}-\d{2}-\d{2}T/);
  const pulled = { ...store.get(), updatedAt: '2020-01-01T00:00:00.000Z' };
  await store.replace(pulled, { keepStamp: true });
  assert.equal(store.get().updatedAt, '2020-01-01T00:00:00.000Z');
  assert.equal((await backend.load()).updatedAt, '2020-01-01T00:00:00.000Z');
});
