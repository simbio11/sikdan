import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/model.js';
import * as K from '../js/kitchen.js';

const TODAY = '2026-12-11'; // 금요일
const WEEK = '2026-12-14'; // 다음 주 월요일

function base() {
  let s = M.ensureWeek(M.emptyState(), WEEK);
  s.settings.people = 2;
  return s;
}

function withDish(s, key, dish, extra = {}) {
  return M.setSlot(s, WEEK, key, { cook: true, dishes: [{ id: M.uid('dish'), ...dish }], ...extra });
}

test('단위 환산과 살 양 올림', () => {
  assert.equal(K.toBase(1.5, 'kg'), 1500);
  assert.equal(K.toBase(2, '큰술'), 30);
  assert.equal(K.fromBase(500, 'kg'), 0.5);
  assert.ok(K.sameKind('g', 'kg'));
  assert.ok(!K.sameKind('개', 'g'));
  assert.equal(K.roundBuy(1.2, '개'), 2);
  assert.equal(K.roundBuy(233, 'g'), 240);
  assert.equal(K.roundBuy(0.25, 'kg'), 0.3);
});

test('재료 이름 맞추기', () => {
  assert.ok(K.sameIngredient('달걀', '계란'));
  assert.ok(K.sameIngredient('돼지고기 앞다리살', '돼지고기'));
  assert.ok(K.sameIngredient('대파', '대파(흰 부분)'));
  assert.ok(!K.sameIngredient('파', '양파'), '한 글자는 포함으로 맞추지 않음');
  assert.ok(!K.sameIngredient('두부', '감자'));
  assert.ok(K.isStaple('간장', ['간장']));
  assert.ok(K.isStaple('물', []));
});

test('장보기 구역 나누기', () => {
  assert.equal(K.sectionOf('대파'), 'veg');
  assert.equal(K.sectionOf('돼지고기 앞다리살'), 'meat');
  assert.equal(K.sectionOf('고춧가루'), 'sauce');
  assert.equal(K.sectionOf('두부'), 'tofu');
  assert.equal(K.sectionOf('계란'), 'dairy');
  assert.equal(K.sectionOf('키친타월'), 'etc');
  assert.equal(K.sectionLabel('veg'), '채소·과일');
});

test('장보기: 필요한 양에서 집에 있는 양을 빼고, 양념·양 모르는 재고는 뺀다', () => {
  let s = base();
  s.ingredients = [
    M.makeIngredient({ name: '감자', qty: 1, unit: '개' }, TODAY),
    M.makeIngredient({ name: '양파', qty: null }, TODAY), // 양 모름 → 있다고 봄
    M.makeIngredient({ name: '돼지고기', qty: 200, unit: 'g' }, TODAY),
  ];
  s = withDish(s, 'mon-dinner', {
    name: '카레',
    servings: 2,
    ingredients: [
      { name: '감자', qty: 2, unit: '개' },
      { name: '양파', qty: 1, unit: '개' },
      { name: '돼지고기', qty: 300, unit: 'g' },
      { name: '카레가루', qty: 100, unit: 'g' },
      { name: '간장', qty: 1, unit: '큰술' },
    ],
  });
  s = withDish(s, 'tue-dinner', { name: '감자조림', servings: 2, ingredients: [{ name: '감자', qty: 2, unit: '개' }] });
  const items = K.computeShopping(s, WEEK, TODAY);
  const byName = Object.fromEntries(items.map((i) => [i.name, i]));
  assert.equal(byName['감자'].qty, 3, '2+2-1');
  assert.deepEqual(byName['감자'].dishes, ['카레', '감자조림']);
  assert.equal(byName['돼지고기'].qty, 100);
  assert.equal(byName['카레가루'].qty, 100);
  assert.ok(!byName['양파'], '양 모르는 재고는 있다고 봄');
  assert.ok(!byName['간장'], '기본 양념은 빼기');
  assert.equal(byName['감자'].section, 'veg');
  assert.ok(byName['감자'].have.includes('감자'));
});

test('장보기: 끼니 인원에 맞춰 양을 늘리고, 만든 요리와 안 하는 칸은 뺀다', () => {
  let s = base();
  s = withDish(s, 'mon-dinner', { name: '두부조림', servings: 2, ingredients: [{ name: '두부', qty: 1, unit: '모' }] }, { servings: 4 });
  s = withDish(s, 'tue-dinner', { name: '계란말이', servings: 2, cookedAt: TODAY, ingredients: [{ name: '계란', qty: 4, unit: '개' }] });
  s = M.setSlot(s, WEEK, 'wed-dinner', { cook: false, dishes: [{ id: 'x', name: '라면', ingredients: [{ name: '라면', qty: 2, unit: '봉' }] }] });
  const items = K.computeShopping(s, WEEK, TODAY);
  assert.deepEqual(items.map((i) => [i.name, i.qty]), [['두부', 2]]);
});

test('장보기: 레시피가 있으면 레시피 재료를 인분에 맞춰 쓴다', () => {
  let s = base();
  s = withDish(s, 'mon-dinner', { name: '된장찌개', ingredients: [{ name: '애호박', qty: 1, unit: '개' }] });
  const dish = M.getSlot(M.getWeek(s, WEEK), 'mon-dinner').dishes[0];
  s = K.attachRecipe(s, WEEK, 'mon-dinner', dish.id, { name: '된장찌개', servings: 4, ingredients: [{ name: '두부', qty: 1, unit: '모' }, { name: '애호박', qty: 1, unit: '개' }], steps: ['끓인다'] }).state;
  const items = K.computeShopping(s, WEEK, TODAY);
  assert.deepEqual(items.map((i) => [i.name, i.qty]).sort(), [['두부', 1], ['애호박', 1]], '4인분 레시피를 2인분으로: 0.5 → 올림 1');
});

test('장보기 다시 계산해도 손으로 넣은 것과 체크는 남는다', () => {
  let s = base();
  s = withDish(s, 'mon-dinner', { name: '두부조림', servings: 2, ingredients: [{ name: '두부', qty: 1, unit: '모' }] });
  s = K.refreshShopping(s, WEEK, TODAY);
  s = K.addShoppingItem(s, '우유 1개, 키친타월', WEEK);
  s.shopping.items = s.shopping.items.map((i) => (i.name === '두부' ? { ...i, checked: true } : i));
  s = K.refreshShopping(s, WEEK, TODAY);
  const names = s.shopping.items.map((i) => i.name);
  assert.deepEqual(names, ['두부', '우유', '키친타월']);
  assert.equal(s.shopping.items[0].checked, true);
});

test('체크한 장보기는 냉장고로 들어가고 목록에서 빠진다', () => {
  let s = base();
  s.ingredients = [M.makeIngredient({ name: '계란', qty: 2, unit: '개' }, TODAY)];
  s.shopping = { week: WEEK, items: [
    { id: 'a', name: '계란', qty: 10, unit: '개', checked: true },
    { id: 'b', name: '대파', qty: 1, unit: '단', checked: true },
    { id: 'c', name: '우유', qty: 1, unit: '개', checked: false },
  ] };
  const r = K.stockChecked(s, TODAY);
  assert.equal(r.count, 2);
  assert.deepEqual(r.state.shopping.items.map((i) => i.name), ['우유']);
  const egg = r.state.ingredients.find((i) => i.name === '계란');
  assert.equal(egg.qty, 12);
  assert.ok(r.state.ingredients.some((i) => i.name === '대파'));
});

test('요리 완료: 기한 가까운 재고부터 빼고, 모자람·양 모름을 알려 준다', () => {
  let s = base();
  s.ingredients = [
    { ...M.makeIngredient({ name: '돼지고기', qty: 300, unit: 'g' }, TODAY), id: 'late', expiresAt: '2026-12-20' },
    { ...M.makeIngredient({ name: '돼지고기', qty: 200, unit: 'g' }, TODAY), id: 'soon', expiresAt: '2026-12-12' },
    { ...M.makeIngredient({ name: '양파', qty: null }, TODAY), id: 'onion' },
    { ...M.makeIngredient({ name: '감자', qty: 1, unit: '개' }, TODAY), id: 'potato' },
  ];
  s = withDish(s, 'mon-dinner', {
    name: '제육볶음',
    servings: 2,
    memoId: 'memo1',
    ingredients: [
      { name: '돼지고기', qty: 0.3, unit: 'kg' },
      { name: '양파', qty: 1, unit: '개' },
      { name: '감자', qty: 2, unit: '개' },
      { name: '깻잎', qty: 10, unit: '장' },
      { name: '고추장', qty: 2, unit: '큰술' },
    ],
  });
  s.memos = [{ id: 'memo1', title: '제육', status: 'planned' }];
  const dish = M.getSlot(M.getWeek(s, WEEK), 'mon-dinner').dishes[0];
  const r = K.cookDish(s, WEEK, 'mon-dinner', dish.id, TODAY);
  const left = Object.fromEntries(r.state.ingredients.map((i) => [i.id, i.qty]));
  assert.ok(!('soon' in left), '임박한 200g 을 먼저 다 씀');
  assert.equal(left.late, 200, '나머지 100g 은 다음 것에서');
  assert.equal(left.onion, null, '양 모르는 재고는 그대로');
  assert.ok(!('potato' in left), '있는 만큼 쓰고 없어짐');
  assert.deepEqual(r.used.sort(), ['감자', '돼지고기'].sort());
  assert.deepEqual(r.unknown, ['양파']);
  assert.deepEqual(r.missing.sort(), ['감자', '깻잎'].sort());
  const after = K.findDish(r.state, WEEK, 'mon-dinner', dish.id);
  assert.equal(after.cookedAt, TODAY);
  assert.equal(r.state.memos[0].status, 'eaten');

  const undone = K.uncookDish(r.state, WEEK, 'mon-dinner', dish.id);
  assert.equal(K.findDish(undone, WEEK, 'mon-dinner', dish.id).cookedAt, undefined);
});

test('평가·고정·인분', () => {
  let s = base();
  s = withDish(s, 'mon-dinner', { name: '김치찌개' });
  const id = M.getSlot(M.getWeek(s, WEEK), 'mon-dinner').dishes[0].id;
  s = K.rateDish(s, WEEK, 'mon-dinner', id, 'good');
  assert.deepEqual(K.ratingHistory(s), { liked: ['김치찌개'], disliked: [] });
  s = K.rateDish(s, WEEK, 'mon-dinner', id, 'good');
  assert.equal(K.findDish(s, WEEK, 'mon-dinner', id).rating, null, '같은 평가를 다시 누르면 취소');
  s = K.toggleLock(s, WEEK, 'mon-dinner', id);
  assert.equal(K.findDish(s, WEEK, 'mon-dinner', id).locked, true);
  s = K.setSlotServings(s, WEEK, 'mon-dinner', 5);
  assert.equal(K.slotServings(s, M.getSlot(M.getWeek(s, WEEK), 'mon-dinner')), 5);
  // 메뉴를 고쳐 저장해도 인분은 남는다
  s = M.setSlot(s, WEEK, 'mon-dinner', { cook: true, dishes: ['된장찌개'] });
  assert.equal(M.getSlot(M.getWeek(s, WEEK), 'mon-dinner').servings, 5);
});

test('계획할 주: 계획 요일부터는 다음 주, 그 전에는 이번 주', () => {
  assert.equal(K.checkupTarget('2026-12-13', 'sun'), WEEK); // 일요일
  assert.equal(K.checkupTarget('2026-12-11', 'sun'), '2026-12-07'); // 금요일 → 이번 주
  assert.equal(K.checkupTarget('2026-12-11', 'fri'), WEEK);
});

test('요리할 칸 고르기', () => {
  let s = base();
  s = K.setCookSlots(s, WEEK, ['mon-dinner', 'sat-lunch']);
  assert.deepEqual(K.cookKeys(s, WEEK).sort(), ['mon-dinner', 'sat-lunch']);
});

test('AI 초안은 고른 칸에만 넣고, 고정한 요리는 남긴다', () => {
  let s = base();
  s.memos = [M.makeMemo('마파두부')];
  const memoId = s.memos[0].id;
  s = M.setSlot(s, WEEK, 'mon-dinner', { cook: true, dishes: [{ id: 'keep', name: '김치', locked: true }, { id: 'old', name: '라면', ai: true }] });
  s = M.setSlot(s, WEEK, 'tue-dinner', { cook: true, dishes: [{ id: 't', name: '그대로' }] });
  const draft = { slots: [
    { slot: 'mon-dinner', dishes: [{ name: '김치', role: 'side', ingredients: [] }, { name: '마파두부', role: 'main', minutes: 20, memoId, ingredients: [{ name: '두부', qty: 1, unit: '모' }] }] },
    { slot: 'tue-dinner', dishes: [{ name: '안 들어감', role: 'main', ingredients: [] }] },
  ] };
  s = K.applyDraft(s, WEEK, draft, ['mon-dinner']);
  const mon = M.getSlot(M.getWeek(s, WEEK), 'mon-dinner').dishes;
  assert.deepEqual(mon.map((d) => d.name), ['김치', '마파두부']);
  assert.equal(mon[0].id, 'keep');
  assert.equal(mon[1].memoId, memoId);
  assert.equal(mon[1].servings, 2);
  assert.equal(M.getSlot(M.getWeek(s, WEEK), 'tue-dinner').dishes[0].name, '그대로');
  assert.equal(s.memos[0].status, 'planned');
});

test('못 먹은 메뉴를 메모함으로 돌리기, 지난 메뉴 모으기', () => {
  let s = base();
  s = K.carryOver(s, ['카레']);
  assert.equal(s.memos[0].title, '카레');
  assert.equal(s.memos[0].carried, true);
  s = M.ensureWeek(s, '2026-12-07');
  s = M.setSlot(s, '2026-12-07', 'fri-dinner', { cook: true, dishes: ['짜장면'] });
  assert.deepEqual(K.recentDishes(s, WEEK), ['짜장면']);
});

test('레시피 화면의 집에 있음 표시', () => {
  const s = base();
  s.ingredients = [M.makeIngredient({ name: '두부', qty: 1, unit: '모' }, TODAY), M.makeIngredient({ name: '양파', qty: null }, TODAY)];
  const marked = K.markHave(s, [
    { name: '두부', qty: 2, unit: '모' },
    { name: '양파', qty: 1, unit: '개' },
    { name: '대파', qty: 1, unit: '단' },
    { name: '간장', qty: 1, unit: '큰술' },
  ], TODAY);
  assert.deepEqual(marked.map((m) => m.have), ['some', 'yes', 'no', 'staple']);
});

test('예전 데이터도 2단계 형태로 읽힌다', () => {
  const s = M.normalizeState({ ingredients: [], memos: [], weeks: {}, settings: { people: 3 } });
  assert.deepEqual(s.recipes, {});
  assert.equal(s.shopping, null);
  assert.equal(s.settings.aiModel, '');
  assert.equal(s.settings.people, 3);
});
