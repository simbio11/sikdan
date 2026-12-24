// v0.10 헬리오스에 먹었다고 적은 기록 → 식단표 '만듦'과 재고. 자료는 모두 지어낸 것이다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import * as M from '../js/model.js';
import * as K from '../js/kitchen.js';
import * as E from '../js/extras.js';
import * as H from '../js/helios.js';
import { toRemote, fromRemote } from '../js/sync.js';
import { fakeIndexedDB, openApp, tick } from './fake-app.mjs';

const TODAY = '2027-03-04'; // 목요일
const AT = '2027-03-04T19:00:00+09:00';
const later = '2027-03-04T20:00:00+09:00';

// { '날짜|끼니': '먹은 글' | { text, plan } } → 사본
function snap(cells, { at = AT, date = TODAY } = {}) {
  const items = {};
  for (const [id, v] of Object.entries(cells)) {
    const [d, slot] = id.split('|');
    const x = typeof v === 'string' ? { text: v, plan: false } : v;
    (items[`agenda?date=${d}`] ??= { life: { meals: [] } }).life.meals.push({ slot, label: slot, kcal: null, pending: false, ...x });
  }
  return { v: 1, at, date, items };
}
const eat = (state, cells, opt, today = TODAY) => H.mergeEaten(state, H.eatenFrom(snap(cells, opt), today), today);
const ing = (id, name, qty, unit, boughtAt = '2027-03-01') => ({ ...M.makeIngredient({ name, qty, unit, boughtAt }, boughtAt), id, expiresAt: '2027-03-30' });
function put(s, date, meal, dishes, extra = {}) {
  const w = M.weekStart(date);
  return M.setSlot(M.ensureWeek(s, w), w, M.slotKey(M.dayKeyOf(date), meal), { cook: true, dishes, ...extra });
}
const dishesAt = (s, date, meal) => M.getSlot(M.getWeek(s, M.weekStart(date)), M.slotKey(M.dayKeyOf(date), meal)).dishes;
const curry = (id = 'c', name = '카레') => ({ id, name, helios: true, servings: 2, ingredients: [{ name: '감자', qty: 2, unit: '개' }, { name: '카레가루', qty: 50, unit: 'g' }] });
const base = () => put({ ...M.emptyState(), ingredients: [ing('p', '감자', 5, '개'), ing('k', '카레가루', 50, 'g')] }, '2027-03-02', 'lunch', [curry()]);
const stock = (s) => s.ingredients.map((i) => [i.name, i.qty]);

test('사본에서 먹은 기록만 꺼냄: 계획·빈 끼니·간식·앞날·오래된 날은 빼고', () => {
  const s = snap({
    '2027-03-04|lunch': '카레 1인분', '2027-03-04|dinner': { text: '잡채', plan: true }, '2027-03-03|lunch': { text: null, plan: false },
    '2027-03-03|snack': '과자', '2027-03-03|dinner': { text: '모양이 바뀐 기록' }, '2027-03-05|lunch': '앞날', '2027-02-01|lunch': '오래된 날',
  });
  delete s.items['agenda?date=2027-03-03'].life.meals.at(-1).plan;
  assert.deepEqual(H.eatenFrom(s, TODAY).cells, { '2027-03-04|lunch': '카레 1인분' });
  assert.deepEqual(H.eatenFrom(snap({ '2027-03-04|lunch': '카레' }, { date: '2027-03-03' }), TODAY).cells, {}, '사본을 올린 날 뒤는 못 믿음');
});

test('먹은 글 읽기: 양·열량·괄호를 떼고 나누고, 집에서 만든 것이 아니면 버림', () => {
  const read = {
    '된장찌개 1그릇 (250kcal) + 공기밥 1공기 (300kcal)': ['된장찌개', '밥'],
    '제육 400kcal + 잡곡밥 200g': ['제육볶음', '잡곡밥'],
    '김치볶음밥 2인분 = 1,070kcal (20:30)': ['김치볶음밥'],
    '두부조림 밥': ['두부조림'], '떡갈비 현미밥': ['떡갈비'], '카레라이스': ['카레'], '만두': ['만두'], '만두 5알': ['만두'],
    '카레 해먹었어요': ['카레'], '집에서 카레 만들어 먹음': ['카레'], '계란말이 반 접시, 콩나물국': ['계란말이', '콩나물국'],
  };
  for (const [t, names] of Object.entries(read)) assert.deepEqual(H.parseEaten(t), names, t);
  for (const t of ['카레 (외식)', '배달 카레', '회사 식당 카레', '이마트 카레', '3분 카레', '카레 밀키트', '남은 카레', '어제 만든 카레', '카레 대신 라면', '카레 못 먹음', '분식집 떡볶이', '카레 (예정)', '공복 유지', '', null]) assert.deepEqual(H.parseEaten(t), [], String(t));
});

test('먹었다고 적은 메뉴는 그날 만든 것이 되고 재고가 줄고, 다시 읽어도 두 번 줄지 않음', () => {
  const s = base();
  const cells = { '2027-03-02|lunch': '카레 1인분 (600kcal) + 공기밥 1공기 (300kcal)' };
  const a = eat(s, cells);
  assert.deepEqual(a.marked.map((x) => [x.date, x.meal, x.name, x.used]), [['2027-03-02', 'lunch', '카레', ['감자', '카레가루']]]);
  assert.deepEqual(stock(a.state), [['감자', 3]]);
  assert.equal(dishesAt(a.state, '2027-03-02', 'lunch')[0].cookedAt, '2027-03-02');
  assert.match(H.eatenText(a.marked), /카레을\(를\) 만든 것으로 표시했어요\. 재고에서 뺀 것: 감자, 카레가루\./);
  for (const opt of [{}, { at: later }]) {
    const again = eat(a.state, cells, opt);
    assert.equal(again.dirty, false);
    assert.equal(again.state, a.state);
  }
  // 글이 조금 바뀌어도, 다른 기기로 옮겨도, 칸을 지웠다 다시 적어도 한 번만
  assert.deepEqual(stock(eat(a.state, { '2027-03-02|lunch': '카레 2인분' }, { at: later }).state), [['감자', 3]]);
  assert.equal(eat(fromRemote(toRemote(a.state), M.emptyState()), cells).dirty, false);
  const retyped = put(a.state, '2027-03-02', 'lunch', [{ ...curry('new') }]);
  assert.deepEqual(stock(eat(retyped, cells, { at: later }).state), [['감자', 3]]);
  // 예전 사본이 늦게 와도 아무것도 안 함
  const newer = { ...s, helios: { at: later } };
  assert.equal(eat(newer, cells).state, newer);
});

test('분명하지 않으면 그대로: 다른 메뉴·외식·다른 끼니·요리 안 하는 칸·식단표에 없는 메뉴', () => {
  const s = base();
  for (const cells of [
    { '2027-03-02|lunch': '라면 1개' }, { '2027-03-02|lunch': '카레 (외식)' }, { '2027-03-02|dinner': '카레' }, { '2027-03-03|lunch': '카레' },
    { '2027-03-02|lunch': { text: '카레', plan: true } }, { '2027-03-02|lunch': '카레빵' }, { '2027-03-02|lunch': '카레우동' },
  ]) {
    const r = eat(s, cells);
    assert.equal(r.state, s, JSON.stringify(cells));
    assert.equal(r.asks.length, 0, JSON.stringify(cells));
  }
  const off = put(s, '2027-03-02', 'lunch', [curry()], { cook: false });
  assert.equal(eat(off, { '2027-03-02|lunch': '카레' }).marked.length, 0);
});

test('직접 누른 완료와 완료 취소를 지킴', () => {
  const w = M.weekStart('2027-03-02');
  const cells = { '2027-03-02|lunch': '카레' };
  // 먼저 직접 '요리 완료'를 눌렀으면 또 빼지 않는다
  const pressed = K.cookDish(base(), w, 'tue-lunch', 'c', TODAY).state;
  const a = eat(pressed, cells);
  assert.equal(a.marked.length, 0);
  assert.deepEqual(stock(a.state), [['감자', 3]]);
  assert.equal(dishesAt(a.state, '2027-03-02', 'lunch')[0].cookedAt, TODAY);
  // 그 뒤에 취소해도, 기록보다 먼저 취소했어도 저절로 다시 표시하지 않는다
  for (const undone of [K.uncookDish(a.state, w, 'tue-lunch', 'c'), K.uncookDish(pressed, w, 'tue-lunch', 'c')]) {
    const r = eat(undone, cells, { at: later });
    assert.equal(r.marked.length, 0);
    assert.equal(dishesAt(r.state, '2027-03-02', 'lunch')[0].cookedAt, undefined);
    assert.deepEqual(stock(r.state), [['감자', 3]]);
  }
  // 기록으로 표시한 것을 취소하면 뺀 재고가 돌아오고, 다시 읽어도 그대로
  const auto = eat(base(), cells).state;
  const back = K.uncookDish(auto, w, 'tue-lunch', 'c');
  assert.deepEqual(stock(back).sort(), [['감자', 5], ['카레가루', 50]].sort());
  assert.equal(back.ingredients.find((i) => i.name === '카레가루').expiresAt, '2027-03-30');
  assert.equal(eat(back, cells, { at: later }).marked.length, 0);
  // 다시 직접 누르는 것은 된다
  assert.deepEqual(stock(K.cookDish(back, w, 'tue-lunch', 'c', TODAY).state), [['감자', 3]]);
  // 미리 몰아 만들어 둔 것도 두 번 빼지 않는다
  const s = base();
  const batch = E.cookBatch(s, E.batchCandidates(s, { from: '2027-03-01', to: '2027-03-07' }, '2027-03-01'), '2027-03-01').state;
  assert.deepEqual(stock(eat(batch, cells).state), [['감자', 3]]);
});

test('그날 뒤에 산 재료에서는 빼지 않고, 남은 음식은 먹은 것으로', () => {
  const s = { ...base(), ingredients: [ing('new', '감자', 5, '개', '2027-03-03'), ing('k', '카레가루', 50, 'g')] };
  const r = eat(s, { '2027-03-02|lunch': '카레' });
  assert.deepEqual(stock(r.state), [['감자', 5]]);
  assert.deepEqual(r.marked[0].missing, ['감자']);
  let left = E.addLeftover(M.emptyState(), { name: '미역국', servings: 1, role: 'soup' }, '2027-03-02').state;
  left = E.placeLeftover(left, left.leftovers[0].id, '2027-03-01', 'wed-dinner');
  const l = eat(left, { '2027-03-03|dinner': '미역국 + 밥' });
  assert.equal(l.state.leftovers.length, 0);
  assert.ok(l.marked[0].leftover);
});

test('이름이 비슷하기만 하면 여쭤보고, 답한 대로 한 번만', () => {
  const s = put({ ...M.emptyState(), ingredients: [ing('g', '김치', 500, 'g')] }, '2027-03-03', 'dinner', [{ id: 'k', name: '돼지고기 김치찌개', servings: 2, ingredients: [{ name: '김치', qty: 300, unit: 'g' }] }]);
  const cells = { '2027-03-03|dinner': '김치찌개 1그릇 (250kcal)' };
  const a = eat(s, cells);
  assert.equal(a.marked.length, 0);
  assert.deepEqual(stock(a.state), [['김치', 500]]);
  assert.deepEqual(a.asks.map((x) => [x.date, x.meal, x.dish.name, x.text]), [['2027-03-03', 'dinner', '돼지고기 김치찌개', '김치찌개 1그릇 (250kcal)']]);
  assert.equal(eat(a.state, cells, { at: later }).dirty, false, '답하기 전에 다시 읽어도 하나만');
  const yes = H.answerEaten(a.state, a.asks[0].id, true);
  assert.deepEqual(stock(yes.state), [['김치', 200]]);
  assert.equal(dishesAt(yes.state, '2027-03-03', 'dinner')[0].cookedAt, '2027-03-03');
  const no = H.answerEaten(a.state, a.asks[0].id, false);
  assert.deepEqual(stock(no.state), [['김치', 500]]);
  for (const r of [yes, no]) {
    const again = eat(r.state, cells, { at: later });
    assert.deepEqual([again.dirty, again.asks.length], [false, 0]);
  }
  // 그사이 직접 완료를 누르면 묻는 것이 사라진다
  assert.equal(H.listEatenAsks(K.cookDish(a.state, '2027-03-01', 'wed-dinner', 'k', TODAY).state).length, 0);
});

test('계획 가져오기와 같이: 아직 안 정했다는 글은 요리로 넣지 않고, 예전에 넣은 것은 비움', () => {
  for (const t of ['맛있는거', '맛있는 것 먹기', '아무거나', '집밥', '뭐 먹지?', '고민 중', '냉장고 파먹기', '특식!']) assert.equal(H.parseMenu(t).kind, 'none', t);
  for (const t of ['맛있는 카레', '간단 비빔밥', '밥', '아무개네 국수']) assert.equal(H.parseMenu(t).kind, 'dish', t);
  // 0.9.0 이 '맛있는거'를 요리로 넣어 둔 칸
  const old = put(M.emptyState(), '2027-03-10', 'lunch', [{ id: 'x', name: '맛있는거', helios: true }]);
  old.helios = { at: AT, slots: { '2027-03-10|lunch': { kind: 'dish', text: '맛있는거', ids: ['x'] } } };
  const r = H.mergePlans(old, { at: later, cells: { '2027-03-10|lunch': '맛있는거' } }, TODAY);
  assert.deepEqual(dishesAt(r.state, '2027-03-10', 'lunch'), []);
  assert.equal(r.removed.length, 0);
  // 손댄 칸(직접 재료를 적은 것)은 그대로
  const mine = put(old, '2027-03-10', 'lunch', [{ id: 'x', name: '맛있는거', helios: true, ingredients: [{ name: '한우', qty: 300, unit: 'g' }], filled: 'mine' }]);
  assert.equal(dishesAt(H.mergePlans(mine, { at: later, cells: { '2027-03-10|lunch': '맛있는거' } }, TODAY).state, '2027-03-10', 'lunch').length, 1);
});

// ---------- 앱에서: 열 때 저절로 읽기 ----------

test('앱을 열면 먹은 기록을 읽어 만듦으로 바꾸고, 비슷한 것은 식단표에서 물어봄', async () => {
  const now = M.toISODate(new Date());
  const yesterday = M.addDays(now, -1);
  const bought = M.addDays(now, -3);
  let s = put({ ...M.emptyState(), ingredients: [ing('p', '감자', 5, '개', bought), ing('g', '김치', 500, 'g', bought)] }, yesterday, 'lunch', [curry('c', '카레 밥')]);
  s = put(s, yesterday, 'dinner', [{ id: 'k', name: '돼지고기 김치찌개', servings: 2, ingredients: [{ name: '김치', qty: 300, unit: 'g' }] }]);
  s = JSON.parse(JSON.stringify(s));
  const file = () => ({ name: 'snapshot.json.gz', data: gzipSync(JSON.stringify(snap({ [`${yesterday}|lunch`]: '카레 1인분', [`${yesterday}|dinner`]: '김치찌개' }, { at: new Date().toISOString(), date: now }))).toString('base64') });
  const idb = fakeIndexedDB({ state: s });
  const local = { 'sikdan:helios-in': JSON.stringify({ linked: true, name: 'snapshot.json.gz' }) };
  const plugins = {
    Sikdan: { takeShare: async () => ({}), addListener: async () => {}, readPicked: async () => file(), pickFile: async () => file(), forgetPicked: async () => {} },
    LocalNotifications: { addListener: async () => {}, checkPermissions: async () => ({ display: 'denied' }), requestPermissions: async () => ({ display: 'denied' }), schedule: async () => {}, cancel: async () => {} },
  };
  const app = await openApp({ idb, local, plugins, live: true, hash: '#/plan' });
  for (let i = 0; i < 40 && !JSON.parse(local['sikdan:helios-in']).readAt; i++) await tick();
  await tick();
  const qty = (name) => idb.data.state.ingredients.find((i) => i.name === name)?.qty;
  assert.equal(qty('감자'), 3);
  assert.equal(qty('김치'), 500);
  assert.match(app.$('#toast').textContent, /먹었다고 적은 카레 밥.*감자.*골라 주실 것이 1개/);
  assert.ok(app.html().includes('헬리오스에 먹었다고 적은 것 1개') && app.html().includes('돼지고기 김치찌개'));
  app.$('[data-eask]').press();
  await tick();
  assert.equal(qty('김치'), 200);
  assert.ok(!app.html().includes('헬리오스에 먹었다고 적은 것'));

  // 레시피 창에서 까닭을 보여 주고, 취소하면 재고가 돌아온다
  const dlg = app.$('#dialog');
  globalThis.__sikdan.openRecipe(M.weekStart(yesterday), M.slotKey(M.dayKeyOf(yesterday), 'lunch'), 'c');
  assert.ok(dlg.innerHTML.includes("헬리오스에 '카레 1인분'(으)로 먹었다고 적혀 있어서"));
  dlg.querySelector('[data-act="uncook"]').press();
  await tick();
  assert.equal(qty('감자'), 5);
  assert.ok(dlg.innerHTML.includes('재고를 되돌렸어요: 감자'));

  // 앱을 껐다 켜서 같은 파일을 다시 읽어도 그대로
  const again = await openApp({ idb, local, plugins, live: true, hash: '#/plan' });
  await tick(120);
  assert.equal(qty('감자'), 5);
  assert.equal(qty('김치'), 200);
  assert.ok(!again.html().includes('헬리오스에 먹었다고 적은 것'));
  globalThis.__sikdan.openHeliosIn();
  assert.ok(again.$('#dialog').innerHTML.includes('먹었다고 적은 메뉴는 만든 것으로 표시해'));
});
