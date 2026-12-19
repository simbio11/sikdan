// v0.7: 레시피 영상을 앱 안에서 이어 보며 단계마다 그 구간으로 옮기기, 다른 주 메뉴 미리 적어 두기
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as M from '../js/model.js';
import * as K from '../js/kitchen.js';
import * as AI from '../js/ai.js';
import * as P from '../js/player.js';
import { draftDishes } from '../js/planner.js';

const WEEK = '2026-12-14';

function base() {
  const s = M.emptyState();
  s.settings.people = 2;
  return s;
}

test('플레이어 주소: 웹은 같은 사이트, 앱은 공개 사이트의 player.html', () => {
  assert.equal(P.playerSrc('dQw4w9WgXcQ', 42.7, { base: 'https://simbio11.github.io/sikdan/#/plan' }), 'https://simbio11.github.io/sikdan/player.html?v=dQw4w9WgXcQ&t=42');
  assert.equal(P.playerSrc('dQw4w9WgXcQ', 0, { native: true, base: 'https://localhost/' }), `${P.REMOTE_PLAYER}?v=dQw4w9WgXcQ`);
  assert.equal(P.playerSrc('dQw4w9WgXcQ', 5, { base: 'https://localhost/', native: false, autoplay: false }), 'https://localhost/player.html?v=dQw4w9WgXcQ&t=5&a=0');
  assert.equal(P.playerSrc('bad id"><', 0, { base: 'https://x.test/' }), '');
  assert.equal(P.playerSrc('abcdefg', 0, { base: 'file:///x/index.html' }), `${P.REMOTE_PLAYER}?v=abcdefg`);
});

test('단계 구간: 단계 시각 찾기와 지금 재생 중인 단계', () => {
  const times = [0, 42, null, 130];
  assert.equal(P.seekFor(times, 1), 42);
  assert.equal(P.seekFor(times, 2), null);
  assert.equal(P.seekFor(null, 0), null);
  assert.equal(P.stepAt(times, 10), 0);
  assert.equal(P.stepAt(times, 42), 1);
  assert.equal(P.stepAt(times, 100), 1);
  assert.equal(P.stepAt(times, 200), 3);
  assert.equal(P.stepAt([null, 30], 5), -1);
  assert.ok(P.hasStepTimes({ video: { id: 'abcdefg' }, stepTimes: [null, 3] }));
  assert.ok(!P.hasStepTimes({ video: { id: 'abcdefg' }, stepTimes: [null] }));
  assert.ok(!P.hasStepTimes({ stepTimes: [1] }));
});

test('플레이어: 한 번 띄우면 단계 이동은 새로 불러오지 않고 그 시각으로 보내기만 한다', () => {
  const listeners = [];
  globalThis.addEventListener = (t, fn) => listeners.push(fn);
  globalThis.removeEventListener = (t, fn) => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
  const sent = [];
  const win = { postMessage: (m, o) => sent.push([m, o]) };
  const frame = { contentWindow: win, src: '' };
  const box = { innerHTML: '', querySelector: () => frame };
  const times = [];
  const p = P.mountPlayer(box, { id: 'dQw4w9WgXcQ', start: 10, base: 'https://simbio11.github.io/sikdan/', onTime: (t) => times.push(t) });
  assert.ok(box.innerHTML.includes('player.html?v=dQw4w9WgXcQ&amp;t=10'));
  // 준비 전에 누른 이동은 기다렸다가 보낸다
  p.seek(42);
  assert.equal(sent.length, 0);
  const origin = 'https://simbio11.github.io';
  // 다른 곳에서 온 신호는 무시
  listeners[0]({ source: {}, origin, data: { sikdan: 'player-frame', type: 'ready' } });
  assert.equal(p.ready, false);
  listeners[0]({ source: win, origin, data: { sikdan: 'player-frame', type: 'ready' } });
  assert.equal(p.ready, true);
  assert.deepEqual(sent[0], [{ sikdan: 'player', type: 'seek', t: 42 }, origin]);
  p.seek(130);
  assert.deepEqual(sent[1][0], { sikdan: 'player', type: 'seek', t: 130 });
  assert.equal(frame.src, '', '이동할 때 영상을 새로 불러오면 안 됨');
  listeners[0]({ source: win, origin, data: { sikdan: 'player-frame', type: 'time', t: 131.2 } });
  assert.deepEqual(times, [131.2]);
  // 제어가 안 되는 경우(유튜브 제어 코드 못 불러옴)는 그 시각부터 새로 불러온다
  listeners[0]({ source: win, origin, data: { sikdan: 'player-frame', type: 'error', code: 'api' } });
  p.seek(60);
  assert.ok(frame.src.includes('t=60'));
  p.destroy();
  assert.equal(listeners.length, 0);
  assert.equal(box.innerHTML, '');
  delete globalThis.addEventListener;
  delete globalThis.removeEventListener;
});

test('player.html 이 있고 오프라인 저장 목록에 들어 있음', () => {
  const html = readFileSync(new URL('../player.html', import.meta.url), 'utf8');
  assert.ok(html.includes('js/player-frame.js'));
  const frame = readFileSync(new URL('../js/player-frame.js', import.meta.url), 'utf8');
  assert.ok(frame.includes('youtube.com/iframe_api') && frame.includes('seekTo'));
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const f of ['./player.html', './js/player-frame.js', './js/player.js']) assert.ok(sw.includes(`'${f}'`), `${f} 가 sw.js 에 없음`);
});

test('날짜 정해 미리 적기: 몇 주 뒤 칸에 들어가고, 같은 이름은 두 번 안 들어감', () => {
  let s = base();
  let r = K.planAhead(s, '2027-01-08', 'dinner', ['갈비찜', ' 잡채 ', '']);
  s = r.state;
  assert.equal(r.start, '2027-01-04');
  assert.equal(r.key, 'fri-dinner');
  assert.equal(r.added, 2);
  const slot = M.getSlot(M.getWeek(s, '2027-01-04'), 'fri-dinner');
  assert.equal(slot.cook, true);
  assert.deepEqual(slot.dishes.map((d) => d.name), ['갈비찜', '잡채']);
  r = K.planAhead(s, '2027-01-08', 'dinner', ['갈비찜', '미역국']);
  s = r.state;
  assert.equal(r.added, 1);
  assert.deepEqual(M.getSlot(M.getWeek(s, '2027-01-04'), 'fri-dinner').dishes.map((d) => d.name), ['갈비찜', '잡채', '미역국']);
  const ahead = K.plannedAhead(s, '2026-12-19');
  assert.equal(ahead.length, 1);
  assert.equal(ahead[0].start, '2027-01-04');
  assert.equal(ahead[0].dishes.length, 3);
  assert.equal(K.plannedAhead(s, '2027-01-05').length, 0, '지금 주는 앞으로의 주가 아님');
});

test('식단 계획: 미리 적어 둔 메뉴는 남기고 AI가 재료·역할·시간을 채운다', () => {
  let s = base();
  s = M.setSlot(s, WEEK, 'wed-dinner', { cook: true, dishes: [{ id: 'mine', name: '갈비찜' }, { id: 'aiold', name: '시금치무침', ai: true }] });
  s = M.setSlot(s, WEEK, 'thu-dinner', { cook: true, dishes: [] });
  assert.deepEqual(K.userPlanned(s, WEEK).map((x) => x.dish.name), ['갈비찜']);
  // AI 에게는 keep 으로 간다
  const ctx = AI.draftContext(s, WEEK, ['wed-dinner', 'thu-dinner'], [], '2026-12-13');
  assert.deepEqual(ctx.slots.find((x) => x.slot === 'wed-dinner').keep, ['갈비찜']);
  assert.ok(!ctx.slots.find((x) => x.slot === 'thu-dinner').keep);
  assert.match(AI.draftPrompt(ctx).user, /미리 정했거나 고정한 것/);
  // 한 칸 다른 메뉴 받기에서는 미리 적은 것도 바꿀 수 있다
  const rctx = AI.draftContext(s, WEEK, ['wed-dinner'], [], '2026-12-13', { keepMine: false });
  assert.ok(!rctx.slots[0].keep);

  const draft = { slots: [
    { slot: 'wed-dinner', dishes: [
      { name: '갈비찜', role: 'main', minutes: 90, kcal: 600, ingredients: [{ name: '소갈비', qty: 1, unit: 'kg' }] },
      { name: '콩나물무침', role: 'side', minutes: 10, ingredients: [{ name: '콩나물', qty: 200, unit: 'g' }] },
    ] },
    { slot: 'thu-dinner', dishes: [{ name: '된장찌개', role: 'soup', ingredients: [{ name: '두부', qty: 1, unit: '모' }] }] },
  ] };
  const next = K.applyDraft(s, WEEK, draft, ['wed-dinner', 'thu-dinner']);
  const wed = M.getSlot(M.getWeek(next, WEEK), 'wed-dinner').dishes;
  assert.deepEqual(wed.map((d) => d.name), ['갈비찜', '콩나물무침'], 'AI 가 전에 넣은 시금치무침만 바뀜');
  assert.equal(wed[0].id, 'mine');
  assert.equal(wed[0].ai, undefined, '미리 적은 메뉴는 계속 사용자 것');
  assert.equal(wed[0].role, 'main');
  assert.equal(wed[0].minutes, 90);
  assert.equal(wed[0].ingredients[0].name, '소갈비');
  // 장보기에 미리 적은 메뉴의 재료도 들어간다
  const shop = K.computeShopping(next, WEEK, '2026-12-13');
  assert.ok(shop.some((x) => x.name === '소갈비'), '미리 적은 메뉴 재료가 장보기에 없음');

  // 다른 메뉴 받기(keepMine=false)는 사용자가 적은 것도 바꾼다
  const rer = K.applyDraft(s, WEEK, { slots: [{ slot: 'wed-dinner', dishes: [{ name: '제육볶음', role: 'main', ingredients: [] }] }] }, ['wed-dinner'], { keepMine: false });
  assert.deepEqual(M.getSlot(M.getWeek(rer, WEEK), 'wed-dinner').dishes.map((d) => d.name), ['제육볶음']);
});

test('식단 계획 레시피 찾기: AI 초안에 빠진 미리 적은 메뉴도 레시피를 찾는다', () => {
  let s = base();
  s = M.setSlot(s, WEEK, 'wed-dinner', { cook: true, dishes: [{ id: 'mine', name: '갈비찜' }, { id: 'has', name: '김치전', recipeId: 'r1' }] });
  s = M.setSlot(s, WEEK, 'fri-dinner', { cook: true, dishes: [{ id: 'other', name: '잡채' }] });
  const draft = { slots: [{ slot: 'wed-dinner', dishes: [{ name: '콩나물무침', role: 'side' }] }] };
  const names = draftDishes(s, WEEK, draft, ['wed-dinner']).map((x) => x.dish.name);
  assert.deepEqual(names, ['콩나물무침', '갈비찜'], '레시피 있는 것·고르지 않은 칸은 빼고');
  // 찾은 레시피가 미리 적은 메뉴에 붙는다
  const recipe = { name: '갈비찜', servings: 2, ingredients: [{ name: '소갈비', qty: 1, unit: 'kg' }], steps: ['재운다'], tips: [], substitutes: [] };
  const next = K.attachPlannedRecipes(s, WEEK, ['wed-dinner'], { [K.normName('갈비찜')]: recipe });
  const d = M.getSlot(M.getWeek(next, WEEK), 'wed-dinner').dishes.find((x) => x.id === 'mine');
  assert.ok(d.recipeId && next.recipes[d.recipeId].name === '갈비찜');
});
