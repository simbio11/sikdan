// 안드로이드 앱 쪽: 알림 계획 계산, 앱 연결(js/native.js), 앱 껍데기 설정 파일
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as M from '../js/model.js';
import * as NATIVE from '../js/native.js';

function loadAlerts() {
  const ctx = { globalThis: {} };
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../js/alerts.js', import.meta.url), 'utf8'), ctx);
  return ctx;
}

test('알림 계획: 앞으로 7일 동안 정한 시각에, 지난 시각은 빼고', () => {
  const { sikdanAlertPlan, sikdanAlertPlanIds } = loadAlerts();
  const s = M.emptyState();
  s.settings.checkupDay = 'sun';
  s.ingredients = [M.makeIngredient({ name: '두부', expiresAt: '2026-12-15' }, '2026-12-14')];
  // 2026-12-14(월) 오전 8시: 오늘 9시 알림(내일까지인 두부)이 들어간다
  const morning = new Date(2026, 11, 14, 8, 0);
  const plan = [...sikdanAlertPlan(s, morning, { time: '09:00' })];
  const first = plan[0];
  assert.equal(first.day, '2026-12-14');
  assert.equal(first.kind, 'expiry');
  assert.equal(new Date(first.at).getHours(), 9);
  assert.equal(first.id, 2000);
  // 일요일(12-20) 식단 계획 알림, id 는 날짜 순번 6
  const sun = plan.find((a) => a.kind === 'checkup');
  assert.equal(sun.day, '2026-12-20');
  assert.equal(sun.id, 2060);
  assert.equal(sun.url, './#/checkup');
  // 같은 날 오전 10시면 오늘 것은 지나서 빠진다
  const late = [...sikdanAlertPlan(s, new Date(2026, 11, 14, 10, 0), { time: '09:00' })];
  assert.ok(!late.some((a) => a.day === '2026-12-14'));
  assert.ok(late.some((a) => a.day === '2026-12-15' && a.kind === 'expiry'));
  // 시각을 바꾸면 그 시각에, 이상한 값이면 9시
  assert.equal(new Date(sikdanAlertPlan(s, morning, { time: '07:30' })[0].at).getMinutes(), 30);
  assert.equal(new Date(sikdanAlertPlan(s, morning, { time: '아침' })[0].at).getHours(), 9);
  // 지울 id 는 계획 id 를 모두 덮는다
  const ids = new Set(sikdanAlertPlanIds(7));
  assert.equal(ids.size, 70);
  for (const a of plan) assert.ok(ids.has(a.id));
  assert.deepEqual([...sikdanAlertPlan(null, morning, {})], []);
});

test('앱 연결: 웹에서는 아무것도 하지 않음, 타이머 알림 번호', () => {
  assert.equal(NATIVE.isNative(), false);
  assert.equal(NATIVE.has('notify'), false);
  assert.equal(NATIVE.has('drive'), false);
  const a = NATIVE.timerNoticeId('tm_abc');
  assert.equal(a, NATIVE.timerNoticeId('tm_abc'));
  assert.notEqual(a, NATIVE.timerNoticeId('tm_abd'));
  assert.ok(a >= 100000 && a < 200000, '계획 알림(2000번대)과 겹치면 안 됨');
});

test('앱 연결: 앱 안에서는 플러그인을 부름', async () => {
  const calls = [];
  globalThis.Capacitor = {
    isNativePlatform: () => true,
    Plugins: {
      Sikdan: {
        googleToken: async (o) => { calls.push(['token', o]); return { token: 'tok' }; },
        saveFile: async (o) => { calls.push(['save', o.name]); return { saved: true }; },
        shareText: async () => {},
        copyText: async () => {},
        takeShare: async () => ({ share: { title: '김치찌개 황금레시피', text: 'https://youtu.be/xyz' } }),
        addListener: async () => {},
      },
      LocalNotifications: {
        schedule: async (o) => { calls.push(['schedule', o.notifications.length]); },
        cancel: async (o) => { calls.push(['cancel', o.notifications.length]); },
        checkPermissions: async () => ({ display: 'granted' }),
      },
    },
  };
  try {
    assert.equal(NATIVE.isNative(), true);
    assert.ok(NATIVE.has('drive') && NATIVE.has('notify') && NATIVE.has('save'));
    const t = await NATIVE.googleToken({ interactive: true });
    assert.equal(t.token, 'tok');
    assert.ok(t.expiresAt > Date.now());
    assert.equal(await NATIVE.saveFile('a.json', '{}'), true);
    const share = await NATIVE.initShare(() => {});
    assert.equal(M.shareToText(share), '김치찌개 황금레시피 https://youtu.be/xyz');
    await NATIVE.scheduleAlerts([{ id: 2000, title: 't', body: 'b', url: './#/', at: Date.now() + 1000 }], [2000, 2001]);
    assert.deepEqual(calls.slice(-2), [['cancel', 2], ['schedule', 1]]);
    globalThis.Capacitor.Plugins.Sikdan.googleToken = async () => { throw new Error('구글 클라우드에 이 앱을 먼저 등록해야 해요'); };
    await assert.rejects(() => NATIVE.googleToken(), (e) => e.code === 'auth' && /등록/.test(e.message));
  } finally {
    delete globalThis.Capacitor;
  }
});

test('안드로이드 앱 껍데기: 앱 ID·공유 받기·웹 파일 복사 목록이 맞음', () => {
  const cfg = JSON.parse(fs.readFileSync(new URL('../android-app/capacitor.config.json', import.meta.url), 'utf8'));
  assert.equal(cfg.appId, 'io.github.simbio11.sikdan');
  assert.equal(cfg.webDir, 'www');
  const manifest = fs.readFileSync(new URL('../android-app/android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
  assert.match(manifest, /android\.intent\.action\.SEND/);
  assert.match(manifest, /text\/plain/);
  assert.match(manifest, /fileprovider/);
  const gradle = fs.readFileSync(new URL('../android-app/android/app/build.gradle', import.meta.url), 'utf8');
  assert.match(gradle, /applicationId "io\.github\.simbio11\.sikdan"/);
  const java = fs.readFileSync(new URL('../android-app/android/app/src/main/java/io/github/simbio11/sikdan/SikdanPlugin.java', import.meta.url), 'utf8');
  for (const m of ['takeShare', 'shareText', 'copyText', 'saveFile', 'googleToken']) {
    assert.match(java, new RegExp(`public void ${m}\\(PluginCall call\\)`), `${m} 가 앱에 없음`);
  }
  // 앱에 넣는 웹 파일이 다 있는지 (index.html 이 부르는 파일 포함)
  const copy = fs.readFileSync(new URL('../android-app/scripts/copy-web.mjs', import.meta.url), 'utf8');
  for (const f of ['index.html', 'styles.css', 'js', 'icons']) assert.ok(copy.includes(`'${f}'`), `${f} 를 앱에 안 넣음`);
  assert.ok(fs.existsSync(new URL('../android-app/android/app/src/main/res/drawable-mdpi/ic_stat_sikdan.png', import.meta.url)), '알림 아이콘 없음');
});
