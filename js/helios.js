// 헬리오스 캘린더에 적어 둔 식단 계획을 식단표로 가져온다. (순수 함수. 파일을 고르는 일은 app.js·native.js)
//
// 읽는 것: 헬리오스가 구글 드라이브(Helios/_sync/pc)에 올려 두는 화면용 사본 snapshot.json.gz. 읽기만 하고 고치지 않는다.
// - items["agenda?date=날짜"].life.meals[]: 아침·점심·저녁, plan=true 가 계획(false 는 먹은 기록)
// - items["calendar?end=…&start=…"].days[날짜].lunch_menu / dinner_menu: 더 먼 날의 점심·저녁
//
// 칸마다 마지막으로 가져온 글을 state.helios.slots["날짜|끼니"] 에 적어 둔다. 그래서
// - 헬리오스 글이 그대로면 다시 넣지 않는다(식단표에서 지우거나 고친 것도 그대로).
// - 헬리오스 글이 바뀌었고 식단표 칸을 안 건드렸으면 바꾼다.
// - 식단표 칸에 다른 것이 있거나 손댄 칸이면 덮어쓰지 않고 물어볼 것(pending)으로 남긴다.
import * as M from './model.js';
import * as K from './kitchen.js';

const MEAL_KEYS = M.MEALS.map((m) => m.key);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const KEEP_DAYS = 14;
const MAX_UNZIPPED = 64 * 1024 * 1024;

export class HeliosFileError extends Error {}

// ---------- 사본 읽기 ----------

// 파일 내용(gz 또는 json) → 사본
export async function readSnapshot(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let text;
  try {
    if (u8[0] === 0x1f && u8[1] === 0x8b) {
      if (typeof DecompressionStream === 'undefined') throw new HeliosFileError('이 브라우저는 압축 파일을 못 풀어요. 브라우저를 업데이트해 주세요.');
      const raw = await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      if (raw.byteLength > MAX_UNZIPPED) throw new HeliosFileError('파일이 너무 커요.');
      text = new TextDecoder().decode(raw);
    } else {
      text = new TextDecoder().decode(u8);
    }
    const snap = JSON.parse(text);
    if (!isObj(snap) || !isObj(snap.items) || !ISO.test(snap.date || '')) throw new HeliosFileError(WRONG_FILE);
    return snap;
  } catch (e) {
    if (e instanceof HeliosFileError) throw e;
    throw new HeliosFileError(WRONG_FILE);
  }
}

const WRONG_FILE = '헬리오스 사본 파일이 아니에요. 드라이브의 Helios → _sync → pc 안에 있는 snapshot.json.gz 를 골라 주세요.';

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// 사본에서 오늘(또는 사본 날짜) 이후의 계획만 꺼낸다.
// → { at, date, cells: { '날짜|끼니': 글 | '' } }. 사본에 없는 칸은 cells 에도 없다('' 는 헬리오스에 계획이 없다는 뜻).
export function plansFrom(snap, today) {
  const from = today > snap.date ? today : snap.date;
  const cells = {};
  const eaten = new Set();
  for (const [name, body] of Object.entries(snap.items)) {
    const m = name.match(/^agenda\?date=(\d{4}-\d{2}-\d{2})$/);
    if (!m || m[1] < from || !Array.isArray(body?.life?.meals)) continue;
    for (const x of body.life.meals) {
      if (!isObj(x) || !MEAL_KEYS.includes(x.slot)) continue;
      const id = `${m[1]}|${x.slot}`;
      const text = clean(x.text);
      if (text && !x.plan) eaten.add(id); // 이미 먹은 기록은 계획이 아니다
      else cells[id] = text;
    }
  }
  for (const [name, body] of Object.entries(snap.items)) {
    if (!name.startsWith('calendar?') || !isObj(body?.days)) continue;
    for (const [date, d] of Object.entries(body.days)) {
      // 달력에는 계획·먹음 구분이 없어서, 사본 날짜 뒤(아직 먹었을 수 없는 날)만 쓴다
      if (!ISO.test(date) || date < from || date <= snap.date || !isObj(d)) continue;
      for (const [meal, key] of [['lunch', 'lunch_menu'], ['dinner', 'dinner_menu']]) {
        const id = `${date}|${meal}`;
        if (!(key in d) || id in cells || eaten.has(id)) continue;
        cells[id] = clean(d[key]);
      }
    }
  }
  return { at: String(snap.at || ''), date: snap.date, cells };
}

function clean(v) {
  return typeof v === 'string'
    ? v
      .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1') // [[노트|글]] → 글
      .replace(/\s*[(（][^()（）]*kcal[^()（）]*[)）]/gi, '')
      .replace(/\*\*/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200)
    : '';
}

// ---------- 메뉴 글 읽기 ----------

const SKIP_WORDS = /공복|단식|금식|굶|안\s*먹|건너/;
const OUT_WORDS = /외식|배달|회식|포장|사\s*먹|시켜\s*먹|급식|학식|구내\s*식당|식당|뷔페|맛집|편의점|약속|모임|송년회|신년회|결혼식/;
const SHOPS = /이마트|홈플러스|롯데마트|코스트코|트레이더스|마트|반찬가게/g;
// 가게 이름에서 이 말만 남으면 사 온 음식으로 본다("마트 음식"). "마트 삼겹살"은 요리로 둔다.
const READY_WORDS = /음식|아침|점심|저녁|밥|도시락|초밥|김밥|피자|치킨|델리|간편식|즉석|반찬|에서|것|거/g;
const BLANK_WORDS = ['없음', '미정', '패스', 'x', 'none', 'null'];

// 글 → { kind: 'none' | 'out' | 'dish', text, names }
// out 은 요리하지 않는 끼니(외식·사 온 음식·공복)라 재료·장보기·레시피를 만들지 않는다. 공복은 skip 도 붙는다.
export function parseMenu(raw) {
  const text = clean(raw);
  if (!/[\p{L}\p{N}]/u.test(text) || BLANK_WORDS.includes(text.toLowerCase())) return { kind: 'none', text: '', names: [] };
  if (SKIP_WORDS.test(text)) return { kind: 'out', skip: true, text: text.slice(0, 40), names: [] };
  if (OUT_WORDS.test(text) || isReadyMade(text)) return { kind: 'out', text: text.slice(0, 40), names: [] };
  const names = [];
  for (const part of text.split(/\s*(?:[,，、+＋·•&;]|\/(?!\d))\s*/)) {
    const name = part
      .replace(/^[-*]\s*/, '')
      .replace(/\s*\d+(?:\.\d+)?\s*(?:인분|공기|그릇|접시|개|g|ml)$/i, '')
      .trim()
      .slice(0, 40);
    if (!/[\p{L}\p{N}]/u.test(name) || names.some((n) => K.normName(n) === K.normName(name))) continue;
    names.push(name);
  }
  return names.length ? { kind: 'dish', text, names: names.slice(0, 8) } : { kind: 'none', text: '', names: [] };
}

function isReadyMade(text) {
  if (!text.match(SHOPS)) return false;
  return !/[\p{L}\p{N}]/u.test(text.replace(SHOPS, '').replace(READY_WORDS, ''));
}

// ---------- 식단표에 합치기 ----------

const split = (id) => {
  const [date, meal] = id.split('|');
  return { date, meal, start: M.weekStart(date), key: M.slotKey(M.dayKeyOf(date), meal) };
};

const slotAt = (state, p) => M.getSlot(M.getWeek(state, p.start), p.key);
const hasDish = (slot, name) => slot.dishes.some((d) => K.normName(d.name) === K.normName(name));
const records = (state) => (isObj(state.helios?.slots) ? state.helios.slots : {});

// 가져온 뒤 아무도 손대지 않은 칸인지(이름·레시피·재료·평가·고정이 그대로이고 다른 요리도 없음).
// 장보기의 '재료 한 번에 채우기'로 앱이 채운 재료는 손댄 것으로 보지 않는다(직접 적은 재료는 손댄 것).
const autoFilled = (d) => d.filled === 'table' || d.filled === 'ai';
const PLAIN = ['id', 'name', 'helios'];
function untouched(slot, rec) {
  if (!rec) return false;
  if (rec.kind === 'out') return !slot.dishes.length && !slot.cook && slot.out === rec.text;
  const ids = rec.ids || [];
  return ids.length > 0 && slot.dishes.length === ids.length && slot.dishes.every((d) => ids.includes(d.id) && d.helios && Object.keys(d).every((k) => PLAIN.includes(k) || (autoFilled(d) && ['ingredients', 'servings', 'filled'].includes(k))));
}

function writeSlot(state, p, slot) {
  const st = M.ensureWeek(state, p.start);
  const week = M.getWeek(st, p.start);
  return { ...st, weeks: { ...st.weeks, [p.start]: { ...week, slots: { ...week.slots, [p.key]: slot } } } };
}

// 칸에 메뉴를 넣는다. keep 은 그대로 둘 요리.
function putMenu(state, p, menu, keep = []) {
  const { out, ...slot } = slotAt(M.ensureWeek(state, p.start), p);
  if (menu.kind === 'out') {
    const next = keep.length ? { ...slot, cook: true, dishes: keep } : { ...slot, cook: false, dishes: [], out: menu.text };
    return { state: writeSlot(state, p, next), ids: [] };
  }
  const add = menu.names.filter((n) => !hasDish({ dishes: keep }, n)).map((name) => ({ id: M.uid('dish'), name, helios: true }));
  return { state: writeSlot(state, p, { ...slot, cook: true, dishes: [...keep, ...add] }), ids: add.map((d) => d.id) };
}

// 가져온 것을 빼고 그 칸을 원래 기본값으로
function clearSlot(state, p) {
  const { out, ...slot } = slotAt(state, p);
  return writeSlot(state, p, { ...slot, cook: (state.settings.defaultCookSlots || []).includes(p.key), dishes: [] });
}

/**
 * 헬리오스 계획을 식단표에 합친다.
 * → { state, dirty, old, added, changed, removed, out, asks }
 * added·changed·removed·out 은 [{ date, meal, text }], old 는 이미 더 새 사본을 가져온 적이 있어 아무것도 안 했다는 뜻.
 */
export function mergePlans(state, plans, today) {
  const res = { state, dirty: false, old: false, added: [], changed: [], removed: [], out: [], asks: [] };
  const last = Date.parse(state.helios?.at || '');
  if (last && Date.parse(plans.at) < last) return { ...res, old: true, asks: listAsks(state, today) };

  let next = state;
  const recs = { ...records(state) };
  const save = (id, rec) => {
    recs[id] = rec;
    res.dirty = true;
  };
  for (const id of Object.keys(plans.cells).sort()) {
    const p = split(id);
    if (p.date < today) continue;
    const menu = parseMenu(plans.cells[id]);
    const rec = recs[id];
    const slot = slotAt(next, p);
    const item = { date: p.date, meal: p.meal, text: menu.text };

    if (menu.kind === 'none') {
      if (!rec) continue;
      // 헬리오스에서 지운 계획: 손대지 않은 칸만 비운다. 손댄 칸은 식단표 것으로 보고 그대로 둔다.
      if (untouched(slot, rec)) {
        next = clearSlot(next, p);
        res.removed.push({ ...item, text: rec.text });
      }
      delete recs[id];
      res.dirty = true;
      continue;
    }
    // 날마다 되풀이해 적는 '아침 건너뜀' 같은 것은 요리하려던 빈 칸을 끌 때만 쓴다
    if (menu.skip && !rec && (!slot.cook || slot.dishes.length)) continue;
    if (rec && rec.text === menu.text) {
      if (rec.pending) {
        const { pending, ...rest } = rec;
        save(id, rest); // 헬리오스 글이 예전 것으로 돌아왔다
      }
      continue;
    }
    const base = { kind: menu.kind, text: menu.text, ids: [] };
    if (slot.dishes.some((d) => d.cookedAt)) {
      save(id, base); // 이미 만든 끼니는 건드리지 않는다
      continue;
    }
    if (menu.kind === 'dish' && menu.names.every((n) => hasDish(slot, n))) {
      // 식단표에 이미 같은 메뉴가 있다(직접 적은 것)
      save(id, { ...base, ids: rec?.ids || [] });
      continue;
    }
    if (!slot.dishes.length || untouched(slot, rec)) {
      const put = putMenu(next, p, menu);
      next = put.state;
      save(id, { ...base, ids: put.ids });
      if (menu.kind === 'out') res.out.push(item);
      else (rec ? res.changed : res.added).push(item);
      continue;
    }
    if (rec?.pending?.text !== menu.text) save(id, { kind: rec?.kind || '', text: rec?.text || '', ids: rec?.ids || [], pending: menu });
  }
  const oldest = M.addDays(today, -KEEP_DAYS);
  for (const id of Object.keys(recs)) if (id.slice(0, 10) < oldest) delete recs[id];
  if (res.dirty) next = { ...next, helios: { ...(next.helios || {}), at: plans.at, slots: recs } };
  return { ...res, state: next, asks: listAsks(next, today) };
}

// 헬리오스와 식단표가 달라서 고르셔야 하는 칸
export function listAsks(state, today) {
  return Object.entries(records(state))
    .filter(([id, r]) => r?.pending && id.slice(0, 10) >= today)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, r]) => {
      const p = split(id);
      return { id, ...p, menu: r.pending, current: slotAt(state, p).dishes.map((d) => d.name) };
    })
    .filter((a) => !(a.menu.kind === 'dish' && a.menu.names.every((n) => a.current.some((c) => K.normName(c) === K.normName(n)))));
}

// 고른 대로 정리한다. choice: 'helios'(헬리오스 것으로) | 'keep'(식단표 그대로) | 'both'(둘 다)
export function resolveAsk(state, id, choice) {
  const rec = records(state)[id];
  if (!rec?.pending) return state;
  const p = split(id);
  const menu = rec.pending;
  let next = state;
  let ids = [];
  if (choice !== 'keep') {
    const dishes = slotAt(state, p).dishes;
    const put = putMenu(state, p, menu, choice === 'both' ? dishes : dishes.filter((d) => d.cookedAt || d.leftover));
    next = put.state;
    ids = put.ids;
  }
  return { ...next, helios: { ...next.helios, slots: { ...records(next), [id]: { kind: menu.kind, text: menu.text, ids } } } };
}

// 결과를 한 줄로
export function resultText(r) {
  if (r.old) return '이미 더 새 사본을 가져왔어요.';
  const parts = [
    r.added.length ? `새 메뉴 ${r.added.length}개` : '',
    r.changed.length ? `바뀐 메뉴 ${r.changed.length}개` : '',
    r.removed.length ? `지운 메뉴 ${r.removed.length}개` : '',
    r.out.length ? `요리 안 하는 끼니 ${r.out.length}개` : '',
  ].filter(Boolean);
  const ask = r.asks.length ? `골라 주실 칸이 ${r.asks.length}개 있어요.` : '';
  if (!parts.length) return ask || '헬리오스 식단 계획과 같아요.';
  return `헬리오스에서 ${parts.join(', ')}를 맞췄어요.${ask ? ` ${ask}` : ''}`;
}
