// 안드로이드 앱(Capacitor) 안이라고 치고 화면을 그려 보는 연기 시험.
// 가짜 플러그인을 깔고 app.js 를 불러와 공유 받기·알림·설정 화면을 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import * as M from '../js/model.js';

function fakeEl() {
  const el = {
    innerHTML: '', textContent: '', value: '', checked: false, disabled: false, dataset: {},
    classList: { add() {}, remove() {} },
    elements: {},
    focus() {}, setSelectionRange() {}, showModal() {}, close() {}, click() {},
    addEventListener() {}, reportValidity: () => true,
    querySelector: () => fakeEl(), querySelectorAll: () => [],
  };
  return el;
}

const appEl = fakeEl();
const dialogEl = fakeEl();
const listeners = {};
const today = M.toISODate(new Date());
const start = M.weekStart(today);

let seeded = M.emptyState();
seeded.ingredients = [
  M.makeIngredient({ name: '두부', qty: 1, unit: '모' }, M.addDays(today, -4)),
  M.makeIngredient({ name: '계란', qty: 10, unit: '개' }, today),
  M.makeIngredient({ name: '만두', location: 'freezer' }, today),
];
seeded.memos = [M.makeMemo('김치찌개 https://youtu.be/abc'), M.makeMemo('<b>마파두부</b>')];
seeded = M.ensureWeek(seeded, start);
seeded = M.setSlot(seeded, start, M.slotKey(M.dayKeyOf(today), 'dinner'), {
  cook: true,
  dishes: [{ id: 'd1', name: '카레', ingredients: [{ name: '감자', qty: 2, unit: '개' }, { name: '<i>당근</i>', qty: 1, unit: '개' }], servings: 2 }],
});
seeded.recipes = { r1: { id: 'r1', name: '카레', servings: 2, minutes: 30, ingredients: [{ name: '감자', qty: 2, unit: '개' }, { name: '카레가루', qty: 100, unit: 'g' }], steps: ['감자를 썬다', '물을 붓고 15분 끓인다'], tips: [], substitutes: [], web: true, sources: [{ url: 'https://example.com/curry', title: '카레 만드는 법' }, { url: 'javascript:alert(1)', title: '나쁜 링크' }], nutrition: { kcal: 520, carbs: 80, protein: 12, fat: 14 } } };
seeded.weeks[start].slots[M.slotKey(M.dayKeyOf(today), 'dinner')].dishes[0].recipeId = 'r1';
seeded.leftovers = [{ id: 'l1', name: '미역국', servings: 2, role: 'soup', madeAt: today, expiresAt: M.addDays(today, 2) }];
seeded.purchases = [{ id: 'p1', date: today, name: '두부', qty: 1, unit: '모', price: 1500 }];
seeded.settings.weeklyBudget = 50000;
seeded.settings.notify = true;
seeded.settings.notifyTime = '08:30';
seeded.shopping = { week: start, items: [{ id: 'b1', name: '감자', qty: 2, unit: '개', section: 'veg', checked: false, dishes: ['카레'], have: '', price: 3000 }] };

globalThis.localStorage = {
  data: { 'sikdan:state': JSON.stringify(seeded) },
  getItem(k) { return this.data[k] ?? null; },
  setItem(k, v) { this.data[k] = v; },
};
globalThis.location = { hash: '#/home', search: '', pathname: '/' };
globalThis.history = { replaceState() {} };
globalThis.window = { addEventListener: (t, fn) => { listeners[t] = fn; } };
globalThis.document = {
  title: '',
  documentElement: { dataset: {}, removeAttribute() {} },
  querySelector: (sel) => (sel === '#app' ? appEl : sel === '#dialog' ? dialogEl : fakeEl()),
  querySelectorAll: () => [],
  createElement: () => fakeEl(),
};
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });

const calls = [];
// 휴대폰에서 고른 헬리오스 사본(지어낸 것). 내일 점심 계획이 하나 있다.
const tomorrow = M.addDays(today, 1);
const helios = {
  picked: true,
  text: '제육볶음',
  data() {
    const snap = { v: 1, at: new Date().toISOString(), date: today, items: { [`agenda?date=${tomorrow}`]: { life: { meals: [{ slot: 'lunch', text: this.text, plan: true }] } } } };
    return gzipSync(JSON.stringify(snap)).toString('base64');
  },
};
globalThis.localStorage.data['sikdan:helios-in'] = JSON.stringify({ linked: true, name: 'snapshot.json.gz' });
globalThis.Capacitor = {
  isNativePlatform: () => true,
  Plugins: {
    Sikdan: {
      takeShare: async () => ({ share: { title: '백종원 김치찌개', text: 'https://youtu.be/kimchi1' } }),
      addListener: async () => {},
      shareText: async () => {},
      copyText: async () => {},
      saveFile: async () => ({ saved: true }),
      googleToken: async () => ({ token: 'tok' }),
      pickFile: async () => ({ name: 'snapshot.json.gz', data: helios.data() }),
      readPicked: async (o) => { calls.push(['readPicked', o.key]); return { name: 'snapshot.json.gz', data: helios.data() }; },
      forgetPicked: async () => { helios.picked = false; },
    },
    LocalNotifications: {
      addListener: async () => {},
      checkPermissions: async () => ({ display: 'granted' }),
      requestPermissions: async () => ({ display: 'granted' }),
      schedule: async (o) => { calls.push(['schedule', o.notifications]); },
      cancel: async (o) => { calls.push(['cancel', o.notifications.length]); },
    },
  },
};

test('앱 안: 공유받은 유튜브 링크가 메모함 입력 칸에, 알림은 정한 시각에 걸림', async () => {
  await import('../js/app.js');
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(location.hash, '#/memo');
  listeners.hashchange();
  assert.ok(appEl.innerHTML.includes('백종원 김치찌개 https://youtu.be/kimchi1'), '공유받은 글이 메모 입력 칸에 없음');
  const sched = calls.find((c) => c[0] === 'schedule');
  assert.ok(sched, '알림을 걸지 않음');
  assert.ok(sched[1].length >= 1);
  for (const n of sched[1]) {
    const at = n.schedule.at;
    assert.equal(at.getHours(), 8);
    assert.equal(at.getMinutes(), 30);
    assert.ok(n.extra.url.startsWith('./#/'));
  }
  assert.ok(calls.findIndex((c) => c[0] === 'cancel') < calls.findIndex((c) => c[0] === 'schedule'), '예전 알림을 먼저 지우지 않음');
});

test('앱 안: 설정에 알림 시각과 휴대폰 구글 계정 연결 안내', () => {
  location.hash = '#/settings';
  listeners.hashchange();
  const html = appEl.innerHTML;
  for (const text of ['알림 시각', 'value="08:30"', '휴대폰에 로그인된 구글 계정', 'ANDROID.md', '정한 시각에 휴대폰 알림']) {
    assert.ok(html.includes(text), `설정 화면에 "${text}" 없음`);
  }
  assert.match(html, /<label hidden>구글 클라이언트 ID/);
});

test('앱 안: 한 번 고른 헬리오스 파일을 앱을 열 때 다시 읽어 식단표에 넣음', async () => {
  for (let i = 0; i < 40 && !JSON.parse(localStorage.data['sikdan:helios-in']).readAt; i++) await new Promise((r) => setTimeout(r, 25));
  assert.deepEqual(calls.filter((c) => c[0] === 'readPicked'), [['readPicked', 'helios']]);
  const saved = JSON.parse(localStorage.data['sikdan:state']);
  const slot = saved.weeks[M.weekStart(tomorrow)].slots[M.slotKey(M.dayKeyOf(tomorrow), 'lunch')];
  assert.deepEqual(slot.dishes.map((d) => d.name), ['제육볶음']);
  assert.equal(JSON.parse(localStorage.data['sikdan:helios-in']).error, '');
  globalThis.__sikdan.openHeliosIn();
  for (const text of ['지금 가져오기', '연결 끊기', '덮어쓰지 않고 물어봐요']) assert.ok(dialogEl.innerHTML.includes(text), `가져오기 창에 "${text}" 없음`);
});
