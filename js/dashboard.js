// 홈 대시보드에 보여 줄 값을 계산한다(순수 함수). 화면은 app.js 가 그린다.
import * as M from './model.js';
import * as K from './kitchen.js';

// 한 주의 요리 칸을 날짜 순서로 풀어 놓는다.
function weekEntries(state, start) {
  const week = M.getWeek(state, start);
  const out = [];
  M.weekDates(start).forEach((d) => {
    for (const m of M.MEALS) {
      const key = M.slotKey(d.key, m.key);
      const slot = M.getSlot(week, key);
      if (!slot.cook) continue;
      out.push({ start, date: d.date, day: d, meal: m, key, slot });
    }
  });
  return out;
}

// 이번 주 진행: 요리 칸, 채운 칸, 요리 수, 만든 요리 수
export function weekProgress(state, start) {
  const entries = weekEntries(state, start);
  // 남겨 둔 음식은 새로 만드는 요리가 아니라서 세지 않는다.
  const dishes = entries.flatMap((e) => e.slot.dishes).filter((d) => !d.leftover);
  return {
    cookSlots: entries.length,
    filled: entries.filter((e) => e.slot.dishes.length).length,
    dishes: dishes.length,
    cooked: dishes.filter((d) => d.cookedAt).length,
  };
}

const MEAL_ORDER = { breakfast: 0, lunch: 1, dinner: 2 };

// 오늘부터 앞으로 만들 요리(이번 주와 다음 주). 아직 안 만든 것만, 날짜·끼니 순.
export function upcomingDishes(state, today, limit = 20) {
  const start = M.weekStart(today);
  const out = [];
  for (const s of [start, M.addDays(start, 7)]) {
    for (const e of weekEntries(state, s)) {
      if (e.date < today) continue;
      for (const dish of e.slot.dishes) {
        if (!dish.cookedAt && !dish.leftover) out.push({ ...e, dish });
      }
    }
  }
  out.sort((a, b) => (a.date === b.date ? MEAL_ORDER[a.meal.key] - MEAL_ORDER[b.meal.key] : a.date < b.date ? -1 : 1));
  return out.slice(0, limit);
}

// 다음에 만들 끼니 하나와, 그 끼니에 사야 할 재료
export function nextMeal(state, today) {
  const list = upcomingDishes(state, today);
  if (!list.length) return null;
  const first = list[0];
  const same = list.filter((x) => x.date === first.date && x.key === first.key);
  const servings = K.slotServings(state, first.slot);
  const missing = [];
  let known = false;
  for (const x of same) {
    const ings = K.dishIngredients(state, x.dish, servings);
    if (ings.length) known = true;
    for (const i of K.markHave(state, ings, today)) {
      if ((i.have === 'no' || i.have === 'some') && !missing.includes(i.name)) missing.push(i.name);
    }
  }
  return {
    date: first.date,
    start: first.start,
    key: first.key,
    day: first.day,
    meal: first.meal,
    daysAway: M.daysBetween(today, first.date),
    dishes: same.map((x) => x.dish),
    missing,
    known,
  };
}

// 기한이 가까운 재료가 앞으로의 식단에 들어가는지 알려 준다.
// 반환: [{ ing, status, uses: [{date, day, meal, dish}] }] — uses 가 비면 식단에 없는 재료.
export function useSoonPlan(state, today, withinDays = 3) {
  const soon = M.useSoon(state.ingredients, today, withinDays);
  const upcoming = upcomingDishes(state, today, 50);
  return soon.map((ing) => {
    const uses = [];
    for (const x of upcoming) {
      const servings = K.slotServings(state, x.slot);
      const hit = K.dishIngredients(state, x.dish, servings).some((i) => K.sameIngredient(i.name, ing.name))
        || K.dishUses(x.dish.name, ing.name);
      if (hit && M.expiryStatus(ing, x.date).level !== 'expired') {
        uses.push({ date: x.date, day: x.day, meal: x.meal, dish: x.dish.name });
      }
    }
    return { ing, status: M.expiryStatus(ing, today), uses };
  });
}

// 홈 맨 위 한 줄 안내. 기한 지난 것 → 식단에 없는 임박 재료 → 식단에 들어간 임박 재료 순.
export function todayTip(state, today) {
  const plan = useSoonPlan(state, today);
  const expired = plan.filter((p) => p.status.level === 'expired');
  const unused = plan.filter((p) => p.status.level !== 'expired' && !p.uses.length);
  const used = plan.filter((p) => p.status.level !== 'expired' && p.uses.length);
  const names = (list) => list.slice(0, 3).map((p) => p.ing.name).join(', ') + (list.length > 3 ? ` 외 ${list.length - 3}개` : '');
  if (unused.length) {
    return {
      level: 'warn',
      text: `${M.withTopic(unused.length === 1 ? `${unused[0].ing.name}(${unused[0].status.label})` : names(unused))} 아직 식단에 없어요. 칸 하나를 이 재료로 바꿔 보세요.`,
      action: 'plan',
    };
  }
  if (used.length) {
    const p = used[0];
    const u = p.uses[0];
    const when = u.date === today ? `오늘 ${u.meal.label}` : `${u.day.label} ${u.meal.label}`;
    return {
      level: 'ok',
      text: `${M.withTopic(`${p.ing.name}(${p.status.label})`)} ${when} ${u.dish}에 써요.${used.length > 1 ? ` 기한이 가까운 다른 ${used.length - 1}개도 식단에 들어가 있어요.` : ''}`,
      action: null,
    };
  }
  if (expired.length) {
    return { level: 'bad', text: `${M.withTopic(names(expired))} 기한이 지났어요. 상태를 보고 냉장고에서 정리해 주세요.`, action: 'fridge' };
  }
  return null;
}

// 만들었는데 아직 평가 안 한 요리(이번 주와 지난주)
export function unratedDishes(state, today) {
  const start = M.weekStart(today);
  const out = [];
  for (const s of [M.addDays(start, -7), start]) {
    for (const e of weekEntries(state, s)) {
      for (const dish of e.slot.dishes) {
        if (dish.cookedAt && !dish.rating && !dish.leftover) out.push({ ...e, dish });
      }
    }
  }
  return out;
}

// 새로 들어온 메모(대기 중, 최근 것부터)
export function newMemos(state, limit = 3) {
  return state.memos
    .filter((m) => m.status === 'waiting')
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(0, limit);
}

// 장보기 요약: 아직 지나지 않은 목록이 있을 때만
export function shoppingSummary(state, today) {
  const sh = state.shopping;
  if (!sh || !sh.items.length) return null;
  const scope = K.shoppingScope(sh);
  if (!scope || scope.to < today) return null; // 지난 목록은 보여 주지 않는다
  const left = sh.items.filter((i) => !i.checked);
  return { week: sh.week, total: sh.items.length, left: left.length, names: left.slice(0, 5).map((i) => i.name) };
}

// 메모를 식단에 넣을 때 미리 골라 둘 칸: 오늘부터 비어 있는 요리 칸 중 가장 가까운 것.
// 없으면 오늘 저녁(저녁이 안 보이면 보이는 첫 끼니).
export function suggestSlot(state, today) {
  const visible = M.MEALS.filter((m) => state.settings.visibleMeals.includes(m.key));
  const meals = visible.length ? visible : M.MEALS;
  const start = M.weekStart(today);
  for (const s of [start, M.addDays(start, 7)]) {
    const week = M.getWeek(state, s);
    for (const d of M.weekDates(s)) {
      if (d.date < today) continue;
      for (const m of meals) {
        const slot = M.getSlot(week, M.slotKey(d.key, m.key));
        if (slot.cook && !slot.dishes.length) return { week: s, day: d.key, meal: m.key };
      }
    }
  }
  const fallback = meals.find((m) => m.key === 'dinner') || meals[0];
  return { week: start, day: M.dayKeyOf(today), meal: fallback.key };
}
