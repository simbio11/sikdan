// v0.10 장보기: 재료 이름 맞추기, 지난 날 메뉴, 기간을 정한 장보기, 예전 기록. 자료는 모두 지어낸 것이다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as M from '../js/model.js';
import * as K from '../js/kitchen.js';
import * as D from '../js/dashboard.js';
import * as E from '../js/extras.js';
import { fakeIndexedDB, openApp, tick } from './fake-app.mjs';

const WEEK = '2027-03-01'; // 월요일
const TODAY = '2027-03-04'; // 목요일
const ing = (name, qty, unit, more = {}) => ({ ...M.makeIngredient({ name, qty, unit }, TODAY), ...more });
function plan(s, date, name, ingredients, more = {}) {
  const r = K.planAhead(s, date, 'dinner', [name]);
  const dish = M.getSlot(M.getWeek(r.state, r.start), r.key).dishes.at(-1);
  return M.setSlot(r.state, r.start, r.key, { cook: true, dishes: M.getSlot(M.getWeek(r.state, r.start), r.key).dishes.map((d) => (d === dish ? { ...d, ingredients, servings: 2, ...more } : d)) });
}
const buys = (s, where = WEEK) => K.computeShopping(s, where, TODAY).map((i) => [i.name, i.qty]);

test('이름이 들어 있기만 한 다른 재료는 맞추지 않음', () => {
  const different = `
    순두부=두부, 연두부=두부, 양배추=배추, 양상추=상추, 고추장=고추, 김치만두=김치, 참치액젓=참치, 돈까스소스=돈까스, 배추김치=배추, 새우젓=새우,
    멸치액젓=멸치, 토마토케첩=토마토, 방울토마토=토마토, 파스타소스=파스타, 감자전분=감자, 튀김가루=김가루, 고사리=사리, 쌀국수=국수, 칼국수=국수, 떡갈비=갈비,
    돈까스용 돼지고기=돈까스, 마늘쫑=마늘, 우유식빵=우유, 땅콩버터=버터, 크림치즈=치즈, 열무김치=김치, 단호박=호박, 호박고구마=호박, 돼지감자=감자, 만두피=만두,
    샐러드드레싱=샐러드, 건새우=새우, 라면사리=라면, 파=양파, 대파=쪽파, 진간장=국간장, 소고기=돼지고기, 어묵탕=어묵, 초고추장=고추장, 오이고추=오이`;
  const same = `
    다진 돼지고기=돼지고기, 돼지고기 앞다리살=돼지고기, 돼지고기 목살=목살, 대패삼겹살=삼겹살, 한우 국거리=한우, 샤브용 소고기=소고기, 대파(흰 부분)=대파, 파=대파,
    배추김치=김치, 신김치=김치, 김치국물=김치, 깐마늘=마늘, 청양고추=고추, 참치캔=참치, 새우살=새우, 칵테일새우=새우, 달걀=계란, 계란노른자=계란, 카레가루=카레,
    파스타면=파스타, 우동사리=우동, 황태채=황태, 표고버섯=표고, 표고버섯=버섯, 피자치즈=치즈, 모짜렐라치즈=모짜렐라, 국물용 멸치=멸치, 닭=닭고기, 닭볶음탕용 닭=닭,
    샐러드채소=샐러드, 해물믹스=해물, 마른미역=미역, 애호박=호박, 비엔나소시지=소세지, 두부 부침용=두부, 레몬즙=레몬, 유부초밥용 유부=유부, 양배추채=양배추, 진간장=간장, 백미=쌀,
    계란 30구=계란, 양파 반 쪽=양파, 소고기 호주산=소고기, 새우 냉동=새우, 김치 조금=김치, 돼지고기 불고기=돼지고기, 돼지고기 전지=돼지고기, 두부 한 모=두부`;
  const pairs = (t) => t.trim().split(/,\s*/).map((p) => p.split('='));
  for (const [a, b] of pairs(different)) for (const [x, y] of [[a, b], [b, a]]) assert.equal(K.sameIngredient(x, y), false, `${x} ≠ ${y}`);
  for (const [a, b] of pairs(same)) for (const [x, y] of [[a, b], [b, a]]) assert.equal(K.sameIngredient(x, y), true, `${x} = ${y}`);
  assert.ok(pairs(different).length > 35 && pairs(same).length > 35);
});

test('집에 비슷한 이름이 있어도 살 것에 나오고, 요리해도 다른 재료는 줄지 않음', () => {
  for (const [have, dish, need] of [['순두부', '두부조림', '두부'], ['양배추', '배춧국', '배추'], ['고추장', '고추볶음', '고추'], ['김치만두', '김치찌개', '김치']]) {
    let s = { ...M.emptyState(), ingredients: [ing(have, 1, '개')] };
    s = plan(s, TODAY, dish, [{ name: need, qty: 1, unit: '개' }]);
    assert.deepEqual(buys(s), [[need, 1]], dish);
    const x = K.weekDishes(s, WEEK)[0];
    const r = K.cookDish(s, WEEK, x.key, x.dish.id, TODAY);
    assert.deepEqual(r.state.ingredients, s.ingredients, `${dish} 뒤 ${have}`);
    assert.deepEqual(r.missing, [need]);
    assert.equal(K.markHave(s, [{ name: need, qty: 1, unit: '개' }], TODAY)[0].have, 'no');
  }
  // 두 재료가 다 필요하면 따로 나온다
  const s = plan(plan(M.emptyState(), TODAY, '두부조림', [{ name: '두부', qty: 1, unit: '모' }]), M.addDays(TODAY, 1), '순두부찌개', [{ name: '순두부', qty: 1, unit: '모' }]);
  assert.deepEqual(buys(s), [['두부', 1], ['순두부', 1]]);
  // 지난번 산 값도 다른 재료 것을 쓰지 않는다
  assert.equal(E.lastPrice({ purchases: [{ name: '순두부', price: 1200, date: TODAY }] }, '두부'), null);
});

test('먼저 쓸 재료: 이름만 있는 메뉴도 그 재료를 쓰는 요리인지 제대로 가림', () => {
  const uses = (stock, dish) => {
    const s = K.planAhead({ ...M.emptyState(), ingredients: [ing(stock, 1, '개', { expiresAt: M.addDays(TODAY, 1) })] }, TODAY, 'dinner', [dish]).state;
    return D.useSoonPlan(s, TODAY)[0].uses.length;
  };
  for (const [a, b] of [['두부', '두부조림'], ['김치', '참치김치찌개'], ['순두부', '순두부찌개'], ['양배추', '양배추쌈'], ['소고기', '소고기뭇국']]) assert.equal(uses(a, b), 1, `${b}: ${a}`);
  for (const [a, b] of [['두부', '순두부찌개'], ['배추', '양배추쌈'], ['고추', '고추장찌개'], ['김치', '김치만두국']]) assert.equal(uses(a, b), 0, `${b}: ${a}`);
});

test('완료를 안 누른 지난 날 메뉴는 살 것에 안 나오고, 오늘 것은 나옴', () => {
  let s = plan(M.emptyState(), '2027-03-02', '카레', [{ name: '감자', qty: 2, unit: '개' }], { filled: 'table' });
  assert.deepEqual(buys(s), []);
  assert.deepEqual(K.guessedDishes(s, WEEK, TODAY), []);
  s = plan(s, TODAY, '감잣국', [{ name: '감자', qty: 1, unit: '개' }]);
  assert.deepEqual(buys(s), [['감자', 1]]);
});

test('다시 계산: 값과 체크가 남고, 체크한 것보다 더 필요해지면 체크를 풂', () => {
  let s = plan(M.emptyState(), TODAY, '두부조림', [{ name: '두부', qty: 1, unit: '모' }]);
  s = K.refreshShopping(s, WEEK, TODAY);
  s = K.addShoppingItem(s, '우유 1개', WEEK);
  s.shopping.items = s.shopping.items.map((i) => ({ ...i, checked: i.name === '두부', price: 1500 }));
  const id = s.shopping.items[0].id;
  let r = K.refreshShopping(s, WEEK, TODAY).shopping.items;
  assert.deepEqual(r.map((i) => [i.name, i.checked, i.price]), [['두부', true, 1500], ['우유', false, 1500]]);
  assert.equal(r[0].id, id);
  r = K.refreshShopping(plan(s, M.addDays(TODAY, 1), '두부전', [{ name: '두부', qty: 1, unit: '모' }]), WEEK, TODAY).shopping.items;
  assert.deepEqual([r[0].qty, r[0].checked, r[0].price], [2, false, 1500]);
  // 메뉴를 지워 더는 필요 없어도 이미 담은(체크한) 것은 사라지지 않는다
  r = K.refreshShopping({ ...s, weeks: {} }, WEEK, TODAY).shopping.items;
  assert.deepEqual(r.map((i) => i.name), ['두부', '우유']);
});

const PERIOD = { from: TODAY, to: '2027-03-20' };
function mapo() {
  let s = M.emptyState();
  for (const d of ['2027-03-02', TODAY, '2027-03-08', '2027-03-18', '2027-03-22']) {
    s = plan(s, d, d === TODAY ? '두부조림' : '두부조림 밥', [{ name: '두부', qty: 1, unit: '모' }, { name: '다진 돼지고기', qty: 120, unit: 'g' }, { name: '파스타면', qty: 100, unit: 'g' }]);
  }
  return s;
}

test('기간 장보기: 주를 넘어 한 번에 세고, 오래 못 가는 재료는 나중 몫을 알려 줌', () => {
  const s = mapo();
  assert.deepEqual(buys(s), [['두부', 1], ['다진 돼지고기', 120], ['파스타면', 100]], '이번 주는 예전처럼 한 주만');
  const list = K.computeShopping(s, PERIOD, TODAY);
  assert.deepEqual(list.map((i) => [i.name, i.qty]), [['두부', 3], ['다진 돼지고기', 360], ['파스타면', 300]]);
  const early = Object.fromEntries(list.map((i) => [i.name, i.early]));
  assert.deepEqual(early['두부'], { date: '2027-03-18', qty: 1, unit: '모', days: 5, freeze: false });
  assert.deepEqual(early['다진 돼지고기'], { date: '2027-03-08', qty: 240, unit: 'g', days: 3, freeze: true });
  assert.equal(early['파스타면'], undefined);
  assert.ok(K.computeShopping(s, WEEK, TODAY).every((i) => !i.early), '한 주 목록에는 안 붙임');
  // 재료 채우기도 기간 전체에
  let bare = K.planAhead(K.planAhead(M.emptyState(), TODAY, 'lunch', ['카레']).state, '2027-03-19', 'lunch', ['카레']).state;
  bare = K.fillIngredients(bare, PERIOD, { 카레: { ingredients: [{ name: '감자', qty: 1, unit: '개' }], servings: 2, from: 'mine' } }, TODAY);
  assert.deepEqual(bare.filled, ['카레']);
  assert.deepEqual(buys(bare.state, PERIOD), [['감자', 2]]);
});

test('주별 목록 ↔ 기간 목록: 손으로 더한 것·체크한 것은 이어지고, 저장 모양은 예전 앱도 읽음', () => {
  let s = K.refreshShopping(mapo(), WEEK, TODAY);
  assert.deepEqual(Object.keys(s.shopping).sort(), ['items', 'updatedAt', 'week'], '한 주 목록은 예전 모양 그대로');
  s = K.addShoppingItem(s, '키친타월', WEEK);
  s.shopping.items = s.shopping.items.map((i) => (i.name === '두부' ? { ...i, checked: true } : i));
  const p = K.refreshShopping(s, PERIOD, TODAY).shopping;
  assert.deepEqual([p.week, p.from, p.to], [WEEK, PERIOD.from, PERIOD.to]);
  assert.deepEqual(p.items.map((i) => [i.name, i.checked]), [['두부', false], ['다진 돼지고기', false], ['파스타면', false], ['키친타월', false]]);
  assert.deepEqual(K.shoppingScope(p), PERIOD);
  assert.deepEqual(K.shoppingScope({ week: WEEK, items: [] }), { from: WEEK, to: '2027-03-07' });
  assert.equal(D.shoppingSummary({ shopping: p }, '2027-03-15').left, 4, '기간이 안 끝난 목록은 홈에 보임');
  assert.equal(D.shoppingSummary({ shopping: p }, '2027-03-21'), null);
  // 다른 기간을 보며 손으로 더해도 앞 목록의 손으로 더한 것이 남는다
  const added = K.addShoppingItem(K.switchShopping(s, K.weekScope('2027-03-08')), '우유', '2027-03-08').shopping;
  assert.deepEqual(added.items.map((i) => i.name), ['두부', '키친타월', '우유']);
  assert.equal(added.week, '2027-03-08');
});

// ---------- 0.9.0 에서 쓰던 기록 ----------

const now = M.toISODate(new Date());
const thisWeek = M.weekStart(now);
const day = (n) => M.addDays(now, n);
// 0.9.0 이 저장하던 모양 그대로(장보기는 week 만, 새로 생긴 값은 없음)
function record090() {
  let s = M.emptyState();
  const w = (st, date, meal, dishes, extra = {}) => M.setSlot(M.ensureWeek(st, M.weekStart(date)), M.weekStart(date), M.slotKey(M.dayKeyOf(date), meal), { cook: true, dishes, ...extra });
  s = w(s, now, 'dinner', [{ id: 'a', name: '두부조림', helios: true, ingredients: [{ name: '두부', qty: 1, unit: '모' }], servings: 2, filled: 'table' }]);
  s = w(s, day(1), 'dinner', [{ id: 'b', name: '반찬 미리', prepped: day(-1), cookedAt: day(-1) }]);
  s = w(s, day(2), 'lunch', [{ id: 'c', name: '두부조림 밥', helios: true, ingredients: [{ name: '두부', qty: 1, unit: '모' }], servings: 2, filled: 'table' }]);
  s = w(s, day(9), 'lunch', [{ id: 'd', name: '두부조림 밥', helios: true, ingredients: [{ name: '두부', qty: 1, unit: '모' }], servings: 2, filled: 'table' }]);
  s.ingredients = [M.makeIngredient({ name: '순두부', qty: 1, unit: '봉' }, now)];
  s.shopping = { week: thisWeek, items: [
    { id: 'x', name: '감자', qty: 2, unit: '개', section: 'veg', checked: true, dishes: ['카레'], have: '', price: 3000 },
    { id: 'y', name: '키친타월', qty: null, unit: '', section: 'etc', checked: false, manual: true, dishes: [], have: '' },
  ], updatedAt: new Date().toISOString() };
  s.helios = { at: new Date(Date.now() - 3600e3).toISOString(), slots: { [`${now}|dinner`]: { kind: 'dish', text: '두부조림', ids: ['a'] } } };
  s.updatedAt = new Date().toISOString();
  return JSON.parse(JSON.stringify(s));
}

test('0.9.0 기록이 그대로 열리고, 장보기 목록·체크·값·손으로 더한 것이 남음', async () => {
  const before = record090();
  const idb = fakeIndexedDB({ state: structuredClone(before) });
  const app = await openApp({ idb, hash: '#/shop', live: true });
  assert.deepEqual(M.normalizeState(before), before, '읽을 때 바뀌는 것 없음');
  for (const key of ['home', 'fridge', 'plan', 'memo', 'recipes', 'settings', 'checkup']) app.go(key);
  await tick();
  assert.deepEqual(idb.data.state.shopping, before.shopping);
  assert.deepEqual(idb.data.state.weeks[thisWeek], before.weeks[thisWeek]);
  app.go('shop');
  for (const t of ['감자', '3,000', '키친타월', '식단표로 다시 계산', '체크한 1개 냉장고에 넣기']) assert.ok(app.html().includes(t), t);
  app.$('#shop-calc').press();
  await tick();
  assert.deepEqual(idb.data.state.shopping.items.map((i) => [i.name, i.checked, i.price]).slice(-2), [['감자', true, 3000], ['키친타월', false, undefined]]);
  assert.ok(app.html().includes('두부') && idb.data.state.shopping.items[0].name === '두부', '순두부가 있어도 두부를 사야 함');
});

test('화면에서 기간 정하기 → 계산 → 한 번에 만들기', async () => {
  const idb = fakeIndexedDB({ state: record090() });
  const app = await openApp({ idb, hash: '#/shop', live: true });
  const dlg = app.$('#dialog');
  app.$('#shop-period').press();
  assert.ok(app.$('#shop-from').value === now && app.$('#shop-to').value === day(13), '오늘부터 2주');
  assert.ok(app.html().includes('여러 번 나오는 메뉴') && app.html().includes('3번'));
  assert.ok(app.html().includes('키친타월') && app.html().includes('손으로 더했거나 체크한 것'));
  app.$('#shop-calc').press();
  await tick();
  let sh = idb.data.state.shopping;
  assert.deepEqual([sh.from, sh.to, sh.items[0].name, sh.items[0].qty], [now, day(13), '두부', 3]);
  assert.match(app.html(), /부터 쓸 1모 몫은 그때 사는 게 나아요\(냉장 5일쯤\)/);
  // 마지막 날을 바꾸면 그 기간으로
  app.$('#shop-to').value = day(3);
  app.$('#shop-to').onchange();
  assert.ok(app.html().includes('아직 없어요') && app.html().includes('2번'));

  app.$('#shop-batch').press();
  assert.ok(dlg.open && dlg.innerHTML.includes('몰아 만들기') && dlg.innerHTML.includes('2끼 중 2끼'));
  dlg.querySelector('#batch-to').value = day(13);
  dlg.querySelector('#batch-to').onchange();
  assert.ok(dlg.innerHTML.includes('3끼 중 2끼') && dlg.innerHTML.includes('<small>냉동</small>'), '얼릴 날은 직접 고르게');
  dlg.querySelectorAll('[data-use]').find((b) => b.dataset.use.endsWith('|d')).press();
  for (const t of ['3끼 중 3끼', '냉장 2끼, 냉동 1끼', '두부는 얼리면 식감이 달라져요', '3모']) assert.ok(dlg.innerHTML.includes(t), t);
  dlg.querySelector('[data-act="cook"]').press();
  await tick();
  const st = idb.data.state;
  const find = (id) => Object.values(st.weeks).flatMap((w) => Object.values(w.slots)).flatMap((x) => x.dishes).find((d) => d.id === id);
  assert.deepEqual(['a', 'c', 'd'].map((id) => [find(id).cookedAt, find(id).frozen]), [[now, false], [now, false], [now, true]]);
  assert.match(app.$('#toast').textContent, /3끼 몫.*1끼는 얼려/);
  assert.equal(st.ingredients.length, 1, '순두부는 그대로');
  app.$('#shop-calc').press();
  await tick();
  assert.ok(!idb.data.state.shopping.items.some((i) => i.name === '두부'), '만든 뒤에는 살 것이 없음');
});

test('지난 목록은 그대로 보이고, 새로 계산하면 이번 주 목록이 됨', async () => {
  const s = record090();
  s.shopping.week = M.addDays(thisWeek, -7);
  const idb = fakeIndexedDB({ state: s });
  const app = await openApp({ idb, hash: '#/shop', live: true });
  assert.ok(app.html().includes('지난 장보기 목록이에요') && app.html().includes('감자') && app.html().includes('키친타월'));
  app.$('#shop-calc').press();
  await tick();
  assert.equal(idb.data.state.shopping.week, thisWeek);
  assert.ok(app.html().includes('키친타월') && !app.html().includes('지난 장보기 목록이에요'));
});

test('웹앱 저장 목록에 새 파일이 들어 있음', () => {
  assert.ok(readFileSync(new URL('../sw.js', import.meta.url), 'utf8').includes("'./js/names.js'"));
});
