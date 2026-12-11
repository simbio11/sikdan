// 브라우저 없이 화면 코드가 오류 없이 그려지는지 확인하는 연기 시험.
// 작은 가짜 DOM 을 깔고 app.js 를 불러와 모든 화면을 차례로 그린다.
import test from 'node:test';
import assert from 'node:assert/strict';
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
seeded.shopping = { week: start, items: [{ id: 'b1', name: '감자', qty: 2, unit: '개', section: 'veg', checked: false, dishes: ['카레'], have: '' }] };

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
  querySelector: (sel) => (sel === '#app' ? appEl : fakeEl()),
  querySelectorAll: () => [],
  createElement: () => fakeEl(),
};
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });

test('모든 화면이 오류 없이 그려지고 핵심 내용이 보임', async () => {
  await import('../js/app.js');
  await new Promise((r) => setTimeout(r, 20));

  const views = {
    home: ['오늘', '카레', '먼저 쓸 재료', '두부', '주간 점검', '점검 시작', '살 것 1개', '이번 주 만든 요리', '사야 할 것', '감자', '먹고 싶은 것', '김치찌개'],
    fridge: ['한 줄로 넣기', '두부', '계란', '만두', '추정'],
    plan: ['카레', M.weekLabel(start)],
    memo: ['김치찌개', 'i.ytimg.com/vi/abc', '&lt;b&gt;마파두부'],
    shop: ['식단표로 다시 계산', '채소·과일', '감자', '2개'],
    checkup: ['지난주 돌아보기', '1. 지난주 돌아보기'],
    settings: ['기본 인원', '정기점검 요일', 'Google Gemini', '모델', 'AI 연결 시험', '백업 파일 받기', '기기 간 동기화', '구글 클라이언트 ID', 'v0.3'],
  };
  for (const [key, expects] of Object.entries(views)) {
    location.hash = `#/${key}`;
    listeners.hashchange();
    for (const text of expects) assert.ok(appEl.innerHTML.includes(text), `${key} 화면에 "${text}" 없음`);
    if (key === 'memo') assert.ok(!appEl.innerHTML.includes('<b>마파두부</b>'), '메모 글자가 그대로 HTML 로 들어감');
  }
});
