// 기록 지키기: 불러오기·저장·동기화가 실패해도 원래 기록이 빈 기록으로 덮어써지지 않는지 앱을 통째로 띄워 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/model.js';
import * as S from '../js/sync.js';
import { exportBackup } from '../js/store.js';
import { fakeIndexedDB, openApp, tick } from './fake-app.mjs';

const today = M.toISODate(new Date());

function record(names = ['두부', '계란'], updatedAt = '2026-12-20T01:00:00.000Z') {
  const s = M.emptyState();
  s.ingredients = names.map((name) => M.makeIngredient({ name }, today));
  s.updatedAt = updatedAt;
  return s;
}

const names = (s) => s.ingredients.map((i) => i.name);

// 메모 하나 적기(화면에서 하는 가장 흔한 고치기)
async function writeMemo(app, text) {
  app.go('memo');
  app.$('#memo-text').value = text;
  app.$('#memo-add').onclick?.();
  await tick();
}

test('불러오기에 실패한 날 앱을 열고 고쳐도 원래 기록은 그대로', async () => {
  const idb = fakeIndexedDB({ state: record() });
  idb.fail.get = 'error';
  const app = await openApp({ idb });
  await writeMemo(app, '김치찌개');
  assert.deepEqual(names(idb.data.state), ['두부', '계란'], '원래 재료가 지워짐');
});

test('읽지 못하면 이유를 보여 주고, 다시 시도해서 읽히면 원래 기록이 열림', async () => {
  const idb = fakeIndexedDB({ state: record() });
  idb.fail.open = 'error';
  const app = await openApp({ idb });
  for (const text of ['기록을 불러오지 못했어요', '지우거나 바꾸지 않았어요', '다시 시도', 'UnknownError']) assert.ok(app.html().includes(text), `"${text}" 없음`);
  assert.ok(!app.html().includes('빈 기록으로 시작'), '다시 시도해 보기 전에 새로 시작하는 버튼이 보임');
  app.go('fridge');
  assert.ok(app.html().includes('기록을 불러오지 못했어요'), '다른 화면으로 넘어감');
  app.$('#load-retry').onclick();
  await tick();
  assert.ok(app.html().includes('빈 기록으로 시작') && app.html().includes('백업 불러오기'));
  idb.fail.open = null;
  app.$('#load-retry').onclick();
  await tick();
  app.go('fridge');
  assert.ok(app.html().includes('두부') && app.html().includes('계란'));
  await writeMemo(app, '김치찌개');
  assert.deepEqual(names(idb.data.state), ['두부', '계란']);
  assert.equal(idb.data.state.memos[0].title, '김치찌개');
});

test('처음 쓰는 기기는 실패 안내 없이 바로 열리고 저장됨', async () => {
  const idb = fakeIndexedDB({});
  const app = await openApp({ idb });
  assert.ok(app.html().includes('이번 주 식단') && !app.html().includes('불러오지 못했어요'));
  await writeMemo(app, '김치찌개');
  assert.equal(idb.data.state.memos[0].title, '김치찌개');
});

test('끝내 읽지 못할 때: 확인을 누른 경우에만 백업이나 빈 기록으로 바뀜', async () => {
  const idb = fakeIndexedDB({ state: record() });
  idb.fail.get = 'error';
  let yes = false;
  const asked = [];
  const app = await openApp({ idb, local: { 'sikdan:sync': '{"lastSynced":"2026-12-20T01:00:00.000Z"}' }, confirm: (q) => { asked.push(q); return yes; } });
  app.$('#load-retry').onclick();
  await tick();
  const backup = { text: async () => exportBackup(record(['두부', '감자', '양파'])) };
  app.$('#load-blank').onclick();
  await app.$('#load-restore').onchange({ target: { files: [backup] } });
  assert.equal(asked.length, 2);
  assert.match(asked[1], /재료 3개/);
  await tick();
  assert.deepEqual(names(idb.data.state), ['두부', '계란'], '취소했는데 바뀜');
  yes = true;
  await app.$('#load-restore').onchange({ target: { files: [backup] } });
  await tick();
  assert.deepEqual(names(idb.data.state), ['두부', '감자', '양파']);
  assert.equal(JSON.parse(app.local['sikdan:sync']).lastSynced, null, '드라이브와 처음 맞추는 기기로 봐야 함');
});

test('저장 공간이 모자라 저장이 취소되면 화면에 남고, 다시 저장하면 다 들어감', async () => {
  const idb = fakeIndexedDB({ state: record() });
  const app = await openApp({ idb });
  const banner = app.$('#save-banner');
  idb.fail.put = 'quota';
  await writeMemo(app, '카레');
  assert.equal(idb.data.state.memos.length, 0);
  assert.equal(banner.hidden, false);
  assert.ok(banner.innerHTML.includes('저장하지 못했어요') && banner.innerHTML.includes('저장 공간이 모자라요'));
  assert.ok(app.$('#toast').textContent.includes('저장하지 못했어요'));
  await writeMemo(app, '된장국');
  idb.fail.put = null;
  await app.$('#save-retry').onclick();
  assert.deepEqual(idb.data.state.memos.map((m) => m.title), ['된장국', '카레']);
  assert.equal(banner.hidden, true);
});

test('설정에서 백업을 불러오기 전에 두 기록에 든 것을 보여 줌', async () => {
  const idb = fakeIndexedDB({ state: record() });
  const asked = [];
  const app = await openApp({ idb, hash: '#/settings', confirm: (q) => { asked.push(q); return false; } });
  await app.$('#restore').onchange({ target: { files: [{ text: async () => exportBackup(M.emptyState()) }] } });
  assert.match(asked[0], /백업 파일: 비어 있음\n지금 기록: 재료 2개/);
  assert.deepEqual(names(idb.data.state), ['두부', '계란']);
});

// 드라이브 흉내: 기록 파일 하나
function fakeDrive(state) {
  const drive = { state: JSON.parse(S.toRemote(state)).state, pushes: 0 };
  drive.fetch = async (url, init = {}) => {
    const json = (o) => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });
    if (String(url).includes('files?spaces')) return json({ files: [{ id: 'f1' }] });
    if (String(url).includes('alt=media')) return { ok: true, status: 200, text: async () => JSON.stringify({ app: 'sikdan', state: drive.state }) };
    if (init.method === 'PATCH') {
      drive.state = JSON.parse(init.body).state;
      drive.pushes++;
      return json({ id: 'f1' });
    }
    return { ok: false, status: 404 };
  };
  return drive;
}

// 드라이브에 연결해 둔 안드로이드 앱(앱을 열면 저절로 맞춘다)
const phone = () => ({
  Sikdan: { takeShare: async () => ({}), addListener: async () => {}, googleToken: async () => ({ token: 'tok' }) },
});
const linked = (lastSynced) => ({ 'sikdan:native-drive': '1', 'sikdan:sync': JSON.stringify({ lastSynced }) });
const AFTER_SYNC = 4300; // 고친 뒤 자동으로 올리기까지 4초

test('불러오기에 실패한 날 고친 것이 드라이브 기록을 덮어쓰지 않음', async () => {
  const mine = record();
  const idb = fakeIndexedDB({ state: mine });
  idb.fail.get = 'error';
  const drive = fakeDrive(mine);
  const app = await openApp({ idb, plugins: phone(), local: linked(mine.updatedAt), fetchImpl: drive.fetch });
  await writeMemo(app, '김치찌개');
  await tick(AFTER_SYNC);
  assert.deepEqual(names(drive.state), ['두부', '계란'], '드라이브 재료가 지워짐');
});

test('기기 기록이 통째로 사라졌으면(맞춘 적은 있음) 드라이브 것을 받아 온다', async () => {
  const mine = record();
  const idb = fakeIndexedDB({});
  const drive = fakeDrive(mine);
  const app = await openApp({ idb, plugins: phone(), local: linked(mine.updatedAt), fetchImpl: drive.fetch });
  await tick(100);
  await writeMemo(app, '김치찌개');
  await tick(AFTER_SYNC);
  assert.deepEqual(names(drive.state), ['두부', '계란'], '드라이브 재료가 지워짐');
  assert.deepEqual(names(idb.data.state), ['두부', '계란'], '드라이브 기록을 받지 않음');
});

test('저장이 안 된 채 올렸으면, 다시 열었을 때 예전 기록이 새 드라이브 기록을 덮어쓰지 않음', async () => {
  const mine = record();
  const idb = fakeIndexedDB({ state: mine });
  const drive = fakeDrive(mine);
  const local = linked(mine.updatedAt);
  const app = await openApp({ idb, plugins: phone(), local, fetchImpl: drive.fetch });
  await tick(100);
  idb.fail.put = 'error';
  await writeMemo(app, '김치찌개');
  await tick(AFTER_SYNC);
  assert.equal(drive.state.memos.length, 1, '저장은 못 했어도 드라이브에는 올라감');
  idb.fail.put = null;
  await openApp({ idb, plugins: phone(), local, fetchImpl: drive.fetch });
  await tick(200);
  assert.equal(drive.state.memos.length, 1, '예전 기록이 드라이브의 새 메모를 지움');
  assert.equal(idb.data.state.memos.length, 1, '드라이브의 새 메모를 받지 않음');
});

test('기록이 사라진 뒤 먼저 적은 것이 있으면, 올리지 않고 어느 쪽을 남길지 물음', async () => {
  const mine = record();
  const idb = fakeIndexedDB({});
  const drive = fakeDrive(mine);
  let online = false;
  const app = await openApp({
    idb, plugins: phone(), local: linked(mine.updatedAt),
    fetchImpl: async (...a) => { if (!online) throw new Error('offline'); return drive.fetch(...a); },
  });
  await writeMemo(app, '김치찌개');
  online = true;
  app.fire('visibilitychange');
  await tick(100);
  assert.equal(drive.pushes, 0);
  const html = app.$('#dialog').innerHTML;
  assert.ok(html.includes('어느 기록을 남길까요') && html.includes('재료 2개') && html.includes('메모 1개'), '두 기록에 든 것을 안 보여 줌');
});

test('드라이브 기록을 받았는데 저장이 안 됐으면, 다시 열었을 때 예전 기록을 올리지 않음', async () => {
  const mine = record();
  const idb = fakeIndexedDB({ state: mine });
  const drive = fakeDrive(record(['두부', '계란', '감자'], '2026-12-21T01:00:00.000Z'));
  const local = linked(mine.updatedAt);
  idb.fail.put = 'quota';
  const app = await openApp({ idb, plugins: phone(), local, fetchImpl: drive.fetch });
  await tick(100);
  app.go('fridge');
  assert.ok(app.html().includes('감자'));
  assert.equal(JSON.parse(local['sikdan:sync']).lastSynced, mine.updatedAt);
  idb.fail.put = null;
  await openApp({ idb, plugins: phone(), local, fetchImpl: drive.fetch });
  await tick(100);
  assert.equal(drive.pushes, 0);
  assert.deepEqual(names(idb.data.state), ['두부', '계란', '감자']);
  assert.equal(JSON.parse(local['sikdan:sync']).lastSynced, '2026-12-21T01:00:00.000Z');
});
