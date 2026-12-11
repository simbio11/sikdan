// 4단계 기능의 계산(순수 함수): 남은 음식, 주말 반찬 몰아 만들기, 장보기 가격·예산,
// 요리 모드 타이머, 하루판(Helios) 식단 보내기. 화면은 app.js 가 그린다.
import * as M from './model.js';
import * as K from './kitchen.js';

// ---------- 남은 음식 ----------

// 만든 음식을 냉장고에 두고 먹을 날 수(대략). 반찬은 조금 더 오래 둔다.
export function leftoverDays(role) {
  if (role === 'side') return 4;
  if (role === 'soup') return 3;
  return 2;
}

export function addLeftover(state, { name, servings, role, from }, today) {
  const n = Math.max(0.5, Math.round(Number(servings) * 2) / 2 || 1);
  const item = {
    id: M.uid('left'),
    name: String(name || '').trim().slice(0, 40),
    servings: n,
    role: role || '',
    madeAt: today,
    expiresAt: M.addDays(today, leftoverDays(role)),
    ...(from ? { from } : {}),
  };
  if (!item.name) return { state, item: null };
  return { state: { ...state, leftovers: [...(state.leftovers || []), item] }, item };
}

export function removeLeftover(state, id) {
  return { ...state, leftovers: (state.leftovers || []).filter((l) => l.id !== id) };
}

// 기한이 가까운 순. 상태 라벨은 재료와 같은 규칙을 쓴다.
export function leftoverList(state, today) {
  return [...(state.leftovers || [])]
    .sort((a, b) => (a.expiresAt || '').localeCompare(b.expiresAt || ''))
    .map((l) => ({ ...l, status: M.expiryStatus(l, today), placed: placedAt(state, l.id) }));
}

// 식단표에 이미 넣은 칸
function placedAt(state, leftoverId) {
  for (const [start, week] of Object.entries(state.weeks || {})) {
    for (const [key, slot] of Object.entries(week.slots || {})) {
      const dish = (slot.dishes || []).find((d) => d.leftoverId === leftoverId);
      if (dish) return { start, key, dishId: dish.id, date: slotDate(start, key) };
    }
  }
  return null;
}

export function slotDate(start, key) {
  const idx = M.DAYS.findIndex((d) => d.key === key.split('-')[0]);
  return M.addDays(start, idx < 0 ? 0 : idx);
}

// 끼니가 끝났다고 보는 시각. 이 시각이 지나면 오늘 그 끼니는 건너뛴다.
const MEAL_END_HOUR = { breakfast: 10, lunch: 15, dinner: 21 };

// 지금 이후 가장 가까운 요리 칸(기한 안). 없으면 null.
export function nextMealSlot(state, today, hour = 0, until = null) {
  const visible = M.MEALS.filter((m) => state.settings.visibleMeals.includes(m.key));
  const meals = visible.length ? visible : M.MEALS;
  const start = M.weekStart(today);
  for (const s of [start, M.addDays(start, 7)]) {
    const week = M.getWeek(state, s);
    for (const d of M.weekDates(s)) {
      if (d.date < today) continue;
      if (until && d.date > until) return null;
      for (const m of meals) {
        if (d.date === today && hour >= MEAL_END_HOUR[m.key]) continue;
        const key = M.slotKey(d.key, m.key);
        if (M.getSlot(week, key).cook) return { start: s, key, date: d.date };
      }
    }
  }
  return null;
}

// 남은 음식을 칸에 곁들이로 넣는다. 재료가 없어 장보기·재고 차감에는 들어가지 않는다.
export function placeLeftover(state, leftoverId, start, key) {
  const left = (state.leftovers || []).find((l) => l.id === leftoverId);
  if (!left) return state;
  let next = M.ensureWeek(state, start);
  const week = M.getWeek(next, start);
  const slot = M.getSlot(week, key);
  if (slot.dishes.some((d) => d.leftoverId === leftoverId)) return state;
  const dish = { id: M.uid('dish'), name: left.name, role: left.role || 'side', leftoverId, leftover: true };
  next = { ...next, weeks: { ...next.weeks, [start]: { ...week, slots: { ...week.slots, [key]: { ...slot, cook: true, dishes: [...slot.dishes, dish] } } } } };
  return next;
}

// 남은 음식 칸을 "먹음"으로 하면 남은 음식 목록에서 뺀다.
export function eatLeftoverDish(state, dish) {
  if (!dish?.leftoverId) return state;
  return removeLeftover(state, dish.leftoverId);
}

// ---------- 주말 반찬 몰아 만들기 ----------

const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri'];

// 이 주 평일 칸에서 아직 안 만든 요리를 이름별로 묶는다. 반찬(side)을 먼저 고르게 표시한다.
export function batchCandidates(state, start, today) {
  const week = M.getWeek(state, start);
  const groups = new Map();
  for (const d of M.weekDates(start)) {
    if (!WEEKDAYS.includes(d.key) || d.date < today) continue;
    for (const m of M.MEALS) {
      const key = M.slotKey(d.key, m.key);
      const slot = M.getSlot(week, key);
      if (!slot.cook) continue;
      const servings = K.slotServings(state, slot);
      for (const dish of slot.dishes) {
        if (dish.cookedAt || dish.leftover) continue;
        const g = K.normName(dish.name);
        if (!groups.has(g)) groups.set(g, { id: g, name: dish.name, role: dish.role || '', servings: 0, uses: [], known: false });
        const item = groups.get(g);
        item.servings += servings;
        item.uses.push({ key, dishId: dish.id, date: d.date, servings });
        if (K.dishIngredients(state, dish, servings).length) item.known = true;
      }
    }
  }
  return [...groups.values()].map((g) => ({ ...g, suggested: g.role === 'side' || g.uses.length > 1 }));
}

// 고른 묶음을 한꺼번에 만들 때 필요한 재료(합계)
export function batchIngredients(state, start, picks) {
  const week = M.getWeek(state, start);
  const needs = [];
  for (const p of picks) {
    for (const u of p.uses) {
      const slot = M.getSlot(week, u.key);
      const dish = slot.dishes.find((d) => d.id === u.dishId);
      if (!dish) continue;
      for (const ing of K.dishIngredients(state, dish, u.servings)) needs.push({ ...ing, dish: dish.name, slot: u.key });
    }
  }
  return K.sumNeeds(needs).filter((n) => !K.isStaple(n.name, state.settings.staples));
}

// 한꺼번에 만들었으면 재고를 빼고 각 칸에 "미리 만듦"으로 표시한다.
export function cookBatch(state, start, picks, today) {
  let next = state;
  const used = new Set();
  const missing = new Set();
  const unknown = new Set();
  let count = 0;
  for (const p of picks) {
    for (const u of p.uses) {
      const r = K.cookDish(next, start, u.key, u.dishId, today, u.servings);
      next = r.state;
      r.used.forEach((x) => used.add(x));
      r.missing.forEach((x) => missing.add(x));
      r.unknown.forEach((x) => unknown.add(x));
      next = markDish(next, start, u.key, u.dishId, { prepped: today });
      count++;
    }
  }
  return { state: next, count, used: [...used], missing: [...missing], unknown: [...unknown] };
}

export function markDish(state, start, key, dishId, extra) {
  const week = M.getWeek(state, start);
  const slot = M.getSlot(week, key);
  return {
    ...state,
    weeks: { ...state.weeks, [start]: { ...week, slots: { ...week.slots, [key]: { ...slot, dishes: slot.dishes.map((d) => (d.id === dishId ? { ...d, ...extra } : d)) } } } },
  };
}

// ---------- 장보기 가격·예산 ----------

export function parsePrice(v) {
  const n = Number(String(v ?? '').replace(/[,\s원]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

export function formatWon(n) {
  return `${Math.round(Number(n) || 0).toLocaleString('ko-KR')}원`;
}

// 산 것을 가계부에 적는다. price 가 없는 것은 적지 않는다.
export function recordPurchases(state, items, date) {
  const add = (items || [])
    .map((i) => ({ name: String(i.name || '').trim(), qty: i.qty ?? null, unit: i.unit || '', price: parsePrice(i.price) }))
    .filter((i) => i.name && i.price)
    .map((i) => ({ id: M.uid('pay'), date, ...i }));
  if (!add.length) return { state, count: 0 };
  return { state: { ...state, purchases: [...(state.purchases || []), ...add] }, count: add.length };
}

export function removePurchase(state, id) {
  return { ...state, purchases: (state.purchases || []).filter((p) => p.id !== id) };
}

export function weekPurchases(state, start) {
  const end = M.addDays(start, 6);
  return (state.purchases || []).filter((p) => p.date >= start && p.date <= end).sort((a, b) => a.date.localeCompare(b.date));
}

export function spentInWeek(state, start) {
  return weekPurchases(state, start).reduce((s, p) => s + (p.price || 0), 0);
}

// 최근 n주 합계(오래된 주부터)
export function weeklyTotals(state, today, n = 4) {
  const start = M.weekStart(today);
  return Array.from({ length: n }, (_, i) => {
    const w = M.addDays(start, -7 * (n - 1 - i));
    return { week: w, total: spentInWeek(state, w) };
  });
}

// 그 재료를 마지막으로 산 값. 양을 알면 단위 값으로 바꿔 둔다.
export function lastPrice(state, name) {
  const list = (state.purchases || []).filter((p) => K.sameIngredient(p.name, name));
  if (!list.length) return null;
  const p = list.reduce((a, b) => (a.date >= b.date ? a : b));
  const base = p.qty != null ? K.toBase(p.qty, p.unit) : null;
  return { price: p.price, date: p.date, qty: p.qty, unit: p.unit, perBase: base ? p.price / base : null };
}

// 장보기 목록의 예상 금액: 아는 값이 있는 것만 더하고 몇 개를 셌는지 알려 준다.
export function estimateCost(state, items) {
  let total = 0;
  let counted = 0;
  for (const i of items || []) {
    if (i.price) {
      total += parsePrice(i.price) || 0;
      counted++;
      continue;
    }
    const lp = lastPrice(state, i.name);
    if (!lp) continue;
    const base = i.qty != null ? K.toBase(i.qty, i.unit) : null;
    if (lp.perBase && base && K.sameKind(lp.unit, i.unit)) total += lp.perBase * base;
    else total += lp.price;
    counted++;
  }
  return { total: Math.round(total / 10) * 10, counted, of: (items || []).length };
}

export function budgetStatus(state, start) {
  const budget = Number(state.settings.weeklyBudget) || 0;
  const spent = spentInWeek(state, start);
  if (!budget) return { budget: 0, spent, left: null, level: 'none', pct: 0 };
  const pct = Math.round((spent / budget) * 100);
  return { budget, spent, left: budget - spent, pct, level: pct >= 100 ? 'over' : pct >= 80 ? 'near' : 'ok' };
}

// ---------- 요리 모드 ----------

// 단계 글에서 타이머로 쓸 시간을 찾는다: "10분", "1시간 30분", "30초", "5~7분"(앞 숫자)
export function stepTimers(text) {
  const s = String(text || '');
  const out = [];
  const re = /(\d+(?:\.\d+)?)\s*(?:[~∼-]\s*\d+(?:\.\d+)?\s*)?(시간|분|초)(?:\s*(\d+)\s*(분|초))?/g;
  let m;
  while ((m = re.exec(s))) {
    const n = Number(m[1]);
    const unit = m[2];
    let sec = unit === '시간' ? n * 3600 : unit === '분' ? n * 60 : n;
    if (m[3]) sec += Number(m[3]) * (m[4] === '분' ? 60 : 1);
    if (sec >= 5 && sec <= 6 * 3600) out.push({ seconds: Math.round(sec), label: m[0].replace(/\s+/g, ' ').trim() });
  }
  return out;
}

export function formatClock(sec) {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const pad = (x) => String(x).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
}

// ---------- 하루판(Helios) 식단 보내기 ----------

const MEAL_LABEL = Object.fromEntries(M.MEALS.map((m) => [m.key, m.label]));

// 한 주의 요리 칸을 하루판 PUT /meals/slot 모양으로. today 이전 날짜는 뺀다(계획은 앞날만).
export function heliosSlots(state, start, today) {
  const week = M.getWeek(state, start);
  const out = [];
  for (const d of M.weekDates(start)) {
    if (today && d.date < today) continue;
    for (const m of M.MEALS) {
      const slot = M.getSlot(week, M.slotKey(d.key, m.key));
      if (!slot.cook || !slot.dishes.length) continue;
      const text = slot.dishes.map((x) => x.name).join(', ').slice(0, 200);
      out.push({ date: d.date, meal: m.key, text, plan: true });
    }
  }
  return out;
}

// 하루판 AI 비서에게 붙여 넣을 글
export function heliosMessage(slots) {
  if (!slots.length) return '';
  const lines = slots.map((s) => {
    const day = M.DAYS.find((d) => d.key === M.dayKeyOf(s.date)).label;
    return `- ${s.date}(${day}) ${MEAL_LABEL[s.meal]}: ${s.text}`;
  });
  return `아래 식단을 하루판 식단에 '계획'으로 넣어 줘. 먹은 기록이 아니라 계획이야.\n${lines.join('\n')}`;
}

export function heliosFile(slots, now = new Date()) {
  return JSON.stringify({ app: 'sikdan', kind: 'helios-meal-plan', exportedAt: now.toISOString(), endpoint: 'PUT /meals/slot', slots }, null, 2);
}

export class HeliosError extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
}

export function heliosBase(url) {
  const u = String(url || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s/]+/i.test(u)) return '';
  return u;
}

// 하루판 서버로 바로 보낸다. 하루판이 이 사이트를 허용(CORS)해야 하고, https 주소여야 한다.
export async function sendToHelios(settings, slots, fetchImpl = globalThis.fetch, pageProtocol = globalThis.location?.protocol) {
  const base = heliosBase(settings.heliosUrl);
  const token = String(settings.heliosToken || '').trim();
  if (!base) throw new HeliosError('setup', '설정에 하루판 서버 주소를 넣어 주세요.');
  if (!token) throw new HeliosError('setup', '설정에 하루판 토큰을 넣어 주세요.');
  if (pageProtocol === 'https:' && base.startsWith('http:')) {
    throw new HeliosError('mixed', '이 앱은 https 라서 http 주소의 하루판에는 바로 보낼 수 없어요. 복사나 파일로 보내 주세요.');
  }
  let sent = 0;
  for (const body of slots) {
    let res;
    try {
      res = await fetchImpl(`${base}/meals/slot`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
    } catch {
      throw new HeliosError('blocked', sent
        ? `${sent}끼를 보내고 연결이 끊겼어요. 하루판 서버가 켜져 있는지 봐 주세요.`
        : '하루판 서버에 닿지 못했어요. 서버가 꺼져 있거나, 하루판이 이 사이트에서 오는 요청을 아직 허용하지 않아요.');
    }
    if (res.status === 401 || res.status === 403) throw new HeliosError('auth', '하루판 토큰이 맞지 않아요.');
    if (!res.ok) throw new HeliosError('http', `하루판이 ${body.date} ${MEAL_LABEL[body.meal]}을 받지 않았어요(${res.status}).`);
    sent++;
  }
  return sent;
}
