// 4단계 기능의 계산(순수 함수): 남은 음식, 몰아 만들기, 장보기 가격·예산,
// 요리 모드 타이머. 화면은 app.js 가 그린다.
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

// ---------- 몰아 만들기 ----------

// 만들어 두고 먹을 날 수(냉장). 먹다 남은 음식(leftoverDays)과 달리 만들자마자 나눠 담아 식힌 것이라 하루 더 본다.
export function fridgeDays(role) {
  return role === 'side' ? 4 : 3;
}

const keepsUntil = (date, role, cookDay) => date <= M.addDays(cookDay, fridgeDays(role));

// 얼렸다 녹이면 식감이 많이 달라지는 재료
const POOR_FROZEN = ['두부', '순두부', '감자'];

// 기간 안에서 아직 안 만든 요리를 같은 요리끼리 묶는다('마파두부'와 '마파두부 밥'은 한 묶음).
// uses 는 먹을 날마다 하나: fridge 는 만드는 날(오늘, 기간이 더 뒤에 시작하면 그 첫날)부터 냉장으로 그날까지 되는지.
// suggested 는 먼저 골라 둘 묶음.
export function batchCandidates(state, where, today) {
  const { from } = K.toScope(where);
  const cookDay = from > today ? from : today;
  const groups = new Map();
  for (const { start, key, date, meal, dish, servings } of K.scopeDishes(state, where, today)) {
    if (dish.cookedAt || dish.leftover) continue;
    const id = K.dishCore(dish.name);
    if (!groups.has(id)) groups.set(id, { id, name: dish.name, role: dish.role || '', servings: 0, uses: [], known: false, softens: [] });
    const g = groups.get(id);
    if (dish.name.length < g.name.length) g.name = dish.name;
    g.servings += servings;
    g.role ||= dish.role || '';
    g.uses.push({ start, key, dishId: dish.id, date, meal: meal.key, servings, fridge: keepsUntil(date, dish.role, cookDay) });
    const list = K.dishIngredients(state, dish, servings);
    if (list.length) g.known = true;
    for (const w of POOR_FROZEN) if (!g.softens.includes(w) && (list.some((i) => K.normName(i.name) === w) || K.dishUses(dish.name, w))) g.softens.push(w);
  }
  return [...groups.values()].map((g) => ({ ...g, suggested: g.role === 'side' || g.uses.length > 1 }));
}

// 두 번 넘게 나오는 요리(장보기 화면에서 한 번에 만들기를 권할 때)
export const repeatedDishes = (state, where, today) => batchCandidates(state, where, today).filter((g) => g.uses.length > 1);

// 고른 묶음을 한꺼번에 만들 때 필요한 재료(합계)
export function batchIngredients(state, picks) {
  const needs = [];
  for (const u of picks.flatMap((p) => p.uses)) {
    const dish = K.findDish(state, u.start, u.key, u.dishId);
    if (!dish) continue;
    for (const ing of K.dishIngredients(state, dish, u.servings)) needs.push({ ...ing, dish: dish.name, slot: u.key });
  }
  return K.sumNeeds(needs).filter((n) => !K.isStaple(n.name, state.settings.staples));
}

// 한꺼번에 만들었으면 재고를 빼고 각 칸에 "미리 만듦"으로 표시한다. 냉장으로 못 버티는 날 것은 얼린 것으로 적는다.
export function cookBatch(state, picks, today) {
  let next = state;
  const used = new Set();
  const missing = new Set();
  const unknown = new Set();
  let count = 0;
  for (const u of picks.flatMap((p) => p.uses)) {
    const dish = K.findDish(next, u.start, u.key, u.dishId);
    if (!dish) continue;
    const r = K.cookDish(next, u.start, u.key, u.dishId, today, u.servings);
    r.used.forEach((x) => used.add(x));
    r.missing.forEach((x) => missing.add(x));
    r.unknown.forEach((x) => unknown.add(x));
    next = markDish(r.state, u.start, u.key, u.dishId, { prepped: today, frozen: !keepsUntil(u.date, dish.role, today) });
    count++;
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
