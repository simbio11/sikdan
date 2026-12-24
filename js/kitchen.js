// 부엌 계산 모음(순수 함수): 단위 환산, 재료 이름 맞추기, 장보기 양, 요리 완료 차감,
// 메뉴 평가 이력, AI 식단 초안 넣기. 숫자 계산은 AI 대신 여기서 한다.
import * as M from './model.js';
import { dishCore, ingredientName, normName, sameIngredient } from './names.js';

export { dishCore, dishUses, normName, sameIngredient } from './names.js';

// ---------- 단위 ----------

const MASS = { g: 1, kg: 1000, 근: 600 };
const VOLUME = { ml: 1, L: 1000, l: 1000, 컵: 200, 큰술: 15, 작은술: 5 };
// 셀 수 있어서 올림해서 사는 단위
const WHOLE_UNITS = ['개', '모', '단', '봉', '봉지', '팩', '마리', '포기', '캔', '병', '통', '판', '묶음', '송이', '덩이', '줄', '알', '장', '쪽'];

export function unitKind(unit) {
  const u = String(unit || '').trim();
  if (u in MASS) return 'mass';
  if (u in VOLUME) return 'volume';
  return `count:${u}`;
}

// 같은 종류 단위끼리만 기본 단위(g, ml, 그 단위 그대로)로 바꾼다.
export function toBase(qty, unit) {
  const u = String(unit || '').trim();
  if (qty == null || !Number.isFinite(Number(qty))) return null;
  if (u in MASS) return Number(qty) * MASS[u];
  if (u in VOLUME) return Number(qty) * VOLUME[u];
  return Number(qty);
}

export function fromBase(amount, unit) {
  const u = String(unit || '').trim();
  if (u in MASS) return amount / MASS[u];
  if (u in VOLUME) return amount / VOLUME[u];
  return amount;
}

export function sameKind(a, b) {
  return unitKind(a) === unitKind(b);
}

// 살 양을 보기 좋게: 셀 수 있는 단위는 올림, g·ml 는 10 단위 올림, 나머지는 소수 한 자리
export function roundBuy(qty, unit) {
  if (qty == null) return null;
  const u = String(unit || '').trim();
  if (WHOLE_UNITS.includes(u)) return Math.max(1, Math.ceil(qty - 1e-9));
  if (u === 'g' || u === 'ml') return Math.max(10, Math.ceil(qty / 10 - 1e-9) * 10);
  return Math.round(qty * 10) / 10 || 0.1;
}

// ---------- 재료 이름 ----------

const ALWAYS_HAVE = ['물'];

export function isStaple(name, staples = []) {
  return [...ALWAYS_HAVE, ...staples].some((s) => ingredientName(s) === ingredientName(name));
}

// ---------- 장보기 구역 ----------

export const SECTIONS = [
  { key: 'veg', label: '채소·과일', words: ['파', '양파', '마늘', '감자', '고구마', '당근', '무', '배추', '양배추', '애호박', '호박', '오이', '버섯', '브로콜리', '파프리카', '피망', '시금치', '상추', '깻잎', '콩나물', '숙주', '부추', '고추', '토마토', '가지', '생강', '청경채', '사과', '바나나', '레몬', '대파', '쪽파', '미나리', '연근', '우엉', '열무', '아보카도', '고사리', '우거지', '샐러드채소'] },
  { key: 'meat', label: '고기·해산물', words: ['고기', '돼지', '소고기', '닭', '삼겹', '목살', '앞다리', '등심', '안심', '다짐육', '베이컨', '생선', '고등어', '연어', '오징어', '새우', '조개', '바지락', '홍합', '멸치', '참치', '명태', '동태', '갈치', '낙지', '쭈꾸미', '주꾸미', '굴', '갈비', '차돌', '오리', '전복', '해물', '삼치', '황태', '진미채', '돈까스'] },
  { key: 'dairy', label: '계란·유제품', words: ['계란', '우유', '치즈', '메추리알', '버터', '요거트', '요구르트', '생크림'] },
  { key: 'tofu', label: '두부·가공식품', words: ['두부', '햄', '소시지', '어묵', '유부', '만두', '김치', '김', '맛살', '스팸', '떡', '청국장', '콩국물', '미역', '견과'] },
  { key: 'grain', label: '쌀·면·빵', words: ['쌀', '현미', '잡곡', '라면', '국수', '소면', '파스타', '스파게티', '우동', '당면', '빵', '밀가루', '부침가루', '튀김가루', '전분', '오트밀', '면', '사리', '바게트', '또띠아', '라이스페이퍼'] },
  { key: 'sauce', label: '양념·소스', words: ['간장', '된장', '고추장', '쌈장', '굴소스', '케첩', '마요네즈', '식초', '설탕', '소금', '참기름', '들기름', '올리브유', '식용유', '맛술', '미림', '물엿', '올리고당', '카레', '짜장', '육수', '다시다', '액젓', '후추', '고춧가루', '깨', '들깻가루', '두반장', '춘장', '쯔유', '비빔장', '소스', '파스타소스', '돈까스소스', '드레싱'] },
];

export function sectionOf(name) {
  const n = normName(name);
  // 더 긴 낱말이 먼저 맞게(예: 고춧가루는 양념, 고추는 채소)
  let best = null;
  for (const s of SECTIONS) {
    for (const w of s.words) {
      if (n.includes(w) && (!best || w.length > best.len)) best = { key: s.key, len: w.length };
    }
  }
  return best ? best.key : 'etc';
}

export function sectionLabel(key) {
  return SECTIONS.find((s) => s.key === key)?.label || '기타';
}

// ---------- 끼니·인분 ----------

export const ROLES = {
  main: '메인',
  side: '반찬',
  soup: '국·찌개',
  rice: '밥',
  bowl: '한 그릇',
};

export function slotServings(state, slot) {
  const n = Number(slot?.servings);
  return Number.isFinite(n) && n > 0 ? n : Math.max(1, Number(state.settings.people) || 1);
}

export function slotStyle(settings, dayKey, slot) {
  if (slot?.style) return slot.style;
  return dayKey === 'sat' || dayKey === 'sun' ? settings.weekendStyle : settings.weekdayStyle;
}

function scaleList(list, factor) {
  return (list || []).map((i) => ({
    name: i.name,
    qty: i.qty == null ? null : Math.round(Number(i.qty) * factor * 1000) / 1000,
    unit: i.unit || '',
  }));
}

// 이 끼니 인분에 맞춘 요리 재료. 레시피가 있으면 레시피, 없으면 식단 초안의 재료.
export function dishIngredients(state, dish, servings) {
  const recipe = dish.recipeId ? state.recipes?.[dish.recipeId] : null;
  if (recipe && recipe.ingredients?.length) {
    return scaleList(recipe.ingredients, servings / (recipe.servings || servings));
  }
  return scaleList(dish.ingredients, servings / (dish.servings || servings));
}

// ---------- 장보기 ----------

// 장보기·몰아 만들기가 보는 기간 { from, to }(둘 다 들어감). 월요일 날짜 하나를 주면 그 한 주로 본다.
export const weekScope = (start) => ({ from: start, to: M.addDays(start, 6) });
export const toScope = (x) => (typeof x === 'string' ? weekScope(x) : { from: x.from, to: x.to });
export const sameScope = (a, b) => Boolean(a && b && a.from === b.from && a.to === b.to);
export const isWeekScope = (s) => sameScope(s, weekScope(M.weekStart(s.from)));

// 저장된 장보기 목록의 기간. 예전 목록에는 week 만 있다.
export function shoppingScope(shopping) {
  if (!shopping?.week) return null;
  return shopping.from && shopping.to ? { from: shopping.from, to: shopping.to } : weekScope(shopping.week);
}

// 기간 안 요리 칸의 요리를 날짜·끼니 순으로. today 를 주면 지난 날은 뺀다.
export function scopeDishes(state, where, today = '') {
  const { from, to } = toScope(where);
  const out = [];
  for (let start = M.weekStart(from); start <= to; start = M.addDays(start, 7)) {
    const week = M.getWeek(state, start);
    for (const x of weekDishes(state, start)) {
      const date = M.addDays(start, M.DAYS.indexOf(x.day));
      const slot = M.getSlot(week, x.key);
      if (!slot.cook || date < from || date > to || (today && date < today)) continue;
      out.push({ ...x, start, date, servings: slotServings(state, slot) });
    }
  }
  return out;
}

// 아직 안 만든 요리에 드는 재료를 모은다. 오늘보다 앞선 날은 빼야 이미 지나간 끼니의 재료를 다시 사지 않는다.
export function weekNeeds(state, where, today = '') {
  const needs = [];
  for (const { dish, key, date, servings } of scopeDishes(state, where, today)) {
    if (dish.cookedAt) continue;
    for (const ing of dishIngredients(state, dish, servings)) {
      if (ing.name) needs.push({ ...ing, dish: dish.name, slot: key, date });
    }
  }
  return needs;
}

// 같은 재료·같은 종류 단위끼리 합친다. days 는 날마다 드는 양(기본 단위).
export function sumNeeds(needs) {
  const groups = [];
  for (const n of needs) {
    const kind = unitKind(n.unit);
    let g = groups.find((x) => sameIngredient(x.name, n.name) && (x.kind === kind || x.qty == null || n.qty == null));
    if (!g) {
      g = { name: n.name, unit: n.unit, kind, qty: null, base: 0, unknown: false, dishes: [], days: [] };
      groups.push(g);
    }
    const same = n.qty != null && g.kind === kind;
    if (same) g.base += toBase(n.qty, n.unit);
    else g.unknown = true;
    if (!g.dishes.includes(n.dish)) g.dishes.push(n.dish);
    if (n.date) g.days.push({ date: n.date, base: same ? toBase(n.qty, n.unit) : 0 });
  }
  return groups.map((g) => ({
    name: g.name,
    unit: g.unit,
    qty: g.base > 0 ? fromBase(g.base, g.unit) : null,
    dishes: g.dishes,
    days: g.days,
  }));
}

// 산 날(오늘, 기간이 더 뒤에 시작하면 그 첫날)부터 쓸 날까지 못 가는 재료: { date: 그 첫 날, qty, unit, days: 보관 어림, freeze }. 고기·생선은 얼리고, 나머지는 나중에 산다.
export function tooEarly(need, buyDay) {
  const section = sectionOf(need.name);
  const shelf = M.guessShelf(need.name);
  if (!shelf || shelf.days > 10 || shelf.location !== 'fridge' || !['meat', 'veg', 'tofu', 'dairy'].includes(section) || need.name.includes('버터')) return null;
  const until = M.addDays(buyDay, shelf.days);
  const late = (need.days || []).filter((d) => d.date > until);
  if (!late.length) return null;
  const base = late.reduce((n, d) => n + d.base, 0);
  return {
    date: late.map((d) => d.date).sort()[0],
    qty: base > 0 ? roundBuy(fromBase(base, need.unit), need.unit) : null,
    unit: base > 0 ? need.unit : '',
    days: shelf.days,
    freeze: section === 'meat',
  };
}

function haveFor(state, name, unit, today) {
  const kind = unitKind(unit);
  let base = 0;
  let unknown = false;
  let any = false;
  const notes = [];
  for (const ing of state.ingredients) {
    if (!sameIngredient(ing.name, name)) continue;
    if (today && M.expiryStatus(ing, today).level === 'expired') continue;
    any = true;
    notes.push(M.formatQty(ing) ? `${ing.name} ${M.formatQty(ing)}` : ing.name);
    if (ing.qty == null) unknown = true;
    else if (unitKind(ing.unit) === kind) base += toBase(ing.qty, ing.unit);
    else unknown = true; // 단위가 달라 비교할 수 없으면 있다고 본다
  }
  return { any, base, unknown, note: notes.join(', ') };
}

// 장보기 목록: 필요한 양 - 집에 있는 양. 상비 양념, 양을 모르는 재고는 있다고 본다.
export function computeShopping(state, where, today) {
  const scope = toScope(where);
  const items = [];
  for (const need of sumNeeds(weekNeeds(state, scope, today))) {
    if (isStaple(need.name, state.settings.staples)) continue;
    const have = haveFor(state, need.name, need.unit, today);
    if (have.any && (have.unknown || need.qty == null)) continue;
    let qty = need.qty;
    if (qty != null) {
      const left = toBase(qty, need.unit) - have.base;
      if (left <= 1e-9) continue;
      qty = roundBuy(fromBase(left, need.unit), need.unit);
    }
    const early = isWeekScope(scope) ? null : tooEarly(need, scope.from > today ? scope.from : today);
    items.push({
      id: M.uid('buy'),
      name: need.name,
      qty,
      unit: qty == null ? '' : need.unit,
      section: sectionOf(need.name),
      checked: false,
      dishes: need.dishes,
      have: have.any ? have.note : '',
      ...(early ? { early } : {}),
    });
  }
  return items;
}

// ---------- 재료 채우기 ----------

// 재료를 몰라 장보기에 못 들어가는 메뉴(오늘부터, 아직 안 만든 것): [{ start, key, date, day, meal, dish, servings }]
export function dishesWithoutIngredients(state, where, today = '') {
  return scopeDishes(state, where, today)
    .filter((x) => !x.dish.cookedAt && !x.dish.leftover && !dishIngredients(state, x.dish, 1).length);
}

// 어림으로 채운 재료(기본 재료표)를 쓰는 메뉴 이름
export function guessedDishes(state, where, today = '') {
  return unique(scopeDishes(state, where, today)
    .filter((x) => !x.dish.cookedAt && x.dish.filled === 'table' && !state.recipes?.[x.dish.recipeId]?.ingredients?.length)
    .map((x) => x.dish.name));
}

// 이름별 재료를 재료 없는 메뉴에만 넣는다. 이미 재료나 레시피가 있으면 그대로 둔다.
// fills: { 정리한 이름: { ingredients, servings, from: 'ai' | 'table' | 'mine' } }
export function fillIngredients(state, where, fills, today = '') {
  let next = state;
  const filled = [];
  for (const x of dishesWithoutIngredients(state, where, today)) {
    const f = fills[normName(x.dish.name)];
    if (!f?.ingredients?.length) continue;
    const ingredients = scaleList(f.ingredients, x.servings / (f.servings || x.servings));
    next = mapDish(next, x.start, x.key, x.dish.id, (d) => ({ ...d, ingredients, servings: x.servings, filled: f.from }));
    filled.push(x.dish.name);
  }
  return { state: next, filled: unique(filled) };
}

// 같은 이름의 예전 레시피가 있는 메뉴에는 그 레시피를 잇는다.
export function fillFromRecipes(state, where, today = '') {
  let next = state;
  const filled = [];
  for (const x of dishesWithoutIngredients(state, where, today)) {
    const r = !x.dish.recipeId && findRecipeByName(next, x.dish.name);
    if (!r?.ingredients?.length) continue;
    next = mapDish(next, x.start, x.key, x.dish.id, (d) => ({ ...d, recipeId: r.id }));
    filled.push(x.dish.name);
  }
  return { state: next, filled: unique(filled) };
}

// 다른 주·기간으로 바꿔 계산해도 이어 가는 것: 손으로 더한 것과 이미 체크한 것(장바구니에 담은 것)
export const keptItems = (shopping) => (shopping?.items || []).filter((i) => i.manual || i.checked);

// 새 목록의 기간. 한 주면 예전처럼 week 만 적는다.
const scopeFields = (scope) => (isWeekScope(scope) ? { week: scope.from } : { week: M.weekStart(scope.from), ...scope });

// 목록을 다시 계산한다. 손으로 더한 것, 체크한 것, 적어 둔 값은 남긴다. 체크한 것보다 더 많이 사야 하게 되면 체크를 푼다.
export function refreshShopping(state, where, today) {
  const scope = toScope(where);
  const prev = state.shopping?.items || [];
  const fresh = computeShopping(state, scope, today).map((item) => {
    const old = prev.find((p) => !p.manual && normName(p.name) === normName(item.name));
    if (!old) return item;
    const enough = item.qty == null || (old.qty != null && sameKind(old.unit, item.unit) && toBase(old.qty, old.unit) + 1e-9 >= toBase(item.qty, item.unit));
    return { ...item, id: old.id, checked: old.checked && enough, ...(old.price ? { price: old.price } : {}) };
  });
  const kept = keptItems(state.shopping).filter((p) => !fresh.some((f) => f.id === p.id));
  return { ...state, shopping: { ...scopeFields(scope), items: [...fresh, ...kept], updatedAt: new Date().toISOString() } };
}

// 보고 있는 기간의 목록으로 바꾼다(손으로 더할 때). 이미 그 기간이면 그대로.
export function switchShopping(state, where) {
  const scope = toScope(where);
  if (sameScope(shoppingScope(state.shopping), scope)) return state;
  return { ...state, shopping: { ...scopeFields(scope), items: keptItems(state.shopping) } };
}

export function addShoppingItem(state, text, start) {
  const parsed = M.parseIngredientLine(text);
  const current = state.shopping || { week: start, items: [] };
  const added = parsed.map((p) => ({
    id: M.uid('buy'),
    name: p.name,
    qty: p.qty,
    unit: p.unit,
    section: sectionOf(p.name),
    checked: false,
    manual: true,
    dishes: [],
    have: '',
  }));
  return { ...state, shopping: { ...current, week: current.week || start, items: [...current.items, ...added] } };
}

// 체크한 것을 냉장고에 넣고 목록에서 뺀다.
export function stockChecked(state, today) {
  const items = state.shopping?.items || [];
  const bought = items.filter((i) => i.checked);
  let list = state.ingredients;
  for (const b of bought) list = M.mergeIngredient(list, M.makeIngredient({ name: b.name, qty: b.qty, unit: b.unit }, today));
  return {
    state: { ...state, ingredients: list, shopping: { ...state.shopping, items: items.filter((i) => !i.checked) } },
    count: bought.length,
  };
}

// ---------- 요리 완료 ----------

// 재고에서 요리 재료를 뺀다. 기한 가까운 것부터, 냉동은 마지막.
// boughtBy 를 주면 그날까지 산 것에서만 뺀다(지난 끼니를 나중에 적을 때). took 은 뺀 것을 되돌릴 때 쓴다.
export function deductIngredients(state, needs, today, { boughtBy = '' } = {}) {
  let list = [...state.ingredients];
  const took = [];
  const used = [];
  const missing = [];
  const unknown = [];
  for (const need of needs) {
    if (isStaple(need.name, state.settings.staples)) continue;
    const candidates = M.sortByExpiry(list.filter((i) => sameIngredient(i.name, need.name) && !(boughtBy && i.boughtAt > boughtBy)), today)
      .sort((a, b) => (a.location === 'freezer') - (b.location === 'freezer'));
    if (!candidates.length) {
      missing.push(need.name);
      continue;
    }
    if (need.qty == null) {
      unknown.push(candidates[0].name);
      continue;
    }
    let left = toBase(need.qty, need.unit);
    let found = false;
    for (const c of candidates) {
      if (left <= 1e-9) break;
      if (c.qty == null || !sameKind(c.unit, need.unit)) {
        unknown.push(c.name);
        left = 0;
        break;
      }
      const have = toBase(c.qty, c.unit);
      const take = Math.min(have, left);
      left -= take;
      found = true;
      took.push({ item: c, qty: Math.round(fromBase(take, c.unit) * 1000) / 1000 });
      const rest = Math.round(fromBase(have - take, c.unit) * 1000) / 1000;
      list = rest <= 1e-6 ? list.filter((x) => x.id !== c.id) : list.map((x) => (x.id === c.id ? { ...x, qty: rest } : x));
    }
    if (found) used.push(need.name);
    if (left > 1e-6) missing.push(need.name);
  }
  return { state: { ...state, ingredients: list }, used: unique(used), missing: unique(missing), unknown: unique(unknown), took };
}

// 뺀 재고를 되돌린다. 그 재료가 아직 있으면 양을 더하고, 다 써서 없어졌으면 다시 넣는다.
function putBack(ingredients, took) {
  let list = ingredients;
  for (const { item, qty } of took) {
    const now = list.find((i) => i.id === item.id);
    if (!now) list = [...list, { ...item, qty }];
    else if (now.qty != null && now.unit === item.unit) list = list.map((i) => (i === now ? { ...i, qty: Math.round((i.qty + qty) * 1000) / 1000 } : i));
  }
  return list;
}

function unique(a) {
  return [...new Set(a)];
}

function mapDish(state, start, key, dishId, fn) {
  const week = M.getWeek(state, start);
  const slot = M.getSlot(week, key);
  return {
    ...state,
    weeks: {
      ...state.weeks,
      [start]: {
        ...week,
        slots: { ...week.slots, [key]: { ...slot, dishes: slot.dishes.map((d) => (d.id === dishId ? fn(d) : d)) } },
      },
    },
  };
}

export function findDish(state, start, key, dishId) {
  return M.getSlot(M.getWeek(state, start), key).dishes.find((d) => d.id === dishId) || null;
}

// record: 헬리오스에 먹었다고 적은 기록으로 표시할 때 그 글. 그때는 그날까지 산 재료에서만 빼고, 취소하면 되돌릴 수 있게 뺀 것을 적어 둔다.
export function cookDish(state, start, key, dishId, today, servings, { record = '' } = {}) {
  const dish = findDish(state, start, key, dishId);
  if (!dish) return { state, used: [], missing: [], unknown: [] };
  const slot = M.getSlot(M.getWeek(state, start), key);
  const n = servings || slotServings(state, slot);
  const { took, ...result } = deductIngredients(state, dishIngredients(state, dish, n), today, { boughtBy: record ? today : '' });
  let next = mapDish(result.state, start, key, dishId, ({ undone, ...d }) => ({ ...d, cookedAt: today, ...(record ? { record, took } : {}) }));
  next = keepCookedRecipe(next, dish.recipeId, today);
  if (dish.memoId) next = { ...next, memos: next.memos.map((m) => (m.id === dish.memoId ? { ...m, status: 'eaten' } : m)) };
  return { ...result, state: next };
}

// 완료를 푼다. 헬리오스 기록으로 표시한 것은 뺐던 재고도 되돌린다. undone 이 있으면 기록을 다시 읽어도 저절로 표시하지 않는다.
export function uncookDish(state, start, key, dishId) {
  const took = findDish(state, start, key, dishId)?.took || [];
  const next = mapDish(state, start, key, dishId, (d) => {
    const { cookedAt, prepped, frozen, record, took: _, ...rest } = d;
    return { ...rest, undone: true };
  });
  return took.length ? { ...next, ingredients: putBack(next.ingredients, took) } : next;
}

export function rateDish(state, start, key, dishId, rating) {
  return mapDish(state, start, key, dishId, (d) => ({ ...d, rating: d.rating === rating ? null : rating }));
}

export function toggleLock(state, start, key, dishId) {
  return mapDish(state, start, key, dishId, (d) => ({ ...d, locked: !d.locked }));
}

export function setSlotServings(state, start, key, servings) {
  const week = M.getWeek(state, start);
  const slot = M.getSlot(week, key);
  const n = Math.max(1, Math.round(Number(servings) || 1));
  return { ...state, weeks: { ...state.weeks, [start]: { ...week, slots: { ...week.slots, [key]: { ...slot, servings: n } } } } };
}

// 레시피를 저장하고 요리에 잇는다.
export function attachRecipe(state, start, key, dishId, recipe) {
  const id = recipe.id || M.uid('rcp');
  const saved = { ...recipe, id, createdAt: recipe.createdAt || new Date().toISOString() };
  const next = { ...state, recipes: { ...(state.recipes || {}), [id]: saved } };
  return { state: mapDish(next, start, key, dishId, (d) => ({ ...d, recipeId: id })), recipe: saved };
}

// 같은 이름 요리의 예전 레시피가 있으면 다시 쓴다(보관함에 있는 것 먼저).
export function findRecipeByName(state, name) {
  const all = Object.values(state.recipes || {}).filter((r) => normName(r.name) === normName(name));
  return all.find((r) => r.saved) || all[0] || null;
}

// ---------- 레시피 보관함 ----------

// 요리를 마치면 그 레시피를 보관함에 넣고 몇 번 만들었는지 센다.
export function keepCookedRecipe(state, recipeId, today) {
  const r = recipeId && state.recipes?.[recipeId];
  if (!r) return state;
  return { ...state, recipes: { ...state.recipes, [recipeId]: { ...r, saved: true, cookedCount: (r.cookedCount || 0) + 1, lastCookedAt: r.lastCookedAt > today ? r.lastCookedAt : today } } };
}

export function setRecipeSaved(state, recipeId, saved) {
  const r = state.recipes?.[recipeId];
  if (!r) return state;
  return { ...state, recipes: { ...state.recipes, [recipeId]: { ...r, saved: !!saved } } };
}

// 보관함 목록: 최근에 만든 것부터. query 가 있으면 이름·재료로 거른다.
export function savedRecipes(state, query = '') {
  const q = normName(query);
  return Object.values(state.recipes || {})
    .filter((r) => r.saved)
    .filter((r) => !q || normName(r.name).includes(q) || (r.ingredients || []).some((i) => normName(i.name).includes(q)))
    .sort((a, b) => String(b.lastCookedAt || b.createdAt || '').localeCompare(String(a.lastCookedAt || a.createdAt || '')) || (b.cookedCount || 0) - (a.cookedCount || 0));
}

// 보관함 레시피를 식단 칸에 넣는다.
export function addRecipeToSlot(state, start, key, recipeId) {
  const r = state.recipes?.[recipeId];
  if (!r) return state;
  let next = M.ensureWeek(state, start);
  const slot = M.getSlot(M.getWeek(next, start), key);
  next = M.setSlot(next, start, key, {
    ...slot,
    cook: true,
    dishes: [...slot.dishes, { id: M.uid('dish'), name: r.name, recipeId, ...(r.minutes ? { minutes: r.minutes } : {}), ...(r.nutrition?.kcal ? { kcal: r.nutrition.kcal } : {}) }],
  });
  return next;
}

// 재료가 집에 있는지 표시(레시피 화면)
export function markHave(state, ingredients, today) {
  return ingredients.map((ing) => {
    if (isStaple(ing.name, state.settings.staples)) return { ...ing, have: 'staple' };
    const h = haveFor(state, ing.name, ing.unit, today);
    if (!h.any) return { ...ing, have: 'no' };
    if (h.unknown || ing.qty == null) return { ...ing, have: 'yes', note: h.note };
    return { ...ing, have: h.base + 1e-9 >= toBase(ing.qty, ing.unit) ? 'yes' : 'some', note: h.note };
  });
}

// ---------- 평가·이력 ----------

export function ratingHistory(state) {
  const liked = new Set();
  const disliked = new Set();
  for (const week of Object.values(state.weeks)) {
    for (const slot of Object.values(week.slots || {})) {
      for (const d of slot.dishes || []) {
        if (d.rating === 'good') liked.add(d.name);
        if (d.rating === 'bad') disliked.add(d.name);
      }
    }
  }
  for (const n of disliked) liked.delete(n);
  return { liked: [...liked], disliked: [...disliked] };
}

export function recentDishes(state, start, weeksBack = 2) {
  const names = [];
  for (let i = 1; i <= weeksBack; i++) {
    const week = state.weeks[M.addDays(start, -7 * i)];
    if (!week) continue;
    for (const slot of Object.values(week.slots)) for (const d of slot.dishes || []) names.push(d.name);
  }
  return unique(names);
}

export function weekDishes(state, start) {
  const week = M.getWeek(state, start);
  const out = [];
  for (const d of M.DAYS) {
    for (const m of M.MEALS) {
      const key = M.slotKey(d.key, m.key);
      for (const dish of M.getSlot(week, key).dishes) out.push({ key, day: d, meal: m, dish });
    }
  }
  return out;
}

// 식단 계획 요일이거나 그 뒤(같은 주 안)면 다음 주를, 아니면 이번 주를 짠다.
export function checkupTarget(todayIso, checkupDay) {
  const idx = (k) => M.DAYS.findIndex((d) => d.key === k);
  const start = M.weekStart(todayIso);
  return idx(M.dayKeyOf(todayIso)) >= idx(checkupDay) ? M.addDays(start, 7) : start;
}

// 요리할 칸만 남기고 나머지는 끈다.
export function setCookSlots(state, start, keys) {
  const week = M.getWeek(state, start);
  const slots = { ...week.slots };
  for (const d of M.DAYS) {
    for (const m of M.MEALS) {
      const k = M.slotKey(d.key, m.key);
      const on = keys.includes(k);
      const { out, ...slot } = slots[k] || { cook: false, dishes: [] };
      if (on || slot.cook) slots[k] = { ...slot, cook: on }; // 요리하기로 고르면 외식 표시(out)는 지운다
    }
  }
  return { ...state, weeks: { ...state.weeks, [start]: { ...week, slots } } };
}

export function cookKeys(state, start) {
  return Object.entries(M.getWeek(state, start).slots).filter(([, s]) => s.cook).map(([k]) => k);
}

// 사용자가 직접 적은 요리(AI 가 넣은 것도, 남은 음식도 아님)
export function isUserDish(d) {
  return Boolean(d && !d.ai && !d.leftover);
}

// AI 가 칸을 새로 채울 때 남기는 요리: 고정한 것, 이미 만든 것, (keepMine 이면) 사용자가 미리 적어 둔 것
export function keptDish(d, keepMine = true) {
  return Boolean(d && (d.locked || d.cookedAt || (keepMine && isUserDish(d))));
}

// 미리 적어 둔(아직 안 만든) 사용자 요리. keys 를 주면 그 칸만
export function userPlanned(state, start, keys = null) {
  return weekDishes(state, start)
    .filter((x) => (!keys || keys.includes(x.key)) && isUserDish(x.dish) && !x.dish.cookedAt);
}

// 날짜·끼니를 정해 메뉴를 미리 적어 둔다(그 주가 아니어도 됨). 같은 이름이 이미 있으면 다시 넣지 않는다.
export function planAhead(state, dateIso, mealKey, names) {
  const start = M.weekStart(dateIso);
  const key = M.slotKey(M.dayKeyOf(dateIso), mealKey);
  let next = M.ensureWeek(state, start);
  const slot = M.getSlot(M.getWeek(next, start), key);
  const add = [];
  for (const raw of names) {
    const name = String(raw || '').trim();
    if (!name || slot.dishes.some((d) => normName(d.name) === normName(name)) || add.some((d) => normName(d.name) === normName(name))) continue;
    add.push({ id: M.uid('dish'), name });
  }
  next = M.setSlot(next, start, key, { ...slot, cook: true, dishes: [...slot.dishes, ...add] });
  return { state: next, start, key, added: add.length };
}

// 오늘 주 다음부터 미리 적어 둔 메뉴가 있는 주: [{ start, dishes: [{key, dish}] }]
export function plannedAhead(state, todayIso) {
  const now = M.weekStart(todayIso);
  return Object.keys(state.weeks || {})
    .filter((w) => w > now)
    .sort()
    .map((w) => ({ start: w, dishes: userPlanned(state, w) }))
    .filter((x) => x.dishes.length);
}

// AI 초안을 고른 칸에만 넣는다. 남기는 요리(keptDish)는 그대로 두되, AI 가 같은 이름으로
// 돌려준 재료·역할·시간·열량을 비어 있는 곳에 채운다(미리 적어 둔 메뉴를 구체화). 나머지는 바꾼다.
// keepMine=false 면(한 칸 다른 메뉴 받기) 고정·만든 요리만 남긴다.
export function applyDraft(state, start, draft, keys, { keepMine = true } = {}) {
  let next = state;
  const usedMemos = new Set();
  for (const key of keys) {
    const found = draft.slots.find((s) => s.slot === key);
    if (!found) continue;
    const week = M.getWeek(next, start);
    const slot = M.getSlot(week, key);
    const servings = slotServings(next, slot);
    const kept = slot.dishes.filter((d) => keptDish(d, keepMine)).map((d) => {
      const same = found.dishes.find((x) => normName(x.name) === normName(d.name));
      if (!same || d.leftover) return d;
      // 기본 재료표로 어림해 둔 재료는 AI 가 짠 재료로 바꾼다
      const guessed = d.filled === 'table' && !d.cookedAt && same.ingredients?.length;
      const { filled, ...rest } = d;
      return {
        ...(guessed ? rest : d),
        ...(!d.role && same.role ? { role: same.role } : {}),
        ...(!d.minutes && same.minutes ? { minutes: same.minutes } : {}),
        ...(guessed ? { ingredients: same.ingredients, servings } : {}),
        ...(!d.ingredients?.length && same.ingredients?.length ? { ingredients: same.ingredients, servings: d.servings || servings } : {}),
        ...(!d.kcal && same.kcal ? { kcal: same.kcal } : {}),
      };
    });
    const fresh = found.dishes
      .filter((d) => !kept.some((l) => normName(l.name) === normName(d.name)))
      .map((d) => {
        const memo = d.memoId ? next.memos.find((m) => m.id === d.memoId) : null;
        if (memo) usedMemos.add(memo.id);
        return {
          id: M.uid('dish'),
          name: d.name,
          role: d.role,
          minutes: d.minutes,
          ingredients: d.ingredients,
          ...(d.kcal ? { kcal: d.kcal } : {}),
          servings,
          ai: true,
          ...(memo ? { memoId: memo.id } : {}),
        };
      });
    next = {
      ...next,
      weeks: { ...next.weeks, [start]: { ...week, slots: { ...week.slots, [key]: { ...slot, cook: true, dishes: [...kept, ...fresh] } } } },
    };
  }
  return {
    ...next,
    memos: next.memos.map((m) => (usedMemos.has(m.id) && m.status === 'waiting' ? { ...m, status: 'planned' } : m)),
  };
}

// 식단 계획에서 미리 찾은 레시피(이름별)를 넣은 요리에 잇는다. 같은 이름은 레시피 하나를 같이 쓴다.
export function attachPlannedRecipes(state, start, keys, recipes = {}, now = new Date()) {
  let next = state;
  const ids = {};
  for (const key of keys) {
    for (const d of M.getSlot(M.getWeek(next, start), key).dishes) {
      if (d.recipeId || d.leftover) continue;
      const n = normName(d.name);
      const r = recipes[n];
      if (!r) continue;
      if (!ids[n]) {
        const made = attachRecipe(next, start, key, d.id, { ...r, createdAt: r.createdAt || now.toISOString() });
        next = made.state;
        ids[n] = made.recipe.id;
      } else {
        next = mapDish(next, start, key, d.id, (x) => ({ ...x, recipeId: ids[n] }));
      }
    }
  }
  return next;
}

// 지난주에 안 만든 요리를 메모함으로 돌려 다음 주에 다시 고를 수 있게 한다.
export function carryOver(state, names, now = new Date()) {
  const memos = names.map((name) => ({ ...M.makeMemo(name, now), carried: true }));
  return { ...state, memos: [...memos, ...state.memos] };
}
