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

test('store: 기록이 없는 것과 읽지 못한 것은 다르다', async () => {
  const first = createStore(memoryBackend());
  assert.deepEqual((await first.init()).ingredients, []);
  assert.equal(first.isFresh(), true);

  const saved = [];
  let broken = true;
  const store = createStore({
    load: async () => { if (broken) throw new Error('x'); return { ingredients: [{ id: 'i1', name: '두부' }] }; },
    save: async (s) => { saved.push(s); },
  });
  await assert.rejects(store.init(), /x/);
  assert.throws(() => store.update((s) => s), /읽기 전에는/);
  assert.equal(await store.retrySave(), false);
  assert.equal(saved.length, 0, '읽지 못했는데 저장함');
  broken = false;
  await store.init();
  assert.equal(store.isFresh(), false);
  await store.update((s) => ({ ...s, memos: [{ id: 'm' }] }));
  assert.equal(saved[0].ingredients[0].name, '두부');
});

test('store: 기록이 아닌 것이 들어 있거나 끝내 답이 없으면 읽기 실패', async () => {
  for (const junk of ['', 'x', 0, [], {}, { hello: 1 }]) {
    await assert.rejects(createStore({ load: async () => junk, save: async () => {} }).init(), /식단 기록이 아니에요/);
  }
  const hang = createStore({ load: () => new Promise(() => {}), save: async () => {} }, { timeout: 20 });
  await assert.rejects(hang.init(), /답하지 않아요/);
});

test('store: 저장에 실패하면 알리고, 다음 저장이 되면 빠진 것 없이 들어간다', async () => {
  const backend = memoryBackend();
  const ok = backend.save;
  const store = createStore(backend, { timeout: 20 });
  await store.init();
  const seen = [];
  store.onSave(() => { throw new Error('화면 오류'); });
  store.onSave((e) => seen.push(e && e.message));
  const quiet = console.error;
  console.error = () => {};
  backend.save = async () => { throw new Error('full'); };
  assert.equal(await store.update((s) => ({ ...s, memos: [{ id: 'a' }] })), false);
  assert.equal(store.saveError().message, 'full');
  backend.save = () => new Promise(() => {});
  assert.equal(await store.update((s) => ({ ...s, memos: [{ id: 'b' }, ...s.memos] })), false);
  backend.save = ok;
  assert.equal(await store.retrySave(), true);
  console.error = quiet;
  assert.equal(store.saveError(), null);
  assert.deepEqual(seen, ['full', '저장소가 답하지 않아요.', null]);
  assert.deepEqual((await backend.load()).memos.map((m) => m.id), ['b', 'a']);
});

test('store: 화면을 그리다 오류가 나도 고친 것은 저장된다', async () => {
  const backend = memoryBackend();
  const store = createStore(backend);
  await store.init();
  store.subscribe(() => { throw new Error('화면 오류'); });
  assert.throws(() => store.update((s) => ({ ...s, memos: [{ id: 'a' }] })), /화면 오류/);
  await store.flush();
  assert.equal((await backend.load()).memos[0].id, 'a');
});

test('store: 읽지 못한 뒤 대신 쓸 것을 고르면 그때부터 저장한다', async () => {
  const saved = [];
  const broken = () => createStore({ load: async () => { throw new Error('x'); }, save: async (s) => { saved.push(s); } });
  const blank = broken();
  await assert.rejects(blank.init());
  await blank.startWith();
  assert.equal(saved.length, 0, '빈 기록은 고치기 전까지 저장하지 않음');
  await blank.update((s) => ({ ...s, memos: [{ id: 'm' }] }));
  assert.equal(saved.length, 1);
  const restored = broken();
  await assert.rejects(restored.init());
  await restored.startWith({ memos: [{ id: 'old' }] });
  assert.equal(saved[1].memos[0].id, 'old');
  assert.ok(saved[1].updatedAt);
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
