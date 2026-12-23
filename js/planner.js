// 식단 계획의 AI 일(식단 초안 → 메뉴마다 레시피·사진·영상 찾기)을 화면과 따로 돌린다.
// 사용자는 다른 화면이나 다른 앱을 써도 되고, 다 짜지면 알림으로 알려 준다.
// 진행 상태(job)는 기기에 따로 저장해서, 앱이 닫혔다 다시 열리면 멈춘 곳부터 이어서 한다.
// 화면·AI·알림은 밖에서 넣어 준다(시험에서 가짜로 바꿀 수 있게).
import * as M from './model.js';
import * as K from './kitchen.js';

// 다시 해도 같은 결과일 문제(키·한도·인터넷·거절)는 레시피 찾기를 거기서 멈춘다.
const STOP_KINDS = ['auth', 'quota', 'nokey', 'network', 'refused'];
const STALE_MS = 24 * 60 * 60 * 1000;

export function sameKeys(a = [], b = []) {
  return a.length === b.length && [...a].sort().join(',') === [...b].sort().join(',');
}

// 초안에 나온 요리(이름이 같으면 하나)와 그 요리를 처음 넣은 칸의 인분.
// keys 를 주면 그 칸에 미리 적어 둔 요리 중 AI 가 초안에 빠뜨린 것도 레시피를 찾는다.
export function draftDishes(state, start, draft, keys = []) {
  const out = [];
  const seen = new Set();
  for (const s of draft?.slots || []) {
    const slot = M.getSlot(M.getWeek(state, start), s.slot);
    for (const d of s.dishes || []) {
      const n = K.normName(d.name);
      if (!n || seen.has(n)) continue;
      seen.add(n);
      out.push({ key: n, dish: { ...d, id: `plan-${out.length}` }, servings: K.slotServings(state, slot) });
    }
  }
  for (const key of keys) {
    const slot = M.getSlot(M.getWeek(state, start), key);
    for (const d of slot.dishes) {
      const n = K.normName(d.name);
      if (!n || seen.has(n) || d.recipeId || d.cookedAt || !K.isUserDish(d)) continue;
      seen.add(n);
      out.push({ key: n, dish: { name: d.name, ...(d.role ? { role: d.role } : {}), ...(d.minutes ? { minutes: d.minutes } : {}), ...(d.ingredients && d.filled !== 'table' ? { ingredients: d.ingredients } : {}), ...(d.memoId ? { memoId: d.memoId } : {}), id: `plan-${out.length}` }, servings: K.slotServings(state, slot) });
    }
  }
  return out;
}

export function progressText(job) {
  if (!job) return '';
  if (job.status === 'running') {
    if (job.phase === 'draft' || !job.draft) return 'AI가 식단을 짜는 중이에요';
    const total = job.recipeTotal || 0;
    const done = Object.keys(job.recipes || {}).length + (job.failed || []).length;
    return `레시피 찾는 중 ${Math.min(done + 1, total)}/${total}${job.current ? ` · ${job.current}` : ''}`;
  }
  if (job.status === 'done') {
    const n = Object.keys(job.recipes || {}).length;
    return `식단이 다 짜였어요${n ? ` · 레시피 ${n}개` : ''}`;
  }
  if (job.status === 'error') return job.error || '식단을 짜지 못했어요';
  return '';
}

function localBackend() {
  const key = 'sikdan:planjob';
  let mem = null;
  const ls = () => (typeof localStorage !== 'undefined' ? localStorage : null);
  return {
    load() {
      try {
        const raw = ls()?.getItem(key);
        return raw ? JSON.parse(raw) : mem;
      } catch {
        return mem;
      }
    },
    save(job) {
      mem = job;
      try {
        if (job) ls()?.setItem(key, JSON.stringify(job));
        else ls()?.removeItem(key);
      } catch {
        // 저장 못 해도 이번 실행 동안은 메모리에 있다
      }
    },
  };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * deps:
 * - getState(): 지금 앱 기록
 * - ai.draft(state, target, keys, memoIds) → 초안, ai.recipe(state, dish, servings) → 레시피, ai.stepTimes(state, recipe) → [초] (없어도 됨)
 * - media(recipe, { stepTimes }) → 사진·영상을 확인한 레시피 (없으면 그대로)
 * - notify(job): 다 짰을 때 / 못 짰을 때
 * - keepAlive(on, text): 안드로이드 앱에서 앱을 벗어나도 멈추지 않게(진행 알림)
 * - gap: 레시피 요청 사이 쉬는 시간(ms). 무료 AI 의 분당 한도를 넘지 않게.
 */
export function createPlanner({
  getState,
  ai,
  media = async (r) => r,
  notify = () => {},
  keepAlive = () => {},
  backend = localBackend(),
  gap = 4000,
  pause = wait,
  now = () => new Date(),
  isAIError = (e) => Boolean(e && e.kind),
} = {}) {
  let job = null;
  let token = null;
  const listeners = new Set();

  function emit() {
    listeners.forEach((fn) => {
      try {
        fn(job);
      } catch {
        // 화면 쪽 오류가 일을 멈추지 않게
      }
    });
  }

  function set(patch) {
    job = job ? { ...job, ...patch, updatedAt: now().toISOString() } : null;
    backend.save(job);
    emit();
  }

  async function run(tk) {
    const alive = () => token === tk && !tk.cancelled;
    keepAlive(true, progressText(job));
    try {
      if (!job.draft) {
        set({ status: 'running', phase: 'draft' });
        const st = M.ensureWeek(getState(), job.target);
        const draft = await ai.draft(st, job.target, job.keys, job.memoIds);
        if (!alive()) return;
        set({ draft });
      }
      const list = draftDishes(getState(), job.target, job.draft, job.keys);
      set({ status: 'running', phase: 'recipes', recipeTotal: list.length });
      let stopped = false;
      for (let i = 0; i < list.length; i++) {
        const { key, dish, servings } = list[i];
        if ((job.recipes || {})[key] || (job.failed || []).includes(dish.name)) continue;
        if (!alive()) return;
        // 보관함이나 전에 찾은 같은 요리 레시피는 다시 쓴다(AI 를 부르지 않음)
        const old = K.findRecipeByName(getState(), dish.name);
        if (old) {
          set({ recipes: { ...job.recipes, [key]: old }, current: '' });
          continue;
        }
        // 한도·키 문제로 멈춘 뒤에는 AI 를 더 부르지 않는다
        if (stopped) {
          set({ failed: [...(job.failed || []), dish.name] });
          continue;
        }
        set({ current: dish.name });
        keepAlive(true, progressText(job));
        try {
          const st = getState();
          let recipe = await ai.recipe(st, dish, servings);
          if (!alive()) return;
          recipe = await media(recipe, { stepTimes: ai.stepTimes ? (r) => ai.stepTimes(st, r) : null });
          if (!alive()) return;
          set({ recipes: { ...job.recipes, [key]: recipe } });
        } catch (e) {
          if (!alive()) return;
          if (isAIError(e) && STOP_KINDS.includes(e.kind)) {
            stopped = true;
            set({ failed: [...(job.failed || []), dish.name], warning: e.message || '' });
            continue;
          }
          set({ failed: [...(job.failed || []), dish.name] });
        }
        if (i < list.length - 1) await pause(gap);
      }
      if (!alive()) return;
      set({ status: 'done', phase: 'done', current: '', finishedAt: now().toISOString(), seen: false });
      notify(job);
    } catch (e) {
      if (!alive()) return;
      set({ status: 'error', current: '', error: (isAIError(e) && e.message) || 'AI 요청 중에 문제가 생겼어요. 다시 해 보세요.', seen: false });
      notify(job);
    } finally {
      if (token === tk) keepAlive(false);
    }
  }

  const api = {
    get: () => job,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    // 새로 짜기. 하던 일이 있으면 멈추고 새로 한다.
    start({ target, keys, memoIds = [] }) {
      if (token) token.cancelled = true;
      const t = now().toISOString();
      job = { id: M.uid('plan'), target, keys: [...keys], memoIds: [...memoIds], status: 'running', phase: 'draft', draft: null, recipes: {}, failed: [], recipeTotal: 0, current: '', startedAt: t, updatedAt: t, seen: false };
      backend.save(job);
      emit();
      token = { cancelled: false };
      return run(token);
    },
    // 앱을 다시 열었을 때: 하던 일이 있으면 멈춘 곳부터 이어서 한다. 하루 넘게 지난 것은 버린다.
    resume() {
      job = backend.load() || null;
      if (!job) return null;
      if (job.status !== 'running') {
        emit();
        return null;
      }
      if (now() - new Date(job.updatedAt || job.startedAt) > STALE_MS) {
        set({ status: 'error', error: '앱이 닫혀서 식단 짜기가 멈췄어요. 다시 해 주세요.', current: '' });
        return null;
      }
      token = { cancelled: false };
      return run(token);
    },
    cancel() {
      if (token) token.cancelled = true;
      token = null;
      job = null;
      backend.save(null);
      keepAlive(false);
      emit();
    },
    clear() {
      api.cancel();
    },
    markSeen() {
      if (job && !job.seen && job.status !== 'running') set({ seen: true });
    },
    running: () => job?.status === 'running',
  };
  return api;
}
