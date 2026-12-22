// 헬리오스 식단 계획 가져오기. 자료는 모두 지어낸 것이다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import * as M from '../js/model.js';
import * as K from '../js/kitchen.js';
import * as H from '../js/helios.js';
import { toRemote, fromRemote } from '../js/sync.js';
import { exportBackup } from '../js/store.js';

const TODAY = '2027-03-03'; // 수요일
const WEEK = '2027-03-01';

const meals = (o) => ['breakfast', 'lunch', 'dinner', 'snack'].map((slot) => ({
  slot, label: slot, text: o[slot]?.text ?? null, kcal: null, plan: Boolean(o[slot]?.text) && o[slot].plan !== false,
}));

// agenda 는 가까운 날, calendar 는 먼 날. plan 은 { 날짜: { lunch, dinner, breakfast } }
function snap(plan, { at = '2027-03-03T09:00:00+09:00', date = TODAY, near = 7 } = {}) {
  const items = { home: {} };
  const days = {};
  for (let i = -3; i < 30; i++) {
    const d = M.addDays(date, i);
    const p = Object.fromEntries(Object.entries(plan[d] || {}).map(([k, v]) => [k, typeof v === 'string' ? { text: v } : v]));
    if (i <= near) items[`agenda?date=${d}`] = { date: d, life: { meals: meals(p) } };
    days[d] = { date: d, lunch_menu: p.lunch?.text ?? null, dinner_menu: p.dinner?.text ?? null };
  }
  items['calendar?end=2027-04-11&start=2027-03-01'] = { start: '2027-03-01', end: '2027-04-11', days, events: [] };
  return { v: 1, at, date, items };
}

const run = (state, plan, opt, today = TODAY) => H.mergePlans(state, H.plansFrom(snap(plan, opt), today), today);
const slotOf = (state, date, meal) => M.getSlot(M.getWeek(state, M.weekStart(date)), M.slotKey(M.dayKeyOf(date), meal));
const names = (state, date, meal) => slotOf(state, date, meal).dishes.map((d) => d.name);
const later = (n) => `2027-03-03T${String(9 + n).padStart(2, '0')}:00:00+09:00`;

test('사본 읽기: gz 와 json 을 읽고, 다른 파일은 이유를 알려 줌', async () => {
  const s = snap({});
  const gz = await H.readSnapshot(new Uint8Array(gzipSync(JSON.stringify(s))));
  assert.equal(gz.date, TODAY);
  assert.equal((await H.readSnapshot(new TextEncoder().encode(JSON.stringify(s)))).date, TODAY);
  for (const bad of ['{"app":"sikdan"}', '아무 글', '[]', '{"items":{},"date":"x"}']) {
    await assert.rejects(() => H.readSnapshot(new TextEncoder().encode(bad)), /snapshot\.json\.gz/);
  }
  await assert.rejects(() => H.readSnapshot(new Uint8Array([0x1f, 0x8b, 1, 2, 3])), /snapshot\.json\.gz/);
});

test('계획만 꺼냄: 먹은 기록·지난 날은 빼고, 먼 날은 달력에서', () => {
  const p = H.plansFrom(snap({
    '2027-03-02': { lunch: '비빔밥' },
    '2027-03-03': { lunch: { text: '라면 (500kcal)', plan: false }, dinner: '된장찌개' },
    '2027-03-20': { lunch: '카레', dinner: '[[메뉴/잡채|잡채]]' },
  }), TODAY);
  assert.ok(!('2027-03-02|lunch' in p.cells), '지난 날');
  assert.ok(!('2027-03-03|lunch' in p.cells), '먹은 기록');
  assert.equal(p.cells['2027-03-03|dinner'], '된장찌개');
  assert.equal(p.cells['2027-03-20|lunch'], '카레');
  assert.equal(p.cells['2027-03-20|dinner'], '잡채');
  assert.equal(p.cells['2027-03-21|lunch'], '', '사본에 있는 빈 칸은 계획 없음');
  assert.ok(!('2027-05-01|lunch' in p.cells), '사본에 없는 날은 모름');
  // 며칠 지난 사본이면 오늘부터만
  const old = H.plansFrom(snap({ '2027-03-03': { lunch: '카레' }, '2027-03-05': { lunch: '잡채' } }), '2027-03-05');
  assert.ok(!('2027-03-03|lunch' in old.cells));
  assert.equal(old.cells['2027-03-05|lunch'], '잡채');
});

test('메뉴 글 나누기와 요리하지 않는 끼니 가리기', () => {
  const kind = (t) => H.parseMenu(t).kind;
  for (const t of ['.', '-', ' ', '…', null, '없음']) assert.equal(kind(t), 'none', String(t));
  for (const t of ['외식', '친구랑 외식', '배달', '회식', '아침 건너뜀', '홈플러스 음식', '롯데마트 저녁', '코스트코 초밥', '편의점 도시락', '안 먹음']) assert.equal(kind(t), 'out', t);
  assert.deepEqual(H.parseMenu('된장찌개, 계란말이 + 밥').names, ['된장찌개', '계란말이', '밥']);
  assert.deepEqual(H.parseMenu('돈까스 1인분 (650kcal) + 공기밥 1공기 (300kcal)').names, ['돈까스', '공기밥']);
  assert.deepEqual(H.parseMenu('제육볶음 밥').names, ['제육볶음 밥'], '띄어쓰기로는 나누지 않음');
  assert.deepEqual(H.parseMenu('홈플러스 삼겹살').names, ['홈플러스 삼겹살'], '가게에서 산 재료로 하는 요리');
  assert.deepEqual(H.parseMenu('카레/카레').names, ['카레']);
});

test('처음 가져오기: 칸에 들어가고, 외식은 요리 칸을 끄고 표시만', () => {
  const r = run(M.emptyState(), {
    '2027-03-04': { lunch: '제육볶음 밥', dinner: '외식' },
    '2027-03-05': { lunch: '홈플러스 음식' },
    '2027-03-20': { lunch: '카레' },
    '2027-03-21': { lunch: '.' },
  });
  assert.equal(r.added.length, 2);
  assert.equal(r.out.length, 2);
  assert.deepEqual(names(r.state, '2027-03-04', 'lunch'), ['제육볶음 밥']);
  assert.equal(slotOf(r.state, '2027-03-04', 'lunch').cook, true);
  assert.deepEqual({ ...slotOf(r.state, '2027-03-04', 'dinner') }, { cook: false, dishes: [], out: '외식' });
  assert.equal(slotOf(r.state, '2027-03-05', 'dinner').cook, true, '다른 저녁 칸은 그대로');
  assert.deepEqual(names(r.state, '2027-03-21', 'lunch'), []);
  // 가져온 메뉴는 직접 적은 메뉴로 다뤄 식단 계획 때 AI 가 바꾸지 않고, 외식 칸은 재료·장보기에 없다
  assert.ok(K.userPlanned(r.state, WEEK).some((x) => x.dish.name === '제육볶음 밥'));
  assert.ok(!K.cookKeys(r.state, WEEK).includes('thu-dinner'));
  assert.deepEqual(K.weekNeeds(r.state, WEEK), []);
});

test('공복은 요리하려던 빈 칸만 끄고, 나머지 칸에는 표시하지 않음', () => {
  let s = K.planAhead(M.emptyState(), '2027-03-05', 'breakfast', ['토스트']).state;
  s = M.setSlot(s, WEEK, 'sat-breakfast', { cook: true, dishes: [] });
  const fast = { breakfast: '아침 건너뜀' };
  const r = run(s, { '2027-03-04': fast, '2027-03-05': fast, '2027-03-06': fast });
  assert.equal(slotOf(r.state, '2027-03-04', 'breakfast').out, undefined);
  assert.deepEqual(names(r.state, '2027-03-05', 'breakfast'), ['토스트']);
  assert.equal(r.asks.length, 0);
  assert.deepEqual({ ...slotOf(r.state, '2027-03-06', 'breakfast') }, { cook: false, dishes: [], out: '아침 건너뜀' });
});

test('다시 가져와도 두 번 들어가지 않고 기록도 안 바뀜', () => {
  const plan = { '2027-03-04': { lunch: '제육볶음', dinner: '외식' }, '2027-03-18': { dinner: '갈비찜, 잡채' } };
  const a = run(M.emptyState(), plan);
  const b = run(a.state, plan, { at: later(1) });
  assert.equal(b.dirty, false);
  assert.equal(b.state, a.state);
  assert.deepEqual(names(b.state, '2027-03-18', 'dinner'), ['갈비찜', '잡채']);
  assert.match(H.resultText(b), /같아요/);
  // 식단표에 이미 같은 메뉴를 적어 뒀으면 더하지 않는다
  let s = K.planAhead(M.emptyState(), '2027-03-04', 'lunch', ['제육 볶음']).state;
  const c = run(s, plan);
  assert.deepEqual(names(c.state, '2027-03-04', 'lunch'), ['제육 볶음']);
  assert.equal(c.asks.length, 0);
  // 앱을 다시 열어 저장본을 읽어도(드라이브 동기화로 받아도) 기억이 남는다
  const back = fromRemote(toRemote(a.state), M.emptyState());
  assert.equal(run(back, plan, { at: later(2) }).dirty, false);
});

test('헬리오스에서 바뀌면: 안 건드린 칸은 바꾸고, 지우면 뺀다', () => {
  const a = run(M.emptyState(), { '2027-03-04': { lunch: '제육볶음', dinner: '갈비찜' }, '2027-03-05': { lunch: '카레', dinner: '외식' } });
  const b = run(a.state, { '2027-03-04': { lunch: '오므라이스', dinner: '외식' }, '2027-03-05': { dinner: '잡채' }, '2027-03-06': { lunch: '카레' } }, { at: later(1) });
  assert.deepEqual(names(b.state, '2027-03-04', 'lunch'), ['오므라이스']);
  assert.equal(slotOf(b.state, '2027-03-04', 'dinner').out, '외식');
  assert.deepEqual(names(b.state, '2027-03-05', 'lunch'), [], '지운 점심');
  assert.equal(slotOf(b.state, '2027-03-05', 'lunch').cook, false);
  assert.deepEqual(names(b.state, '2027-03-05', 'dinner'), ['잡채']);
  assert.equal(slotOf(b.state, '2027-03-05', 'dinner').out, undefined, '외식 표시가 남으면 안 됨');
  assert.deepEqual(names(b.state, '2027-03-06', 'lunch'), ['카레'], '날짜를 옮긴 메뉴');
  assert.equal(b.asks.length, 0);
  assert.equal(b.removed.length, 1);
});

test('식단표에서 고친 칸은 말없이 덮어쓰지 않고 물어봄', () => {
  const a = run(M.emptyState(), { '2027-03-04': { lunch: '제육볶음' }, '2027-03-05': { lunch: '카레' }, '2027-03-06': { lunch: '잡채' } });
  // 하나는 다른 메뉴로 고치고, 하나는 지움
  let s = M.setSlot(a.state, WEEK, 'thu-lunch', { cook: true, dishes: ['김치찌개'] });
  s = M.setSlot(s, WEEK, 'fri-lunch', { cook: false, dishes: [] });
  // 헬리오스가 그대로면 고친 것·지운 것이 그대로
  const same = run(s, { '2027-03-04': { lunch: '제육볶음' }, '2027-03-05': { lunch: '카레' }, '2027-03-06': { lunch: '잡채' } }, { at: later(1) });
  assert.deepEqual(names(same.state, '2027-03-04', 'lunch'), ['김치찌개']);
  assert.deepEqual(names(same.state, '2027-03-05', 'lunch'), []);
  // 헬리오스가 바뀌면 고친 칸은 묻는다
  const b = run(s, { '2027-03-04': { lunch: '오므라이스' }, '2027-03-05': { lunch: '카레' }, '2027-03-06': { lunch: '잡채' } }, { at: later(1) });
  assert.deepEqual(names(b.state, '2027-03-04', 'lunch'), ['김치찌개']);
  assert.equal(b.asks.length, 1);
  assert.deepEqual([b.asks[0].menu.text, b.asks[0].current], ['오므라이스', ['김치찌개']]);
  // 답하기 전에 다시 가져와도 한 번만 묻는다
  const again = run(b.state, { '2027-03-04': { lunch: '오므라이스' }, '2027-03-05': { lunch: '카레' }, '2027-03-06': { lunch: '잡채' } }, { at: later(2) });
  assert.equal(again.dirty, false);
  assert.equal(again.asks.length, 1);

  const id = b.asks[0].id;
  const keep = H.resolveAsk(b.state, id, 'keep');
  assert.deepEqual(names(keep, '2027-03-04', 'lunch'), ['김치찌개']);
  assert.equal(H.listAsks(keep, TODAY).length, 0);
  assert.equal(run(keep, { '2027-03-04': { lunch: '오므라이스' }, '2027-03-05': { lunch: '카레' }, '2027-03-06': { lunch: '잡채' } }, { at: later(2) }).asks.length, 0, '그대로 두기로 한 것은 다시 묻지 않음');
  assert.deepEqual(names(H.resolveAsk(b.state, id, 'helios'), '2027-03-04', 'lunch'), ['오므라이스']);
  assert.deepEqual(names(H.resolveAsk(b.state, id, 'both'), '2027-03-04', 'lunch'), ['김치찌개', '오므라이스']);
});

test('처음부터 다른 메뉴가 있던 칸, 레시피가 붙은 칸, 만든 칸', () => {
  let s = K.planAhead(M.emptyState(), '2027-03-04', 'dinner', ['김치찌개']).state;
  const a = run(s, { '2027-03-04': { lunch: '카레', dinner: '외식' } });
  assert.deepEqual(names(a.state, '2027-03-04', 'dinner'), ['김치찌개'], '외식이라도 적어 둔 메뉴를 지우지 않음');
  assert.equal(a.asks.length, 1);
  const out = H.resolveAsk(a.state, a.asks[0].id, 'helios');
  assert.deepEqual({ ...slotOf(out, '2027-03-04', 'dinner') }, { cook: false, dishes: [], out: '외식' });

  // 식단 계획으로 재료·레시피가 붙은 뒤에 바뀌면 묻는다
  const dish = slotOf(a.state, '2027-03-04', 'lunch').dishes[0];
  s = K.attachRecipe(a.state, WEEK, 'thu-lunch', dish.id, { name: '카레', servings: 2, ingredients: [{ name: '감자', qty: 2, unit: '개' }], steps: [] }).state;
  const b = run(s, { '2027-03-04': { lunch: '짜장', dinner: '외식' } }, { at: later(1) });
  assert.deepEqual(names(b.state, '2027-03-04', 'lunch'), ['카레']);
  assert.ok(b.asks.some((x) => x.menu.text === '짜장'));

  // 이미 만든 끼니는 그대로, 묻지도 않는다
  s = run(M.emptyState(), { [TODAY]: { lunch: '카레' } }).state;
  const cooked = M.setSlot(s, WEEK, 'wed-lunch', { cook: true, dishes: [{ id: 'x', name: '카레', cookedAt: TODAY }] });
  const c = run(cooked, { [TODAY]: { lunch: '짜장' } }, { at: later(1) });
  assert.deepEqual(names(c.state, TODAY, 'lunch'), ['카레']);
  assert.equal(c.asks.length, 0);
});

test('먹은 기록으로 바뀐 끼니와 지난 날은 건드리지 않음', () => {
  const a = run(M.emptyState(), { [TODAY]: { lunch: '카레' } });
  const eaten = run(a.state, { [TODAY]: { lunch: { text: '라면', plan: false } } }, { at: later(3) });
  assert.deepEqual(names(eaten.state, TODAY, 'lunch'), ['카레']);
  const next = run(a.state, {}, { at: '2027-03-04T09:00:00+09:00', date: '2027-03-04' }, '2027-03-04');
  assert.deepEqual(names(next.state, TODAY, 'lunch'), ['카레'], '어제 칸은 헬리오스에서 비어도 남음');
});

test('예전 사본이 늦게 와도 되돌아가지 않음', () => {
  const a = run(M.emptyState(), { '2027-03-04': { lunch: '카레' } }, { at: later(2) });
  const old = run(a.state, { '2027-03-04': { lunch: '짜장' } }, { at: later(1) });
  assert.equal(old.old, true);
  assert.equal(old.state, a.state);
});

test('외식 표시: 메뉴를 적거나 요리할 칸으로 고르면 사라지고, 그냥 저장하면 남음', () => {
  const s = run(M.emptyState(), { '2027-03-04': { lunch: '외식' } }).state;
  assert.equal(slotOf(M.setSlot(s, WEEK, 'thu-lunch', { cook: false, dishes: [] }), '2027-03-04', 'lunch').out, '외식');
  assert.equal(slotOf(M.setSlot(s, WEEK, 'thu-lunch', { cook: true, dishes: ['카레'] }), '2027-03-04', 'lunch').out, undefined);
  assert.equal(slotOf(K.setCookSlots(s, WEEK, ['thu-lunch']), '2027-03-04', 'lunch').out, undefined);
  assert.equal(slotOf(K.setCookSlots(s, WEEK, []), '2027-03-04', 'lunch').out, '외식');
});

test('웹앱 저장 목록과 안드로이드 플러그인에 들어 있음', () => {
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  assert.ok(read('sw.js').includes("'./js/helios.js'"));
  const java = read('android-app/android/app/src/main/java/io/github/simbio11/sikdan/SikdanPlugin.java');
  for (const m of ['pickFile', 'readPicked', 'forgetPicked']) assert.match(java, new RegExp(`@PluginMethod\\s+public void ${m}\\(PluginCall call\\)`));
});

test('없앤 보내기 설정(주소·토큰)은 예전 기록에서 버려 백업·드라이브로 나가지 않음', () => {
  const s = M.normalizeState({ settings: { people: 3, heliosUrl: 'https://pc.example', heliosToken: 'secret' } });
  assert.equal(s.settings.people, 3);
  assert.ok(!('heliosUrl' in s.settings) && !('heliosToken' in s.settings));
  assert.ok(!toRemote(s).includes('secret'));
  assert.ok(!exportBackup(s).includes('secret'));
});
