// 브라우저 없이 화면 코드가 오류 없이 그려지는지 확인하는 연기 시험.
// 작은 가짜 DOM 을 깔고 app.js 를 불러와 모든 화면을 차례로 그린다.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/model.js';
import * as K from '../js/kitchen.js';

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
seeded.recipes = { r1: { id: 'r1', name: '카레', servings: 2, minutes: 30, ingredients: [{ name: '감자', qty: 2, unit: '개' }, { name: '카레가루', qty: 100, unit: 'g' }], steps: ['감자를 썬다', '물을 붓고 15분 끓인다'], tips: [], substitutes: [], web: true, sources: [{ url: 'https://example.com/curry', title: '카레 만드는 법' }, { url: 'javascript:alert(1)', title: '나쁜 링크' }], nutrition: { kcal: 520, carbs: 80, protein: 12, fat: 14 }, saved: true, cookedCount: 2, image: 'https://example.com/curry.jpg', imagePage: 'https://example.com/curry', video: { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', id: 'dQw4w9WgXcQ', title: '카레 영상' }, stepImages: [null, 'https://example.com/s2.jpg'], stepTimes: [0, 42] } };
seeded.weeks[start].slots[M.slotKey(M.dayKeyOf(today), 'dinner')].dishes[0].recipeId = 'r1';
seeded.leftovers = [{ id: 'l1', name: '미역국', servings: 2, role: 'soup', madeAt: today, expiresAt: M.addDays(today, 2) }];
seeded.purchases = [{ id: 'p1', date: today, name: '두부', qty: 1, unit: '모', price: 1500 }];
seeded.settings.weeklyBudget = 50000;
seeded.shopping = { week: start, items: [{ id: 'b1', name: '감자', qty: 2, unit: '개', section: 'veg', checked: false, dishes: ['카레'], have: '', price: 3000 }] };

// AI 가 다 짜 둔 식단 계획(알림 확인 전)
const target = K.checkupTarget(today, seeded.settings.checkupDay);
const planKey = M.slotKey('wed', 'dinner');
const planJob = {
  id: 'j1', target, keys: [planKey], memoIds: [], status: 'done', phase: 'done', seen: false,
  draft: { note: '', slots: [{ slot: planKey, dishes: [{ name: '카레', role: 'main', minutes: 30 }, { name: '시금치나물', role: 'side' }] }] },
  recipes: { [K.normName('카레')]: seeded.recipes.r1 }, failed: ['시금치나물'], recipeTotal: 2,
  startedAt: new Date().toISOString(), updatedAt: new Date().toISOString(), finishedAt: new Date().toISOString(),
};
globalThis.localStorage = {
  data: { 'sikdan:state': JSON.stringify(seeded), 'sikdan:planjob': JSON.stringify(planJob) },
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

test('모든 화면이 오류 없이 그려지고 핵심 내용이 보임', async () => {
  await import('../js/app.js');
  await new Promise((r) => setTimeout(r, 20));

  const views = {
    home: ['남은 음식', '미역국', '다음 끼니에 넣기', 'kcal', '오늘', '카레', '먼저 쓸 재료', '두부', '식단 계획', '계획 시작', '살 것 1개', '이번 주 만든 요리', '사야 할 것', '감자', '먹고 싶은 것', '김치찌개', '레시피 보관함', '만들어 본 레시피 1개'],
    fridge: ['사진으로', '한 줄로 넣기', '두부', '계란', '만두', '추정'],
    plan: ['카레', M.weekLabel(start), '반찬 몰아 만들기', '하루판으로 보내기', '헬리오스에서 가져오기', '#/recipes', '날짜 정해 미리 적기', '다른 주에도 메뉴를 미리'],
    memo: ['김치찌개', 'i.ytimg.com/vi/abc', '&lt;b&gt;마파두부'],
    shop: ['식단표로 다시 계산', '채소·과일', '감자', '2개', '3,000', '이번 주 장보기 돈', '예산 50,000원 중 1,500원', '48,500원 남았어요'],
    checkup: ['지난주 돌아보기', 'AI 식단 짜기', '식단표에 넣기', '시금치나물', '레시피·영상', '레시피를 못 찾은 메뉴', 'https://example.com/curry.jpg'],
    recipes: ['카레', '2번 만듦', '영상', 'rcp-q', 'https://example.com/curry.jpg'],
    settings: ['기본 인원', '식단 계획 요일', 'Google Gemini', '모델', 'AI 연결 시험', '백업 파일 받기', '기기 간 동기화', '구글 클라이언트 ID', '주간 장보기 예산', '웹·유튜브에서 찾아', '단계마다 몇 분', '요리하기 전에 알림', '1시간 반 전', '저녁 시각', '19:00', '알림 시험', '하루판 서버 주소', '헬리오스 캘린더에 적어 둔', 'v0.8'],
  };
  for (const [key, expects] of Object.entries(views)) {
    location.hash = `#/${key}`;
    listeners.hashchange();
    for (const text of expects) assert.ok(appEl.innerHTML.includes(text), `${key} 화면에 "${text}" 없음`);
    if (key === 'memo') assert.ok(!appEl.innerHTML.includes('<b>마파두부</b>'), '메모 글자가 그대로 HTML 로 들어감');
  }
});

test('레시피·요리 모드·몰아 만들기·하루판·사진 창이 오류 없이 열림', () => {
  const h = globalThis.__sikdan;
  assert.ok(h, '시험용 연결이 없음');
  const key = M.slotKey(M.dayKeyOf(today), 'dinner');
  h.openRecipe(start, key, 'd1');
  const html = dialogEl.innerHTML;
  for (const text of ['카레', '찾은 곳', 'https://example.com/curry', '웹에서 찾은 레시피', '요리 모드', '웹에서 다시 찾기', '약 520kcal',
    'https://example.com/curry.jpg', '사진 출처', 'https://example.com/s2.jpg', '영상 0:42부터', 'data-vid="dQw4w9WgXcQ"', '보관함에 있음', 'step-player', '영상 보며 따라 하기', 'data-seek="42"', '유튜브에서 열기']) {
    assert.ok(html.includes(text), `레시피 창에 "${text}" 없음`);
  }
  assert.ok(!html.includes('javascript:'), '위험한 링크가 들어감');
  h.openCookMode(start, key, 'd1', 2, 1);
  assert.ok(dialogEl.innerHTML.includes('15분 재기'), '요리 모드에 타이머 버튼 없음');
  assert.ok(dialogEl.innerHTML.includes('2 / 2'), '요리 모드 단계 표시 없음');
  assert.ok(dialogEl.innerHTML.includes('https://example.com/s2.jpg'), '요리 모드에 단계 사진 없음');
  assert.ok(dialogEl.innerHTML.includes('cook-player'), '요리 모드에 영상 자리 없음');
  assert.ok(dialogEl.innerHTML.includes('이전·다음을 누르면 영상이'), '요리 모드 영상 안내 없음');
  h.openSavedRecipe('r1');
  for (const text of ['카레', '2번 만듦', '식단에 넣기', '보관함에서 빼기', '영상 0:42부터', '카레가루']) {
    assert.ok(dialogEl.innerHTML.includes(text), `보관함 레시피 창에 "${text}" 없음`);
  }
  h.openHelios(start);
  assert.ok(dialogEl.innerHTML.includes('하루판') && dialogEl.innerHTML.includes('카레'));
  h.openHeliosIn();
  assert.ok(dialogEl.innerHTML.includes('snapshot.json.gz') && dialogEl.innerHTML.includes('헬리오스 파일 고르기'));
  h.openBatch(start);
  assert.ok(dialogEl.innerHTML.includes('반찬 몰아 만들기'));
});
