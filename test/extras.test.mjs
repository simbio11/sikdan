import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as M from '../js/model.js';
import * as K from '../js/kitchen.js';
import * as E from '../js/extras.js';
import * as N from '../js/nutrition.js';

const TODAY = '2026-12-14'; // 월요일
const WEEK = '2026-12-14';

function base() {
  const s = M.ensureWeek(M.emptyState(), WEEK);
  s.settings.people = 2;
  return s;
}

function put(s, key, dishes, extra = {}) {
  return M.setSlot(s, WEEK, key, { cook: true, dishes: dishes.map((d) => ({ id: M.uid('dish'), ...d })), ...extra });
}

test('남은 음식: 반찬은 4일, 메인은 2일 두고, 다음 요리 칸에 곁들이로 넣는다', () => {
  let s = base();
  let r = E.addLeftover(s, { name: '제육볶음', servings: 1, role: 'main' }, TODAY);
  assert.equal(r.item.expiresAt, '2026-12-16');
  s = r.state;
  r = E.addLeftover(s, { name: '멸치볶음', servings: 3, role: 'side' }, TODAY);
  assert.equal(r.item.expiresAt, '2026-12-18');
  s = r.state;
  assert.equal(E.addLeftover(s, { name: ' ', servings: 1 }, TODAY).item, null);

  // 월요일 22시면 오늘 저녁은 지났으니 화요일 저녁
  const slot = E.nextMealSlot(s, TODAY, 22);
  assert.deepEqual(slot, { start: WEEK, key: 'tue-dinner', date: '2026-12-15' });
  assert.equal(E.nextMealSlot(s, TODAY, 12).key, 'mon-dinner');

  const left = s.leftovers[0];
  s = E.placeLeftover(s, left.id, slot.start, slot.key);
  s = E.placeLeftover(s, left.id, slot.start, slot.key); // 두 번 넣어도 하나
  const dishes = M.getSlot(M.getWeek(s, WEEK), 'tue-dinner').dishes;
  assert.equal(dishes.length, 1);
  assert.equal(dishes[0].leftoverId, left.id);
  assert.equal(E.leftoverList(s, TODAY)[0].placed.key, 'tue-dinner');

  // 남은 음식은 장보기에 들어가지 않고, 먹으면 목록에서 빠진다
  assert.equal(K.weekNeeds(s, WEEK).length, 0);
  s = E.eatLeftoverDish(s, dishes[0]);
  assert.equal(s.leftovers.length, 1);
  assert.equal(s.leftovers[0].name, '멸치볶음');
});

test('주말 반찬 몰아 만들기: 평일 요리를 이름별로 묶고, 한꺼번에 만들면 재고를 뺀다', () => {
  let s = base();
  const side = { name: '멸치볶음', role: 'side', servings: 2, ingredients: [{ name: '멸치', qty: 50, unit: 'g' }] };
  s = put(s, 'mon-dinner', [{ name: '김치찌개', role: 'soup', servings: 2, ingredients: [{ name: '김치', qty: 300, unit: 'g' }] }, side]);
  s = put(s, 'wed-dinner', [{ ...side }]);
  s = put(s, 'sat-dinner', [{ ...side }]); // 주말 칸은 빼고 본다
  s = { ...s, ingredients: [M.makeIngredient({ name: '멸치', qty: 200, unit: 'g' }, TODAY)] };

  const list = E.batchCandidates(s, WEEK, TODAY);
  const anchovy = list.find((x) => x.name === '멸치볶음');
  assert.equal(anchovy.uses.length, 2);
  assert.equal(anchovy.servings, 4);
  assert.ok(anchovy.suggested);
  assert.ok(!list.find((x) => x.name === '김치찌개').suggested);

  const need = E.batchIngredients(s, WEEK, [anchovy]);
  assert.deepEqual(need.map((n) => [n.name, n.qty, n.unit]), [['멸치', 100, 'g']]);

  const r = E.cookBatch(s, WEEK, [anchovy], '2026-12-13');
  assert.equal(r.count, 2);
  assert.equal(r.state.ingredients[0].qty, 100);
  const mon = M.getSlot(M.getWeek(r.state, WEEK), 'mon-dinner').dishes.find((d) => d.name === '멸치볶음');
  assert.equal(mon.prepped, '2026-12-13');
  assert.ok(mon.cookedAt);
  // 이미 만든 것은 다음 후보에서 빠진다
  assert.ok(!E.batchCandidates(r.state, WEEK, TODAY).some((x) => x.name === '멸치볶음'));
});

test('가격·예산: 산 값 적기, 주 합계, 지난 값으로 예상 금액', () => {
  let s = base();
  s.settings.weeklyBudget = 50000;
  assert.equal(E.parsePrice('3,500원'), 3500);
  assert.equal(E.parsePrice('abc'), null);
  let r = E.recordPurchases(s, [
    { name: '돼지고기', qty: 600, unit: 'g', price: '12,000' },
    { name: '대파', qty: 1, unit: '단', price: 2500 },
    { name: '두부', qty: 1, unit: '모' }, // 값 없음: 안 적음
  ], '2026-12-15');
  assert.equal(r.count, 2);
  s = r.state;
  s = E.recordPurchases(s, [{ name: '계란', qty: 10, unit: '개', price: 4000 }], '2026-12-08').state; // 지난주
  assert.equal(E.spentInWeek(s, WEEK), 14500);
  assert.deepEqual(E.weeklyTotals(s, TODAY, 2).map((w) => w.total), [4000, 14500]);
  const st = E.budgetStatus(s, WEEK);
  assert.equal(st.left, 35500);
  assert.equal(st.level, 'ok');
  assert.equal(E.formatWon(14500), '14,500원');

  const est = E.estimateCost(s, [
    { name: '돼지고기 앞다리살', qty: 300, unit: 'g' }, // 1g 20원 × 300
    { name: '대파', qty: 1, unit: '단' },
    { name: '양파', qty: 2, unit: '개' }, // 모름
  ]);
  assert.equal(est.total, 8500);
  assert.equal(est.counted, 2);
  assert.equal(est.of, 3);
  s = E.removePurchase(s, s.purchases[0].id);
  assert.equal(E.spentInWeek(s, WEEK), 2500);
});

test('요리 모드: 단계 글에서 타이머 시간 찾기', () => {
  assert.deepEqual(E.stepTimers('중불에서 10분 끓여요').map((t) => t.seconds), [600]);
  assert.deepEqual(E.stepTimers('5~7분 볶다가 30초 더').map((t) => t.seconds), [300, 30]);
  assert.deepEqual(E.stepTimers('1시간 30분 재워 두세요').map((t) => t.seconds), [5400]);
  assert.deepEqual(E.stepTimers('간을 봐요').length, 0);
  assert.deepEqual(E.stepTimers('2분').map((t) => t.label), ['2분']);
  assert.equal(E.formatClock(65), '01:05');
  assert.equal(E.formatClock(3725), '1:02:05');
});

test('하루판 보내기: 계획 모양, 붙여 넣을 글, 바로 보내기 오류', async () => {
  let s = base();
  s = put(s, 'mon-dinner', [{ name: '김치찌개' }, { name: '계란말이' }]);
  s = put(s, 'wed-lunch', [{ name: '비빔국수' }]);
  s = M.setSlot(s, WEEK, 'thu-dinner', { cook: true, dishes: [] }); // 빈 칸은 뺀다
  const slots = E.heliosSlots(s, WEEK, '2026-12-15');
  assert.deepEqual(slots, [{ date: '2026-12-16', meal: 'lunch', text: '비빔국수', plan: true }]);
  const all = E.heliosSlots(s, WEEK);
  assert.equal(all[0].text, '김치찌개, 계란말이');
  const msg = E.heliosMessage(all);
  assert.match(msg, /계획/);
  assert.match(msg, /2026-12-14\(월\) 저녁: 김치찌개, 계란말이/);
  assert.equal(JSON.parse(E.heliosFile(all)).slots.length, 2);

  const calls = [];
  const ok = async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200 }; };
  const settings = { heliosUrl: 'https://pc.tail.ts.net/', heliosToken: 'tok' };
  assert.equal(await E.sendToHelios(settings, all, ok, 'https:'), 2);
  assert.equal(calls[0].url, 'https://pc.tail.ts.net/meals/slot');
  assert.equal(calls[0].init.method, 'PUT');
  assert.equal(calls[0].init.headers.authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(calls[0].init.body), all[0]);

  await assert.rejects(E.sendToHelios({ heliosUrl: '', heliosToken: 't' }, all, ok), (e) => e.kind === 'setup');
  await assert.rejects(E.sendToHelios({ heliosUrl: 'http://100.1.2.3:8000', heliosToken: 't' }, all, ok, 'https:'), (e) => e.kind === 'mixed');
  await assert.rejects(E.sendToHelios(settings, all, async () => { throw new TypeError('Failed to fetch'); }, 'https:'), (e) => e.kind === 'blocked');
  await assert.rejects(E.sendToHelios(settings, all, async () => ({ ok: false, status: 401 }), 'https:'), (e) => e.kind === 'auth');
});

test('알림 고르기(서비스 워커와 같이 쓰는 스크립트)', () => {
  const ctx = { globalThis: {} };
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../js/alerts.js', import.meta.url), 'utf8'), ctx);
  const alerts = ctx.sikdanAlerts;
  const s = base();
  s.settings.checkupDay = 'sun';
  s.ingredients = [
    M.makeIngredient({ name: '두부', expiresAt: '2026-12-14' }, TODAY),
    M.makeIngredient({ name: '우유', expiresAt: '2026-12-20' }, TODAY),
  ];
  s.leftovers = [{ id: 'l', name: '카레', servings: 1, expiresAt: '2026-12-15' }];
  const ids = (list) => [...list].map((a) => a.id);
  assert.deepEqual(ids(alerts(s, '2026-12-14')), ['expiry', 'leftover']);
  assert.match(alerts(s, '2026-12-14')[0].body, /두부/);
  // 일요일(식단 계획 날): 계획 안 했으면 알림, 했으면 없음
  assert.ok(ids(alerts(s, '2026-12-20')).includes('checkup'));
  s.settings.lastCheckup = K.checkupTarget('2026-12-20', 'sun');
  assert.ok(!ids(alerts(s, '2026-12-20')).includes('checkup'));
  assert.deepEqual(ids(alerts(null, TODAY)), []);
});

test('영양 대략치: 표로 어림하고, 모르는 재료는 알려 준다', () => {
  const n = N.estimate([
    { name: '돼지고기 앞다리살', qty: 300, unit: 'g' },
    { name: '양파', qty: 1, unit: '개' },
    { name: '계란', qty: 2, unit: '개' },
    { name: '식용유', qty: 1, unit: '큰술' },
    { name: '소금', qty: null, unit: '' },
    { name: '알 수 없는 소스', qty: 2, unit: '큰술' },
  ], 2);
  // (600 + 70 + 140 + 124.2) / 2 ≈ 467
  assert.equal(n.kcal, 467);
  assert.deepEqual(n.unknown, ['알 수 없는 소스']);
  assert.ok(n.protein > 30);
  assert.equal(N.estimate([], 1).kcal, null);
  assert.equal(N.gramsOf({ name: '대파', qty: 1, unit: '단' }), 600);
  assert.equal(N.gramsOf({ name: '두부', qty: 1, unit: '모' }), 300);

  const st = { recipes: { r1: { nutrition: { kcal: 500, carbs: 60, protein: 20, fat: 15 } } } };
  assert.equal(N.dishNutrition(st, { recipeId: 'r1' }, [], 2).source, 'ai');
  assert.equal(N.dishNutrition(st, { kcal: 300 }, [], 2).kcal, 300);
  const sum = N.sumNutrition([{ kcal: 500, carbs: 60, protein: 20, fat: 15 }, { kcal: null }, { kcal: 300 }]);
  assert.equal(sum.kcal, 800);
  assert.equal(sum.missing, 1);
  assert.equal(N.formatNutrition({ kcal: 1250, carbs: 100, protein: 50.4, fat: 30 }), '약 1,250kcal · 탄 100g 단 50g 지 30g');
  assert.equal(N.formatNutrition({ kcal: 300, carbs: null }), '약 300kcal');
});

test('예전 데이터에 남은 음식·가계부가 없어도 읽힌다', () => {
  const s = M.normalizeState({ ingredients: [], settings: { people: 3 } });
  assert.deepEqual(s.leftovers, []);
  assert.deepEqual(s.purchases, []);
  assert.equal(s.settings.weeklyBudget, 0);
  assert.equal(s.settings.webRecipe, true);
});
