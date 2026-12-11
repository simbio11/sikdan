import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/model.js';
import * as AI from '../js/ai.js';

const TODAY = '2026-12-13';
const WEEK = '2026-12-14';

function fakeFetch(responses) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init, body: init?.body ? JSON.parse(init.body) : null });
    const r = responses[Math.min(calls.length - 1, responses.length - 1)];
    if (r instanceof Error) throw r;
    return {
      ok: r.status >= 200 && r.status < 300,
      status: r.status,
      async text() { return typeof r.body === 'string' ? r.body : JSON.stringify(r.body); },
      async json() { return r.body; },
    };
  };
  fn.calls = calls;
  return fn;
}

const gemini = (text) => ({ status: 200, body: { candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] } });
const claude = (text, extra = {}) => ({ status: 200, body: { content: [{ type: 'thinking', thinking: '' }, { type: 'text', text }], stop_reason: 'end_turn', ...extra } });

const settings = (over = {}) => ({ ...M.defaultSettings(), aiKey: 'test-key', ...over });

test('키가 없으면 부르지 않는다', async () => {
  const f = fakeFetch([gemini('{}')]);
  await assert.rejects(AI.callModel(settings({ aiKey: ' ' }), { system: 's', user: 'u' }, f), (e) => e.kind === 'nokey');
  assert.equal(f.calls.length, 0);
});

test('Gemini 요청 모양', async () => {
  const f = fakeFetch([gemini('{"ok":true}')]);
  const text = await AI.callModel(settings(), { system: '시스템', user: '질문' }, f);
  assert.equal(text, '{"ok":true}');
  const c = f.calls[0];
  assert.equal(c.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent');
  assert.equal(c.init.headers['x-goog-api-key'], 'test-key');
  assert.ok(!c.url.includes('test-key'), '키는 주소에 넣지 않음');
  assert.equal(c.body.systemInstruction.parts[0].text, '시스템');
  assert.equal(c.body.contents[0].parts[0].text, '질문');
  assert.equal(c.body.generationConfig.responseMimeType, 'application/json');
});

test('Claude 요청 모양과 답 읽기', async () => {
  const f = fakeFetch([claude('{"ok":true}')]);
  const s = settings({ aiProvider: 'claude', aiModel: 'my-model' });
  const text = await AI.callModel(s, { system: '시스템', user: '질문', maxTokens: 123 }, f);
  assert.equal(text, '{"ok":true}');
  const c = f.calls[0];
  assert.equal(c.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(c.init.headers['x-api-key'], 'test-key');
  assert.equal(c.init.headers['anthropic-version'], '2026-10-21');
  assert.equal(c.init.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.equal(c.body.model, 'my-model');
  assert.equal(c.body.max_tokens, 123);
  assert.equal(c.body.system, '시스템');
  assert.deepEqual(c.body.messages, [{ role: 'user', content: '질문' }]);
  assert.ok(!('temperature' in c.body));
  assert.equal(AI.modelFor(settings({ aiProvider: 'claude' })), 'claude-sonnet-5-5');
});

test('오류를 알기 쉬운 말로 바꾼다', async () => {
  const cases = [
    [{ status: 400, body: { error: { status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } } }, 'auth'],
    [{ status: 401, body: { type: 'error', error: { type: 'authentication_error' } } }, 'auth'],
    [{ status: 429, body: { error: { status: 'RESOURCE_EXHAUSTED' } } }, 'quota'],
    [{ status: 404, body: { error: { message: 'models/x is not found' } } }, 'model'],
    [{ status: 529, body: { type: 'error', error: { type: 'overloaded_error' } } }, 'server'],
    [new TypeError('Failed to fetch'), 'network'],
  ];
  for (const [res, kind] of cases) {
    const f = fakeFetch([res]);
    await assert.rejects(AI.callModel(settings(), { system: '', user: '' }, f), (e) => e instanceof AI.AIError && e.kind === kind && e.message.length > 0, kind);
  }
  const refused = fakeFetch([claude('', { stop_reason: 'refusal' })]);
  await assert.rejects(AI.callModel(settings({ aiProvider: 'claude' }), { system: '', user: '' }, refused), (e) => e.kind === 'refused');
  const blocked = fakeFetch([{ status: 200, body: { promptFeedback: { blockReason: 'SAFETY' } } }]);
  await assert.rejects(AI.callModel(settings(), { system: '', user: '' }, blocked), (e) => e.kind === 'refused');
});

test('JSON 꺼내기', () => {
  assert.deepEqual(AI.extractJson('{"a":1}'), { a: 1 });
  assert.deepEqual(AI.extractJson('여기요\n```json\n{"a":2}\n```'), { a: 2 });
  assert.deepEqual(AI.extractJson('답: {"a":3} 끝'), { a: 3 });
  assert.equal(AI.extractJson('없음'), undefined);
});

test('형식이 틀리면 한 번 더 묻고, 또 틀리면 멈춘다', async () => {
  const ok = fakeFetch([gemini('엉뚱한 답'), gemini('{"items":[{"name":"두부","qty":1,"unit":"모","location":"fridge","days":5}]}')]);
  const items = await AI.parseIngredientsAI(settings(), '두부 한 모', TODAY, ok);
  assert.equal(ok.calls.length, 2);
  assert.ok(ok.calls[1].body.contents[0].parts[0].text.includes('[다시 요청]'));
  assert.deepEqual(items, [{ name: '두부', qty: 1, unit: '모', location: 'fridge', days: 5 }]);

  const bad = fakeFetch([gemini('{"items":[]}')]);
  await assert.rejects(AI.parseIngredientsAI(settings(), 'x', TODAY, bad), (e) => e.kind === 'format');
  assert.equal(bad.calls.length, 2);
});

test('재료 검사: 이상한 값은 고치거나 뺀다', () => {
  const r = AI.validateParsedIngredients({ items: [
    { name: ' 대파 ', qty: '1', unit: '단', location: 'fridge', days: 7.4 },
    { name: '소금', qty: null, unit: '약간', location: 'garage' },
    { name: '', qty: 3 },
    'x',
  ] });
  assert.ok(r.ok);
  assert.deepEqual(r.value, [
    { name: '대파', qty: 1, unit: '단', location: 'fridge', days: 7 },
    { name: '소금', qty: null, unit: '', location: '', days: null },
  ]);
});

test('식단 초안 검사: 빠진 칸은 다시 요청, 모르는 메모 id 는 버림', () => {
  const keys = ['mon-dinner', 'tue-dinner'];
  const missing = AI.validateDraft({ slots: [{ slot: 'mon-dinner', dishes: [{ name: '카레' }] }] }, keys);
  assert.ok(!missing.ok);
  assert.ok(missing.errors[0].includes('tue-dinner'));

  const r = AI.validateDraft({
    slots: [
      { slot: 'mon-dinner', dishes: [{ name: '카레', role: 'main', minutes: '25', memoId: 'm1', ingredients: [{ name: '감자', qty: 2, unit: '개' }] }] },
      { slot: 'tue-dinner', dishes: [{ name: '국수', role: 'weird', memoId: 'nope', ingredients: [{ name: '소면', qty: -1, unit: 'g' }] }] },
      { slot: 'sun-lunch', dishes: [{ name: '안 고른 칸' }] },
    ],
    note: '설명',
  }, keys, ['m1']);
  assert.ok(r.ok);
  assert.equal(r.value.slots.length, 2);
  assert.deepEqual(r.value.slots[0].dishes[0], { name: '카레', role: 'main', minutes: 25, ingredients: [{ name: '감자', qty: 2, unit: '개' }], memoId: 'm1' });
  assert.deepEqual(r.value.slots[1].dishes[0], { name: '국수', role: 'main', minutes: null, ingredients: [{ name: '소면', qty: null, unit: '' }] });
  assert.equal(r.value.note, '설명');
});

test('레시피 검사', () => {
  assert.ok(!AI.validateRecipe({ name: '카레', ingredients: [], steps: [] }).ok);
  const r = AI.validateRecipe({ name: '카레', servings: 2, minutes: 30, ingredients: [{ name: '감자', qty: 2, unit: '개' }], steps: ['썬다', { text: '끓인다' }], tips: ['약불'], substitutes: [{ missing: '감자', use: '고구마' }, { missing: '' }] });
  assert.ok(r.ok);
  assert.deepEqual(r.value.steps, ['썬다', '끓인다']);
  assert.deepEqual(r.value.substitutes, [{ missing: '감자', use: '고구마' }]);
});

function plannerState() {
  let s = M.ensureWeek(M.emptyState(), WEEK);
  s.settings = { ...s.settings, aiKey: 'k', dislikes: ['오이'], weekdayCookMinutes: 25 };
  s.ingredients = [
    M.makeIngredient({ name: '두부', qty: 1, unit: '모', expiresAt: '2026-12-15' }, TODAY),
    M.makeIngredient({ name: '쌀', qty: 2, unit: 'kg' }, TODAY),
    M.makeIngredient({ name: '상한 우유', expiresAt: '2026-12-01' }, TODAY),
  ];
  s.memos = [{ ...M.makeMemo('마파두부 먹고 싶다'), id: 'm1', dish: '마파두부', ingredients: ['두부', '돼지고기'] }];
  s = M.setSlot(s, WEEK, 'sat-lunch', { cook: true, dishes: [{ id: 'k', name: '비빔밥', locked: true }], servings: 4 });
  return s;
}

test('식단 초안 자료와 질문에 규칙이 다 들어간다', () => {
  const s = plannerState();
  const ctx = AI.draftContext(s, WEEK, ['mon-dinner', 'sat-lunch'], ['m1'], TODAY);
  assert.deepEqual(ctx.slots.map((x) => x.slot), ['mon-dinner', 'sat-lunch']);
  assert.equal(ctx.slots[0].maxMinutes, 25, '평일은 시간 한도');
  assert.ok(!('maxMinutes' in ctx.slots[1]), '주말은 한도 없음');
  assert.equal(ctx.slots[1].servings, 4);
  assert.deepEqual(ctx.slots[1].keep, ['비빔밥']);
  assert.ok(ctx.slots[1].style.includes('급식'));
  assert.ok(ctx.fridge.find((f) => f.name === '두부').useFirst);
  assert.ok(!ctx.fridge.some((f) => f.name === '상한 우유'), '기한 지난 재료는 안 넘김');
  assert.deepEqual(ctx.mustInclude, [{ id: 'm1', menu: '마파두부', ingredients: ['두부', '돼지고기'] }]);
  assert.deepEqual(ctx.dislikes, ['오이']);
  const p = AI.draftPrompt(ctx);
  for (const word of ['slots 에 있는 칸만', 'useFirst', 'mustInclude', '이틀 연속', 'maxMinutes', 'dislikes', 'staples', 'keep']) {
    assert.ok(p.user.includes(word), word);
  }
});

test('식단 초안 전체 흐름(가짜 AI)', async () => {
  const s = plannerState();
  const answer = { slots: [
    { slot: 'mon-dinner', dishes: [{ name: '마파두부', role: 'main', minutes: 20, memoId: 'm1', ingredients: [{ name: '두부', qty: 1, unit: '모' }] }] },
    { slot: 'sat-lunch', dishes: [{ name: '미역국', role: 'soup', ingredients: [] }] },
  ], note: '두부를 먼저 썼어요.' };
  const f = fakeFetch([gemini(JSON.stringify(answer))]);
  const draft = await AI.draftWeekAI(s, WEEK, ['mon-dinner', 'sat-lunch'], ['m1'], TODAY, f);
  assert.equal(draft.slots[0].dishes[0].memoId, 'm1');
  assert.equal(draft.note, '두부를 먼저 썼어요.');
  assert.ok(f.calls[0].body.contents[0].parts[0].text.includes('마파두부'));
});

test('한 칸 다시 뽑기와 레시피(가짜 AI)', async () => {
  const s = plannerState();
  const f = fakeFetch([gemini(JSON.stringify({ slots: [{ slot: 'mon-dinner', dishes: [{ name: '순두부찌개', role: 'main', ingredients: [] }] }] }))]);
  const d = await AI.rerollSlotAI(s, WEEK, 'mon-dinner', '매콤한 거', TODAY, f);
  assert.equal(d.slots[0].dishes[0].name, '순두부찌개');
  const asked = f.calls[0].body.contents[0].parts[0].text;
  assert.ok(asked.includes('매콤한 거'));
  assert.ok(asked.includes('비빔밥'), '다른 칸 메뉴를 알려 줘서 겹치지 않게');

  const r = fakeFetch([gemini(JSON.stringify({ name: '마파두부', servings: 2, minutes: 20, ingredients: [{ name: '두부', qty: 1, unit: '모' }], steps: ['볶는다'] }))]);
  const memoDish = { name: '마파두부', memoId: 'm1', ingredients: [] };
  const s2 = { ...s, memos: [{ ...s.memos[0], links: ['https://youtu.be/abc'] }] };
  const recipe = await AI.recipeAI(s2, memoDish, 3, TODAY, r);
  assert.equal(recipe.source, 'https://youtu.be/abc');
  assert.ok(r.calls[0].body.contents[0].parts[0].text.includes('3인분'));
});

test('메모 정리와 유튜브 제목', async () => {
  const f = fakeFetch([gemini('{"dish":"마파두부","ingredients":["두부","돼지고기 다짐육"]}')]);
  const info = await AI.memoInfoAI(settings(), M.makeMemo('https://youtu.be/abc'), '백종원 마파두부', f);
  assert.deepEqual(info, { dish: '마파두부', ingredients: ['두부', '돼지고기 다짐육'] });
  assert.ok(f.calls[0].body.contents[0].parts[0].text.includes('백종원 마파두부'));

  const yt = fakeFetch([{ status: 200, body: { title: '영상 제목' } }]);
  assert.equal(await AI.youtubeTitle('https://youtu.be/abc', yt), '영상 제목');
  assert.ok(yt.calls[0].url.startsWith('https://www.youtube.com/oembed?'));
  assert.equal(await AI.youtubeTitle('x', fakeFetch([new TypeError('cors')])), '');
});
