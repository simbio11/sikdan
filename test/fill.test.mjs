// 장보기 '재료 한 번에 채우기': 이름만 있는 메뉴의 재료를 채우고 살 것을 계산한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as M from '../js/model.js';
import * as K from '../js/kitchen.js';
import * as H from '../js/helios.js';
import * as AI from '../js/ai.js';
import { basicIngredients, basicNames } from '../js/basics.js';
import { draftDishes } from '../js/planner.js';
import { fakeIndexedDB, openApp, tick } from './fake-app.mjs';

const WEEK = '2027-03-01'; // 월요일
const TODAY = '2027-03-03'; // 수요일
const put = (s, key, dishes, extra = {}, start = WEEK) => M.setSlot(M.ensureWeek(s, start), start, key, { cook: true, dishes, ...extra });
const dishAt = (s, key, i = 0, start = WEEK) => M.getSlot(M.getWeek(s, start), key).dishes[i];
const heliosDish = (id, name) => ({ id, name, helios: true });
const table = (...names) => Object.fromEntries(names.map((n) => [K.normName(n), { ingredients: basicIngredients(n), servings: 1, from: 'table' }]));

test('기본 재료표: 모든 메뉴에 이름·양·단위·구역이 제대로 있음', () => {
  assert.ok(basicNames().length > 150);
  for (const n of basicNames()) {
    const list = basicIngredients(n);
    assert.ok(list?.length, n);
    for (const i of list) {
      assert.ok(i.name.length && i.qty > 0 && i.unit, `${n}: ${JSON.stringify(i)}`);
      assert.notEqual(K.sectionOf(i.name), 'etc', `${n}: ${i.name} 구역 없음`);
      assert.ok(!K.isStaple(i.name, M.DEFAULT_STAPLES), `${n}: ${i.name} 은 상비 양념`);
    }
  }
});

test('메뉴 이름 맞추기: 앞말은 재료로 더하고, 비슷할 뿐인 이름은 모른다고 함', () => {
  const names = (n) => basicIngredients(n)?.map((i) => i.name);
  assert.ok(names('돼지고기 김치찌개').includes('김치'));
  assert.ok(names('제육볶음 밥').includes('쌀') && names('제육볶음 밥').includes('돼지고기'));
  assert.ok(!names('제육볶음 밥').includes('당근 볶음밥'));
  assert.ok(names('달걀말이').includes('계란'));
  assert.deepEqual(basicIngredients('참치 김밥').at(-1), { name: '참치', qty: null, unit: '' });
  assert.ok(names('갈치조림').includes('갈치') && !names('갈치조림').includes('고등어'));
  for (const n of ['김치전골', '파김치', '굴국밥', '봉골레파스타', '엄마표 집밥', '', null]) assert.equal(basicIngredients(n), null, String(n));
});

test('한 줄 재료 읽기: 이름 끝 글자를 수나 단위로 잘못 읽지 않음', () => {
  const one = (t) => { const { name, qty, unit } = M.parseIngredientLine(t)[0]; return [name, qty, unit]; };
  assert.deepEqual(one('간장'), ['간장', null, '']);
  assert.deepEqual(one('만두'), ['만두', null, '']);
  assert.deepEqual(one('만두 한 봉지'), ['만두', 1, '봉지']);
  assert.deepEqual(one('대파한단'), ['대파', 1, '단']);
  assert.deepEqual(one('대파 반'), ['대파', 0.5, '']);
  assert.deepEqual(one('돼지고기 1/2근'), ['돼지고기', 0.5, '근']);
});

test('이름만 있는 메뉴: 0개이던 살 것이 채운 뒤 인원에 맞게 나옴', () => {
  let s = M.emptyState();
  s = put(s, 'wed-dinner', [heliosDish('a', '냉면')]);
  s = put(s, 'thu-lunch', [heliosDish('b', '잔치국수')], { servings: 4 });
  s = put(s, 'thu-dinner', [heliosDish('c', '김치전')]);
  s = put(s, 'fri-dinner', [heliosDish('d', '짜장밥')]);
  assert.equal(K.computeShopping(s, WEEK, TODAY).length, 0);
  const r = K.fillIngredients(s, WEEK, table('냉면', '잔치국수', '김치전', '짜장밥'), TODAY);
  assert.equal(r.filled.length, 4);
  const buy = K.computeShopping(r.state, WEEK, TODAY);
  const item = (n) => buy.find((i) => i.name === n);
  assert.deepEqual([item('소면').qty, item('소면').unit], [400, 'g'], '4인분');
  assert.deepEqual([item('냉면사리').qty, item('짜장가루').qty], [320, 50], '기본 2인분');
  assert.equal(K.dishesWithoutIngredients(r.state, WEEK, TODAY).length, 0);
  assert.deepEqual(K.guessedDishes(r.state, WEEK), ['냉면', '잔치국수', '김치전', '짜장밥']);
  // 인원을 바꾸면 양도 따라 바뀐다
  const six = K.computeShopping(K.setSlotServings(r.state, WEEK, 'fri-dinner', 6), WEEK, TODAY);
  assert.equal(six.find((i) => i.name === '짜장가루').qty, 150);
});

test('이미 있는 재료·레시피, 만든 요리, 남은 음식, 지난 날, 외식은 건드리지 않음', () => {
  let s = M.emptyState();
  s.recipes = { r1: { id: 'r1', name: '김치전', servings: 2, ingredients: [{ name: '신김치', qty: 1, unit: '포기' }], steps: ['굽는다'] } };
  s = put(s, 'mon-dinner', [{ id: 'p', name: '냉면' }]);
  s = put(s, 'wed-lunch', [{ id: 'k', name: '냉면', cookedAt: TODAY }, { id: 'l', name: '냉면', leftover: true }]);
  s = put(s, 'wed-dinner', [{ id: 'i', name: '냉면', ingredients: [{ name: '우리집 육수', qty: 1, unit: '봉' }], servings: 2 }, { id: 'r', name: '김치전', recipeId: 'r1' }]);
  s = M.setSlot(s, WEEK, 'thu-dinner', { cook: false, dishes: [{ id: 'o', name: '냉면' }] });
  assert.equal(K.dishesWithoutIngredients(s, WEEK, TODAY).length, 0);
  const r = K.fillIngredients(s, WEEK, table('냉면', '김치전'), TODAY);
  assert.equal(r.state, s);
  // 같은 이름의 예전 레시피가 있으면 그것부터 쓴다
  const again = K.fillFromRecipes(put(s, 'sat-dinner', [{ id: 'n', name: '김치 전' }]), WEEK, TODAY);
  assert.equal(dishAt(again.state, 'sat-dinner').recipeId, 'r1');
  assert.ok(K.computeShopping(again.state, WEEK, TODAY).some((i) => i.name === '신김치'));
});

test('헬리오스: 앱이 채운 재료는 손댄 것이 아니라 메뉴가 바뀌면 따라 바뀌고, 직접 적은 재료는 물어봄', () => {
  const plans = (text, at) => ({ at, cells: { '2027-03-04|dinner': text } });
  const first = H.mergePlans(M.emptyState(), plans('냉면', '2027-03-03T09:00:00+09:00'), TODAY).state;
  for (const from of ['table', 'ai']) {
    const filled = K.fillIngredients(first, WEEK, { 냉면: { ingredients: basicIngredients('냉면'), servings: 1, from } }, TODAY).state;
    assert.equal(dishAt(filled, 'thu-dinner').filled, from);
    const next = H.mergePlans(filled, plans('김치전', '2027-03-03T10:00:00+09:00'), TODAY);
    assert.equal(dishAt(next.state, 'thu-dinner').name, '김치전');
    assert.equal(next.asks.length, 0);
  }
  const mine = K.fillIngredients(first, WEEK, { 냉면: { ingredients: [{ name: '육수', qty: 1, unit: '봉' }], servings: 2, from: 'mine' } }, TODAY).state;
  const kept = H.mergePlans(mine, plans('김치전', '2027-03-03T10:00:00+09:00'), TODAY);
  assert.equal(dishAt(kept.state, 'thu-dinner').name, '냉면');
  assert.equal(kept.asks.length, 1);
});

test('식단 계획: 어림한 재료는 AI 재료로 바뀌고, 직접 적은 재료는 그대로', () => {
  const draft = { slots: [{ slot: 'thu-dinner', dishes: [{ name: '냉면', role: 'bowl', ingredients: [{ name: '냉면 밀키트', qty: 1, unit: '팩' }] }] }] };
  const base = put(M.emptyState(), 'thu-dinner', [{ id: 'a', name: '냉면' }]);
  const guess = K.fillIngredients(base, WEEK, table('냉면'), TODAY).state;
  const after = dishAt(K.applyDraft(guess, WEEK, draft, ['thu-dinner']), 'thu-dinner');
  assert.equal(after.id, 'a');
  assert.deepEqual(after.ingredients.map((i) => i.name), ['냉면 밀키트']);
  assert.equal(after.filled, undefined);
  assert.equal(draftDishes(guess, WEEK, { slots: [] }, ['thu-dinner'])[0].dish.ingredients, undefined, '레시피를 찾을 때 어림값에 맞추지 않음');
  const mine = K.fillIngredients(base, WEEK, { 냉면: { ingredients: [{ name: '육수', qty: 1, unit: '봉' }], servings: 2, from: 'mine' } }, TODAY).state;
  assert.deepEqual(dishAt(K.applyDraft(mine, WEEK, draft, ['thu-dinner']), 'thu-dinner').ingredients.map((i) => i.name), ['육수']);
});

test('AI 에 한 번에 묻고, 모르는 메뉴는 비워 둠', async () => {
  const s = M.emptyState();
  s.settings.aiKey = 'k';
  let calls = 0;
  const reply = { dishes: [{ no: 2, ingredients: [] }, { no: 1, ingredients: [{ name: '냉면사리', qty: 320, unit: 'g' }] }, { no: 9, ingredients: [{ name: 'x' }] }] };
  const fetchImpl = async (url, init) => {
    calls++;
    const text = JSON.parse(init.body).contents[0].parts[0].text;
    assert.ok(text.includes('냉면') && text.includes('정체불명'));
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] }));
  };
  const out = await AI.dishIngredientsAI(s, [{ name: '냉면', servings: 2 }, { name: '정체불명', servings: 2 }], TODAY, fetchImpl);
  assert.equal(calls, 1);
  assert.deepEqual(out, { 냉면: { ingredients: [{ name: '냉면사리', qty: 320, unit: 'g' }], servings: 2, from: 'ai' } });
  assert.equal(AI.validateDishIngredients({ dishes: [] }, 2).ok, false);
});

// ---------- 화면에서 눌러 보기 ----------

const now = M.toISODate(new Date());
const thisWeek = M.weekStart(now);
const key = M.slotKey(M.dayKeyOf(now), 'dinner');
function record(names, settings = {}) {
  const s = put(M.emptyState(), key, names.map((n, i) => heliosDish(`h${i}`, n)), {}, thisWeek);
  return { ...s, settings: { ...s.settings, ...settings } };
}
const boot = async (state, fetchImpl) => {
  const app = await openApp({ idb: fakeIndexedDB({ state }), hash: '#/shop', fetchImpl });
  return { ...app, h: globalThis.__sikdan };
};

test('키가 없을 때: 버튼이 보이고, 누르면 기본 재료로 살 것이 나오고, 모르는 메뉴는 직접 적기 창', async () => {
  const { h, html, $ } = await boot(record(['냉면', '잔치국수', '김치전', '짜장밥', '정체불명']), async () => { throw new Error('부르면 안 됨'); });
  assert.ok(html().includes('재료 한 번에 채우기') && html().includes('이름만 있는 메뉴 5개'));
  await h.fillShop(thisWeek);
  await tick();
  for (const t of ['소면', '냉면사리', '짜장가루', '부침가루', '흔한 방법으로 어림한 메뉴', '이름만 있는 메뉴 1개', '정체불명']) assert.ok(html().includes(t), t);
  assert.ok($('#dialog').innerHTML.includes('재료 직접 적기') && $('#dialog').innerHTML.includes('정체불명'));
  assert.ok(!$('#dialog').innerHTML.includes('냉면'));
  h.openRecipe(thisWeek, key, 'h0');
  assert.ok($('#dialog').innerHTML.includes('흔한 방법으로 어림한 재료예요') && $('#dialog').innerHTML.includes('냉면사리'));
});

test('키가 있을 때: AI 재료를 쓰고, AI 가 안 되면 기본 재료로. 기다리는 동안 고친 메뉴는 그대로', async () => {
  const ok = { dishes: [{ no: 1, ingredients: [{ name: '밀면', qty: 300, unit: 'g' }] }, { no: 2, ingredients: [{ name: '묵은지', qty: 200, unit: 'g' }] }] };
  let app;
  const slow = async () => {
    // AI 답을 기다리는 동안 김치전 재료를 직접 적었다
    app.h.store.update((st) => K.fillIngredients(st, thisWeek, { 김치전: { ingredients: [{ name: '우리집김치', qty: 1, unit: '포기' }], servings: 2, from: 'mine' } }, now).state);
    assert.ok(app.html().includes('AI가 재료를 찾는 중'));
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(ok) }] } }] }));
  };
  app = await boot(record(['냉면', '김치전'], { aiKey: 'k' }), slow);
  await app.h.fillShop(thisWeek);
  assert.ok(app.html().includes('밀면') && app.html().includes('우리집김치'));
  assert.ok(!app.html().includes('묵은지') && !app.html().includes('재료 한 번에 채우기') && !app.html().includes('어림한 메뉴'));

  const down = await boot(record(['냉면', '김치전'], { aiKey: 'k' }), async () => new Response('{"error":{"status":"RESOURCE_EXHAUSTED"}}', { status: 429 }));
  await down.h.fillShop(thisWeek);
  assert.ok(down.html().includes('냉면사리') && down.html().includes('부침가루'));
  assert.match(down.$('#toast').textContent, /한도.*기본 재료/);
  assert.ok(!down.html().includes('찾는 중'));
});

test('웹앱 저장 목록에 새 파일이 들어 있음', () => {
  assert.ok(readFileSync(new URL('../sw.js', import.meta.url), 'utf8').includes("'./js/basics.js'"));
});
