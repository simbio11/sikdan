import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/model.js';
import * as D from '../js/dashboard.js';

// 2026-12-09 수요일
const today = '2026-12-09';
const start = M.weekStart(today); // 12-07 월

function base() {
  let s = M.emptyState();
  s = M.ensureWeek(s, start);
  return s;
}

function put(s, key, dishes, week = start) {
  return M.setSlot(s, week, key, { cook: true, dishes });
}

test('weekProgress: 칸·요리·만든 수', () => {
  let s = base();
  s = put(s, 'mon-dinner', [{ id: 'a', name: '카레', cookedAt: '2026-12-07' }]);
  s = put(s, 'wed-dinner', [{ id: 'b', name: '김치찌개' }, { id: 'c', name: '계란말이' }]);
  const p = D.weekProgress(s, start);
  assert.equal(p.cookSlots, 7);
  assert.equal(p.filled, 2);
  assert.equal(p.dishes, 3);
  assert.equal(p.cooked, 1);
});

test('upcomingDishes: 오늘부터, 안 만든 것만, 날짜·끼니 순, 다음 주까지', () => {
  let s = base();
  s = put(s, 'mon-dinner', [{ id: 'a', name: '지난 요리' }]);
  s = put(s, 'thu-dinner', [{ id: 'b', name: '목저녁' }]);
  s = put(s, 'wed-dinner', [{ id: 'c', name: '오늘저녁' }]);
  s = put(s, 'wed-lunch', [{ id: 'd', name: '오늘점심', cookedAt: today }]);
  s = put(M.ensureWeek(s, M.addDays(start, 7)), 'mon-dinner', [{ id: 'e', name: '다음주' }], M.addDays(start, 7));
  const names = D.upcomingDishes(s, today).map((x) => x.dish.name);
  assert.deepEqual(names, ['오늘저녁', '목저녁', '다음주']);
});

test('nextMeal: 사야 할 재료를 알려 줌', () => {
  let s = base();
  s.ingredients = [M.makeIngredient({ name: '두부', qty: 1, unit: '모' }, today)];
  s = put(s, 'thu-dinner', [{ id: 'b', name: '마파두부', servings: 2, ingredients: [{ name: '두부', qty: 1, unit: '모' }, { name: '다진 돼지고기', qty: 200, unit: 'g' }, { name: '간장', qty: 1, unit: '큰술' }] }]);
  const n = D.nextMeal(s, today);
  assert.equal(n.date, '2026-12-10');
  assert.equal(n.daysAway, 1);
  assert.deepEqual(n.missing, ['다진 돼지고기']);
  assert.equal(n.known, true);
  assert.equal(D.nextMeal(M.emptyState(), today), null);
});

test('useSoonPlan·todayTip: 식단에 없는 임박 재료를 먼저 알림', () => {
  let s = base();
  s.ingredients = [
    M.makeIngredient({ name: '두부', qty: 1, unit: '모', expiresAt: '2026-12-10' }, today),
    M.makeIngredient({ name: '애호박', qty: 1, unit: '개', expiresAt: '2026-12-11' }, today),
  ];
  s = put(s, 'wed-dinner', [{ id: 'b', name: '된장찌개', ingredients: [{ name: '두부', qty: 0.5, unit: '모' }] }]);
  const plan = D.useSoonPlan(s, today);
  const tofu = plan.find((p) => p.ing.name === '두부');
  const zucchini = plan.find((p) => p.ing.name === '애호박');
  assert.equal(tofu.uses[0].dish, '된장찌개');
  assert.equal(zucchini.uses.length, 0);
  const tip = D.todayTip(s, today);
  assert.equal(tip.level, 'warn');
  assert.match(tip.text, /^애호박\(2일 남음\)은 아직 식단에 없어요/);

  // 애호박도 식단에 넣으면 '오늘 저녁 된장찌개에 써요' 안내
  s = put(s, 'wed-dinner', [{ id: 'b', name: '된장찌개', ingredients: [{ name: '두부', qty: 0.5, unit: '모' }, { name: '애호박', qty: 1, unit: '개' }] }]);
  const tip2 = D.todayTip(s, today);
  assert.equal(tip2.level, 'ok');
  assert.match(tip2.text, /오늘 저녁 된장찌개에 써요/);
});

test('todayTip: 기한 지난 재료, 아무것도 없으면 null', () => {
  const s = base();
  assert.equal(D.todayTip(s, today), null);
  s.ingredients = [M.makeIngredient({ name: '우유', qty: 1, unit: '개', expiresAt: '2026-12-08' }, today)];
  const tip = D.todayTip(s, today);
  assert.equal(tip.level, 'bad');
  assert.match(tip.text, /우유는 기한이 지났어요/);
});

test('unratedDishes: 만들고 평가 안 한 것(이번 주·지난주)', () => {
  let s = base();
  s = put(s, 'mon-dinner', [{ id: 'a', name: '카레', cookedAt: '2026-12-07' }, { id: 'b', name: '샐러드', cookedAt: '2026-12-07', rating: 'good' }]);
  s = put(M.ensureWeek(s, M.addDays(start, -7)), 'fri-dinner', [{ id: 'c', name: '닭볶음탕', cookedAt: '2026-12-05' }], M.addDays(start, -7));
  s = put(s, 'tue-dinner', [{ id: 'd', name: '안 만듦' }]);
  assert.deepEqual(D.unratedDishes(s, today).map((x) => x.dish.name), ['닭볶음탕', '카레']);
});

test('newMemos·shoppingSummary', () => {
  const s = base();
  const a = { ...M.makeMemo('김밥'), createdAt: '2026-12-01T00:00:00Z' };
  const b = { ...M.makeMemo('라자냐'), createdAt: '2026-12-08T00:00:00Z' };
  const c = { ...M.makeMemo('먹은 것'), status: 'eaten' };
  s.memos = [a, b, c];
  assert.deepEqual(D.newMemos(s).map((m) => m.title), ['라자냐', '김밥']);
  assert.equal(D.shoppingSummary(s, today), null);
  s.shopping = { week: start, items: [{ name: '감자', checked: true }, { name: '당근', checked: false }] };
  assert.deepEqual(D.shoppingSummary(s, today), { week: start, total: 2, left: 1, names: ['당근'] });
  s.shopping = { week: M.addDays(start, -7), items: [{ name: '감자' }] };
  assert.equal(D.shoppingSummary(s, today), null);
});

test('suggestSlot: 오늘부터 가장 가까운 빈 요리 칸', () => {
  let s = base();
  assert.deepEqual(D.suggestSlot(s, today), { week: start, day: 'wed', meal: 'dinner' });
  s = put(s, 'wed-dinner', [{ id: 'a', name: '카레' }]);
  assert.deepEqual(D.suggestSlot(s, today), { week: start, day: 'thu', meal: 'dinner' });
  // 요리 칸이 하나도 없으면 오늘 저녁
  s.settings.defaultCookSlots = [];
  s.weeks = {};
  assert.deepEqual(D.suggestSlot(s, today), { week: start, day: 'wed', meal: 'dinner' });
});

test('남겨 둔 음식은 만든 요리·만들 요리에서 빠진다', () => {
  let s = base();
  s = put(s, 'wed-dinner', [
    { id: 'a', name: '제육' },
    { id: 'b', name: '남은 카레', leftover: true, leftoverId: 'l1' },
  ]);
  assert.equal(D.weekProgress(s, start).dishes, 1);
  assert.deepEqual(D.upcomingDishes(s, today).map((x) => x.dish.name), ['제육']);
});
