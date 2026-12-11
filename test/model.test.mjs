import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/model.js';

test('weekStart: 월요일 시작', () => {
  assert.equal(M.weekStart('2026-12-11'), '2026-12-07'); // 금 → 월
  assert.equal(M.weekStart('2026-12-13'), '2026-12-07'); // 일 → 같은 주 월
  assert.equal(M.weekStart('2026-12-14'), '2026-12-14'); // 월
  assert.equal(M.weekStart('2027-01-01'), '2026-12-28'); // 해 넘김
});

test('dayKeyOf, addDays, daysBetween', () => {
  assert.equal(M.dayKeyOf('2026-12-11'), 'fri');
  assert.equal(M.dayKeyOf('2026-12-13'), 'sun');
  assert.equal(M.addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(M.daysBetween('2026-12-11', '2026-12-14'), 3);
  assert.equal(M.daysBetween('2026-12-11', '2026-12-10'), -1);
});

test('weekDates, weekLabel', () => {
  const dates = M.weekDates('2026-12-07');
  assert.equal(dates.length, 7);
  assert.equal(dates[6].date, '2026-12-13');
  assert.equal(dates[6].label, '일');
  assert.equal(M.weekLabel('2026-12-28'), '12/28 ~ 1/3');
});

test('parseIngredientLine: 여러 재료 한 줄', () => {
  const r = M.parseIngredientLine('계란 10개, 두부 1모, 대파 반 단, 우유 1L');
  assert.deepEqual(r, [
    { name: '계란', qty: 10, unit: '개' },
    { name: '두부', qty: 1, unit: '모' },
    { name: '대파', qty: 0.5, unit: '단' },
    { name: '우유', qty: 1, unit: 'L' },
  ]);
});

test('parseIngredientLine: 단위 없음, 숫자 없음, 줄바꿈, 붙여쓰기', () => {
  const r = M.parseIngredientLine('양파 3\n김치\n돼지고기 앞다리 600g\n계란한판\n깐마늘 1봉지');
  assert.deepEqual(r, [
    { name: '양파', qty: 3, unit: '' },
    { name: '김치', qty: null, unit: '' },
    { name: '돼지고기 앞다리', qty: 600, unit: 'g' },
    { name: '계란', qty: 1, unit: '판' },
    { name: '깐마늘', qty: 1, unit: '봉지' },
  ]);
});

test('parseIngredientLine: 이름 안의 숫자말·단위말은 그대로', () => {
  const r = M.parseIngredientLine('두부, 쪽파, 단호박 1/2개');
  assert.deepEqual(r, [
    { name: '두부', qty: null, unit: '' },
    { name: '쪽파', qty: null, unit: '' },
    { name: '단호박', qty: 0.5, unit: '개' },
  ]);
});

test('makeIngredient: 기한 추정과 보관 위치', () => {
  const egg = M.makeIngredient({ name: '계란', qty: 10, unit: '개' }, '2026-12-11');
  assert.equal(egg.location, 'fridge');
  assert.equal(egg.expiresAt, '2027-01-01');
  assert.equal(egg.expiryGuessed, true);

  const onion = M.makeIngredient({ name: '양파' }, '2026-12-11');
  assert.equal(onion.location, 'pantry');

  const given = M.makeIngredient({ name: '두부', expiresAt: '2026-12-13' }, '2026-12-11');
  assert.equal(given.expiresAt, '2026-12-13');
  assert.equal(given.expiryGuessed, false);

  const unknown = M.makeIngredient({ name: '트러플오일' }, '2026-12-11');
  assert.equal(unknown.expiresAt, '');
  assert.equal(unknown.location, 'fridge');
});

test('expiryStatus 단계', () => {
  const t = '2026-12-11';
  assert.equal(M.expiryStatus({ expiresAt: '2026-12-10' }, t).level, 'expired');
  assert.equal(M.expiryStatus({ expiresAt: '2026-12-11' }, t).label, '오늘까지');
  assert.equal(M.expiryStatus({ expiresAt: '2026-12-14' }, t).level, 'soon');
  assert.equal(M.expiryStatus({ expiresAt: '2026-12-15' }, t).level, 'ok');
  assert.equal(M.expiryStatus({ expiresAt: '' }, t).level, 'none');
});

test('sortByExpiry, useSoon: 지난 것 먼저, 냉동은 임박 목록에서 뺌', () => {
  const t = '2026-12-11';
  const list = [
    { name: '우유', expiresAt: '2026-12-20', location: 'fridge' },
    { name: '두부', expiresAt: '2026-12-12', location: 'fridge' },
    { name: '소금', expiresAt: '', location: 'pantry' },
    { name: '고기', expiresAt: '2026-12-09', location: 'fridge' },
    { name: '만두', expiresAt: '2026-12-12', location: 'freezer' },
  ];
  assert.deepEqual(
    M.sortByExpiry(list, t).map((i) => i.name),
    ['고기', '두부', '만두', '우유', '소금'],
  );
  assert.deepEqual(M.useSoon(list, t).map((i) => i.name), ['고기', '두부']);
});

test('mergeIngredient: 같은 재료는 양을 더하고 이른 기한을 남김', () => {
  const a = { id: 'a', name: '계란', qty: 4, unit: '개', location: 'fridge', expiresAt: '2026-12-20', expiryGuessed: false };
  const b = { id: 'b', name: '계란', qty: 10, unit: '개', location: 'fridge', expiresAt: '2027-01-01', expiryGuessed: true };
  const merged = M.mergeIngredient([a], b);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].qty, 14);
  assert.equal(merged[0].expiresAt, '2026-12-20');
  const other = M.mergeIngredient([a], { ...b, unit: '판' });
  assert.equal(other.length, 2);
});

test('formatQty', () => {
  assert.equal(M.formatQty({ qty: 0.5, unit: '단' }), '0.5단');
  assert.equal(M.formatQty({ qty: null, unit: '' }), '');
  assert.equal(M.formatQty({ qty: 1 / 3, unit: '개' }), '0.33개');
});

test('youtubeId: 여러 주소 형태', () => {
  assert.equal(M.youtubeId('https://www.youtube.com/watch?v=abc123&t=10'), 'abc123');
  assert.equal(M.youtubeId('https://youtu.be/xyz789?si=1'), 'xyz789');
  assert.equal(M.youtubeId('https://m.youtube.com/shorts/sh0rt'), 'sh0rt');
  assert.equal(M.youtubeId('https://example.com/watch?v=no'), null);
  assert.equal(M.youtubeId('not a url'), null);
});

test('makeMemo: 링크와 메뉴 이름 분리', () => {
  const m = M.makeMemo('백종원 김치찌개 https://youtu.be/kimchi1');
  assert.equal(m.title, '백종원 김치찌개');
  assert.equal(m.youtubeId, 'kimchi1');
  assert.equal(m.status, 'waiting');
  const onlyLink = M.makeMemo('https://youtu.be/abc');
  assert.equal(onlyLink.title, '유튜브 영상');
  const plain = M.makeMemo('  마파두부 먹고 싶다 ');
  assert.equal(plain.title, '마파두부');
  assert.equal(plain.text, '마파두부 먹고 싶다');
  assert.deepEqual(plain.links, []);
});

test('shareToText: 공유하기 값 합치기, 겹치는 건 한 번만', () => {
  assert.equal(
    M.shareToText({ title: '초간단 계란말이', text: '초간단 계란말이 https://youtu.be/e', url: '' }),
    '초간단 계란말이 https://youtu.be/e',
  );
  assert.equal(M.shareToText({ url: 'https://youtu.be/e' }), 'https://youtu.be/e');
  assert.equal(M.shareToText({ title: '계란말이', url: 'https://youtu.be/e' }), '계란말이 https://youtu.be/e');
});

test('ensureWeek: 기본 요리 칸(저녁)으로 시작, 이미 있으면 그대로', () => {
  const s = M.emptyState();
  const s2 = M.ensureWeek(s, '2026-12-14');
  const w = M.getWeek(s2, '2026-12-14');
  assert.equal(M.cookSlotCount(w), 7);
  assert.equal(M.getSlot(w, 'mon-dinner').cook, true);
  assert.equal(M.getSlot(w, 'mon-lunch').cook, false);
  assert.equal(M.ensureWeek(s2, '2026-12-14'), s2);
});

test('setSlot, swapSlots, filledSlotCount', () => {
  let s = M.ensureWeek(M.emptyState(), '2026-12-14');
  s = M.setSlot(s, '2026-12-14', 'mon-dinner', { cook: true, dishes: ['김치찌개', ' ', '계란말이'] });
  let w = M.getWeek(s, '2026-12-14');
  assert.deepEqual(M.getSlot(w, 'mon-dinner').dishes.map((d) => d.name), ['김치찌개', '계란말이']);
  assert.equal(M.filledSlotCount(w), 1);

  s = M.swapSlots(s, '2026-12-14', 'mon-dinner', 'sat-lunch');
  w = M.getWeek(s, '2026-12-14');
  assert.equal(M.getSlot(w, 'sat-lunch').dishes.length, 2);
  assert.equal(M.getSlot(w, 'sat-lunch').cook, true);
  assert.equal(M.getSlot(w, 'mon-dinner').cook, false);
});

test('addMemoToSlot: 메모가 칸에 들어가고 상태가 바뀜', () => {
  let s = M.emptyState();
  const memo = M.makeMemo('마파두부');
  s = { ...s, memos: [memo] };
  s = M.addMemoToSlot(s, '2026-12-14', 'wed-dinner', memo.id);
  const slot = M.getSlot(M.getWeek(s, '2026-12-14'), 'wed-dinner');
  assert.equal(slot.dishes[0].name, '마파두부');
  assert.equal(slot.dishes[0].memoId, memo.id);
  assert.equal(s.memos[0].status, 'planned');
  assert.equal(M.addMemoToSlot(s, '2026-12-14', 'wed-dinner', 'nope'), s);
});

test('todaysMeals: 오늘 요리할 끼니만', () => {
  let s = M.ensureWeek(M.emptyState(), '2026-12-07');
  s = M.setSlot(s, '2026-12-07', 'fri-dinner', { cook: true, dishes: ['카레'] });
  const meals = M.todaysMeals(s, '2026-12-11');
  assert.equal(meals.length, 1);
  assert.equal(meals[0].key, 'dinner');
  assert.equal(meals[0].slot.dishes[0].name, '카레');
});

test('nextCheckup: 다음 식단 계획 요일', () => {
  assert.equal(M.nextCheckup('2026-12-11', 'sun'), '2026-12-13');
  assert.equal(M.nextCheckup('2026-12-13', 'sun'), '2026-12-13');
  assert.equal(M.nextCheckup('2026-12-14', 'sat'), '2026-12-19');
});

test('normalizeState: 깨진 데이터와 빠진 설정 채우기', () => {
  const n = M.normalizeState({ ingredients: 'x', memos: [null, { id: 'm' }], settings: { people: 3 } });
  assert.deepEqual(n.ingredients, []);
  assert.equal(n.memos.length, 1);
  assert.equal(n.settings.people, 3);
  assert.equal(n.settings.checkupDay, 'sun');
  assert.equal(M.normalizeState(null).version, M.SCHEMA_VERSION);
});

test('defaultSettings: 결정한 기본값', () => {
  const d = M.defaultSettings();
  assert.equal(d.checkupDay, 'sun');
  assert.equal(d.weekdayStyle, 'simple');
  assert.equal(d.weekendStyle, 'school');
  assert.ok(d.defaultCookSlots.every((k) => k.endsWith('-dinner')));
  assert.ok(d.staples.includes('간장'));
});

test('저장 안 된 주도 기본 요리 칸으로 보인다(홈 화면)', () => {
  const s = M.emptyState();
  assert.equal(M.cookSlotCount(M.getWeek(s, '2026-12-07')), 7);
  const meals = M.todaysMeals(s, '2026-12-11');
  assert.deepEqual(meals.map((m) => m.key), ['dinner']);
  assert.equal(Object.keys(s.weeks).length, 0);
});

test('cleanMemoTitle: 바람 말투를 떼고 메뉴 이름만', () => {
  assert.equal(M.cleanMemoTitle('마파두부 먹고 싶다'), '마파두부');
  assert.equal(M.cleanMemoTitle('김치찌개 해 먹자'), '김치찌개');
  assert.equal(M.cleanMemoTitle('닭갈비 먹고싶어!'), '닭갈비');
  assert.equal(M.cleanMemoTitle('파스타를 만들어 보자'), '파스타');
  assert.equal(M.cleanMemoTitle('된장찌개'), '된장찌개');
  assert.equal(M.cleanMemoTitle('먹고 싶다'), '먹고 싶다');
});

test('withTopic: 받침에 따라 은/는', () => {
  assert.equal(M.withTopic('두부'), '두부는');
  assert.equal(M.withTopic('계란'), '계란은');
  assert.equal(M.withTopic('애호박(2일 남음)'), '애호박(2일 남음)은');
  assert.equal(M.withTopic('milk'), 'milk은(는)');
});
