import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/model.js';
import * as S from '../js/sync.js';

test('looksLikeClientId', () => {
  assert.ok(S.looksLikeClientId('123456789-abc123def.apps.googleusercontent.com'));
  assert.ok(!S.looksLikeClientId(''));
  assert.ok(!S.looksLikeClientId('AIzaSyD-somekey'));
});

test('toRemote·fromRemote: 기기 설정은 올리지 않고, 받을 때 이 기기 값을 지킴', () => {
  const s = M.emptyState();
  s.settings.aiKey = 'secret';
  s.settings.googleClientId = '1-a.apps.googleusercontent.com';
  s.settings.people = 3;
  s.updatedAt = '2026-12-11T08:00:00.000Z';
  const text = S.toRemote(s);
  assert.ok(!text.includes('secret'));
  assert.ok(!text.includes('googleusercontent'));
  const local = M.emptyState();
  local.settings.aiKey = 'mine';
  local.settings.driveAuto = false;
  const back = S.fromRemote(text, local);
  assert.equal(back.settings.people, 3);
  assert.equal(back.settings.aiKey, 'mine');
  assert.equal(back.settings.driveAuto, false);
  assert.equal(back.updatedAt, '2026-12-11T08:00:00.000Z');
  assert.throws(() => S.fromRemote('not json', local), /읽지 못했어요/);
  assert.throws(() => S.fromRemote('{"app":"other"}', local), /식단 앱 기록이 아니에요/);
  assert.throws(() => S.fromRemote('{"app":"sikdan","state":{}}', local), /식단 앱 기록이 아니에요/);
});

test('decide: 올릴지 받을지', () => {
  const t1 = '2026-12-11T01:00:00Z';
  const t2 = '2026-12-11T02:00:00Z';
  const t3 = '2026-12-11T03:00:00Z';
  assert.deepEqual(S.decide({ local: t1, remote: null, hasRemote: false, lastSynced: null }), { action: 'push', conflict: false });
  assert.deepEqual(S.decide({ local: null, remote: null, hasRemote: false, lastSynced: null }), { action: 'none', conflict: false });
  // 새 기기(아무것도 안 고침)는 받음
  assert.deepEqual(S.decide({ local: null, remote: t1, hasRemote: true, lastSynced: null }), { action: 'pull', conflict: false });
  // 기기 기록이 사라졌으면 전에 맞춘 적이 있어도 받음
  assert.deepEqual(S.decide({ local: null, remote: t1, hasRemote: true, lastSynced: t1 }), { action: 'pull', conflict: false });
  // 양쪽이 같으면 어디까지 맞췄는지 몰라도 그대로
  assert.deepEqual(S.decide({ local: t1, remote: t1, hasRemote: true, lastSynced: null }), { action: 'none', conflict: false });
  assert.deepEqual(S.decide({ local: t2, remote: t2, hasRemote: true, lastSynced: t1 }), { action: 'none', conflict: false });
  // 새 기기인데 양쪽에 다른 기록이 있으면 물어봄
  assert.equal(S.decide({ local: t2, remote: t1, hasRemote: true, lastSynced: null }).action, 'ask');
  assert.deepEqual(S.decide({ local: t1, remote: t1, hasRemote: true, lastSynced: t1 }), { action: 'none', conflict: false });
  assert.deepEqual(S.decide({ local: t2, remote: t1, hasRemote: true, lastSynced: t1 }), { action: 'push', conflict: false });
  assert.deepEqual(S.decide({ local: t1, remote: t2, hasRemote: true, lastSynced: t1 }), { action: 'pull', conflict: false });
  // 둘 다 고쳤으면 나중 것이 이김
  assert.deepEqual(S.decide({ local: t3, remote: t2, hasRemote: true, lastSynced: t1 }), { action: 'push', conflict: true });
  assert.deepEqual(S.decide({ local: t2, remote: t3, hasRemote: true, lastSynced: t1 }), { action: 'pull', conflict: true });
});

// 드라이브 흉내: appDataFolder 에 파일 하나
function fakeDrive(initial = null) {
  const files = initial ? [{ id: 'f1', content: initial }] : [];
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', auth: init.headers?.Authorization });
    const json = (o) => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });
    if (init.headers?.Authorization !== 'Bearer tok') return { ok: false, status: 401 };
    if (url.startsWith('https://www.googleapis.com/drive/v3/files?')) {
      assert.match(url, /spaces=appDataFolder/);
      return json({ files: files.map((f) => ({ id: f.id })) });
    }
    if (url.includes('alt=media')) return { ok: true, status: 200, text: async () => files[0].content };
    if (init.method === 'POST') {
      assert.match(url, /uploadType=multipart/);
      assert.match(init.body, /"parents":\["appDataFolder"\]/);
      const content = init.body.split('\r\n\r\n')[2].split('\r\n--')[0];
      files.push({ id: 'new1', content });
      return json({ id: 'new1' });
    }
    if (init.method === 'PATCH') {
      files[0].content = init.body;
      return json({ id: files[0].id });
    }
    return { ok: false, status: 404 };
  };
  return { files, calls, fetchImpl };
}

test('syncOnce: 처음이면 새 파일을 만들어 올림', async () => {
  const drive = fakeDrive();
  const s = M.emptyState();
  s.settings.aiKey = 'secret';
  s.updatedAt = '2026-12-11T01:00:00Z';
  const r = await S.syncOnce({ state: s, token: 'tok', fetchImpl: drive.fetchImpl });
  assert.equal(r.action, 'push');
  assert.equal(r.fileId, 'new1');
  assert.equal(r.lastSynced, s.updatedAt);
  assert.equal(drive.files.length, 1);
  assert.ok(!drive.files[0].content.includes('secret'));
  assert.equal(JSON.parse(drive.files[0].content).state.updatedAt, s.updatedAt);
});

test('syncOnce: 다른 기기에서 고친 기록을 받아 옴', async () => {
  const remote = M.emptyState();
  remote.ingredients = [M.makeIngredient({ name: '두부' }, '2026-12-11')];
  remote.updatedAt = '2026-12-11T05:00:00Z';
  const drive = fakeDrive(S.toRemote(remote));
  const local = M.emptyState();
  local.settings.aiKey = 'mine';
  local.updatedAt = '2026-12-11T01:00:00Z';
  const r = await S.syncOnce({ state: local, token: 'tok', lastSynced: '2026-12-11T01:00:00Z', fetchImpl: drive.fetchImpl });
  assert.equal(r.action, 'pull');
  assert.equal(r.state.ingredients[0].name, '두부');
  assert.equal(r.state.settings.aiKey, 'mine');
  assert.equal(r.lastSynced, '2026-12-11T05:00:00Z');
});

test('syncOnce: 새 기기에 다른 기록이 있으면 물어보고, 고른 대로 함', async () => {
  const remote = M.emptyState();
  remote.updatedAt = '2026-12-11T05:00:00Z';
  const drive = fakeDrive(S.toRemote(remote));
  const local = M.emptyState();
  local.people = 1;
  local.updatedAt = '2026-12-11T06:00:00Z';
  const ask = await S.syncOnce({ state: local, token: 'tok', fetchImpl: drive.fetchImpl });
  assert.equal(ask.action, 'ask');
  assert.equal(ask.remoteUpdatedAt, '2026-12-11T05:00:00Z');
  const pushed = await S.syncOnce({ state: local, token: 'tok', choice: 'push', fetchImpl: drive.fetchImpl });
  assert.equal(pushed.action, 'push');
  assert.equal(JSON.parse(drive.files[0].content).state.updatedAt, '2026-12-11T06:00:00Z');
  assert.ok(drive.calls.some((c) => c.method === 'PATCH'));
});

test('syncOnce: 로그인이 끝나면 auth 오류', async () => {
  const drive = fakeDrive();
  await assert.rejects(S.syncOnce({ state: M.emptyState(), token: 'old', fetchImpl: drive.fetchImpl }), (e) => e.code === 'auth');
});
