// v0.6: 레시피 사진·영상, 레시피 보관함, 식단 계획 백그라운드 짜기, 요리 전 알림
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as M from '../js/model.js';
import * as K from '../js/kitchen.js';
import * as AI from '../js/ai.js';
import * as MEDIA from '../js/media.js';
import { createPlanner, draftDishes, progressText, sameKeys } from '../js/planner.js';

const VID = 'dQw4w9WgXcQ';

// ---------- 사진·영상 ----------

test('영상 시각 읽기·쓰기', () => {
  assert.equal(MEDIA.parseTime('1:23'), 83);
  assert.equal(MEDIA.parseTime('1:02:03'), 3723);
  assert.equal(MEDIA.parseTime('42'), 42);
  assert.equal(MEDIA.parseTime(7.4), 7);
  assert.equal(MEDIA.parseTime('1:99'), null);
  assert.equal(MEDIA.parseTime('abc'), null);
  assert.equal(MEDIA.parseTime(null), null);
  assert.equal(MEDIA.formatTime(83), '1:23');
  assert.equal(MEDIA.formatTime(3723), '1:02:03');
});

test('영상은 유튜브 주소만, 사진은 https 주소만 받는다', () => {
  assert.deepEqual(MEDIA.cleanVideo(`https://youtu.be/${VID}`), { url: `https://www.youtube.com/watch?v=${VID}`, id: VID });
  assert.equal(MEDIA.cleanVideo({ url: `https://www.youtube.com/watch?v=${VID}&t=10`, title: ' 카레 ' }).title, '카레');
  assert.equal(MEDIA.cleanVideo('https://vimeo.com/123'), null);
  assert.equal(MEDIA.cleanVideo('javascript:alert(1)'), null);
  assert.equal(MEDIA.cleanImage('http://a.com/x.jpg'), '');
  assert.equal(MEDIA.cleanImage('https://a.com/x.jpg'), 'https://a.com/x.jpg');
  assert.ok(MEDIA.embedUrl(VID, 42).startsWith(`https://www.youtube-nocookie.com/embed/${VID}?`));
  assert.ok(MEDIA.embedUrl(VID, 42).includes('start=42'));
  assert.ok(MEDIA.watchUrl(VID, 42).includes('t=42'));
});

test('사진·영상 확인: 열리는 것만 남기고, 영상이면 단계 구간을 찾는다', async () => {
  const bad = new Set(['https://a.com/broken.jpg']);
  const checked = [];
  const out = await MEDIA.checkMedia({
    name: '카레', steps: ['썬다', '볶는다', '끓인다'],
    image: 'https://a.com/broken.jpg',
    video: { url: `https://www.youtube.com/watch?v=${VID}`, id: VID },
    stepImages: [null, 'https://a.com/s2.jpg', 'https://a.com/broken.jpg'],
  }, {
    checkImage: async (u) => { checked.push(u); return !bad.has(u); },
    videoTitle: async () => '카레 영상',
    stepTimes: async (r) => r.steps.map((_, i) => (i ? i * 30 : null)),
  });
  assert.ok(checked.includes(MEDIA.youtubeThumb(VID, 'mqdefault')), '영상 썸네일로 영상이 있는지 봄');
  assert.equal(out.image, undefined, '안 열리는 사진은 뺌');
  assert.equal(out.video.title, '카레 영상');
  assert.deepEqual(out.stepImages, [null, 'https://a.com/s2.jpg', null]);
  assert.deepEqual(out.stepTimes, [null, 30, 60]);
  assert.equal(MEDIA.coverOf(out).src, MEDIA.youtubeThumb(VID));

  // 영상이 없으면(썸네일이 안 열리면) 구간도 없앤다
  const noVid = await MEDIA.checkMedia({ steps: ['a'], video: { url: `https://youtu.be/${VID}` }, stepTimes: [3] }, { checkImage: async () => false });
  assert.equal(noVid.video, undefined);
  assert.equal(noVid.stepTimes, undefined);
  // 대표 사진이 있으면 그 사진과 출처
  const c = MEDIA.coverOf({ image: 'https://www.10000recipe.com/a.jpg', imagePage: 'https://www.10000recipe.com/recipe/1' });
  assert.equal(c.credit, '10000recipe.com');
  assert.equal(c.page, 'https://www.10000recipe.com/recipe/1');
});

test('AI 레시피 답의 사진·영상 칸 검사', () => {
  const r = AI.validateRecipe({
    name: '카레', ingredients: [{ name: '감자', qty: 2, unit: '개' }],
    steps: [{ text: '감자를 썬다', image: 'https://a.com/1.jpg' }, '물을 붓는다', { text: '', image: 'https://a.com/x.jpg' }, { text: '끓인다', image: 'javascript:x' }],
    image: 'https://a.com/cover.jpg', imagePage: 'https://a.com/recipe', video: `https://youtu.be/${VID}`,
  });
  assert.ok(r.ok);
  assert.deepEqual(r.value.steps, ['감자를 썬다', '물을 붓는다', '끓인다']);
  assert.deepEqual(r.value.stepImages, ['https://a.com/1.jpg', null, null]);
  assert.equal(r.value.image, 'https://a.com/cover.jpg');
  assert.equal(r.value.imagePage, 'https://a.com/recipe');
  assert.equal(r.value.video.id, VID);
  const plain = AI.validateRecipe({ name: '국', ingredients: [{ name: '물' }], steps: ['끓인다'], video: 'https://evil.com/x' });
  assert.equal(plain.value.video, undefined);
  assert.equal(plain.value.stepImages, undefined);
});

test('웹 레시피 질문은 사진·영상을 묻고, 영상 구간 질문은 Gemini 에 영상을 붙인다', () => {
  const p = AI.webRecipePrompt({ name: '카레', servings: 2, ingredients: [], fridge: [], staples: [], dislikes: [] });
  assert.ok(p.user.includes('"video"') && p.user.includes('"image"') && p.user.includes('"imagePage"'));
  assert.ok(p.search);
  const recipe = { name: '카레', steps: ['썬다', '끓인다'], video: { url: `https://www.youtube.com/watch?v=${VID}`, id: VID } };
  const vp = AI.videoStepsPrompt(recipe, recipe.video);
  assert.equal(vp.video, recipe.video.url);
  assert.ok(vp.user.includes('2. 끓인다'));
  const req = AI.buildRequest({ aiProvider: 'gemini', aiKey: 'k' }, vp);
  const body = JSON.parse(req.init.body);
  assert.deepEqual(body.contents[0].parts[0], { file_data: { file_uri: recipe.video.url } });
  assert.equal(body.generationConfig.mediaResolution, 'MEDIA_RESOLUTION_LOW');
  assert.equal(body.generationConfig.responseMimeType, 'application/json');
  const plainReq = JSON.parse(AI.buildRequest({ aiProvider: 'gemini', aiKey: 'k' }, { system: 's', user: 'u' }).init.body);
  assert.equal(plainReq.generationConfig.mediaResolution, undefined);
  assert.equal(plainReq.contents[0].parts.length, 1);
});

test('영상 단계 구간 답 검사와 Claude 일 때 건너뛰기', async () => {
  const v = AI.validateStepTimes({ steps: [{ step: 1, time: '0:42' }, { step: 3, time: '5:00:00' }, { step: 9, time: '1:00' }, { step: 2, time: null }] }, 3);
  assert.deepEqual(v.value, [42, null, null]);
  assert.equal(AI.validateStepTimes({}, 2).ok, false);
  const recipe = { name: '카레', steps: ['a'], video: { url: `https://www.youtube.com/watch?v=${VID}`, id: VID } };
  assert.equal(await AI.videoStepTimesAI({ aiProvider: 'claude', aiKey: 'k' }, recipe), null);
  let sent = null;
  const fake = async (url, init) => {
    sent = JSON.parse(init.body);
    const body = { candidates: [{ content: { parts: [{ text: '{"steps":[{"step":1,"time":"1:05"}]}' }] } }] };
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
  };
  assert.deepEqual(await AI.videoStepTimesAI({ aiProvider: 'gemini', aiKey: 'k' }, recipe, fake), [65]);
  assert.equal(sent.contents[0].parts[0].file_data.file_uri, recipe.video.url);
});

// ---------- 레시피 보관함 ----------

function weekWith(dishes, key = 'mon-dinner') {
  const start = '2026-12-14';
  let s = M.ensureWeek(M.emptyState(), start);
  s = M.setSlot(s, start, key, { cook: true, dishes });
  return { s, start, key };
}

test('요리를 마치면 레시피가 보관함에 들어가고 횟수를 센다', () => {
  let { s, start, key } = weekWith([{ id: 'd1', name: '카레', recipeId: 'r1' }]);
  s.recipes = { r1: { id: 'r1', name: '카레', servings: 2, ingredients: [{ name: '감자', qty: 2, unit: '개' }], steps: ['a'], createdAt: '2026-12-01' } };
  s = K.cookDish(s, start, key, 'd1', '2026-12-14').state;
  assert.equal(s.recipes.r1.saved, true);
  assert.equal(s.recipes.r1.cookedCount, 1);
  assert.equal(s.recipes.r1.lastCookedAt, '2026-12-14');
  s = K.keepCookedRecipe(s, 'r1', '2026-12-15');
  assert.equal(s.recipes.r1.cookedCount, 2);
  assert.equal(K.keepCookedRecipe(s, 'nope', '2026-12-15'), s);
});

test('보관함 목록은 최근 만든 것부터, 이름·재료로 찾기, 빼기', () => {
  let s = M.emptyState();
  s.recipes = {
    a: { id: 'a', name: '카레', saved: true, lastCookedAt: '2026-12-01', ingredients: [{ name: '감자' }] },
    b: { id: 'b', name: '된장찌개', saved: true, lastCookedAt: '2026-12-10', ingredients: [{ name: '두부' }] },
    c: { id: 'c', name: '볶음밥', ingredients: [] },
  };
  assert.deepEqual(K.savedRecipes(s).map((r) => r.id), ['b', 'a']);
  assert.deepEqual(K.savedRecipes(s, '감자').map((r) => r.id), ['a']);
  s = K.setRecipeSaved(s, 'b', false);
  assert.deepEqual(K.savedRecipes(s).map((r) => r.id), ['a']);
  // 같은 이름이면 보관함 레시피를 먼저 쓴다
  s.recipes.d = { id: 'd', name: '카레', ingredients: [] };
  assert.equal(K.findRecipeByName(s, ' 카레 ').id, 'a');
});

test('보관함 레시피를 식단 칸에 넣기', () => {
  let s = M.emptyState();
  s.recipes = { a: { id: 'a', name: '카레', minutes: 30, nutrition: { kcal: 500 }, ingredients: [], steps: ['x'] } };
  s = K.addRecipeToSlot(s, '2026-12-14', 'tue-dinner', 'a');
  const slot = M.getSlot(M.getWeek(s, '2026-12-14'), 'tue-dinner');
  assert.equal(slot.cook, true);
  assert.equal(slot.dishes.length, 1);
  assert.deepEqual([slot.dishes[0].name, slot.dishes[0].recipeId, slot.dishes[0].minutes, slot.dishes[0].kcal], ['카레', 'a', 30, 500]);
  assert.equal(K.addRecipeToSlot(s, '2026-12-14', 'tue-dinner', 'zz'), s);
});

test('계획 때 찾은 레시피를 식단에 붙이기(같은 요리는 한 레시피)', () => {
  const start = '2026-12-14';
  let s = M.ensureWeek(M.emptyState(), start);
  s = M.setSlot(s, start, 'mon-dinner', { cook: true, dishes: [{ id: 'd1', name: '카레' }, { id: 'd2', name: '김치' }] });
  s = M.setSlot(s, start, 'tue-dinner', { cook: true, dishes: [{ id: 'd3', name: '카레 ' }, { id: 'd4', name: '남은 국', leftover: true }] });
  const recipe = { name: '카레', servings: 2, ingredients: [], steps: ['x'], video: { id: VID, url: 'u' } };
  s = K.attachPlannedRecipes(s, start, ['mon-dinner', 'tue-dinner'], { [K.normName('카레')]: recipe });
  const mon = M.getSlot(M.getWeek(s, start), 'mon-dinner').dishes;
  const tue = M.getSlot(M.getWeek(s, start), 'tue-dinner').dishes;
  assert.ok(mon[0].recipeId);
  assert.equal(tue[0].recipeId, mon[0].recipeId);
  assert.equal(mon[1].recipeId, undefined);
  assert.equal(tue[1].recipeId, undefined);
  assert.equal(Object.keys(s.recipes).length, 1);
  assert.equal(s.recipes[mon[0].recipeId].video.id, VID);
});

// ---------- 식단 계획 백그라운드 짜기 ----------

function memBackend(init = null) {
  let saved = init;
  return { load: () => saved, save: (j) => { saved = j ? JSON.parse(JSON.stringify(j)) : null; }, peek: () => saved };
}

function planSetup() {
  const start = '2026-12-14';
  let s = M.ensureWeek(M.emptyState(), start);
  s.recipes = { old: { id: 'old', name: '된장국', saved: true, ingredients: [], steps: ['x'] } };
  const draft = {
    note: '',
    slots: [
      { slot: 'mon-dinner', dishes: [{ name: '카레', role: 'main' }, { name: '된장국', role: 'soup' }] },
      { slot: 'tue-dinner', dishes: [{ name: '카레', role: 'main' }, { name: '나물', role: 'side' }] },
    ],
  };
  return { s, start, draft };
}

test('초안 요리 목록: 같은 이름은 한 번만', () => {
  const { s, start, draft } = planSetup();
  assert.deepEqual(draftDishes(s, start, draft).map((x) => x.dish.name), ['카레', '된장국', '나물']);
  assert.ok(sameKeys(['b', 'a'], ['a', 'b']));
  assert.ok(!sameKeys(['a'], ['a', 'b']));
});

test('식단 짜기: 초안 → 레시피(보관함 것은 다시 씀) → 다 짜면 알림, 앱 유지 켰다 끔', async () => {
  const { s, start, draft } = planSetup();
  const calls = [];
  const alive = [];
  const notified = [];
  const backend = memBackend();
  const planner = createPlanner({
    getState: () => s,
    ai: {
      draft: async (st, target, keys) => { calls.push(['draft', target, keys.join()]); return draft; },
      recipe: async (st, dish, servings) => { calls.push(['recipe', dish.name, servings]); return { name: dish.name, ingredients: [], steps: ['a'], video: { id: VID, url: 'u' } }; },
      stepTimes: async () => [12],
    },
    media: async (r, { stepTimes }) => ({ ...r, stepTimes: await stepTimes(r), checked: true }),
    notify: (j) => notified.push(j.status),
    keepAlive: (on, text) => alive.push([on, text || '']),
    backend,
    pause: async () => {},
  });
  const seen = [];
  planner.subscribe((j) => seen.push(j && progressText(j)));
  await planner.start({ target: start, keys: ['mon-dinner', 'tue-dinner'] });
  const job = planner.get();
  assert.equal(job.status, 'done');
  assert.deepEqual(calls, [['draft', start, 'mon-dinner,tue-dinner'], ['recipe', '카레', 2], ['recipe', '나물', 2]]);
  assert.equal(job.recipes[K.normName('된장국')].id, 'old', '보관함 레시피는 AI 를 부르지 않고 다시 씀');
  assert.equal(job.recipes[K.normName('카레')].checked, true);
  assert.deepEqual(job.recipes[K.normName('카레')].stepTimes, [12]);
  assert.deepEqual(notified, ['done']);
  assert.equal(alive[0][0], true);
  assert.deepEqual(alive.at(-1), [false, '']);
  assert.ok(seen.includes('AI가 식단을 짜는 중이에요'));
  assert.ok(seen.some((t) => t.startsWith('레시피 찾는 중')));
  assert.equal(progressText(job), '식단이 다 짜였어요 · 레시피 3개');
  assert.equal(backend.peek().status, 'done', '기기에 저장됨');
  assert.equal(job.seen, false);
  planner.markSeen();
  assert.equal(planner.get().seen, true);
  planner.clear();
  assert.equal(planner.get(), null);
  assert.equal(backend.peek(), null);
});

test('식단 짜기: 한도에 걸리면 남은 레시피는 건너뛰고 식단은 마친다, 초안 실패는 오류', async () => {
  const { s, start, draft } = planSetup();
  let n = 0;
  const planner = createPlanner({
    getState: () => s,
    ai: {
      draft: async () => draft,
      recipe: async (st, dish) => {
        n++;
        if (dish.name === '카레') throw new AI.AIError('quota', '무료 한도를 다 썼어요.');
        return { name: dish.name, ingredients: [], steps: ['a'] };
      },
    },
    isAIError: (e) => e instanceof AI.AIError,
    backend: memBackend(),
    pause: async () => {},
  });
  await planner.start({ target: start, keys: ['mon-dinner'] });
  const job = planner.get();
  assert.equal(job.status, 'done');
  assert.equal(n, 1, '한도에 걸린 뒤로는 부르지 않음');
  assert.deepEqual(job.failed, ['카레', '나물']);
  assert.equal(job.recipes[K.normName('된장국')].id, 'old', '보관함 레시피는 한도와 상관없이 넣음');
  assert.equal(job.warning, '무료 한도를 다 썼어요.');

  // 한 요리만 형식이 틀리면 그 요리만 빼고 계속
  const p2 = createPlanner({
    getState: () => s,
    ai: { draft: async () => draft, recipe: async (st, d) => { if (d.name === '카레') throw new AI.AIError('format', 'x'); return { name: d.name, ingredients: [], steps: ['a'] }; } },
    isAIError: (e) => e instanceof AI.AIError,
    backend: memBackend(),
    pause: async () => {},
  });
  await p2.start({ target: start, keys: ['mon-dinner'] });
  assert.deepEqual(p2.get().failed, ['카레']);
  assert.ok(p2.get().recipes[K.normName('나물')]);

  const notified = [];
  const p3 = createPlanner({
    getState: () => s,
    ai: { draft: async () => { throw new AI.AIError('nokey', '설정에서 AI 키를 먼저 넣어 주세요.'); }, recipe: async () => null },
    isAIError: (e) => e instanceof AI.AIError,
    notify: (j) => notified.push(j.status),
    backend: memBackend(),
  });
  await p3.start({ target: start, keys: ['mon-dinner'] });
  assert.equal(p3.get().status, 'error');
  assert.equal(p3.get().error, '설정에서 AI 키를 먼저 넣어 주세요.');
  assert.deepEqual(notified, ['error']);
});

test('식단 짜기: 앱을 다시 열면 멈춘 곳부터, 하루 넘게 지난 것은 다시 하라고', async () => {
  const { s, start, draft } = planSetup();
  const half = {
    id: 'j', target: start, keys: ['mon-dinner'], memoIds: [], status: 'running', phase: 'recipes', draft,
    recipes: { [K.normName('카레')]: { name: '카레', ingredients: [], steps: ['a'] } }, failed: [], recipeTotal: 3,
    startedAt: '2026-12-14T10:00:00.000Z', updatedAt: '2026-12-14T10:01:00.000Z', seen: false,
  };
  const asked = [];
  const p = createPlanner({
    getState: () => s,
    ai: { draft: async () => { asked.push('draft'); return draft; }, recipe: async (st, d) => { asked.push(d.name); return { name: d.name, ingredients: [], steps: ['a'] }; } },
    backend: memBackend(half),
    pause: async () => {},
    now: () => new Date('2026-12-14T10:30:00.000Z'),
  });
  await p.resume();
  assert.deepEqual(asked, ['나물'], '초안·카레는 다시 하지 않고, 된장국은 보관함 것');
  assert.equal(p.get().status, 'done');

  const stale = createPlanner({
    getState: () => s,
    ai: { draft: async () => draft, recipe: async () => null },
    backend: memBackend(half),
    now: () => new Date('2026-12-16T10:30:00.000Z'),
  });
  assert.equal(stale.resume(), null);
  assert.equal(stale.get().status, 'error');
  assert.ok(stale.get().error.includes('다시 해 주세요'));

  // 멈추기: 기록을 지우고 앱 유지도 끈다
  let release;
  const offs = [];
  const p4 = createPlanner({
    getState: () => s,
    ai: { draft: () => new Promise((r) => { release = r; }), recipe: async () => ({ name: 'x', ingredients: [], steps: ['a'] }) },
    keepAlive: (on) => offs.push(on),
    backend: memBackend(),
    pause: async () => {},
  });
  const run = p4.start({ target: start, keys: ['mon-dinner'] });
  assert.ok(p4.running());
  p4.cancel();
  release(draft);
  await run;
  assert.equal(p4.get(), null);
  assert.equal(offs.at(-1), false);
});

// ---------- 요리 전 알림 ----------

function loadAlerts() {
  const ctx = { globalThis: {} };
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../js/alerts.js', import.meta.url), 'utf8'), ctx);
  return ctx;
}

test('요리 전 알림: 식단표에 넣은 요리, 끼니 시각보다 정한 만큼 먼저', () => {
  const { sikdanCookPlan, sikdanCookPlanIds, sikdanAlertPlanIds } = loadAlerts();
  const start = '2026-12-14'; // 월
  let s = M.ensureWeek(M.emptyState(), start);
  s = M.setSlot(s, start, 'mon-dinner', { cook: true, dishes: [{ id: 'a', name: '카레', minutes: 40 }, { id: 'b', name: '김치' }] });
  s = M.setSlot(s, start, 'mon-lunch', { cook: true, dishes: [{ id: 'c', name: '볶음밥' }] });
  s = M.setSlot(s, start, 'tue-dinner', { cook: true, dishes: [{ id: 'd', name: '된장국', cookedAt: '2026-12-14' }] });
  s = M.setSlot(s, start, 'wed-dinner', { cook: false, dishes: [{ id: 'e', name: '외식' }] });
  s = M.setSlot(s, start, 'thu-breakfast', { cook: true, dishes: [{ id: 'f', name: '토스트' }] });
  s.settings.cookLead = 90;
  s.settings.mealTimes = { breakfast: '07:30', lunch: '12:30', dinner: '19:00' };
  const plan = [...sikdanCookPlan(s, new Date(2026, 11, 14, 13, 0), { days: 7 })];
  // 월 점심(12:30)은 지났고, 화 저녁은 이미 만들었고, 수 저녁은 요리 칸이 아님
  assert.deepEqual(plan.map((a) => a.day), ['2026-12-14', '2026-12-17']);
  const [dinner, toast] = plan;
  assert.equal(new Date(dinner.at).getHours(), 17);
  assert.equal(new Date(dinner.at).getMinutes(), 30);
  assert.equal(dinner.title, '오늘 저녁 요리할 시간이에요');
  assert.ok(dinner.body.includes('카레') && dinner.body.includes('90분') && dinner.body.includes('약 40분'));
  assert.equal(dinner.url, './#/plan');
  assert.equal(dinner.id, 3002);
  assert.equal(new Date(toast.at).getHours(), 6);
  assert.equal(toast.id, 3030);
  const ids = [...sikdanCookPlanIds(7)];
  assert.ok(plan.every((a) => ids.includes(a.id)));
  assert.ok(!ids.some((id) => [...sikdanAlertPlanIds(7)].includes(id)), '식단 계획 날 알림과 번호가 겹치지 않음');
});
