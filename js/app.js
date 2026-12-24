import * as M from './model.js';
import * as K from './kitchen.js';
import { basicIngredients } from './basics.js'; // 흔한 메뉴의 기본 재료(AI 키가 없을 때)
import * as AI from './ai.js';
import * as D from './dashboard.js';
import * as S from './sync.js';
import * as E from './extras.js';
import * as N from './nutrition.js';
import './alerts.js'; // globalThis.sikdanAlerts (서비스 워커와 같이 씀)
import * as NATIVE from './native.js'; // 안드로이드 앱에서만 일한다
import * as MEDIA from './media.js';
import * as H from './helios.js'; // 헬리오스에 적어 둔 식단 계획 가져오기
import * as PLAYER from './player.js'; // 레시피 영상을 앱 안에서 이어 보기
import { createPlanner, progressText, sameKeys } from './planner.js';
import { createStore, exportBackup, importBackup } from './store.js';

const store = createStore();
const $ = (sel, root = document) => root.querySelector(sel);
const app = $('#app');

const ui = {
  fridgeFilter: 'all',
  fridgeQuery: '',
  memoFilter: 'waiting',
  weekOffset: 0,
  checkup: null, // 식단 계획 진행 상태
  shopScope: null, // 장보기에서 보는 기간 { from, to }. 비면 저장된 목록의 기간
  shopPeriod: false, // '기간 정하기'를 펼쳤는지
  filling: false, // 장보기에서 AI 로 재료를 채우는 중
};

const today = () => M.toISODate(new Date());

// 레시피 사진·영상을 확인한다(열리는 것만 남김). 영상 단계 구간은 Gemini 만.
function checkRecipeMedia(recipe, st = store.get(), extra = {}) {
  return MEDIA.checkMedia(recipe, {
    checkImage: MEDIA.browserImageCheck,
    videoTitle: AI.youtubeTitle,
    stepTimes: st.settings.videoSteps === false ? null : (r) => AI.videoStepTimesAI(st.settings, r),
    ...extra,
  });
}

// 식단 계획의 AI 일(초안 → 레시피)은 화면과 따로 돈다. 다른 화면·다른 앱을 써도 되고, 끝나면 알린다.
const planner = createPlanner({
  getState: () => store.get(),
  ai: {
    draft: (st, target, keys, memoIds) => AI.draftWeekAI(st, target, keys, memoIds, today()),
    recipe: (st, dish, servings) => AI.dishRecipeAI(st, dish, servings, today()),
    stepTimes: (st, r) => (st.settings.videoSteps === false ? null : AI.videoStepTimesAI(st.settings, r)),
  },
  media: (r, opts) => checkRecipeMedia(r, store.get(), opts.stepTimes === null ? { stepTimes: null } : {}),
  notify: planDone,
  keepAlive: (on, text) => NATIVE.keepAlive(on, text),
  isAIError: (e) => e instanceof AI.AIError,
});

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// 파일로 저장: 안드로이드 앱은 휴대폰 '파일' 화면에서 둘 곳을 고르고, 웹은 내려받기
async function saveText(name, text, mime = 'application/json') {
  if (NATIVE.has('save')) {
    try {
      if (await NATIVE.saveFile(name, text, mime)) toast('파일로 저장했어요.');
    } catch (e) {
      toast(e.message || '파일을 저장하지 못했어요.');
    }
    return;
  }
  const blob = new Blob([text], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// 복사: 안드로이드 앱은 휴대폰 클립보드에 바로 넣는다(앱 화면에서는 웹 복사가 막힐 때가 있다)
async function copyText(text) {
  if (NATIVE.has('copy')) return NATIVE.copyText(text);
  return navigator.clipboard.writeText(text);
}


const ICONS = {
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  fridge: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M5 10h14M9 5v2M9 13v3"/>',
  plan: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4M8 13h3M8 17h6"/>',
  memo: '<path d="M5 3h10l4 4v14H5z"/><path d="M15 3v4h4M8 12h8M8 16h5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  left: '<path d="M15 18l-6-6 6-6"/>',
  right: '<path d="M9 18l6-6-6-6"/>',
  play: '<path d="M8 5v14l11-7z"/>',
  shop: '<path d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h9.2a1 1 0 0 0 1-.8L21 8H6"/><circle cx="9" cy="20" r="1.3"/><circle cx="18" cy="20" r="1.3"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6"/>',
  camera: '<path d="M4 7h3l2-3h6l2 3h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="4"/>',
  bell: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 8 2.5 8h-17S6 15 6 9z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  inbox: '<path d="M12 3v10M8 9.5l4 4 4-4"/><path d="M4 14v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5"/>',
  cloud: '<path d="M7 18a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 17.8 8.6 4.5 4.5 0 0 1 17.5 18z"/><path d="M9.5 13.5l2.5-2.5 2.5 2.5M12 11v5"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/>',
};

const icon = (name, cls = '') =>
  `<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

const VIEWS = [
  { key: 'home', label: '홈', render: renderHome, tab: true },
  { key: 'fridge', label: '냉장고', render: renderFridge, tab: true },
  { key: 'plan', label: '식단표', render: renderPlan, tab: true },
  { key: 'shop', label: '장보기', render: renderShop, tab: true },
  { key: 'memo', label: '메모', render: renderMemo, tab: true },
  { key: 'checkup', label: '식단 계획', render: renderCheckup },
  { key: 'recipes', label: '레시피 보관함', render: renderRecipes },
  { key: 'settings', label: '설정', render: renderSettings },
];

function currentView() {
  const key = location.hash.replace(/^#\/?/, '').split('?')[0] || 'home';
  return VIEWS.find((v) => v.key === key) || VIEWS[0];
}

// ---------- 공통 ----------

function toast(msg, ms = 2200) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('show'), ms);
}

// 같은 창을 다시 그려도 되게(인분 바꾸기 등) 이미 열려 있으면 내용만 바꾼다.
function openDialog(html, onMount, { cls = '', onClose = null } = {}) {
  const dlg = $('#dialog');
  dlg.innerHTML = `<form method="dialog" class="sheet">${html}</form>`;
  dlg.className = cls;
  // 창을 닫으면 틀어 둔 영상도 멈춘다(닫힌 창 안에서 소리가 계속 나지 않게)
  dlg.onclose = () => {
    onClose?.();
    dlg.querySelectorAll('.vid-box').forEach((b) => { b.innerHTML = ''; });
  };
  if (!dlg.open) dlg.showModal();
  dlg.onclick = (e) => { if (e.target === dlg) dlg.close(); };
  onMount?.(dlg.querySelector('form'), () => dlg.close());
}

// ---------- AI 공통 ----------

function aiReady() {
  return AI.hasKey(store.get().settings);
}

function needKey() {
  openDialog(`
    <h2>AI 키가 필요해요</h2>
    <p>설정에서 Gemini(무료)나 Claude API 키를 넣으면 이 기능을 쓸 수 있어요. 키를 만드는 방법은 설정 화면에 적어 두었어요.</p>
    <div class="row end"><button value="cancel" class="btn ghost">닫기</button><a class="btn" href="#/settings" data-act="go">설정으로</a></div>`,
  (form, close) => { form.querySelector('[data-act="go"]').onclick = () => close(); });
}

// AI 를 부르는 동안 버튼을 잠그고, 실패하면 이유를 알려 준다.
async function runAI(btn, fn) {
  if (!aiReady()) {
    needKey();
    return undefined;
  }
  const label = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled = true;
    btn.classList.add('busy');
    btn.textContent = 'AI가 생각하는 중…';
  }
  try {
    return await fn();
  } catch (e) {
    toast(e instanceof AI.AIError ? e.message : 'AI 요청 중에 문제가 생겼어요. 다시 해 보세요.', 4500);
    console.warn(e);
    return undefined;
  } finally {
    if (btn && btn.isConnected !== false) {
      btn.disabled = false;
      btn.classList.remove('busy');
      btn.innerHTML = label;
    }
  }
}

function applyTheme(theme) {
  if (theme === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.dataset.theme = theme;
}

function render() {
  const view = currentView();
  const s = store.get();
  // 끝낸 식단 계획에 다시 들어오면 처음부터
  if (view.key === 'checkup' && ui.lastView !== 'checkup' && ui.checkup?.step === 5) ui.checkup = null;
  ui.lastView = view.key;
  applyTheme(s.settings.theme);
  document.title = view.key === 'home' ? '식단' : `${view.label} · 식단`;
  app.innerHTML = `
    <header class="topbar"><h1>${view.key === 'home' ? '이번 주 식단' : esc(view.label)}</h1>
      <span class="today">${M.formatMonthDay(today())} (${M.DAYS.find((d) => d.key === M.dayKeyOf(today())).label})</span>
      ${S.looksLikeClientId(s.settings.googleClientId) ? `<button type="button" class="icon-btn gear sync ${syncClass()}" id="sync-btn" aria-label="드라이브 동기화" title="${esc(syncTitle())}">${icon('cloud')}</button>` : ''}
      <a href="#/settings" class="icon-btn gear ${view.key === 'settings' ? 'on' : ''}" aria-label="설정">${icon('settings')}</a></header>
    <main class="view view-${view.key}">${view.render(s)}</main>
    <nav class="tabbar">${VIEWS.filter((v) => v.tab).map((v) => `
      <a href="#/${v.key}" class="${v.key === view.key ? 'on' : ''}" aria-label="${v.label}">${icon(v.key)}<span>${v.label}</span></a>`).join('')}
    </nav>`;
  bind[view.key]?.(s);
  paintBanner();
  const job = planner.get();
  if (view.key === 'checkup' && job && job.status !== 'running' && !job.seen && ui.checkup?.step === 4) setTimeout(() => planner.markSeen(), 0);
  const sb = $('#sync-btn');
  if (sb) sb.onclick = () => syncNow({ interactive: true });
}

const bind = {};

// ---------- 홈 ----------

function whenLabel(date, t) {
  const n = M.daysBetween(t, date);
  const day = M.DAYS.find((d) => d.key === M.dayKeyOf(date)).label;
  if (n === 0) return '오늘';
  if (n === 1) return '내일';
  return `${day}요일`;
}

function dishButton(start, key, d) {
  return `<button type="button" class="dish ${d.cookedAt ? 'done' : ''}" data-recipe="${start}|${key}|${d.id}">${d.cookedAt ? icon('check') : ''}${esc(d.name)}</button>`;
}

// 요리 하나의 1인분 영양 대략치
function dishNutri(s, dish, servings) {
  if (dish.leftover) return null;
  return N.dishNutrition(s, dish, K.dishIngredients(s, dish, servings), servings);
}

// 요리하지 않는 끼니(헬리오스에 외식·사 온 음식 등으로 적은 칸)
const scopeLabel = (x) => `${M.formatMonthDay(x.from)} ~ ${M.formatMonthDay(x.to)}`;
const isOut = (slot) => Boolean(slot.out && !slot.cook && !slot.dishes.length);

function mealName(key) {
  return M.MEALS.find((m) => m.key === key.split('-')[1])?.label || '';
}

function renderLeftovers(s, t) {
  const list = E.leftoverList(s, t);
  if (!list.length) return '';
  return `<section class="card">
    <div class="card-head"><h2>남은 음식</h2><small class="muted">먼저 먹어요</small></div>
    <ul class="rate-list">${list.map((l) => `<li><span><b>${esc(l.name)}</b> <small>${l.servings}인분</small>
      <small class="exp ${l.status.level}">${l.status.label}</small>
      ${l.placed ? `<small class="muted">${whenLabel(l.placed.date, t)} ${mealName(l.placed.key)}에 넣음</small>` : ''}</span>
      <span class="row">${l.placed ? '' : `<button type="button" class="chip" data-left-place="${l.id}">다음 끼니에 넣기</button>`}<button type="button" class="chip" data-left-done="${l.id}">다 먹음</button></span></li>`).join('')}</ul>
  </section>`;
}

function renderHome(s) {
  const t = today();
  const start = M.weekStart(t);
  const week = M.getWeek(s, start);
  const meals = M.todaysMeals(s, t);
  const waiting = s.memos.filter((m) => m.status === 'waiting');
  const checkup = M.nextCheckup(t, s.settings.checkupDay);
  const checkupDays = M.daysBetween(t, checkup);
  const progress = D.weekProgress(s, start);
  const next = D.nextMeal(s, t);
  const tip = D.todayTip(s, t);
  const soonPlan = D.useSoonPlan(s, t);
  const unrated = D.unratedDishes(s, t);
  const shop = D.shoppingSummary(s, t);
  const savedCount = K.savedRecipes(s).length;
  const memos = D.newMemos(s);

  const dayKey = M.dayKeyOf(t);
  const todayDishes = meals.length
    ? meals.map((m) => `<div class="meal"><b>${m.label}</b>${m.slot.dishes.length
        ? m.slot.dishes.map((d) => dishButton(start, M.slotKey(dayKey, m.key), d)).join('')
        : '<a class="muted small" href="#/plan">메뉴 정하기</a>'}</div>`).join('')
    : '<p class="muted">오늘은 요리할 끼니가 없어요.</p>';
  const todayOut = M.MEALS.map((m) => ({ m, slot: M.getSlot(week, M.slotKey(dayKey, m.key)) })).filter((x) => isOut(x.slot))
    .map((x) => `<p class="muted small">${x.m.label}은 ${esc(x.slot.out)}</p>`).join('');
  let nextLine = '';
  if (next && next.date === t) {
    nextLine = next.missing.length
      ? `<p class="need">${icon('shop')}<span>${next.meal.label}에 사야 할 것: <b>${esc(next.missing.join(', '))}</b></span></p>`
      : next.known ? `<p class="need ok">${icon('check')}<span>${next.meal.label} 재료는 집에 다 있어요.</span></p>` : '';
  } else if (next) {
    nextLine = `<p class="next">다음 요리는 <b>${whenLabel(next.date, t)} ${next.meal.label}</b> ${next.dishes.map((d) => dishButton(next.start, next.key, d)).join('')}
      ${next.missing.length ? `<small class="muted">사야 할 것: ${esc(next.missing.join(', '))}</small>` : ''}</p>`;
  }
  const frozen = meals.flatMap((m) => m.slot.dishes.filter((d) => d.cookedAt && d.frozen).map((d) => d.name));
  if (frozen.length) nextLine += `<p class="need ok">${icon('timer')}<span>미리 만들어 얼려 둔 <b>${esc(frozen.join(', '))}</b>은(는) 꺼내서 속까지 뜨겁게 데워요.</span></p>`;
  if (meals.some((m) => m.slot.dishes.some((d) => !d.cookedAt))) nextLine += '<p class="muted small">메뉴를 누르면 레시피를 보고, 다 만들면 재고에서 빼요.</p>';
  const todayN = N.sumNutrition(meals.flatMap((m) => m.slot.dishes.filter((d) => !d.leftover).map((d) => dishNutri(s, d, K.slotServings(s, m.slot)))));
  if (todayN.count && todayN.kcal) {
    nextLine += `<p class="muted small">오늘 요리 1인분 ${N.formatNutrition(todayN, { macros: false })}${todayN.missing ? `(열량을 모르는 요리 ${todayN.missing}개 빼고)` : ''}. 대략치예요.</p>`;
  }

  const target = K.checkupTarget(t, s.settings.checkupDay);
  const done = s.settings.lastCheckup === target;

  const weekRows = M.weekDates(start).map((d) => {
    const cells = M.MEALS.map((m) => ({ m, slot: M.getSlot(week, M.slotKey(d.key, m.key)) }))
      .filter((c) => c.slot.cook || isOut(c.slot));
    const body = cells.length
      ? cells.map((c) => `<span class="mini"><i>${c.m.label}</i> ${isOut(c.slot) ? `<span class="muted">${esc(c.slot.out)}</span>` : c.slot.dishes.length ? c.slot.dishes.map((x) => `<span class="${x.cookedAt ? 'done' : ''}">${x.cookedAt ? icon('check', 'tiny') : ''}${esc(x.name)}</span>`).join(', ') : '<em>비어 있음</em>'}</span>`).join('')
      : '<span class="muted">쉬는 날</span>';
    return `<li class="${d.date === t ? 'is-today' : d.date < t ? 'past' : ''}"><a href="#/plan"><span class="d">${d.label}</span><div>${body}</div></a></li>`;
  }).join('');

  const stats = [
    { href: '#/plan', icon: 'plan', value: progress.dishes ? `${progress.cooked}/${progress.dishes}` : `${progress.filled}/${progress.cookSlots}`, label: progress.dishes ? '이번 주 만든 요리' : '채운 칸' },
    { href: '#/fridge', icon: 'fridge', value: s.ingredients.length, label: '냉장고 재료' },
    { href: '#/shop', icon: 'shop', value: shop ? shop.left : 0, label: '살 것' },
    { href: '#/memo', icon: 'memo', value: waiting.length, label: '먹고 싶은 것' },
  ];

  return `
    ${tip ? `<a class="tip ${tip.level}" href="${tip.action ? `#/${tip.action}` : '#/plan'}">${icon(tip.level === 'ok' ? 'check' : 'spark')}<span>${esc(tip.text)}</span></a>` : ''}
    <section class="card today-card">
      <div class="card-head"><h2>오늘</h2>${progress.dishes ? `<div class="bar" aria-label="이번 주 ${progress.dishes}개 중 ${progress.cooked}개 만듦"><i style="width:${Math.round((progress.cooked / progress.dishes) * 100)}%"></i></div>` : ''}</div>
      ${todayDishes}
      ${todayOut}
      ${nextLine}
    </section>
    ${renderLeftovers(s, t)}
    <nav class="stats">${stats.map((x) => `<a href="${x.href}">${icon(x.icon)}<b>${x.value}</b><small>${x.label}</small></a>`).join('')}</nav>
    ${unrated.length ? `<section class="card">
      <div class="card-head"><h2>어땠어요?</h2><small class="muted">다음 식단에 반영해요</small></div>
      <ul class="rate-list">${unrated.slice(0, 3).map((x) => `<li><span><small class="muted">${x.day.label} ${x.meal.label}</small> ${esc(x.dish.name)}</span>
        <span class="row"><button type="button" class="chip" data-rate="${x.start}|${x.key}|${x.dish.id}|good">좋았어요</button><button type="button" class="chip" data-rate="${x.start}|${x.key}|${x.dish.id}|bad">별로</button></span></li>`).join('')}</ul>
      ${unrated.length > 3 ? `<p class="muted small">${unrated.length - 3}개 더 있어요. 식단 계획에서 한꺼번에 할 수 있어요.</p>` : ''}
    </section>` : ''}
    <section class="card">
      <div class="card-head"><h2>먼저 쓸 재료</h2><a href="#/fridge" class="link">냉장고</a></div>
      ${soonPlan.length
        ? `<div class="chips">${soonPlan.map((p) => `<span class="chip ${p.status.level}">${esc(p.ing.name)} <small>${p.status.label}</small>${p.uses.length ? `<small class="used">${whenLabel(p.uses[0].date, t)} ${esc(p.uses[0].dish)}</small>` : ''}</span>`).join('')}</div>`
        : `<p class="muted">${s.ingredients.length ? '3일 안에 기한이 끝나는 재료가 없어요.' : '냉장고에 재료를 적어 두면 여기서 먼저 쓸 것을 알려 줘요.'}</p>`}
    </section>
    <section class="card">
      <div class="card-head"><h2>이번 주 <small>${M.weekLabel(start)}</small></h2><a href="#/plan" class="link">식단표</a></div>
      <p class="muted small">요리할 칸 ${progress.cookSlots}개 중 ${progress.filled}개 채움${progress.dishes ? ` · 요리 ${progress.dishes}개 중 ${progress.cooked}개 만듦` : ''}</p>
      <ul class="week-list">${weekRows}</ul>
    </section>
    ${shop ? `<section class="card">
      <div class="card-head"><h2>장보기 <small>${scopeLabel(K.shoppingScope(s.shopping))}</small></h2><a href="#/shop" class="link">목록</a></div>
      ${shop.left ? `<p>살 것 ${shop.left}개가 남았어요.</p><div class="chips">${shop.names.map((n) => `<span class="chip">${esc(n)}</span>`).join('')}${shop.left > shop.names.length ? `<span class="chip muted">외 ${shop.left - shop.names.length}개</span>` : ''}</div>` : '<p>목록에 있는 것을 다 샀어요.</p>'}
    </section>` : ''}
    ${memos.length ? `<section class="card">
      <div class="card-head"><h2>먹고 싶은 것</h2><a href="#/memo" class="link">메모함</a></div>
      <ul class="memo-mini">${memos.map((m) => `<li>${m.youtubeId ? icon('play', 'tiny') : ''}${esc(m.dish || m.title)}</li>`).join('')}</ul>
      ${waiting.length > memos.length ? `<p class="muted small">모두 ${waiting.length}개가 기다리고 있어요.</p>` : ''}
    </section>` : ''}
    ${savedCount ? `<section class="card">
      <div class="card-head"><h2>레시피 보관함</h2><a href="#/recipes" class="link">열기</a></div>
      <p class="muted small">만들어 본 레시피 ${savedCount}개가 있어요. 다시 식단에 넣을 수 있어요.</p>
    </section>` : ''}
    <section class="card checkup">
      <h2>식단 계획</h2>
      <p>${done ? `${M.weekLabel(target)} 식단은 계획을 마쳤어요.` : checkupDays === 0 ? '오늘이 식단 계획하는 날이에요.' : `다음 식단 계획은 ${M.formatMonthDay(checkup)}(${M.DAYS.find((d) => d.key === s.settings.checkupDay).label}), ${checkupDays}일 뒤예요.`}
      메모함에 고를 메뉴가 ${waiting.length}개 있어요.</p>
      <p class="muted small">지난주 돌아보기, 냉장고 확인, 요리할 칸과 메모 고르기를 하면 AI가 ${M.weekLabel(target)} 식단 초안과 장보기 목록을 만들어요.</p>
      <div class="row"><a class="btn" href="#/checkup">${done ? '다시 계획하기' : '계획 시작'}</a><a class="btn ghost" href="#/plan">식단표</a></div>
    </section>`;
}

// ---------- 냉장고 ----------

function renderFridge(s) {
  const t = today();
  const q = ui.fridgeQuery.trim();
  const list = M.sortByExpiry(
    s.ingredients.filter((i) => (ui.fridgeFilter === 'all' || i.location === ui.fridgeFilter) && (!q || i.name.includes(q))),
    t,
  );
  const counts = Object.fromEntries(M.LOCATIONS.map((l) => [l.key, s.ingredients.filter((i) => i.location === l.key).length]));
  return `
    <section class="card">
      <h2>한 줄로 넣기</h2>
      <textarea id="quick" rows="2" placeholder="계란 10개, 두부 1모, 대파 반 단"></textarea>
      <div class="row">
        <select id="quick-loc" aria-label="보관 위치"><option value="">보관 위치 자동</option>${M.LOCATIONS.map((l) => `<option value="${l.key}">${l.label}</option>`).join('')}</select>
        <button type="button" class="btn" id="quick-add">넣기</button>
        <button type="button" class="btn ghost" id="detail-add">${icon('plus')}자세히</button>
        <button type="button" class="btn ghost" id="photo-add">${icon('camera')}사진으로</button>
      </div>
      <p class="muted small">${AI.hasKey(s.settings) ? '"어제 마트에서 삼겹살 600g이랑 애호박 두 개 샀어"처럼 말하듯 적어도 AI가 나눠 줘요.' : '쉼표나 줄바꿈으로 여러 개를 한 번에 넣어요.'} 기한을 안 쓰면 흔한 보관 기간으로 추정해 두고 '추정'으로 표시해요.</p>
    </section>
    <div class="seg" role="tablist">
      <button data-f="all" class="${ui.fridgeFilter === 'all' ? 'on' : ''}">전체 ${s.ingredients.length}</button>
      ${M.LOCATIONS.map((l) => `<button data-f="${l.key}" class="${ui.fridgeFilter === l.key ? 'on' : ''}">${l.label} ${counts[l.key]}</button>`).join('')}
    </div>
    <input id="fridge-q" type="search" placeholder="재료 찾기" value="${esc(ui.fridgeQuery)}">
    <ul class="items">${list.length ? list.map((i) => {
      const st = M.expiryStatus(i, t);
      const loc = M.LOCATIONS.find((l) => l.key === i.location)?.label || '';
      return `<li><button class="item" data-id="${i.id}">
        <span class="name">${esc(i.name)} <small>${esc(M.formatQty(i))}</small></span>
        <span class="meta"><span class="badge">${loc}</span><span class="exp ${st.level}">${st.label}${i.expiryGuessed && st.level !== 'none' ? ' · 추정' : ''}</span></span>
      </button></li>`;
    }).join('') : `<li class="empty">${s.ingredients.length ? '맞는 재료가 없어요.' : '아직 적어 둔 재료가 없어요. 위에 한 줄로 써서 넣어 보세요.'}</li>`}</ul>`;
}

// 남은 음식 칸에서 빼기(먹었거나 버림)
function dropLeftover(st, id) {
  const left = (st.leftovers || []).find((l) => l.id === id);
  let next = E.removeLeftover(st, id);
  const placed = left && E.leftoverList(st, today()).find((l) => l.id === id)?.placed;
  if (placed) {
    const slot = M.getSlot(M.getWeek(next, placed.start), placed.key);
    const dish = slot.dishes.find((d) => d.id === placed.dishId);
    if (dish && !dish.cookedAt) next = M.setSlot(next, placed.start, placed.key, { ...slot, dishes: slot.dishes.filter((d) => d.id !== placed.dishId) });
  }
  return next;
}

function placeLeftoverNext(id) {
  const st = store.get();
  const left = (st.leftovers || []).find((l) => l.id === id);
  if (!left) return;
  const slot = E.nextMealSlot(st, today(), new Date().getHours(), left.expiresAt);
  if (!slot) return toast('기한 안에 요리하는 끼니가 없어요. 식단표에서 칸을 켜 주세요.', 3500);
  store.update((x) => E.placeLeftover(x, id, slot.start, slot.key));
  toast(`${whenLabel(slot.date, today())} ${mealName(slot.key)}에 ${left.name}을(를) 넣었어요.`);
}

bind.home = () => {
  document.querySelectorAll('[data-left-place]').forEach((b) => { b.onclick = () => placeLeftoverNext(b.dataset.leftPlace); });
  document.querySelectorAll('[data-left-done]').forEach((b) => {
    b.onclick = () => {
      store.update((x) => dropLeftover(x, b.dataset.leftDone));
      toast('남은 음식 목록에서 뺐어요.');
    };
  });
  document.querySelectorAll('[data-recipe]').forEach((b) => {
    b.onclick = () => { const [st, key, id] = b.dataset.recipe.split('|'); openRecipe(st, key, id); };
  });
  document.querySelectorAll('[data-rate]').forEach((b) => {
    b.onclick = () => {
      const [st, key, id, r] = b.dataset.rate.split('|');
      store.update((x) => K.rateDish(x, st, key, id, r));
      toast(r === 'good' ? '좋았던 메뉴로 기억할게요.' : '다음 식단에서는 빼 둘게요.');
    };
  });
};

function addIngredients(list, label) {
  store.update((s) => {
    let next = s.ingredients;
    for (const ing of list) next = M.mergeIngredient(next, ing);
    return { ...s, ingredients: next };
  });
  toast(label || `${list.length}개 넣었어요.`);
}

// 사진을 AI 에 보내기 좋게 줄인다(긴 변 1280px, JPEG).
async function shrinkImage(file) {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/jpeg', 0.85);
    return { mime: 'image/jpeg', data: url.split(',')[1] };
  } catch {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('이 사진 형식은 읽지 못해요. JPG나 PNG로 찍어 주세요.');
    const buf = new Uint8Array(await file.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return { mime: file.type, data: btoa(bin) };
  }
}

function openPhotoAdd() {
  if (!aiReady()) return;
  openDialog(`
    <h2>사진으로 재료 넣기</h2>
    <fieldset class="seg-radio"><legend>무엇을 찍었나요</legend>
      <label class="check"><input type="radio" name="kind" value="fridge" checked> 냉장고 안·장 본 것</label>
      <label class="check"><input type="radio" name="kind" value="receipt"> 장 본 영수증</label>
    </fieldset>
    <label>사진 <small class="muted">3장까지</small><input type="file" name="photo" accept="image/*" capture="environment" multiple></label>
    <label>보관 위치<select name="loc"><option value="">자동</option>${M.LOCATIONS.map((l) => `<option value="${l.key}">${l.label}</option>`).join('')}</select></label>
    <p class="muted small">사진은 AI 회사로 보내 읽고, 앱에는 저장하지 않아요. 결과는 넣기 전에 한 번 보여 드려요.</p>
    <div class="row end"><button value="cancel" class="btn ghost">닫기</button><button type="button" class="btn" data-act="read">${icon('spark')}읽기</button></div>`, (form) => {
    form.querySelector('[data-act="read"]').onclick = async (e) => {
      const files = [...(form.elements.photo.files || [])].slice(0, 3);
      if (!files.length) return toast('사진을 골라 주세요.');
      const kind = form.elements.kind.value;
      const loc = form.elements.loc.value;
      let images;
      try {
        images = await Promise.all(files.map(shrinkImage));
      } catch (err) {
        return toast(err.message, 4000);
      }
      const items = await runAI(e.currentTarget, () => AI.photoIngredientsAI(store.get().settings, images, today(), kind));
      if (!items) return;
      if (!items.length) return toast('사진에서 식재료를 찾지 못했어요. 더 가까이, 밝게 찍어 주세요.', 4000);
      previewIngredients(items, loc, { receipt: kind === 'receipt' });
    };
  });
}

// AI 가 나눈 재료를 보여 주고 고른 것만 넣는다.
function previewIngredients(items, loc, { receipt = false } = {}) {
  const t = today();
  const ings = items.map((it) => M.makeIngredient({
    name: it.name,
    qty: it.qty,
    unit: it.unit,
    location: loc || it.location || undefined,
    expiresAt: it.days != null ? M.addDays(t, it.days) : '',
    expiryGuessed: it.days != null ? true : undefined,
  }, t));
  const priced = receipt ? items.reduce((sum, it) => sum + (E.parsePrice(it.price) || 0), 0) : 0;
  openDialog(`
    <h2>이렇게 넣을까요?</h2>
    <p class="muted small">AI가 나눈 결과예요. 뺄 것은 체크를 풀어 주세요. 양이나 기한은 넣은 뒤에도 고칠 수 있어요.</p>
    <ul class="preview">${ings.map((ing, i) => `<li><label class="check"><input type="checkbox" name="pick" value="${i}" checked>
      <span><b>${esc(ing.name)}</b> ${esc(M.formatQty(ing))}
      <small class="muted">${M.LOCATIONS.find((l) => l.key === ing.location)?.label || ''} · ${ing.expiresAt ? `${M.formatMonthDay(ing.expiresAt)}까지(추정)` : '기한 없음'}${E.parsePrice(items[i].price) ? ` · ${E.formatWon(E.parsePrice(items[i].price))}` : ''}</small></span></label></li>`).join('')}</ul>
    ${priced ? `<label class="check"><input type="checkbox" name="ledger" checked> 고른 것의 값 ${E.formatWon(priced)}을 이번 주 장보기 지출에 적기</label>` : ''}
    <div class="row end"><button value="cancel" class="btn ghost">닫기</button><button type="button" class="btn" data-act="save">넣기</button></div>`,
  (form, close) => {
    form.querySelector('[data-act="save"]').onclick = () => {
      const picked = new FormData(form).getAll('pick').map(Number);
      if (!picked.length) return toast('넣을 재료를 골라 주세요.');
      const ledger = form.elements.ledger?.checked;
      addIngredients(picked.map((i) => ings[i]));
      if (ledger) {
        let n = 0;
        store.update((st) => {
          const r = E.recordPurchases(st, picked.map((i) => items[i]), today());
          n = r.count;
          return r.state;
        });
        if (n) toast(`${picked.length}개 넣고, 값 ${n}건을 지출에 적었어요.`, 3000);
      }
      close();
    };
  });
}

bind.fridge = () => {
  $('#quick-add').onclick = async (e) => {
    const text = $('#quick').value;
    if (!text.trim()) return toast('재료를 적어 주세요.');
    const loc = $('#quick-loc').value;
    if (aiReady()) {
      const items = await runAI(e.currentTarget, () => AI.parseIngredientsAI(store.get().settings, text, today()));
      if (items) previewIngredients(items, loc);
      return;
    }
    const parsed = M.parseIngredientLine(text);
    addIngredients(parsed.map((p) => M.makeIngredient({ ...p, location: loc || undefined }, today())));
  };
  $('#detail-add').onclick = () => editIngredient(null);
  $('#photo-add').onclick = () => openPhotoAdd();
  document.querySelectorAll('.seg button').forEach((b) => { b.onclick = () => { ui.fridgeFilter = b.dataset.f; render(); }; });
  const qInput = $('#fridge-q');
  qInput.oninput = () => {
    ui.fridgeQuery = qInput.value;
    render();
    const again = $('#fridge-q');
    again.focus();
    again.setSelectionRange(again.value.length, again.value.length);
  };
  document.querySelectorAll('.item[data-id]').forEach((b) => { b.onclick = () => editIngredient(b.dataset.id); });
};

function editIngredient(id) {
  const s = store.get();
  const ing = id ? s.ingredients.find((i) => i.id === id) : null;
  const v = ing || { name: '', qty: '', unit: '', location: 'fridge', boughtAt: today(), expiresAt: '' };
  openDialog(`
    <h2>${ing ? '재료 고치기' : '재료 넣기'}</h2>
    <label>이름<input name="name" required value="${esc(v.name)}"></label>
    <div class="grid2">
      <label>양<input name="qty" type="number" step="any" min="0" value="${v.qty ?? ''}"></label>
      <label>단위<input name="unit" placeholder="개, g, 모…" value="${esc(v.unit)}"></label>
    </div>
    <label>보관<select name="location">${M.LOCATIONS.map((l) => `<option value="${l.key}" ${l.key === v.location ? 'selected' : ''}>${l.label}</option>`).join('')}</select></label>
    <div class="grid2">
      <label>산 날짜<input name="boughtAt" type="date" value="${esc(v.boughtAt)}"></label>
      <label>유통기한<input name="expiresAt" type="date" value="${esc(v.expiresAt)}"></label>
    </div>
    ${ing?.expiryGuessed ? '<p class="muted small">지금 기한은 추정값이에요. 날짜를 고치면 추정 표시가 없어져요.</p>' : ''}
    <div class="row end">
      ${ing ? '<button type="button" class="btn danger" data-act="del">지우기</button>' : ''}
      <button value="cancel" class="btn ghost">닫기</button>
      <button type="button" class="btn" data-act="save">저장</button>
    </div>`, (form, close) => {
    form.querySelector('[data-act="save"]').onclick = () => {
      if (!form.reportValidity()) return;
      const f = Object.fromEntries(new FormData(form));
      const guessed = ing ? ing.expiryGuessed && f.expiresAt === ing.expiresAt : false;
      const next = M.makeIngredient({ ...f, id: ing?.id, expiryGuessed: f.expiresAt ? guessed : undefined }, today());
      store.update((st) => ({
        ...st,
        ingredients: ing ? st.ingredients.map((x) => (x.id === ing.id ? next : x)) : [...st.ingredients, next],
      }));
      close();
    };
    form.querySelector('[data-act="del"]')?.addEventListener('click', () => {
      store.update((st) => ({ ...st, ingredients: st.ingredients.filter((x) => x.id !== ing.id) }));
      close();
      toast(`${ing.name} 지웠어요.`);
    });
  });
}

// ---------- 식단표 ----------

function planStart() {
  return M.addDays(M.weekStart(today()), ui.weekOffset * 7);
}

function renderPlan(s) {
  const start = planStart();
  const week = M.getWeek(s, start);
  const meals = M.MEALS.filter((m) => s.settings.visibleMeals.includes(m.key));
  const t = today();
  const rows = M.weekDates(start).map((d) => `
    <tr class="${d.date === t ? 'is-today' : ''}">
      <th scope="row"><b>${d.label}</b><small>${M.formatMonthDay(d.date)}</small></th>
      ${meals.map((m) => {
        const key = M.slotKey(d.key, m.key);
        const slot = M.getSlot(week, key);
        return `<td><button class="cell ${slot.cook ? 'cook' : ''}" data-key="${key}" draggable="true" aria-label="${d.label} ${m.label}">
          ${slot.dishes.length ? slot.dishes.map((x) => `<span class="${x.cookedAt ? 'done' : ''}">${x.locked ? icon('lock', 'tiny') : ''}${x.cookedAt ? icon('check', 'tiny') : ''}${esc(x.name)}</span>`).join('') : slot.cook ? '<em>+</em>' : isOut(slot) ? `<em class="out">${esc(slot.out)}</em>` : '<em class="off">·</em>'}
        </button></td>`;
      }).join('')}
    </tr>`).join('');
  return `
    <div class="weeknav">
      <button class="icon-btn" id="wk-prev" aria-label="지난주">${icon('left')}</button>
      <div><b>${M.weekLabel(start)}</b><small>${ui.weekOffset === 0 ? '이번 주' : ui.weekOffset === 1 ? '다음 주' : ui.weekOffset === -1 ? '지난주' : ''}</small></div>
      <button class="icon-btn" id="wk-next" aria-label="다음 주">${icon('right')}</button>
    </div>
    <p class="muted small center">요리할 칸 ${M.cookSlotCount(week)}개 중 ${M.filledSlotCount(week)}개 채움 · 칸을 눌러 메뉴·레시피를 보고, 끌어서 옮겨요.</p>
    ${heliosAskHtml(s)}
    ${eatenAskHtml(s)}
    <table class="plan"><thead><tr><th></th>${meals.map((m) => `<th scope="col">${m.label}</th>`).join('')}</tr></thead>
      <tbody>${rows}</tbody></table>
    <div class="row center wrap">
      ${ui.weekOffset !== 0 ? '<button class="btn ghost" id="wk-now">이번 주로</button>' : ''}
      <button type="button" class="btn ghost" id="ahead-open">${icon('plus')}날짜 정해 미리 적기</button>
      <button type="button" class="btn ghost" id="batch-open">${icon('timer')}몰아 만들기</button>
      <button type="button" class="btn ghost" id="helios-in">${icon('inbox')}헬리오스에서 가져오기</button>
      <a class="btn ghost" href="#/recipes">${icon('memo')}레시피 보관함</a>
    </div>
    ${aheadHtml(s, start)}`;
}

// 앞으로의 주에 미리 적어 둔 메뉴(보고 있는 주는 빼고)
function aheadHtml(s, shown) {
  const weeks = K.plannedAhead(s, today()).filter((w) => w.start !== shown);
  if (!weeks.length) return '<p class="muted small center">다른 주에도 메뉴를 미리 적어 둘 수 있어요. 그 주 식단 계획 때 AI가 재료·장볼 것·레시피로 채워요.</p>';
  return `<section class="card ahead"><h3>미리 적어 둔 메뉴</h3><p class="muted small">그 주 식단 계획 때 AI가 그대로 두고 재료·장볼 것·레시피를 채워요.</p>
    <ul class="plain">${weeks.map((w) => `<li><button type="button" class="linkish" data-goweek="${w.start}"><b>${M.weekLabel(w.start)}</b></button> <small class="muted">${esc(w.dishes.map((x) => `${x.day.label} ${x.dish.name}`).join(', '))}</small></li>`).join('')}</ul></section>`;
}

// 날짜와 끼니를 정해 메뉴를 미리 적는다(몇 주 뒤라도)
function openAhead(defDate) {
  const s = store.get();
  const meals = M.MEALS.filter((m) => s.settings.visibleMeals.includes(m.key));
  const def = meals.find((m) => m.key === 'dinner') || meals[0];
  openDialog(`
    <h2>날짜 정해 미리 적기</h2>
    <p class="muted small">먹고 싶은 날의 메뉴를 적어 두면 식단표 그 칸에 들어가요. 그 주 식단 계획 때 AI가 이 메뉴는 그대로 두고 재료·장볼 것·레시피를 채워요.</p>
    <div class="grid2">
      <label>날짜<input name="date" type="date" required value="${esc(defDate)}" min="${esc(today())}"></label>
      <label>끼니<select name="meal">${meals.map((m) => `<option value="${m.key}" ${m === def ? 'selected' : ''}>${m.label}</option>`).join('')}</select></label>
    </div>
    <label>메뉴 <small class="muted">한 줄에 하나</small><textarea name="dishes" rows="3" placeholder="갈비찜&#10;잡채"></textarea></label>
    <div class="row end"><button value="cancel" class="btn ghost">닫기</button><button type="button" class="btn" data-act="save">적어 두기</button></div>`, (form, close) => {
    form.querySelector('[data-act="save"]').onclick = () => {
      const f = new FormData(form);
      const date = String(f.get('date') || '');
      const names = String(f.get('dishes') || '').split('\n').map((x) => x.trim()).filter(Boolean);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return toast('날짜를 골라 주세요.');
      if (!names.length) return toast('메뉴를 적어 주세요.');
      let r;
      store.update((st) => {
        r = K.planAhead(st, date, String(f.get('meal')), names);
        return r.state;
      });
      close();
      ui.weekOffset = Math.round(M.daysBetween(M.weekStart(today()), r.start) / 7);
      render();
      toast(`${M.formatMonthDay(date)} ${slotName(r.key).split(' ')[1]}에 ${names.join(', ')}을(를) 적어 뒀어요.`, 3500);
    };
  });
}

bind.plan = (s) => {
  const start = planStart();
  // 처음 보는 주는 기본 요리 칸으로 채워 저장
  if (!s.weeks[start]) {
    store.update((st) => M.ensureWeek(st, start));
    return;
  }
  $('#wk-prev').onclick = () => { ui.weekOffset--; render(); };
  $('#wk-next').onclick = () => { ui.weekOffset++; render(); };
  $('#wk-now')?.addEventListener('click', () => { ui.weekOffset = 0; render(); });
  $('#batch-open').onclick = () => openBatch(start > today() ? K.weekScope(start) : { from: today(), to: M.addDays(today(), 6) });
  $('#ahead-open').onclick = () => openAhead(start > today() ? start : M.addDays(today(), 7));
  document.querySelectorAll('[data-goweek]').forEach((b) => {
    b.onclick = () => { ui.weekOffset = Math.round(M.daysBetween(M.weekStart(today()), b.dataset.goweek) / 7); render(); };
  });
  $('#helios-in').onclick = () => openHeliosIn();
  document.querySelectorAll('[data-hask]').forEach((b) => {
    b.onclick = () => {
      const [id, choice] = b.dataset.hask.split('#');
      store.update((st) => H.resolveAsk(st, id, choice));
      const [date, meal] = id.split('|');
      followCookKeys([{ date, meal }]);
      toast(choice === 'keep' ? '식단표 메뉴를 그대로 뒀어요.' : choice === 'both' ? '두 메뉴를 다 넣었어요.' : '헬리오스에 맞췄어요.');
    };
  });
  document.querySelectorAll('[data-eask]').forEach((b) => {
    b.onclick = () => {
      const [id, yes] = b.dataset.eask.split('#');
      let r;
      store.update((st) => {
        r = H.answerEaten(st, id, yes === 'yes');
        return r.state;
      });
      toast(r.result ? `만든 것으로 표시했어요.${r.result.used.length ? ` 재고에서 뺀 것: ${r.result.used.join(', ')}.` : ''}` : '그대로 뒀어요.', 3500);
    };
  });
  document.querySelectorAll('.cell').forEach((c) => {
    c.onclick = () => editSlot(start, c.dataset.key);
    c.ondragstart = (e) => { e.dataTransfer.setData('text/plain', c.dataset.key); c.classList.add('dragging'); };
    c.ondragend = () => c.classList.remove('dragging');
    c.ondragover = (e) => { e.preventDefault(); c.classList.add('over'); };
    c.ondragleave = () => c.classList.remove('over');
    c.ondrop = (e) => {
      e.preventDefault();
      const from = e.dataTransfer.getData('text/plain');
      if (from && from !== c.dataset.key) store.update((st) => M.swapSlots(st, start, from, c.dataset.key));
    };
  });
};

const MAX_PERIOD = 31; // 한 번에 고를 수 있는 날 수

// 날짜 칸에서 고른 기간을 쓸 수 있게 다듬는다: 오늘부터, 처음 날 ≤ 마지막 날, 한 달까지
function cleanPeriod(from, to, moved = 'from') {
  const t = today();
  const ok = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
  let a = ok(from) && from > t ? from : t;
  let b = ok(to) && to > t ? to : t;
  if (a > b) {
    if (moved === 'to') a = b;
    else b = a;
  }
  const last = M.addDays(a, MAX_PERIOD - 1);
  return { from: a, to: b > last ? last : b };
}

const periodInputs = (id, scope) => `<div class="grid2 period">
      <label>처음 날<input type="date" id="${id}-from" value="${scope.from}" min="${today()}"></label>
      <label>마지막 날<input type="date" id="${id}-to" value="${scope.to}" min="${today()}" max="${M.addDays(scope.from, MAX_PERIOD - 1)}"></label></div>`;

// 며칠 먹을 것을 한 번에 만들기. 같은 요리의 먹을 날마다 냉장으로 되는지 냉동해야 하는지 보여 주고 고르게 한다.
function openBatch(where) {
  const t = today();
  let scope = K.toScope(where);
  let list = [];
  let chosen = new Set(); // 'useId'
  const useId = (u) => `${u.start}|${u.key}|${u.dishId}`;
  const load = () => {
    list = E.batchCandidates(store.get(), scope, t).sort((a, b) => Number(b.suggested) - Number(a.suggested));
    // 두 번 넘게 나오는 요리와 반찬에서, 냉장으로 되는 날만 먼저 골라 둔다. 얼릴 날은 직접 고르게 한다.
    chosen = new Set(list.filter((g) => g.suggested).flatMap((g) => g.uses.filter((u) => u.fridge).map(useId)));
  };
  const draw = () => {
    const picks = list.map((g) => ({ ...g, uses: g.uses.filter((u) => chosen.has(useId(u))) })).filter((g) => g.uses.length);
    const all = picks.flatMap((g) => g.uses);
    const cold = all.filter((u) => u.fridge).length;
    const ice = all.length - cold;
    const soft = [...new Set(picks.filter((g) => g.uses.some((u) => !u.fridge)).flatMap((g) => g.softens))];
    const ings = K.markHave(store.get(), E.batchIngredients(store.get(), picks), t);
    const unknown = picks.filter((g) => !g.known).map((g) => g.name);
    openDialog(`
      <h2>몰아 만들기</h2>
      <p class="muted small">며칠 먹을 것을 한 번에 만들어요. ${scope.from > t ? `${dayText(scope.from)}에` : '오늘'} 만든다고 보고, 냉장으로 되는 날만 먼저 골라 뒀어요. 더 뒤에 먹을 날도 누르면 얼려 둘 몫으로 들어가요.</p>
      ${periodInputs('batch', scope)}
      ${list.length ? `<ul class="preview batch">${list.map((g) => {
        const on = g.uses.filter((u) => chosen.has(useId(u))).length;
        return `<li><label class="check"><input type="checkbox" data-pick="${esc(g.id)}" ${on ? 'checked' : ''}>
        <span><b>${esc(g.name)}</b> <small class="muted">${g.uses.length}끼 중 ${on}끼${on ? ` · ${g.uses.filter((u) => chosen.has(useId(u))).reduce((n, u) => n + u.servings, 0)}인분` : ''} · 냉장 ${E.fridgeDays(g.role)}일쯤${g.known ? '' : ' · 재료 모름'}</small></span></label>
        <div class="chips">${g.uses.map((u) => `<button type="button" class="chip pickday ${chosen.has(useId(u)) ? 'on' : ''} ${u.fridge ? '' : 'ice'}" data-use="${esc(useId(u))}" aria-pressed="${chosen.has(useId(u))}">${dayText(u.date)} ${mealLabel(u.meal)}${u.fridge ? '' : ' <small>냉동</small>'}</button>`).join('')}</div></li>`;
      }).join('')}</ul>`
      : '<p>이 기간에는 아직 안 만든 요리가 없어요. 식단표에 메뉴를 넣거나 기간을 바꿔 보세요.</p>'}
      ${picks.length ? `<p class="notice">${[cold ? `냉장 ${cold}끼` : '', ice ? `냉동 ${ice}끼` : ''].filter(Boolean).join(', ')}로 나눠 담아요. 만든 뒤 바로 식혀서 넣고, ${ice ? "'냉동'이라고 적힌 날 것은 꼭 얼려 두세요." : '적힌 날까지 먹어요.'}${soft.length ? ` ${esc(M.withTopic(soft.join('·')))} 얼리면 식감이 달라져요.` : ''}</p>
        <h3>한꺼번에 필요한 재료</h3>
        ${ings.length ? `<ul class="ing-list">${ings.map((i) => `<li><span>${esc(i.name)} <small>${esc(M.formatQty(i))}</small></span><span class="have ${i.have}">${HAVE_LABEL[i.have]}</span></li>`).join('')}</ul>` : ''}
        ${unknown.length ? `<p class="muted small">재료를 몰라 빠진 요리: ${esc(unknown.join(', '))}. 장보기의 '재료 한 번에 채우기'로 채우면 들어가요.</p>` : ''}` : ''}
      <div class="row end wrap"><button value="cancel" class="btn ghost">닫기</button>
        ${picks.length ? `<button type="button" class="btn ghost" data-act="shop">${icon('shop')}이 기간 장보기</button>` : ''}
        <button type="button" class="btn" data-act="cook" ${picks.length ? '' : 'disabled'}>${icon('check')}다 만들었어요</button></div>`, (form, close) => {
      for (const which of ['from', 'to']) {
        const input = form.querySelector(`#batch-${which}`);
        if (input) {
          input.onchange = () => {
            scope = cleanPeriod(form.querySelector('#batch-from').value, form.querySelector('#batch-to').value, which);
            load();
            draw();
          };
        }
      }
      form.querySelectorAll('[data-pick]').forEach((c) => {
        c.onchange = () => {
          const g = list.find((x) => x.id === c.dataset.pick);
          // 켤 때는 냉장으로 되는 날부터. 그런 날이 없으면 모두(얼릴 것)
          const cool = g.uses.filter((u) => u.fridge);
          for (const u of g.uses) chosen.delete(useId(u));
          if (c.checked) for (const u of cool.length ? cool : g.uses) chosen.add(useId(u));
          draw();
        };
      });
      form.querySelectorAll('[data-use]').forEach((b) => {
        b.onclick = () => {
          if (!chosen.delete(b.dataset.use)) chosen.add(b.dataset.use);
          draw();
        };
      });
      form.querySelector('[data-act="shop"]')?.addEventListener('click', () => {
        close();
        ui.shopScope = scope;
        ui.shopPeriod = !K.isWeekScope(scope);
        if (currentView().key === 'shop') render();
        else location.hash = '#/shop';
      });
      form.querySelector('[data-act="cook"]').onclick = () => {
        let r;
        store.update((st) => {
          r = E.cookBatch(st, picks, today());
          return r.state;
        });
        close();
        toast(`${r.count}끼 몫을 만든 것으로 적었어요.${ice ? ` ${ice}끼는 얼려 두세요.` : ''}${r.used.length ? ` 재고에서 ${r.used.join(', ')}을(를) 뺐어요.` : ''}`, 4500);
      };
    });
  };
  load();
  draw();
}

// ---------- 헬리오스에서 식단 계획 가져오기 ----------

const HELIOS_KEY = 'helios';
const HELIOS_META = 'sikdan:helios-in'; // 이 기기에서 고른 파일과 마지막으로 읽은 때
const HELIOS_EVERY = 10 * 60 * 1000;
const heliosIn = { busy: false, triedAt: 0 };

function heliosMeta() {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(HELIOS_META) || 'null') || {};
  } catch {
    return {};
  }
}

function setHeliosMeta(m) {
  try {
    globalThis.localStorage?.setItem(HELIOS_META, JSON.stringify(m ? { ...heliosMeta(), ...m } : {}));
  } catch {
    // 기억 못 하면 다음에 다시 고른다
  }
}

const heliosLinked = () => NATIVE.has('pick') && Boolean(heliosMeta().linked);

// 식단 계획을 하던 중이면 방금 바뀐 칸을 '요리할 칸'에도 맞춘다(빠뜨리면 계획을 마칠 때 그 칸이 꺼진다)
function followCookKeys(items) {
  const c = ui.checkup;
  if (!c || c.step >= 4) return;
  const week = M.getWeek(store.get(), c.target);
  for (const x of items) {
    if (M.weekStart(x.date) !== c.target) continue;
    const key = M.slotKey(M.dayKeyOf(x.date), x.meal);
    c.keys = c.keys.filter((k) => k !== key);
    if (M.getSlot(week, key).cook) c.keys.push(key);
  }
}

// 읽은 파일을 식단표에 합친다. 바뀐 것이 없으면 기록을 건드리지 않는다.
async function applyHelios(file) {
  const snap = await H.readSnapshot(file.bytes);
  const plans = H.plansFrom(snap, today());
  const plan = H.mergePlans(store.get(), plans, today());
  // 먹었다고 적은 기록은 식단표의 같은 메뉴를 '만듦'으로 옮긴다
  const ate = H.mergeEaten(plan.state, H.eatenFrom(snap, today()), today());
  const r = { ...plan, state: ate.state, dirty: plan.dirty || ate.dirty, cooked: ate.marked, eatenAsks: ate.asks };
  if (r.dirty) {
    store.update(() => r.state);
    followCookKeys([...r.added, ...r.changed, ...r.removed, ...r.out]);
  }
  setHeliosMeta({ snapshotAt: plans.at, readAt: new Date().toISOString(), error: '' });
  return r;
}

// 앱을 열거나 돌아왔을 때 조용히 다시 읽는다(안드로이드 앱에서 파일을 한 번 고른 뒤부터)
async function refreshHelios({ force = false } = {}) {
  if (!heliosLinked() || heliosIn.busy) return null;
  if (!force && Date.now() - heliosIn.triedAt < HELIOS_EVERY) return null;
  heliosIn.busy = true;
  heliosIn.triedAt = Date.now();
  try {
    const file = await NATIVE.readPicked(HELIOS_KEY);
    if (!file) throw new Error('헬리오스 파일을 다시 골라 주세요.');
    const r = await applyHelios(file);
    if (!force && r.dirty && (r.added.length || r.changed.length || r.removed.length || r.asks.length || r.cooked.length || r.eatenAsks.length)) toast(H.resultText(r), r.cooked.length ? 6000 : 4000);
    return r;
  } catch (e) {
    setHeliosMeta({ error: e.message || '헬리오스 파일을 읽지 못했어요.' });
    if (force) throw e;
    return null;
  } finally {
    heliosIn.busy = false;
  }
}

function dayText(date) {
  return `${M.formatMonthDay(date)} ${M.DAYS.find((d) => d.key === M.dayKeyOf(date)).label}`;
}

const mealLabel = (key) => M.MEALS.find((m) => m.key === key)?.label || '';

// 식단표에 이미 다른 메뉴가 있어서 골라야 하는 칸
function heliosAskHtml(s) {
  const asks = H.listAsks(s, today());
  if (!asks.length) return '';
  return `<section class="card helios-ask"><h3>헬리오스와 다른 칸 ${asks.length}개</h3>
    <p class="muted small">식단표에 이미 메뉴가 있어서 바꾸지 않았어요. 어느 쪽으로 할지 골라 주세요.</p>
    <ul class="plain">${asks.map((a) => `<li><b>${dayText(a.date)} ${mealLabel(a.meal)}</b>
      <small>헬리오스: ${esc(a.menu.text)}<br>식단표: ${esc(a.current.join(', ') || '비어 있음')}</small>
      <div class="row wrap"><button type="button" class="chip" data-hask="${a.id}#helios">헬리오스로 바꾸기</button>
        <button type="button" class="chip" data-hask="${a.id}#keep">식단표 그대로</button>
        ${a.menu.kind === 'dish' ? `<button type="button" class="chip" data-hask="${a.id}#both">둘 다</button>` : ''}</div></li>`).join('')}</ul></section>`;
}

// 비슷한 메뉴를 먹었다고 적혀 있어서 여쭤보는 것
function eatenAskHtml(s) {
  const asks = H.listEatenAsks(s);
  if (!asks.length) return '';
  return `<section class="card helios-ask"><h3>헬리오스에 먹었다고 적은 것 ${asks.length}개</h3>
    <p class="muted small">식단표 메뉴와 이름이 비슷해요. 같은 요리면 만든 것으로 표시하고 재고에서 빼요.</p>
    <ul class="plain">${asks.map((a) => `<li><b>${dayText(a.date)} ${mealLabel(a.meal)}</b>
      <small>헬리오스: ${esc(a.text)}<br>식단표: ${esc(a.dish.name)}</small>
      <div class="row wrap"><button type="button" class="chip" data-eask="${a.id}#yes">네, 만들었어요</button>
        <button type="button" class="chip" data-eask="${a.id}#no">아니요</button></div></li>`).join('')}</ul></section>`;
}

function heliosResultHtml(r) {
  const s = store.get();
  const row = (label, list) => (list.length ? `<li><b>${label} ${list.length}개</b><br><small>${list.map((x) => `${dayText(x.date)} ${mealLabel(x.meal)} ${esc(x.text)}`).join(' · ')}</small></li>` : '');
  const hidden = [...new Set([...r.added, ...r.changed, ...r.out].map((x) => x.meal))].filter((k) => !s.settings.visibleMeals.includes(k));
  return `<p class="notice">${esc(H.resultText(r))}</p>
    <ul class="plain">${row('새로 넣음', r.added)}${row('바꿈', r.changed)}${row('헬리오스에서 지워서 뺌', r.removed)}${row('요리 안 하는 끼니', r.out)}${row('먹은 기록으로 만듦 표시', r.cooked.map((x) => ({ ...x, text: `${x.name}${x.leftover ? '(남은 음식)' : x.used.length ? `(재고에서 ${x.used.join(', ')})` : '(뺄 재료 정보 없음)'}` })))}</ul>
    ${r.eatenAsks.length ? `<p class="notice warn">먹었다고 적은 것 중 ${r.eatenAsks.length}개는 식단표 메뉴와 이름이 비슷하기만 해요. 식단표 위쪽에서 확인해 주세요.</p>` : ''}
    ${r.out.length ? '<p class="muted small">외식이나 사 온 음식은 레시피와 장보기를 만들지 않아요.</p>' : ''}
    ${r.asks.length ? `<p class="notice warn">식단표에 이미 메뉴가 있는 칸 ${r.asks.length}개는 바꾸지 않았어요. 식단표 위쪽에서 골라 주세요.</p>` : ''}
    ${hidden.length ? `<p class="notice warn">${hidden.map(mealLabel).join('·')}이 식단표에 안 보이게 돼 있어요. 설정의 '식단표에 보일 끼니'에서 켜 주세요.</p>` : ''}`;
}

// 웹에서는 파일을 그때그때 고른다
function chooseWebFile() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.onchange = async () => {
      const f = input.files?.[0];
      resolve(f ? { name: f.name, modified: f.lastModified, bytes: new Uint8Array(await f.arrayBuffer()) } : null);
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

function openHeliosIn(result = null) {
  const native = NATIVE.has('pick');
  const meta = heliosMeta();
  const linked = heliosLinked();
  const oldApp = NATIVE.isNative() && !native;
  const stale = meta.snapshotAt && Date.now() - Date.parse(meta.snapshotAt) > 2 * 24 * 60 * 60 * 1000;
  openDialog(`
    <h2>헬리오스에서 가져오기</h2>
    ${result ? heliosResultHtml(result) : '<p class="small">헬리오스 캘린더에 적어 둔 점심·저녁 계획을 식단표에 넣고, 먹었다고 적은 메뉴는 만든 것으로 표시해 재고에서 빼요. 헬리오스 기록은 읽기만 해요.</p>'}
    ${meta.snapshotAt ? `<p class="small">헬리오스가 ${fmtTime(meta.snapshotAt)}에 올린 내용이에요.${stale ? ' 며칠 지난 내용이라, 컴퓨터의 헬리오스와 구글 드라이브가 켜져 있는지 봐 주세요.' : ''}</p>` : ''}
    ${meta.error && !result ? `<p class="notice warn">${esc(meta.error)}</p>` : ''}
    ${linked
      ? '<p class="muted small">앱을 열 때마다 새 내용이 있는지 보고 알아서 맞춰요. 식단표에서 고친 칸은 덮어쓰지 않고 물어봐요.</p>'
      : result ? '' : `<ol class="small"><li>아래 버튼을 누르고 <b>구글 드라이브</b>를 골라요.</li><li><b>내 드라이브 → Helios → _sync → pc</b> 로 들어가요.</li><li><b>snapshot.json.gz</b> 를 눌러요.</li></ol>
        <p class="muted small">${native ? '한 번만 고르면 다음부터는 앱을 열 때 알아서 맞춰요. 이 앱은 고른 파일 하나만 볼 수 있어요.' : '웹에서는 가져올 때마다 파일을 골라요. 안드로이드 앱에서는 한 번만 고르면 돼요.'}</p>`}
    ${oldApp ? '<p class="notice warn">파일을 기억해 두려면 앱을 새 버전으로 업데이트해 주세요.</p>' : ''}
    <div class="row wrap">
      ${linked ? `<button type="button" class="btn" data-act="again">${icon('inbox')}지금 가져오기</button>` : ''}
      <button type="button" class="btn ${linked ? 'ghost' : ''}" data-act="pick">${linked ? '파일 다시 고르기' : '헬리오스 파일 고르기'}</button>
      ${linked ? '<button type="button" class="btn ghost" data-act="off">연결 끊기</button>' : ''}
    </div>
    <div class="row end"><button value="cancel" class="btn ghost">닫기</button></div>`, (form) => {
    const run = async (btn, fn) => {
      const label = btn.innerHTML;
      btn.disabled = true;
      btn.textContent = '읽는 중…';
      try {
        const r = await fn();
        if (r) return openHeliosIn(r);
      } catch (e) {
        toast(e.message || '헬리오스 파일을 읽지 못했어요.', 5000);
        return openHeliosIn(); // 연결 상태가 바뀌었을 수 있어 다시 그린다
      }
      btn.disabled = false;
      btn.innerHTML = label;
      return null;
    };
    form.querySelector('[data-act="again"]')?.addEventListener('click', (e) => run(e.currentTarget, () => refreshHelios({ force: true })));
    form.querySelector('[data-act="pick"]').onclick = (e) => run(e.currentTarget, async () => {
      const file = native ? await NATIVE.pickFile(HELIOS_KEY) : await chooseWebFile();
      if (!file) return null;
      try {
        const r = await applyHelios(file);
        if (native) setHeliosMeta({ linked: true, name: file.name });
        return r;
      } catch (err) {
        // 다른 파일을 골랐으면 기억하지 않는다
        if (native) {
          await NATIVE.forgetPicked(HELIOS_KEY).catch(() => {});
          setHeliosMeta({ linked: false });
        }
        throw err;
      }
    });
    form.querySelector('[data-act="off"]')?.addEventListener('click', async () => {
      await NATIVE.forgetPicked(HELIOS_KEY).catch(() => {});
      setHeliosMeta(null);
      openHeliosIn();
      toast('연결을 끊었어요. 이미 가져온 메뉴는 식단표에 그대로 있어요.', 3500);
    });
  });
}

function slotName(key) {
  const [dk, mk] = key.split('-');
  return `${M.DAYS.find((d) => d.key === dk).label} ${M.MEALS.find((m) => m.key === mk).label}`;
}

function editSlot(start, key) {
  const s = store.get();
  const slot = M.getSlot(M.getWeek(s, start), key);
  const servings = K.slotServings(s, slot);
  const waiting = s.memos.filter((m) => m.status === 'waiting');
  const others = M.DAYS.flatMap((d) => M.MEALS.filter((m) => s.settings.visibleMeals.includes(m.key)).map((m) => M.slotKey(d.key, m.key))).filter((k) => k !== key);
  const info = (d) => {
    const n = d.leftover ? null : dishNutri(s, d, servings);
    return [d.leftover ? '남은 음식' : K.ROLES[d.role], d.helios ? '헬리오스에서' : '', d.minutes ? `${d.minutes}분` : '', n?.kcal ? `1인분 약 ${n.kcal.toLocaleString('ko-KR')}kcal` : '', d.prepped ? `${M.formatMonthDay(d.prepped)} 미리 만듦${d.frozen ? '(냉동)' : ''}` : '', d.cookedAt && !d.prepped ? `${M.formatMonthDay(d.cookedAt)} ${d.leftover ? '먹음' : '만듦'}${d.record ? '(헬리오스 기록)' : ''}` : '', d.rating === 'good' ? '좋았어요' : d.rating === 'bad' ? '별로였어요' : ''].filter(Boolean).join(' · ');
  };
  openDialog(`
    <h2>${slotName(key)} <small>${M.weekLabel(start)}</small></h2>
    ${isOut(slot) ? `<p class="notice">헬리오스에 '${esc(slot.out)}'(으)로 적혀 있어서 요리하지 않는 끼니로 뒀어요. 요리하려면 아래에 메뉴를 적어 주세요.</p>` : ''}
    <label class="check"><input type="checkbox" name="cook" ${slot.cook ? 'checked' : ''}> 이 끼니에 요리해요</label>
    ${slot.dishes.length ? `<ul class="dish-list">${slot.dishes.map((d) => `<li class="${d.cookedAt ? 'done' : ''}">
      <div><b>${esc(d.name)}</b>${info(d) ? `<small class="muted">${esc(info(d))}</small>` : ''}</div>
      <div class="row"><button type="button" class="btn small" data-recipe="${d.id}">${d.leftover ? '보기' : '레시피'}</button>
      <button type="button" class="btn ghost small ${d.locked ? 'on' : ''}" data-lock="${d.id}" aria-pressed="${d.locked ? 'true' : 'false'}">${icon('lock')}${d.locked ? '고정됨' : '고정'}</button></div></li>`).join('')}</ul>` : ''}
    <label>메뉴 <small class="muted">한 줄에 하나 · 직접 적은 메뉴는 식단 계획 때 AI가 그대로 두고 재료·레시피를 채워요</small><textarea name="dishes" rows="3" placeholder="김치찌개&#10;계란말이">${esc(slot.dishes.map((d) => d.name).join('\n'))}</textarea></label>
    ${waiting.length ? `<div class="pick"><p class="small muted">메모함에서 넣기</p><div class="chips">${waiting.map((m) => `<button type="button" class="chip add" data-memo="${m.id}">${icon('plus')}${esc(m.dish || m.title)}</button>`).join('')}</div></div>` : ''}
    <div class="grid2">
      <label>이 끼니 인원<input name="servings" type="number" min="1" max="20" value="${servings}"></label>
      <label>다른 칸과 바꾸기<select name="swap"><option value="">바꾸지 않음</option>${others.map((k) => `<option value="${k}">${slotName(k)}</option>`).join('')}</select></label>
    </div>
    <div class="ai-box">
      <label>AI로 다른 메뉴 받기 <small class="muted">바라는 것이 있으면 적어요</small><input name="wish" placeholder="매콤한 거, 생선 요리, 15분 안에"></label>
      <button type="button" class="btn ghost" data-act="reroll">${icon('spark')}다른 메뉴로 바꾸기</button>
      <p class="muted small">고정한 요리는 그대로 두고 나머지만 바꿔요.</p>
    </div>
    <div class="row end">
      <button value="cancel" class="btn ghost">닫기</button>
      <button type="button" class="btn" data-act="save">저장</button>
    </div>`, (form, close) => {
    const picked = new Set();
    form.querySelectorAll('[data-memo]').forEach((b) => {
      b.onclick = () => {
        const memo = s.memos.find((m) => m.id === b.dataset.memo);
        const ta = form.elements.dishes;
        ta.value = (ta.value.trim() ? `${ta.value.trim()}\n` : '') + (memo.dish || memo.title);
        form.elements.cook.checked = true;
        picked.add(memo.id);
        b.disabled = true;
      };
    });
    form.querySelectorAll('[data-lock]').forEach((b) => {
      b.onclick = () => {
        store.update((st) => K.toggleLock(st, start, key, b.dataset.lock));
        const on = K.findDish(store.get(), start, key, b.dataset.lock)?.locked;
        b.classList.toggle('on', !!on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.innerHTML = `${icon('lock')}${on ? '고정됨' : '고정'}`;
      };
    });
    // 적은 내용을 저장한다. 닫지 않고 다른 일을 할 때도 쓴다.
    const save = () => {
      const f = new FormData(form);
      const names = String(f.get('dishes') || '').split('\n').map((x) => x.trim()).filter(Boolean);
      const cur = M.getSlot(M.getWeek(store.get(), start), key).dishes;
      const dishes = names.map((name) => {
        const keep = cur.find((d) => d.name === name);
        if (keep) return keep;
        const memo = s.memos.find((m) => picked.has(m.id) && (m.dish || m.title) === name);
        return { id: M.uid('dish'), name, ...(memo ? { memoId: memo.id } : {}) };
      });
      const n = Math.max(1, Math.round(Number(f.get('servings')) || 1));
      store.update((st) => {
        let next = M.setSlot(st, start, key, {
          cook: f.get('cook') === 'on' || dishes.length > 0,
          dishes,
          ...(n !== st.settings.people || slot.servings ? { servings: n } : {}),
        });
        next = { ...next, memos: next.memos.map((m) => (picked.has(m.id) && dishes.some((d) => d.memoId === m.id) ? { ...m, status: 'planned' } : m)) };
        const swap = f.get('swap');
        if (swap) next = M.swapSlots(next, start, key, swap);
        return next;
      });
      return f.get('swap');
    };
    form.querySelectorAll('[data-recipe]').forEach((b) => {
      b.onclick = () => openRecipe(start, key, b.dataset.recipe);
    });
    form.querySelector('[data-act="reroll"]').onclick = async (e) => {
      if (save()) {
        close();
        return toast('칸을 바꿔서 저장했어요. 바뀐 칸을 다시 눌러 주세요.');
      }
      const wish = String(form.elements.wish.value || '').trim();
      const draft = await runAI(e.currentTarget, () => AI.rerollSlotAI(store.get(), start, key, wish, today()));
      if (!draft) return;
      store.update((st) => K.applyDraft(st, start, draft, [key], { keepMine: false }));
      editSlot(start, key);
      toast(`${slotName(key)} 메뉴를 바꿨어요.`);
    };
    form.querySelector('[data-act="save"]').onclick = () => {
      save();
      close();
    };
  });
}

// ---------- 레시피 ----------

const HAVE_LABEL = { yes: '집에 있음', some: '조금 모자람', no: '사야 함', staple: '기본 양념' };

function recipeSources(recipe) {
  const list = recipe?.sources?.length ? recipe.sources : recipe?.source ? [{ url: recipe.source, title: '메모에 남긴 원래 링크', memo: true }] : [];
  return list.filter((x) => /^https?:\/\//i.test(String(x.url || '')));
}

// 요리 완료: 재고를 빼고 무엇을 뺐는지 한 줄로 알려 준다.
function cookAndReport(start, key, dishId, servings) {
  let result;
  store.update((st) => {
    result = K.cookDish(st, start, key, dishId, today(), servings);
    return result.state;
  });
  const parts = [];
  if (result.used.length) parts.push(`재고에서 뺐어요: ${result.used.join(', ')}.`);
  if (result.unknown.length) parts.push(`양을 몰라 그대로 둔 것: ${result.unknown.join(', ')}.`);
  if (result.missing.length) parts.push(`냉장고에 없거나 모자랐던 것: ${result.missing.join(', ')}.`);
  if (!parts.length) parts.push('뺄 재료 정보가 없어 완료 표시만 했어요.');
  return parts.join(' ');
}

// 대표 사진(출처 사진 또는 유튜브 썸네일). 다른 사이트 사진은 주소로만 보여 주고 출처를 적는다.
function coverHtml(recipe) {
  const c = MEDIA.coverOf(recipe);
  if (!c) return '';
  const v = recipe.video;
  if (c.video) {
    return `<a class="cover video" href="${esc(v.url)}" target="_blank" rel="noopener noreferrer"><img loading="lazy" referrerpolicy="no-referrer" alt="" src="${esc(c.src)}" onerror="this.parentNode.remove()">${icon('play', 'play')}<span>${esc(v.title || '유튜브 영상')}</span></a>`;
  }
  return `<figure class="cover"><img loading="lazy" referrerpolicy="no-referrer" alt="${esc(recipe.name)} 완성 사진" src="${esc(c.src)}" onerror="this.closest('figure').remove()">
    <figcaption>사진 출처: ${c.page ? `<a href="${esc(c.page)}" target="_blank" rel="noopener noreferrer">${esc(c.credit)}</a>` : esc(c.credit)}</figcaption></figure>
    ${v ? `<a class="video-row" href="${esc(v.url)}" target="_blank" rel="noopener noreferrer"><img loading="lazy" referrerpolicy="no-referrer" alt="" src="${esc(MEDIA.youtubeThumb(v.id, 'mqdefault'))}" onerror="this.remove()">${icon('play', 'tiny')}<span>${esc(v.title || '유튜브 영상')}</span></a>` : ''}`;
}

// 한 단계의 사진과 영상 구간 버튼(누르면 위쪽 영상이 그 구간으로 옮겨 간다)
function stepMediaHtml(recipe, i, { seekChip = true } = {}) {
  const img = recipe.stepImages?.[i];
  const t = PLAYER.seekFor(recipe.stepTimes, i);
  const v = recipe.video;
  return `${img ? `<img class="step-img" loading="lazy" referrerpolicy="no-referrer" alt="${i + 1}단계 사진" src="${esc(img)}" onerror="this.remove()">` : ''}
    ${seekChip && v && t != null ? `<button type="button" class="chip vid" data-seek="${t}" data-step="${i}">${icon('play', 'tiny')}영상 ${MEDIA.formatTime(t)}부터</button>` : ''}`;
}

// 레시피 영상 자리(앱 안에서 재생). 한 번 띄우면 단계를 눌러도 끊기지 않고 그 구간으로만 옮긴다.
function videoPanelHtml(recipe, { label = '영상 보며 따라 하기' } = {}) {
  const v = recipe?.video;
  if (!v?.id) return '';
  const timed = PLAYER.hasStepTimes(recipe);
  return `<div class="step-player" data-vid="${esc(v.id)}">
    <div class="vid-box"></div>
    <div class="row wrap vid-ctl"><button type="button" class="btn ghost small" data-play>${icon('play', 'tiny')}${esc(label)}</button>
      <a class="small" href="${esc(v.url)}" target="_blank" rel="noopener noreferrer">유튜브에서 열기</a></div>
    <p class="muted small vid-note">${timed ? '단계를 누르면 영상이 그 장면으로 옮겨 가요.' : '이 영상은 단계별 구간을 아직 몰라요. 처음부터 재생돼요.'}</p>
  </div>`;
}

function stepsHtml(recipe) {
  const credit = recipe.stepImages?.some(Boolean) ? MEDIA.hostOf(recipe.imagePage || recipe.stepImages.find(Boolean)) : '';
  return `<h3>만드는 순서</h3>${videoPanelHtml(recipe)}<ol class="steps">${recipe.steps.map((x, i) => `<li data-li="${i}"><p>${esc(x)}</p>${stepMediaHtml(recipe, i)}</li>`).join('')}</ol>
    ${credit ? `<p class="muted small">단계 사진 출처: ${esc(credit)}</p>` : ''}`;
}

// 레시피 창 아래쪽(대체 재료·순서·요령·출처)
function recipeDetailHtml(recipe) {
  const sources = recipeSources(recipe);
  return `${recipe?.substitutes?.length ? `<h3>없으면 이걸로</h3><ul class="plain">${recipe.substitutes.map((x) => `<li>${esc(x.missing)} 대신 ${esc(x.use)}</li>`).join('')}</ul>` : ''}
    ${recipe ? stepsHtml(recipe) : ''}
    ${recipe?.tips?.length ? `<h3>요령</h3><ul class="plain">${recipe.tips.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${sources.length ? `<h3>${recipe?.web ? '찾은 곳' : '원래 링크'}</h3><ul class="plain sources">${sources.map((x) => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.title || x.url)}</a></li>`).join('')}</ul>` : ''}
    ${recipe?.searchHtml ? `<iframe class="search-chips" title="구글 검색 추천" sandbox="allow-popups allow-popups-to-escape-sandbox" srcdoc="${esc(`<base target="_blank">${recipe.searchHtml}`)}"></iframe>` : ''}
    ${recipe ? `<p class="muted small">${recipe.web ? '웹에서 찾은 레시피를 AI가 인분에 맞게 정리했어요. 출처와 다를 수 있으니 간과 익힘은 맛보며 맞춰 주세요.' : recipe.fellBack ? '웹 검색이 안 돼서 AI가 직접 쓴 레시피예요. 간과 익힘은 맛보며 맞춰 주세요.' : 'AI가 만든 레시피예요. 간과 익힘은 맛보며 맞춰 주세요.'}</p>` : ''}`;
}

// 레시피 창의 영상: 처음 누를 때 띄우고, 그 뒤로는 같은 플레이어를 단계 구간으로만 옮긴다.
// 재생 중에는 지금 나오는 단계를 표시한다.
function bindVideos(root, recipe) {
  const panel = root.querySelector('.step-player');
  if (!panel || !recipe?.video?.id) return null;
  const box = panel.querySelector('.vid-box');
  let player = null;
  const mark = (i) => {
    root.querySelectorAll('[data-li]').forEach((li) => li.classList.toggle('now', Number(li.dataset.li) === i));
  };
  const open = (t = 0) => {
    if (!player) {
      player = PLAYER.mountPlayer(box, {
        id: recipe.video.id,
        start: t,
        native: NATIVE.isNative(),
        onTime: (sec) => mark(PLAYER.stepAt(recipe.stepTimes, sec)),
        onError: () => {
          const note = panel.querySelector('.vid-note');
          if (note) note.textContent = '이 영상은 앱 안에서 틀 수 없어요. 유튜브에서 열어 주세요.';
        },
      });
      const btn = panel.querySelector('[data-play]');
      if (btn) btn.hidden = true;
      panel.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    } else player.seek(t);
  };
  panel.querySelector('[data-play]')?.addEventListener('click', () => open(PLAYER.seekFor(recipe.stepTimes, 0) ?? 0));
  // 대표 사진이 영상 썸네일이면 눌렀을 때 유튜브로 나가지 않고 여기서 튼다
  root.querySelectorAll('.cover.video').forEach((a) => {
    a.onclick = (e) => {
      e.preventDefault();
      open(PLAYER.seekFor(recipe.stepTimes, 0) ?? 0);
    };
  });
  root.querySelectorAll('[data-seek]').forEach((b) => {
    b.onclick = () => {
      open(Number(b.dataset.seek) || 0);
      mark(Number(b.dataset.step));
    };
  });
  return { get player() { return player; }, open };
}

// 레시피를 다시 찾을 때 보관함 표시·만든 횟수는 그대로 둔다(같은 레시피를 쓰는 다른 끼니도 같이 바뀜)
function keepRecipeIdentity(made, old) {
  if (!old) return made;
  return { ...made, id: old.id, createdAt: old.createdAt, ...(old.saved ? { saved: true } : {}), ...(old.cookedCount ? { cookedCount: old.cookedCount, lastCookedAt: old.lastCookedAt } : {}) };
}

function openRecipe(start, key, dishId, opts = {}) {
  const t = today();
  let s = store.get();
  const dish = K.findDish(s, start, key, dishId);
  if (!dish) return;
  if (dish.leftover) return openLeftoverDish(start, key, dish, opts);
  let recipe = dish.recipeId ? s.recipes[dish.recipeId] : null;
  if (!recipe) {
    const old = K.findRecipeByName(s, dish.name);
    if (old) {
      store.update((st) => K.attachRecipe(st, start, key, dishId, old).state);
      s = store.get();
      recipe = old;
    }
  }
  const cur = K.findDish(s, start, key, dishId);
  const slot = M.getSlot(M.getWeek(s, start), key);
  const servings = opts.servings || K.slotServings(s, slot);
  const list = recipe
    ? K.markHave(s, recipe.ingredients.map((i) => ({ ...i, qty: i.qty == null ? null : Math.round((i.qty * servings) / (recipe.servings || servings) * 100) / 100 })), t)
    : K.markHave(s, K.dishIngredients(s, cur, servings), t);
  const need = list.filter((i) => i.have === 'no' || i.have === 'some').length;
  const nutri = dishNutri(s, cur, servings);
  const web = s.settings.webRecipe !== false;
  const genLabel = web ? (recipe ? '웹에서 다시 찾기' : '웹에서 레시피 찾기') : (recipe ? '레시피 다시 만들기' : 'AI 레시피 만들기');
  openDialog(`
    <h2>${esc(cur.name)} <small>${slotName(key)}</small></h2>
    ${opts.notice ? `<p class="notice">${esc(opts.notice)}</p>` : ''}
    ${recipe ? coverHtml(recipe) : ''}
    <div class="row between">
      <div class="stepper"><button type="button" class="icon-btn" data-srv="-1" aria-label="한 인분 줄이기">−</button><b>${servings}인분</b><button type="button" class="icon-btn" data-srv="1" aria-label="한 인분 늘리기">+</button></div>
      <span class="muted small">${recipe?.minutes || cur.minutes ? `${recipe?.minutes || cur.minutes}분` : ''}</span>
      ${recipe ? `<button type="button" class="chip ${recipe.saved ? 'on' : ''}" data-act="keep">${recipe.saved ? '★ 보관함에 있음' : '☆ 보관함에 저장'}</button>` : ''}
    </div>
    ${nutri?.kcal ? `<p class="small nutri">1인분 ${esc(N.formatNutrition(nutri))} <small class="muted">${nutri.source === 'ai' ? 'AI 대략치' : '재료로 어림한 값'}${nutri.unknown?.length ? `, ${esc(nutri.unknown.slice(0, 3).join(', '))} 빼고` : ''}</small></p>` : ''}
    ${cur.prepped ? `<p class="muted small">${M.formatMonthDay(cur.prepped)}에 미리 만들어 ${cur.frozen ? '얼려 둔 음식이에요. 꺼내서 속까지 뜨겁게 데워요.' : '둔 음식이에요.'}</p>` : ''}
    ${cur.record ? `<p class="muted small">헬리오스에 '${esc(cur.record)}'(으)로 먹었다고 적혀 있어서 만든 것으로 표시했어요. 아니면 '완료 취소'를 눌러 주세요. 뺀 재고도 되돌려요.</p>` : ''}
    ${list.length ? `<h3>재료 ${need ? `<small class="muted">${need}개는 사야 해요</small>` : ''}</h3>
    <ul class="ing-list">${list.map((i) => `<li><span>${esc(i.name)} <small>${esc(M.formatQty(i))}</small></span><span class="have ${i.have}">${HAVE_LABEL[i.have]}</span></li>`).join('')}</ul>
    ${!recipe && cur.filled === 'table' ? `<p class="muted small">흔한 방법으로 어림한 재료예요. ${web ? '웹에서 레시피를 찾으면' : '레시피를 만들면'} 그 레시피 재료로 바뀌어요.</p>` : ''}`
    : `<p class="muted">아직 재료를 몰라요. ${web ? '웹에서 레시피를 찾으면' : '레시피를 만들면'} 재료와 순서가 나와요.</p>`}
    ${recipeDetailHtml(recipe)}
    ${cur.cookedAt ? `<div class="rate"><span>${M.formatMonthDay(cur.cookedAt)}에 만들었어요. 어땠어요?</span>
      <div class="row"><button type="button" class="chip ${cur.rating === 'good' ? 'on' : ''}" data-rate="good">좋았어요</button><button type="button" class="chip ${cur.rating === 'bad' ? 'on' : ''}" data-rate="bad">별로였어요</button></div></div>
      ${cur.leftAdded ? '<p class="muted small">남은 음식으로 적어 두었어요. 홈에서 다음 끼니에 넣을 수 있어요.</p>' : `<div class="row leftover-box"><label>남은 양<input name="left" type="number" min="0.5" max="20" step="0.5" value="1"></label><span>인분</span>
      <button type="button" class="btn ghost small" data-act="left">남은 음식으로 적기</button></div>`}` : ''}
    <div class="row end wrap">
      <button value="cancel" class="btn ghost">닫기</button>
      <button type="button" class="btn ghost" data-act="gen">${icon('spark')}${genLabel}</button>
      ${recipe && !cur.cookedAt ? `<button type="button" class="btn ghost" data-act="cookmode">${icon('timer')}요리 모드</button>` : ''}
      ${cur.cookedAt
        ? '<button type="button" class="btn ghost" data-act="uncook">완료 취소</button>'
        : `<button type="button" class="btn" data-act="cook">${icon('check')}요리 완료</button>`}
    </div>`, (form) => {
    form.querySelectorAll('[data-srv]').forEach((b) => {
      b.onclick = () => openRecipe(start, key, dishId, { servings: Math.max(1, servings + Number(b.dataset.srv)) });
    });
    bindVideos(form, recipe);
    form.querySelector('[data-act="keep"]')?.addEventListener('click', () => {
      store.update((st) => K.setRecipeSaved(st, recipe.id, !recipe.saved));
      openRecipe(start, key, dishId, { servings: opts.servings, notice: recipe.saved ? '보관함에서 뺐어요.' : '레시피 보관함에 넣었어요.' });
    });
    form.querySelectorAll('[data-rate]').forEach((b) => {
      b.onclick = () => {
        store.update((st) => K.rateDish(st, start, key, dishId, b.dataset.rate));
        openRecipe(start, key, dishId, { servings: opts.servings });
      };
    });
    form.querySelector('[data-act="gen"]').onclick = async (e) => {
      const made = await runAI(e.currentTarget, async () => {
        const st = store.get();
        const memo = cur.memoId ? st.memos.find((m) => m.id === cur.memoId) : null;
        const videoTitle = memo?.youtubeId ? memo.videoTitle || (await AI.youtubeTitle(memo.links[0])) : '';
        const r = await AI.dishRecipeAI(st, cur, servings, today(), undefined, { videoTitle });
        return checkRecipeMedia(r, st);
      });
      if (!made) return;
      store.update((st) => K.attachRecipe(st, start, key, dishId, keepRecipeIdentity(made, recipe)).state);
      openRecipe(start, key, dishId, { servings: opts.servings, notice: made.fellBack ? '웹 검색이 안 돼서 AI가 직접 쓴 레시피로 보여 드려요.' : '' });
    };
    form.querySelector('[data-act="cookmode"]')?.addEventListener('click', () => openCookMode(start, key, dishId, servings, 0));
    form.querySelector('[data-act="cook"]')?.addEventListener('click', () => {
      const notice = cookAndReport(start, key, dishId, servings);
      openRecipe(start, key, dishId, { servings: opts.servings, notice });
    });
    form.querySelector('[data-act="left"]')?.addEventListener('click', () => {
      const n = Number(form.elements.left?.value) || 1;
      store.update((st) => {
        const r = E.addLeftover(st, { name: cur.name, servings: n, role: cur.role, from: { start, key, dishId } }, today());
        return E.markDish(r.state, start, key, dishId, { leftAdded: true });
      });
      openRecipe(start, key, dishId, { servings: opts.servings, notice: `${cur.name} ${n}인분을 남은 음식으로 적었어요.` });
    });
    form.querySelector('[data-act="uncook"]')?.addEventListener('click', () => {
      const back = (cur.took || []).map((x) => x.item.name);
      store.update((st) => K.uncookDish(st, start, key, dishId));
      openRecipe(start, key, dishId, { servings: opts.servings, notice: back.length ? `완료를 취소하고 재고를 되돌렸어요: ${[...new Set(back)].join(', ')}.` : cur.record ? '완료를 취소했어요. 뺀 재고는 없었어요.' : '완료 표시만 풀었어요. 이미 뺀 재고는 냉장고에서 고쳐 주세요.' });
    });
  });
}

// 식단표에 넣은 남은 음식
function openLeftoverDish(start, key, dish, opts = {}) {
  const left = (store.get().leftovers || []).find((l) => l.id === dish.leftoverId);
  const st = left ? M.expiryStatus(left, today()) : null;
  openDialog(`
    <h2>${esc(dish.name)} <small>${slotName(key)}</small></h2>
    ${opts.notice ? `<p class="notice">${esc(opts.notice)}</p>` : ''}
    <p>남겨 둔 음식이에요${left ? ` (${M.formatMonthDay(left.madeAt)}에 만듦, ${left.servings}인분, ${st.label})` : ''}. 데워서 곁들이면 돼요.</p>
    <div class="row end wrap">
      <button value="cancel" class="btn ghost">닫기</button>
      ${dish.cookedAt ? '' : '<button type="button" class="btn ghost" data-act="drop">칸에서 빼기</button><button type="button" class="btn" data-act="eat">먹었어요</button>'}
    </div>`, (form, close) => {
    form.querySelector('[data-act="eat"]')?.addEventListener('click', () => {
      store.update((x) => E.eatLeftoverDish(K.cookDish(x, start, key, dish.id, today()).state, dish));
      close();
      toast('남은 음식 목록에서 뺐어요.');
    });
    form.querySelector('[data-act="drop"]')?.addEventListener('click', () => {
      store.update((x) => {
        const slot = M.getSlot(M.getWeek(x, start), key);
        return M.setSlot(x, start, key, { ...slot, dishes: slot.dishes.filter((d) => d.id !== dish.id) });
      });
      close();
      toast('칸에서 뺐어요. 남은 음식 목록에는 그대로 있어요.');
    });
  });
}

// ---------- 요리 모드 ----------

const cookUI = { timers: [], tick: null, wake: null, audio: null };

function beep() {
  try {
    const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Ctx) return;
    cookUI.audio = cookUI.audio || new Ctx();
    const ctx = cookUI.audio;
    [0, 0.45, 0.9].forEach((at) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.25, ctx.currentTime + at);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + at + 0.35);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + at);
      o.stop(ctx.currentTime + at + 0.36);
    });
  } catch {
    // 소리를 못 내도 진동·알림으로 알린다
  }
}

function timerDone(tm) {
  beep();
  navigator.vibrate?.([300, 150, 300, 150, 600]);
  toast(`${tm.label} 다 됐어요.`, 5000);
  // 앱에서는 끝나는 시각에 휴대폰 알림을 걸어 둔다. 화면을 보고 있으면 그 알림은 지운다.
  if (NATIVE.isNative()) {
    if (!globalThis.document?.hidden) NATIVE.cancelTimer(tm);
    return;
  }
  if (globalThis.document?.hidden && globalThis.Notification?.permission === 'granted') {
    navigator.serviceWorker?.ready.then((r) => r.showNotification('타이머 끝', { body: `${tm.dish} · ${tm.label}`, tag: `timer-${tm.id}`, icon: 'icons/icon-192.png' })).catch(() => {});
  }
}

function paintTimers() {
  const box = $('#cook-timers');
  const now = Date.now();
  for (const tm of cookUI.timers) {
    if (!tm.fired && tm.end <= now) {
      tm.fired = true;
      timerDone(tm);
    }
  }
  if (box) {
    box.innerHTML = cookUI.timers.map((tm) => `<div class="timer ${tm.fired ? 'done' : ''}"><span>${esc(tm.label)}</span><b>${tm.fired ? '끝!' : E.formatClock((tm.end - now) / 1000)}</b><button type="button" class="icon-btn" data-stop="${tm.id}" aria-label="타이머 끄기">×</button></div>`).join('');
    box.querySelectorAll('[data-stop]').forEach((b) => {
      b.onclick = () => {
        const gone = cookUI.timers.find((x) => x.id === b.dataset.stop);
        if (gone && !gone.fired) NATIVE.cancelTimer(gone);
        cookUI.timers = cookUI.timers.filter((x) => x.id !== b.dataset.stop);
        paintTimers();
      };
    });
  }
  if (!cookUI.timers.length && cookUI.tick) {
    clearInterval(cookUI.tick);
    cookUI.tick = null;
  }
}

function startTimer(seconds, label, dish) {
  if (cookUI.audio?.state === 'suspended') cookUI.audio.resume();
  const tm = { id: M.uid('tm'), label, dish, end: Date.now() + seconds * 1000, fired: false };
  cookUI.timers.push(tm);
  if (NATIVE.isNative()) NATIVE.scheduleTimer(tm);
  if (!cookUI.tick) cookUI.tick = setInterval(paintTimers, 1000);
  paintTimers();
}

async function keepAwake(on) {
  try {
    if (on && !cookUI.wake && navigator.wakeLock) cookUI.wake = await navigator.wakeLock.request('screen');
    if (!on && cookUI.wake) {
      await cookUI.wake.release();
      cookUI.wake = null;
    }
  } catch {
    cookUI.wake = null;
  }
}

// 요리 모드: 한 단계씩 크게 보여 준다. 레시피 영상이 있으면 위에 한 번만 띄워 두고,
// 이전·다음으로 단계를 옮기면 영상도 끊기지 않고 그 단계 구간으로 옮겨 간다.
function openCookMode(start, key, dishId, servings, step = 0) {
  const s = store.get();
  const dish = K.findDish(s, start, key, dishId);
  const recipe = dish?.recipeId ? s.recipes[dish.recipeId] : null;
  if (!recipe) return;
  const steps = recipe.steps;
  const clamp = (n) => Math.min(Math.max(0, n), steps.length - 1);
  let i = clamp(step);
  const factor = servings / (recipe.servings || servings);
  const ings = recipe.ingredients.map((x) => ({ ...x, qty: x.qty == null ? null : Math.round(x.qty * factor * 100) / 100 }));
  const video = recipe.video?.id ? recipe.video : null;
  const timed = PLAYER.hasStepTimes(recipe);
  let player = null;
  const stepHtml = (n) => {
    const timers = E.stepTimers(steps[n]);
    return `<div class="row between"><b>${esc(dish.name)} <small class="muted">${servings}인분</small></b><span class="muted">${n + 1} / ${steps.length}</span></div>
      <div class="bar"><i style="width:${Math.round(((n + 1) / steps.length) * 100)}%"></i></div>
      <p class="cook-step">${esc(steps[n])}</p>
      <div class="cook-media">${stepMediaHtml(recipe, n)}</div>
      ${video && timed && PLAYER.seekFor(recipe.stepTimes, n) == null ? '<p class="muted small">이 단계는 영상 구간을 몰라서 영상은 그대로 둬요.</p>' : ''}
      ${timers.length ? `<div class="row wrap">${timers.map((tm) => `<button type="button" class="btn ghost" data-timer="${tm.seconds}" data-label="${esc(tm.label)}">${icon('timer')}${esc(tm.label)} 재기</button>`).join('')}</div>` : ''}
      <div class="row between cook-nav">
        <button type="button" class="btn ghost" data-go="${n - 1}" ${n === 0 ? 'disabled' : ''}>${icon('left')}이전</button>
        ${n < steps.length - 1
          ? `<button type="button" class="btn" data-go="${n + 1}">다음${icon('right')}</button>`
          : `<button type="button" class="btn" data-act="done">${icon('check')}요리 완료</button>`}
      </div>`;
  };
  const videoHtml = video ? `<div class="cook-video"><div class="vid-box" id="cook-player"></div>
      <p class="muted small">${timed ? '이전·다음을 누르면 영상이 그 단계 장면으로 옮겨 가요.' : '이 영상은 단계별 구간을 아직 몰라요. 처음부터 재생돼요.'} <a href="${esc(video.url)}" target="_blank" rel="noopener noreferrer">유튜브에서 열기</a></p></div>` : '';
  const close = () => {
    keepAwake(false);
    player?.destroy();
    player = null;
  };
  openDialog(`
    <div class="cook-mode">
      ${videoHtml}
      <div id="cook-step" class="cook-step-box">${stepHtml(i)}</div>
      <div id="cook-timers" class="cook-timers"></div>
      <details><summary>재료 보기</summary><ul class="ing-list">${ings.map((x) => `<li><span>${esc(x.name)}</span><small>${esc(M.formatQty(x))}</small></li>`).join('')}</ul></details>
      <div class="row center"><button value="cancel" class="btn ghost small">요리 모드 닫기</button></div>
      <p class="muted small center">요리하는 동안 화면이 꺼지지 않게 해 둘게요. 타이머는 단계를 넘겨도 계속 돌아가요.</p>
    </div>`, (form) => {
    const box = form.querySelector('#cook-step');
    const bindStep = () => {
      box.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => go(Number(b.dataset.go)); });
      box.querySelectorAll('[data-seek]').forEach((b) => { b.onclick = () => player?.seek(Number(b.dataset.seek) || 0); });
      box.querySelectorAll('[data-timer]').forEach((b) => { b.onclick = () => startTimer(Number(b.dataset.timer), b.dataset.label, dish.name); });
      box.querySelector('[data-act="done"]')?.addEventListener('click', () => {
        close();
        const notice = cookAndReport(start, key, dishId, servings);
        openRecipe(start, key, dishId, { servings, notice });
      });
    };
    // 단계 화면만 새로 그리고 영상 자리는 그대로 둔다
    const go = (n) => {
      i = clamp(n);
      box.innerHTML = stepHtml(i);
      bindStep();
      const t = PLAYER.seekFor(recipe.stepTimes, i);
      if (player && t != null) player.seek(t);
    };
    if (video) {
      player = PLAYER.mountPlayer(form.querySelector('#cook-player'), {
        id: video.id,
        start: PLAYER.seekFor(recipe.stepTimes, i) ?? 0,
        native: NATIVE.isNative(),
        autoplay: false,
      });
    }
    bindStep();
    paintTimers();
  }, { cls: 'full', onClose: close });
  keepAwake(true);
}

// ---------- 메모 ----------

function renderMemo(s) {
  const list = s.memos
    .filter((m) => ui.memoFilter === 'all' || m.status === ui.memoFilter)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  const count = (k) => s.memos.filter((m) => m.status === k).length;
  return `
    <section class="card">
      <h2>먹고 싶은 것 적기</h2>
      <textarea id="memo-text" rows="3" placeholder="마파두부 먹고 싶다&#10;유튜브 링크를 붙여 넣어도 돼요">${esc(ui.memoDraft || '')}</textarea>
      <div class="row end"><button type="button" class="btn" id="memo-add">적기</button></div>
      <p class="muted small">폰에서 유튜브 보다가 공유하기로 이 앱을 고르면 여기로 바로 들어와요(앱을 홈 화면에 설치했을 때).</p>
    </section>
    <div class="seg">
      ${[...M.MEMO_STATUS, { key: 'all', label: '전체' }].map((st) => `<button data-f="${st.key}" class="${ui.memoFilter === st.key ? 'on' : ''}">${st.label} ${st.key === 'all' ? s.memos.length : count(st.key)}</button>`).join('')}
    </div>
    <ul class="memos">${list.length ? list.map((m) => `
      <li class="memo">
        ${m.youtubeId ? `<a class="thumb" href="${esc(m.links[0])}" target="_blank" rel="noopener"><img loading="lazy" alt="" src="https://i.ytimg.com/vi/${encodeURIComponent(m.youtubeId)}/mqdefault.jpg">${icon('play', 'play')}</a>` : ''}
        <div class="body">
          <b>${esc(m.title)}</b>
          ${m.dish && m.dish !== m.title ? `<span class="small">요리: ${esc(m.dish)}</span>` : ''}
          ${m.ingredients?.length ? `<span class="small muted">주재료: ${esc(m.ingredients.join(', '))}</span>` : ''}
          ${m.links.filter((l) => !m.youtubeId || l !== m.links[0]).map((l) => `<a class="small" href="${esc(l)}" target="_blank" rel="noopener">${esc(l.length > 40 ? `${l.slice(0, 40)}…` : l)}</a>`).join('')}
          <div class="row">
            <select data-status="${m.id}" aria-label="상태">${M.MEMO_STATUS.map((st) => `<option value="${st.key}" ${st.key === m.status ? 'selected' : ''}>${st.label}</option>`).join('')}</select>
            ${m.status === 'waiting' ? `<button type="button" class="btn small" data-plan="${m.id}">식단에 넣기</button>` : ''}
            <button type="button" class="btn ghost small" data-edit="${m.id}">고치기</button>
            ${AI.hasKey(s.settings) && m.status === 'waiting' ? `<button type="button" class="btn ghost small" data-sum="${m.id}">${icon('spark')}${m.dish ? '다시 정리' : 'AI 정리'}</button>` : ''}
          </div>
        </div>
      </li>`).join('') : `<li class="empty">${s.memos.length ? '이 상태의 메모가 없어요.' : '먹고 싶은 메뉴나 유튜브에서 본 요리를 아무 때나 적어 두세요.'}</li>`}</ul>`;
}

bind.memo = () => {
  const ta = $('#memo-text');
  ta.oninput = () => { ui.memoDraft = ta.value; };
  $('#memo-add').onclick = () => {
    if (!ta.value.trim()) return toast('메모를 적어 주세요.');
    const memo = M.makeMemo(ta.value);
    ui.memoDraft = '';
    ui.memoFilter = 'waiting';
    store.update((s) => ({ ...s, memos: [memo, ...s.memos] }));
    toast('메모함에 넣었어요.');
    // 키가 있으면 요리 이름과 주재료를 뒤에서 뽑아 둔다(실패해도 메모는 남음).
    if (aiReady()) summarizeMemo(memo.id, null);
  };
  document.querySelectorAll('[data-sum]').forEach((b) => { b.onclick = (e) => summarizeMemo(b.dataset.sum, e.currentTarget); });
  document.querySelectorAll('.seg button').forEach((b) => { b.onclick = () => { ui.memoFilter = b.dataset.f; render(); }; });
  document.querySelectorAll('[data-status]').forEach((sel) => {
    sel.onchange = () => store.update((s) => ({ ...s, memos: s.memos.map((m) => (m.id === sel.dataset.status ? { ...m, status: sel.value } : m)) }));
  });
  document.querySelectorAll('[data-plan]').forEach((b) => { b.onclick = () => planMemo(b.dataset.plan); });
  document.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => editMemo(b.dataset.edit); });
};

async function summarizeMemo(memoId, btn) {
  const memo = store.get().memos.find((m) => m.id === memoId);
  if (!memo) return;
  const work = async () => {
    const title = memo.youtubeId ? await AI.youtubeTitle(memo.links[0]) : '';
    return { ...(await AI.memoInfoAI(store.get().settings, memo, title)), videoTitle: title };
  };
  const info = btn ? await runAI(btn, work) : await work().catch(() => null);
  if (!info) return;
  store.update((s) => ({
    ...s,
    memos: s.memos.map((m) => (m.id === memoId
      ? { ...m, dish: info.dish, ingredients: info.ingredients, ...(info.videoTitle ? { videoTitle: info.videoTitle } : {}), ...(m.title === '유튜브 영상' ? { title: info.dish } : {}) }
      : m)),
  }));
  if (btn) toast(`"${info.dish}"(으)로 정리했어요.`);
}

function planMemo(memoId) {
  const s = store.get();
  const memo = s.memos.find((m) => m.id === memoId);
  const thisWeek = M.weekStart(today());
  const weeks = [thisWeek, M.addDays(thisWeek, 7)];
  const meals = M.MEALS.filter((m) => s.settings.visibleMeals.includes(m.key));
  const pick = D.suggestSlot(s, today());
  openDialog(`
    <h2>식단에 넣기 <small>${esc(memo.title)}</small></h2>
    <label>주<select name="week">${weeks.map((w, i) => `<option value="${w}" ${w === pick.week ? 'selected' : ''}>${i ? '다음 주' : '이번 주'} (${M.weekLabel(w)})</option>`).join('')}</select></label>
    <div class="grid2">
      <label>요일<select name="day">${M.DAYS.map((d) => `<option value="${d.key}" ${d.key === pick.day ? 'selected' : ''}>${d.label}</option>`).join('')}</select></label>
      <label>끼니<select name="meal">${meals.map((m) => `<option value="${m.key}" ${m.key === pick.meal ? 'selected' : ''}>${m.label}</option>`).join('')}</select></label>
    </div>
    <p class="muted small">오늘부터 비어 있는 요리 칸 중 가장 가까운 칸을 골라 뒀어요.</p>
    <div class="row end"><button value="cancel" class="btn ghost">닫기</button><button type="button" class="btn" data-act="save">넣기</button></div>`, (form, close) => {
    form.querySelector('[data-act="save"]').onclick = () => {
      const f = new FormData(form);
      const week = f.get('week');
      const key = M.slotKey(f.get('day'), f.get('meal'));
      store.update((st) => M.addMemoToSlot(M.ensureWeek(st, week), week, key, memoId));
      close();
      toast(`${slotName(key)}에 넣었어요.`);
    };
  });
}

function editMemo(memoId) {
  const memo = store.get().memos.find((m) => m.id === memoId);
  openDialog(`
    <h2>메모 고치기</h2>
    <label>메뉴 이름<input name="title" required value="${esc(memo.title)}"></label>
    <label>원문<textarea name="text" rows="3">${esc(memo.text)}</textarea></label>
    <div class="row end">
      <button type="button" class="btn danger" data-act="del">지우기</button>
      <button value="cancel" class="btn ghost">닫기</button>
      <button type="button" class="btn" data-act="save">저장</button>
    </div>`, (form, close) => {
    form.querySelector('[data-act="save"]').onclick = () => {
      if (!form.reportValidity()) return;
      const f = new FormData(form);
      const parsed = M.makeMemo(f.get('text'));
      store.update((s) => ({
        ...s,
        memos: s.memos.map((m) => (m.id === memoId
          ? { ...m, title: String(f.get('title')).trim(), text: parsed.text, links: parsed.links, youtubeId: parsed.youtubeId }
          : m)),
      }));
      close();
    };
    form.querySelector('[data-act="del"]').onclick = () => {
      store.update((s) => ({ ...s, memos: s.memos.filter((m) => m.id !== memoId) }));
      close();
      toast('메모를 지웠어요.');
    };
  });
}

// ---------- 장보기 ----------

// 보고 있는 기간: 고른 것 → 저장된 목록의 기간 → 이번 주
function shopScopeOf(s) {
  return ui.shopScope || K.shoppingScope(s.shopping) || K.weekScope(M.weekStart(today()));
}

const isShown = (s, scope) => K.sameScope(K.shoppingScope(s.shopping), scope);

function renderShop(s) {
  const t = today();
  const scope = shopScopeOf(s);
  const thisWeek = M.weekStart(t);
  const weeks = [thisWeek, M.addDays(thisWeek, 7)].map(K.weekScope);
  const gone = scope.to < t; // 지난 목록
  const period = ui.shopPeriod || (!gone && !weeks.some((w) => K.sameScope(w, scope)));
  const has = isShown(s, scope);
  // 이 기간 목록이 아직 없어도 손으로 더한 것과 체크한 것은 보인다(계산하면 새 목록에 이어진다)
  const items = has ? s.shopping.items : K.keptItems(s.shopping);
  const checked = items.filter((i) => i.checked).length;
  const unknown = gone ? [] : [...new Set(K.dishesWithoutIngredients(s, scope, t).map((x) => x.dish.name))];
  const guessed = gone ? [] : K.guessedDishes(s, scope, t);
  const again = gone ? [] : E.repeatedDishes(s, scope, t);
  const groups = [...K.SECTIONS.map((g) => g.key), 'etc']
    .map((key) => ({ key, items: items.filter((i) => (i.section || 'etc') === key) }))
    .filter((g) => g.items.length);
  const cost = E.estimateCost(s, items.filter((i) => !i.checked));
  const bud = E.budgetStatus(s, thisWeek);
  const paid = E.weekPurchases(s, thisWeek);
  const totals = E.weeklyTotals(s, today(), 4);
  const maxTotal = Math.max(1, ...totals.map((x) => x.total));
  const money = `
    <section class="card money">
      <h3>이번 주 장보기 돈</h3>
      ${bud.level === 'none'
        ? `<p class="small">이번 주에 ${E.formatWon(bud.spent)} 썼어요. 설정에서 주간 예산을 정하면 남은 돈도 보여 드려요.</p>`
        : `<p class="small">예산 ${E.formatWon(bud.budget)} 중 ${E.formatWon(bud.spent)} 썼어요. ${bud.left >= 0 ? `${E.formatWon(bud.left)} 남았어요.` : `${E.formatWon(-bud.left)} 넘었어요.`}</p>
          <div class="bar ${bud.level}"><i style="width:${Math.min(100, bud.pct)}%"></i></div>`}
      ${cost.counted ? `<p class="muted small">아직 안 산 것 ${cost.of}개 중 값을 아는 ${cost.counted}개는 약 ${E.formatWon(cost.total)}이에요(지난번 산 값 기준).</p>` : ''}
      ${paid.length ? `<details><summary>이번 주 산 것 ${paid.length}건</summary><ul class="plain paid">${paid.map((p) => `<li><span>${M.formatMonthDay(p.date)} ${esc(p.name)}</span><span>${E.formatWon(p.price)} <button type="button" class="icon-btn" data-unpay="${p.id}" aria-label="${esc(p.name)} 지출 지우기">×</button></span></li>`).join('')}</ul></details>` : ''}
      ${totals.some((x) => x.total) ? `<div class="weeks">${totals.map((x) => `<div><i style="height:${Math.round((x.total / maxTotal) * 100)}%"></i><small>${M.formatMonthDay(x.week)}</small><small>${Math.round(x.total / 1000)}천</small></div>`).join('')}</div>` : ''}
      <p class="muted small">목록에 값을 적고 체크한 뒤 냉장고에 넣으면 지출로 적혀요. 영수증 사진으로 넣어도 돼요.</p>
    </section>`;
  return `
    <div class="seg">
      ${weeks.map((w, i) => `<button data-week="${w.from}" class="${!period && K.sameScope(w, scope) ? 'on' : ''}">${i ? '다음 주' : '이번 주'}</button>`).join('')}
      <button id="shop-period" class="${period ? 'on' : ''}">기간 정하기</button>
    </div>
    ${period ? `<section class="card">${periodInputs('shop', scope)}
      <div class="chips quick">${[[3, '오늘부터 3일'], [7, '일주일'], [14, '2주']].map(([n, name]) => `<button type="button" class="chip" data-days="${n}">${name}</button>`).join('')}</div></section>` : ''}
    <section class="card">
      <h2>${scopeLabel(scope)}</h2>
      <p class="small">${gone ? `지난 장보기 목록이에요. 새로 계산하면 이번 주 목록이 되고, 손으로 더한 것과 체크한 것은 남아요.` : has ? `${scope.from > t ? M.formatMonthDay(scope.from) : '오늘'}부터 ${M.formatMonthDay(scope.to)}까지 아직 안 만든 요리의 재료를 모으고, 냉장고에 있는 만큼 뺐어요. 식단을 바꿨으면 다시 계산해 주세요.` : `이 ${period ? '기간' : '주'} 장보기 목록이 아직 없어요. 식단표에 메뉴를 넣고 계산해 보세요.${items.length ? ' 아래는 앞 목록에서 손으로 더했거나 체크한 것이에요.' : ''}`}</p>
      ${unknown.length ? `<div class="notice"><p>이름만 있는 메뉴 ${unknown.length}개는 재료를 몰라서 살 것에 빠져 있어요: <b>${esc(unknown.join(', '))}</b></p>
        <div class="row"><button type="button" class="btn ${ui.filling ? 'busy' : ''}" id="shop-fill" ${ui.filling ? 'disabled' : ''}>${ui.filling ? 'AI가 재료를 찾는 중…' : `${icon('spark')}재료 한 번에 채우기`}</button><button type="button" class="btn ghost" id="shop-hand">직접 적기</button></div></div>` : ''}
      ${guessed.length ? `<p class="muted small">흔한 방법으로 어림한 메뉴: ${esc(guessed.join(', '))}. 식단표에서 그 메뉴의 레시피를 찾은 뒤 다시 계산하면 레시피 재료로 바뀌어요.</p>` : ''}
      ${again.length ? `<div class="notice"><p>여러 번 나오는 메뉴: ${again.map((g) => `<b>${esc(g.name)}</b> ${g.uses.length}번(${g.uses.map((u) => M.formatMonthDay(u.date)).join(', ')})`).join(', ')}</p>
        <div class="row"><button type="button" class="btn ghost" id="shop-batch">${icon('timer')}한 번에 만들기</button></div></div>` : ''}
      <div class="row"><button type="button" class="btn ${unknown.length ? 'ghost' : ''}" id="shop-calc">${gone ? '이번 주로 새로 계산' : `식단표로 ${has ? '다시 ' : ''}계산`}</button>${items.length ? '<button type="button" class="btn ghost" id="shop-copy">목록 복사</button>' : ''}</div>
    </section>
    <div class="row add-line"><input id="shop-text" placeholder="더 살 것: 우유 1개, 키친타월"><button type="button" class="btn ghost" id="shop-add">${icon('plus')}더하기</button></div>
    ${groups.length ? groups.map((g) => `
      <section class="card shop-group"><h3>${K.sectionLabel(g.key)}</h3>
        <ul class="shop-list">${g.items.map((i) => `<li class="${i.checked ? 'checked' : ''}">
          <label class="check"><input type="checkbox" data-buy="${i.id}" ${i.checked ? 'checked' : ''}>
            <span><b>${esc(i.name)}</b> ${i.qty != null ? `<small>${esc(M.formatQty(i))}</small>` : ''}
            ${i.dishes?.length || i.have ? `<small class="muted sub">${esc([i.dishes?.length ? i.dishes.join(', ') : '', i.have ? `집에 ${i.have}` : ''].filter(Boolean).join(' · '))}</small>` : ''}
            ${i.early ? `<small class="sub early">${esc(earlyText(i.early))}</small>` : ''}</span></label>
          <input class="price" inputmode="numeric" data-price="${i.id}" value="${i.price ? i.price.toLocaleString('ko-KR') : ''}" placeholder="${esc(lastPriceHint(s, i))}" aria-label="${esc(i.name)} 값(원)">
          <button type="button" class="icon-btn" data-del="${i.id}" aria-label="${esc(i.name)} 빼기">×</button></li>`).join('')}</ul>
      </section>`).join('') : `<p class="empty">${!has ? '' : unknown.length ? '재료를 채우면 살 것이 여기 나와요.' : '살 것이 없어요. 냉장고에 다 있어요.'}</p>`}
    ${checked ? `<div class="row center"><button type="button" class="btn" id="shop-stock">${icon('fridge')}체크한 ${checked}개 냉장고에 넣기</button></div>` : ''}
    ${money}`;
}

// 오늘 사면 쓸 날까지 못 가는 몫
function earlyText(e) {
  const part = e.qty != null ? ` ${M.formatQty(e)}` : '';
  return `${M.formatMonthDay(e.date)}부터 쓸${part} 몫은 ${e.freeze ? '사서 바로 냉동해요' : '그때 사는 게 나아요'}(냉장 ${e.days}일쯤)`;
}

function lastPriceHint(s, item) {
  const lp = E.lastPrice(s, item.name);
  return lp ? `지난번 ${Math.round(lp.price).toLocaleString('ko-KR')}` : '값(원)';
}

// 답이 너무 늦으면 기본 재료로 넘어간다
const patientFetch = (url, init) => fetch(url, { ...init, ...(globalThis.AbortSignal?.timeout ? { signal: AbortSignal.timeout(60000) } : {}) });

// 재료 없는 메뉴를 한 번에 채우고 살 것을 계산한다.
// 같은 이름의 예전 레시피 → AI(키가 있으면 한 번만 물음) → 기본 재료표. 그래도 모르는 메뉴는 직접 적게 한다.
async function fillShop(where) {
  if (ui.filling) return;
  const t = today();
  const scope = K.toScope(where);
  const names = (st) => K.dishesWithoutIngredients(st, scope, t);
  const before = new Set(names(store.get()).map((x) => x.dish.name));
  const rest = new Map();
  for (const x of names(K.fillFromRecipes(store.get(), scope, t).state)) {
    const n = K.normName(x.dish.name);
    if (!rest.has(n)) rest.set(n, { name: x.dish.name, servings: x.servings });
  }
  let fills = {};
  let trouble = '';
  if (rest.size && aiReady()) {
    ui.filling = true;
    render();
    try {
      fills = await AI.dishIngredientsAI(store.get(), [...rest.values()], t, patientFetch);
    } catch (e) {
      trouble = e instanceof AI.AIError ? e.message : 'AI 답을 받지 못했어요.';
      console.warn(e);
    }
    ui.filling = false;
  }
  for (const [n, d] of rest) {
    const list = fills[n] ? null : basicIngredients(d.name);
    if (list) fills[n] = { ingredients: list, servings: 1, from: 'table' };
  }
  // AI 를 기다리는 동안 고친 것이 있을 수 있어 지금 기록에서 아직 비어 있는 메뉴에만 넣는다
  store.update((st) => {
    const a = K.fillFromRecipes(st, scope, t).state;
    return K.refreshShopping(K.fillIngredients(a, scope, fills, t).state, scope, t);
  });
  const now = store.get();
  const left = new Set(names(now).map((x) => x.dish.name));
  const done = [...before].filter((n) => !left.has(n)).length;
  const buy = now.shopping.items.filter((i) => !i.checked).length;
  toast([trouble && `${trouble}${Object.keys(fills).length ? ' 대신 앱에 있는 기본 재료를 썼어요.' : ''}`, done ? `메뉴 ${done}개의 재료를 채웠어요. 살 것은 ${buy}개예요.` : '', left.size ? `${left.size}개는 재료를 몰라요.` : ''].filter(Boolean).join(' '), trouble ? 5000 : 3500);
  if (left.size && currentView().key === 'shop' && K.sameScope(shopScopeOf(now), scope) && !$('#dialog')?.open) openFillByHand(scope);
}

// 재료를 직접 적는 창(처음 보는 메뉴, 또는 우리 집 방식대로 적고 싶을 때)
function openFillByHand(where) {
  const scope = K.toScope(where);
  const list = [];
  for (const x of K.dishesWithoutIngredients(store.get(), scope, today())) {
    if (!list.some((d) => K.normName(d.name) === K.normName(x.dish.name))) list.push({ name: x.dish.name, servings: x.servings });
  }
  if (!list.length) return;
  openDialog(`
    <h2>재료 직접 적기</h2>
    <p class="muted small">쉼표로 나눠 적어요. 양을 몰라도 이름만 적으면 돼요. 비워 둔 메뉴는 그대로 둬요.</p>
    ${list.map((d, i) => `<label>${esc(d.name)} <small class="muted">${d.servings}인분</small><input name="dish${i}" placeholder="예: 돼지고기 300g, 양파 1개" autocomplete="off"></label>`).join('')}
    <div class="row end"><button value="cancel" class="btn ghost">닫기</button><button type="button" class="btn" data-act="save">넣고 계산하기</button></div>`, (form, close) => {
    const save = () => {
      const fills = {};
      list.forEach((d, i) => {
        const ingredients = M.parseIngredientLine(form.elements[`dish${i}`]?.value || '');
        if (ingredients.length) fills[K.normName(d.name)] = { ingredients, servings: d.servings, from: 'mine' };
      });
      const n = Object.keys(fills).length;
      if (!n) return toast('재료를 하나 이상 적어 주세요.');
      store.update((st) => K.refreshShopping(K.fillIngredients(st, scope, fills, today()).state, scope, today()));
      close();
      toast(`메뉴 ${n}개의 재료를 넣었어요. 살 것은 ${store.get().shopping.items.filter((x) => !x.checked).length}개예요.`, 3500);
    };
    form.querySelector('[data-act="save"]').onclick = save;
    // 엔터를 누르면 적은 것이 날아가지 않고 저장되게(창의 첫 버튼이 '닫기'라서)
    form.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.target.tagName !== 'INPUT' || e.isComposing) return;
      e.preventDefault();
      save();
    });
  });
}

bind.shop = (s) => {
  const scope = shopScopeOf(s);
  const show = (next, period) => {
    ui.shopScope = next;
    ui.shopPeriod = period;
    render();
  };
  document.querySelectorAll('[data-week]').forEach((b) => { b.onclick = () => show(K.weekScope(b.dataset.week), false); });
  $('#shop-period').onclick = () => {
    if (ui.shopPeriod) return;
    const saved = K.shoppingScope(s.shopping);
    // 전에 정해 둔 기간 목록이 있으면 그것을, 없으면 오늘부터 2주
    show(saved && !K.isWeekScope(saved) && saved.to >= today() ? saved : { from: today(), to: M.addDays(today(), 13) }, true);
  };
  for (const which of ['from', 'to']) {
    const input = $(`#shop-${which}`);
    if (input) input.onchange = () => show(cleanPeriod($('#shop-from').value, $('#shop-to').value, which), true);
  }
  document.querySelectorAll('[data-days]').forEach((b) => { b.onclick = () => show({ from: today(), to: M.addDays(today(), Number(b.dataset.days) - 1) }, true); });
  $('#shop-batch')?.addEventListener('click', () => openBatch({ from: scope.from > today() ? scope.from : today(), to: scope.to }));
  $('#shop-calc').onclick = () => {
    const next = scope.to < today() ? K.weekScope(M.weekStart(today())) : scope;
    ui.shopScope = next;
    store.update((st) => K.refreshShopping(st, next, today()));
    toast('장보기 목록을 새로 계산했어요.');
  };
  $('#shop-fill')?.addEventListener('click', () => fillShop(scope));
  $('#shop-hand')?.addEventListener('click', () => openFillByHand(scope));
  $('#shop-copy')?.addEventListener('click', async () => {
    const st = store.get();
    const text = [...K.SECTIONS.map((g) => g.key), 'etc'].map((key) => {
      const its = (isShown(st, scope) ? st.shopping.items : K.keptItems(st.shopping)).filter((i) => (i.section || 'etc') === key && !i.checked);
      return its.length ? `[${K.sectionLabel(key)}]\n${its.map((i) => `- ${i.name}${i.qty != null ? ` ${M.formatQty(i)}` : ''}`).join('\n')}` : '';
    }).filter(Boolean).join('\n\n');
    try {
      await copyText(text);
      toast('목록을 복사했어요.');
    } catch {
      toast('복사하지 못했어요.');
    }
  });
  $('#shop-add').onclick = () => {
    const text = $('#shop-text').value;
    if (!text.trim()) return toast('살 것을 적어 주세요.');
    store.update((st) => K.addShoppingItem(K.switchShopping(st, scope), text, M.weekStart(scope.from)));
  };
  document.querySelectorAll('[data-buy]').forEach((c) => {
    c.onchange = () => store.update((st) => ({ ...st, shopping: { ...st.shopping, items: st.shopping.items.map((i) => (i.id === c.dataset.buy ? { ...i, checked: c.checked } : i)) } }));
  });
  document.querySelectorAll('[data-del]').forEach((b) => {
    b.onclick = () => store.update((st) => ({ ...st, shopping: { ...st.shopping, items: st.shopping.items.filter((i) => i.id !== b.dataset.del) } }));
  });
  document.querySelectorAll('[data-price]').forEach((inp) => {
    inp.onchange = () => {
      const price = E.parsePrice(inp.value);
      store.update((st) => ({ ...st, shopping: { ...st.shopping, items: st.shopping.items.map((i) => (i.id === inp.dataset.price ? { ...i, price } : i)) } }));
    };
  });
  document.querySelectorAll('[data-unpay]').forEach((b) => {
    b.onclick = () => store.update((st) => E.removePurchase(st, b.dataset.unpay));
  });
  $('#shop-stock')?.addEventListener('click', () => {
    let count = 0;
    let paidN = 0;
    store.update((st) => {
      const pay = E.recordPurchases(st, (st.shopping?.items || []).filter((i) => i.checked), today());
      paidN = pay.count;
      const r = K.stockChecked(pay.state, today());
      count = r.count;
      return r.state;
    });
    toast(`${count}개를 냉장고에 넣었어요.${paidN ? ` 값 ${paidN}건은 지출에 적었어요.` : ''} 기한은 추정값이에요.`, 3500);
  });
};

// ---------- 식단 계획 ----------

// 식단 계획에서 보여 줄 '미리 적어 둔 메뉴'
function plannedList(s, start) {
  const list = K.userPlanned(s, start);
  if (!list.length) return '';
  return `<div class="planned"><p class="small"><b>미리 적어 둔 메뉴</b> <small class="muted">고른 칸에 있으면 AI가 그대로 두고 재료·레시피를 채워요</small></p>
    <ul class="plain">${list.map((x) => `<li><small class="muted">${x.day.label} ${x.meal.label}</small> ${esc(x.dish.name)}${x.dish.recipeId ? ' <small class="ok">레시피 있음</small>' : ''}</li>`).join('')}</ul></div>`;
}

const CHECKUP_STEPS = ['지난주 돌아보기', '냉장고 확인', '요리할 칸', '먹고 싶은 메뉴', 'AI 식단 짜기', '끝'];

// 계획하는 주가 이번 주면 이미 지난 날은 고르지 않는다.
function pastDays(target) {
  const t = today();
  return M.DAYS.filter((d, i) => M.addDays(target, i) < t).map((d) => d.key);
}

function checkupState(s) {
  const target = K.checkupTarget(today(), s.settings.checkupDay);
  if (!ui.checkup || ui.checkup.target !== target) {
    const past = pastDays(target);
    const keys = K.cookKeys(s, target).filter((k) => !past.some((d) => k.startsWith(d + '-')));
    ui.checkup = { step: 0, target, keys, memoIds: [], carry: [], carried: false };
    // AI 가 짜고 있거나 다 짠 식단이 있으면 그 단계로 바로
    const job = planner.get();
    if (job && job.target === target) ui.checkup = { ...ui.checkup, step: 4, keys: [...job.keys], memoIds: [...job.memoIds], carried: true };
  }
  return ui.checkup;
}

// 식단 계획 마지막 단계: AI 가 화면과 따로 식단·레시피를 짠다
function renderPlanJob(s, c) {
  const job = planner.get();
  const mine = job && job.target === c.target;
  const changed = mine && !sameKeys(job.keys, c.keys);
  if (!AI.hasKey(s.settings) && !(mine && job.status === 'done')) {
    return `<p>AI 키가 없어서 식단을 짤 수 없어요. <a href="#/settings">설정</a>에서 키를 넣으면 돼요.</p>
      <p class="muted small">지금은 고른 칸만 식단표에 표시하고 메뉴는 직접 적을 수 있어요.</p>
      <div class="row"><button type="button" class="btn" id="ck-manual">칸만 정하고 끝내기</button></div>`;
  }
  const planned = K.userPlanned(s, c.target, c.keys);
  const mineNames = new Set(planned.map((x) => K.normName(x.dish.name)));
  const intro = `${planned.length ? `<p class="notice">미리 적어 둔 메뉴 ${planned.length}개(${esc(planned.slice(0, 4).map((x) => x.dish.name).join(', '))}${planned.length > 4 ? ' 등' : ''})는 그대로 두고, 재료·장볼 것·레시피를 채워요.</p>` : ''}<p>요리할 칸 ${c.keys.length}개, 꼭 넣을 메뉴 ${c.memoIds.length}개로 식단을 짜고, 메뉴마다 ${s.settings.webRecipe === false ? '레시피' : '웹·유튜브에서 레시피와 사진·영상'}도 찾아 둬요. 냉장고에서 기한이 가까운 재료를 먼저 쓰고, 재료를 여러 끼니에 나눠 쓰게 해요.</p>
    <p class="muted small">몇 분 걸려요. 다른 화면을 보거나 다른 앱을 써도 되고, 다 짜지면 알림으로 알려 드려요.</p>`;
  if (!mine || (changed && job.status !== 'running')) {
    return `${changed ? '<p class="notice">요리할 칸이나 메뉴를 바꿨어요. 다시 짜 주세요.</p>' : ''}${intro}
      <div class="row center"><button type="button" class="btn big" id="ck-draft">${icon('spark')}AI로 식단 짜기</button></div>`;
  }
  const total = job.recipeTotal || 0;
  const done = Object.keys(job.recipes || {}).length + (job.failed || []).length;
  const draftList = job.draft ? `${job.draft.note ? `<p class="notice">${esc(job.draft.note)}</p>` : ''}
    <ul class="draft">${job.draft.slots.map((x) => `<li><small class="muted">${slotName(x.slot)}</small>
      <div>${x.dishes.map((d) => { const r = job.recipes?.[K.normName(d.name)]; const cv = r && MEDIA.coverOf(r); return `<span class="dish-chip">${cv ? `<img alt="" loading="lazy" referrerpolicy="no-referrer" src="${esc(cv.src)}" onerror="this.remove()">` : ''}${esc(d.name)}${d.role ? ` <small>${K.ROLES[d.role]}</small>` : ''}${d.minutes ? ` <small>${d.minutes}분</small>` : ''}${d.memoId ? ' <small>메모</small>' : ''}${mineNames.has(K.normName(d.name)) ? ' <small>미리 적음</small>' : ''}${r ? ` <small class="ok">레시피${r.video ? '·영상' : ''}</small>` : ''}</span>`; }).join('')}</div></li>`).join('')}</ul>` : '';
  if (job.status === 'running') {
    return `<div class="plan-progress"><span class="spin" aria-hidden="true"></span><div><b>${esc(progressText(job))}</b>
        <small class="muted">다른 화면이나 다른 앱을 써도 계속 짜요. 다 되면 알려 드릴게요.</small></div></div>
      ${job.draft && total ? `<div class="bar plan-bar"><i style="width:${Math.round((done / total) * 100)}%"></i></div>` : ''}
      ${draftList}
      <div class="row center"><button type="button" class="btn ghost" id="ck-stop">멈추기</button></div>`;
  }
  if (job.status === 'error') {
    return `<p class="notice warn">${esc(job.error || '식단을 짜지 못했어요.')}</p>
      <div class="row center"><button type="button" class="btn" id="ck-draft">${icon('spark')}다시 짜기</button></div>`;
  }
  const failed = job.failed || [];
  return `${draftList}
    ${failed.length ? `<p class="muted small">레시피를 못 찾은 메뉴: ${esc(failed.join(', '))}. 식단표에서 그 칸을 눌러 다시 찾을 수 있어요.${job.warning ? ` (${esc(job.warning)})` : ''}</p>` : ''}
    <p class="muted small">넣으면 고른 칸에서 고정했거나 직접 적어 둔 메뉴는 남고, 나머지만 바뀌어요. 찾은 레시피도 같이 들어가요. 넣은 뒤에도 칸마다 고정하거나 다른 메뉴로 바꿀 수 있어요.</p>
    <div class="row center"><button type="button" class="btn ghost" id="ck-draft">${icon('spark')}다시 짜기</button><button type="button" class="btn" id="ck-apply">식단표에 넣기</button></div>`;
}

function renderCheckup(s) {
  const c = checkupState(s);
  const t = today();
  const review = M.addDays(c.target, -7);
  let body = '';
  if (c.step === 0) {
    const list = K.weekDishes(s, review).filter((x) => M.getSlot(M.getWeek(s, review), x.key).cook);
    body = `<p>${M.weekLabel(review)}에 먹은 메뉴를 돌아봐요. 평가는 다음 식단을 짤 때 써요.</p>
      ${list.length ? `<ul class="review">${list.map((x) => `<li>
        <div><small class="muted">${x.day.label} ${x.meal.label}</small> <b>${esc(x.dish.name)}</b>${x.dish.cookedAt ? ' <small class="muted">만듦</small>' : ''}</div>
        <div class="row"><button type="button" class="chip ${x.dish.rating === 'good' ? 'on' : ''}" data-rate="${x.key}|${x.dish.id}|good">좋았어요</button>
        <button type="button" class="chip ${x.dish.rating === 'bad' ? 'on' : ''}" data-rate="${x.key}|${x.dish.id}|bad">별로였어요</button>
        ${!x.dish.cookedAt ? `<label class="check small"><input type="checkbox" data-carry="${esc(x.dish.name)}" ${c.carry.includes(x.dish.name) ? 'checked' : ''} ${c.carried ? 'disabled' : ''}> 못 먹었어요, 메모함에 다시</label>` : ''}</div></li>`).join('')}</ul>`
        : '<p class="muted">지난주에 적어 둔 메뉴가 없어요. 다음으로 넘어가세요.</p>'}`;
  } else if (c.step === 1) {
    const list = M.sortByExpiry(s.ingredients, t);
    body = `<p>다 쓴 재료는 빼 주세요. 새로 산 것은 <a href="#/fridge">냉장고</a>에서 넣을 수 있어요. 기한이 가까운 재료를 AI가 먼저 써요.</p>
      ${list.length ? `<ul class="items">${list.map((i) => { const st = M.expiryStatus(i, t); return `<li class="row between"><span>${esc(i.name)} <small>${esc(M.formatQty(i))}</small> <span class="exp ${st.level}">${st.label}</span></span><button type="button" class="btn ghost small" data-used="${i.id}">다 썼어요</button></li>`; }).join('')}</ul>`
        : '<p class="muted">냉장고가 비어 있어요. 재료를 적어 두면 AI가 있는 재료로 식단을 짜요.</p>'}`;
  } else if (c.step === 2) {
    const meals = M.MEALS.filter((m) => s.settings.visibleMeals.includes(m.key));
    const past = pastDays(c.target);
    body = `<p>${M.weekLabel(c.target)}에 요리할 끼니를 골라요. 고른 칸만 AI가 채워요.${past.length ? ' 이미 지난 날은 그대로 둬요.' : ''}</p>
      <table class="slotpick"><thead><tr><th></th>${meals.map((m) => `<th>${m.label}</th>`).join('')}</tr></thead><tbody>
      ${M.DAYS.map((d, i) => { const gone = past.includes(d.key); return `<tr${gone ? ' class="muted"' : ''}><th>${d.label}<small>${M.formatMonthDay(M.addDays(c.target, i))}</small></th>${meals.map((m) => { const k = M.slotKey(d.key, m.key); return `<td><input type="checkbox" data-slot="${k}" aria-label="${d.label} ${m.label}" ${c.keys.includes(k) ? 'checked' : ''} ${gone ? 'disabled' : ''}>${isOut(M.getSlot(M.getWeek(s, c.target), k)) ? `<small class="muted">${esc(M.getSlot(M.getWeek(s, c.target), k).out)}</small>` : ''}</td>`; }).join('')}</tr>`; }).join('')}
      </tbody></table>
      <p class="muted small">요리할 칸 ${c.keys.length}개 · 끼니별 인원은 식단표에서 칸을 눌러 바꿔요(기본 ${s.settings.people}명).</p>
      ${plannedList(s, c.target)}`;
  } else if (c.step === 3) {
    const waiting = s.memos.filter((m) => m.status === 'waiting');
    body = `<p>이번 식단에 꼭 넣을 메뉴를 메모함에서 골라요.</p>
      ${waiting.length ? `<ul class="plain picks">${waiting.map((m) => `<li><label class="check"><input type="checkbox" data-pick="${m.id}" ${c.memoIds.includes(m.id) ? 'checked' : ''}> ${esc(m.dish || m.title)}${m.carried ? ' <small class="muted">지난주에서 넘어옴</small>' : ''}</label></li>`).join('')}</ul>`
        : '<p class="muted">메모함에 기다리는 메뉴가 없어요.</p>'}`;
  } else if (c.step === 4) {
    body = renderPlanJob(s, c);
  } else {
    const left = s.shopping && s.shopping.week === c.target ? s.shopping.items.length : 0;
    const mine = K.userPlanned(s, c.target, c.keys);
    const withRecipe = mine.filter((x) => x.dish.recipeId).length;
    body = `<p class="notice">${M.weekLabel(c.target)} 식단을 식단표에 넣었어요.${left ? ` 장볼 것이 ${left}개예요.` : ''}${mine.length ? ` 미리 적어 둔 메뉴 ${mine.length}개 중 ${withRecipe}개에 레시피를 붙였어요.` : ''}</p>
      <p class="small">식단표에서 칸을 누르면 레시피를 보고, 고정하거나 AI로 다른 메뉴로 바꿀 수 있어요. 요리를 마치면 레시피 창의 '요리 완료'로 재고에서 빼요.</p>
      <div class="row center"><button type="button" class="btn ghost" id="ck-plan">식단표 보기</button><a class="btn" href="#/shop" id="ck-shop">장보기 목록</a></div>`;
  }
  return `
    <ol class="steps-bar">${CHECKUP_STEPS.map((name, i) => `<li class="${i === c.step ? 'on' : i < c.step ? 'done' : ''}"><span>${i + 1}</span><em>${name}</em></li>`).join('')}</ol>
    <section class="card"><h2>${c.step + 1}. ${CHECKUP_STEPS[c.step]} <small>${M.weekLabel(c.target)} 식단</small></h2>${body}</section>
    ${c.step < 5 ? `<div class="row between">
      <button type="button" class="btn ghost" id="ck-prev" ${c.step === 0 ? 'disabled' : ''}>이전</button>
      ${c.step < 4 ? `<button type="button" class="btn" id="ck-next" ${c.step === 2 && !c.keys.length ? 'disabled' : ''}>다음</button>` : ''}
    </div>` : ''}`;
}

bind.checkup = (s) => {
  const c = checkupState(s);
  const review = M.addDays(c.target, -7);
  const go = (step) => { c.step = step; render(); window.scrollTo?.(0, 0); };
  $('#ck-prev')?.addEventListener('click', () => go(Math.max(0, c.step - 1)));
  $('#ck-next')?.addEventListener('click', () => {
    if (c.step === 0 && c.carry.length && !c.carried) {
      c.carried = true;
      store.update((st) => K.carryOver(st, c.carry));
      toast(`${c.carry.length}개를 메모함에 다시 넣었어요.`);
    }
    go(c.step + 1);
  });
  document.querySelectorAll('[data-rate]').forEach((b) => {
    b.onclick = () => { const [key, id, r] = b.dataset.rate.split('|'); store.update((st) => K.rateDish(st, review, key, id, r)); };
  });
  document.querySelectorAll('[data-carry]').forEach((cb) => {
    cb.onchange = () => { c.carry = cb.checked ? [...c.carry, cb.dataset.carry] : c.carry.filter((n) => n !== cb.dataset.carry); };
  });
  document.querySelectorAll('[data-used]').forEach((b) => {
    b.onclick = () => store.update((st) => ({ ...st, ingredients: st.ingredients.filter((i) => i.id !== b.dataset.used) }));
  });
  document.querySelectorAll('[data-slot]').forEach((cb) => {
    cb.onchange = () => {
      c.keys = cb.checked ? [...c.keys, cb.dataset.slot] : c.keys.filter((k) => k !== cb.dataset.slot);
      render();
    };
  });
  document.querySelectorAll('[data-pick]').forEach((cb) => {
    cb.onchange = () => { c.memoIds = cb.checked ? [...c.memoIds, cb.dataset.pick] : c.memoIds.filter((k) => k !== cb.dataset.pick); };
  });
  $('#ck-draft')?.addEventListener('click', () => {
    if (!aiReady()) return needKey();
    const order = M.DAYS.flatMap((d) => M.MEALS.map((m) => M.slotKey(d.key, m.key)));
    const keys = [...c.keys].sort((a, b) => order.indexOf(a) - order.indexOf(b));
    // 다 짜지면 알림으로 알리려고 처음 한 번 허락을 묻는다(거절해도 짜기는 한다)
    askNotify().catch(() => {});
    planner.start({ target: c.target, keys, memoIds: c.memoIds });
    render();
  });
  $('#ck-stop')?.addEventListener('click', () => {
    planner.cancel();
    toast('식단 짜기를 멈췄어요.');
    render();
  });
  const finish = (withDraft) => {
    store.update((st) => {
      let n = M.ensureWeek(st, c.target);
      const past = pastDays(c.target);
      const keep = K.cookKeys(n, c.target).filter((k) => past.some((d) => k.startsWith(d + '-')));
      n = K.setCookSlots(n, c.target, [...keep, ...c.keys]);
      const job = planner.get();
      if (withDraft && job?.draft) {
        n = K.applyDraft(n, c.target, job.draft, c.keys);
        n = K.attachPlannedRecipes(n, c.target, c.keys, job.recipes || {});
      }
      n = K.refreshShopping(n, c.target, today());
      return { ...n, settings: { ...n.settings, lastCheckup: c.target } };
    });
    ui.shopScope = K.weekScope(c.target);
    ui.shopPeriod = false;
    if (withDraft) planner.clear();
    go(5);
  };
  $('#ck-apply')?.addEventListener('click', () => finish(true));
  $('#ck-manual')?.addEventListener('click', () => finish(false));
  $('#ck-plan')?.addEventListener('click', () => {
    ui.weekOffset = Math.round(M.daysBetween(M.weekStart(today()), c.target) / 7);
    location.hash = '#/plan';
  });
};

// ---------- 레시피 보관함 ----------

function renderRecipes(s) {
  const list = K.savedRecipes(s);
  const meta = (r) => [r.minutes ? `${r.minutes}분` : '', r.cookedCount ? `${r.cookedCount}번 만듦` : '', r.video ? '영상' : ''].filter(Boolean).join(' · ');
  return `
    <section class="card">
      <p class="muted small">요리 완료한 레시피가 여기 모여요. 레시피 창의 '☆ 보관함에 저장'으로 넣을 수도 있어요. 식단을 계획할 때 AI가 보관함 요리를 가끔 다시 넣어요.</p>
      ${list.length ? '<input id="rcp-q" type="search" placeholder="요리나 재료 이름으로 찾기" autocomplete="off">' : ''}
    </section>
    ${list.length ? `<ul class="rcp-grid">${list.map((r) => {
      const c = MEDIA.coverOf(r);
      const text = [r.name, ...(r.ingredients || []).map((i) => i.name)].join(' ').toLowerCase();
      return `<li data-text="${esc(text)}"><button type="button" class="rcp-card" data-open="${esc(r.id)}">
        ${c ? `<img loading="lazy" referrerpolicy="no-referrer" alt="" src="${esc(c.src)}" onerror="this.remove()">` : `<span class="rcp-ph">${icon('plan')}</span>`}
        <b>${esc(r.name)}</b><small>${esc(meta(r))}</small></button></li>`;
    }).join('')}</ul>` : '<p class="muted center">아직 보관한 레시피가 없어요. 식단표에서 요리를 마치면 그 레시피가 여기에 모여요.</p>'}`;
}

bind.recipes = () => {
  const q = $('#rcp-q');
  if (q) {
    q.oninput = () => {
      const v = q.value.trim().toLowerCase();
      document.querySelectorAll('.rcp-grid li').forEach((li) => { li.hidden = Boolean(v) && !li.dataset.text.includes(v); });
    };
  }
  document.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => openSavedRecipe(b.dataset.open); });
};

function openSavedRecipe(id, opts = {}) {
  const s = store.get();
  const r = s.recipes?.[id];
  if (!r) return;
  const servings = opts.servings || r.servings || s.settings.people;
  const list = K.markHave(s, r.ingredients.map((i) => ({ ...i, qty: i.qty == null ? null : Math.round((i.qty * servings) / (r.servings || servings) * 100) / 100 })), today());
  openDialog(`
    <h2>${esc(r.name)} <small>${r.cookedCount ? `${r.cookedCount}번 만듦` : '보관함'}</small></h2>
    ${opts.notice ? `<p class="notice">${esc(opts.notice)}</p>` : ''}
    ${coverHtml(r)}
    <div class="row between">
      <div class="stepper"><button type="button" class="icon-btn" data-srv="-1" aria-label="한 인분 줄이기">−</button><b>${servings}인분</b><button type="button" class="icon-btn" data-srv="1" aria-label="한 인분 늘리기">+</button></div>
      <span class="muted small">${r.minutes ? `${r.minutes}분` : ''}</span>
    </div>
    <h3>재료</h3>
    <ul class="ing-list">${list.map((i) => `<li><span>${esc(i.name)} <small>${esc(M.formatQty(i))}</small></span><span class="have ${i.have}">${HAVE_LABEL[i.have]}</span></li>`).join('')}</ul>
    ${recipeDetailHtml(r)}
    <div class="row end wrap">
      <button value="cancel" class="btn ghost">닫기</button>
      <button type="button" class="btn ghost" data-act="unsave">보관함에서 빼기</button>
      <button type="button" class="btn" data-act="plan">식단에 넣기</button>
    </div>`, (form, close) => {
    form.querySelectorAll('[data-srv]').forEach((b) => {
      b.onclick = () => openSavedRecipe(id, { servings: Math.max(1, servings + Number(b.dataset.srv)) });
    });
    bindVideos(form, r);
    form.querySelector('[data-act="unsave"]').onclick = () => {
      store.update((st) => K.setRecipeSaved(st, id, false));
      close();
      toast('보관함에서 뺐어요. 식단표에 넣은 요리의 레시피는 그대로 있어요.');
    };
    form.querySelector('[data-act="plan"]').onclick = () => planRecipe(id);
  });
}

function planRecipe(id) {
  const s = store.get();
  const r = s.recipes[id];
  const thisWeek = M.weekStart(today());
  const weeks = [thisWeek, M.addDays(thisWeek, 7)];
  const meals = M.MEALS.filter((m) => s.settings.visibleMeals.includes(m.key));
  const pick = D.suggestSlot(s, today());
  openDialog(`
    <h2>식단에 넣기 <small>${esc(r.name)}</small></h2>
    <label>주<select name="week">${weeks.map((w, i) => `<option value="${w}" ${w === pick.week ? 'selected' : ''}>${i ? '다음 주' : '이번 주'} (${M.weekLabel(w)})</option>`).join('')}</select></label>
    <div class="grid2">
      <label>요일<select name="day">${M.DAYS.map((d) => `<option value="${d.key}" ${d.key === pick.day ? 'selected' : ''}>${d.label}</option>`).join('')}</select></label>
      <label>끼니<select name="meal">${meals.map((m) => `<option value="${m.key}" ${m.key === pick.meal ? 'selected' : ''}>${m.label}</option>`).join('')}</select></label>
    </div>
    <p class="muted small">오늘부터 비어 있는 요리 칸 중 가장 가까운 칸을 골라 뒀어요. 레시피도 같이 들어가요.</p>
    <div class="row end"><button value="cancel" class="btn ghost">닫기</button><button type="button" class="btn" data-act="save">넣기</button></div>`, (form, close) => {
    form.querySelector('[data-act="save"]').onclick = () => {
      const f = new FormData(form);
      const week = f.get('week');
      const key = M.slotKey(f.get('day'), f.get('meal'));
      store.update((st) => {
        const n = K.addRecipeToSlot(st, week, key, id);
        const scope = K.shoppingScope(n.shopping);
        const date = E.slotDate(week, key);
        return scope && scope.from <= date && date <= scope.to ? K.refreshShopping(n, scope, today()) : n;
      });
      close();
      toast(`${slotName(key)}에 넣었어요.`);
    };
  });
}

// ---------- 식단 짜기 알림·배너 ----------

// 다 짰거나 못 짰을 때: 식단 계획 화면을 보고 있으면 화면이 알려 주고, 아니면 알림·안내를 띄운다.
function planDone(job) {
  const ok = job.status === 'done';
  const n = Object.keys(job.recipes || {}).length;
  const title = ok ? '식단 계획이 다 짜였어요' : '식단을 짜지 못했어요';
  const body = ok ? `${M.weekLabel(job.target)} 식단${n ? `과 레시피 ${n}개` : ''}를 확인하고 식단표에 넣어 주세요.` : job.error || '다시 해 주세요.';
  const hidden = Boolean(globalThis.document?.hidden);
  const watching = !hidden && currentView().key === 'checkup';
  if (watching) return;
  if (!hidden) toast(title, 4000);
  sendNotice({ id: 4001, title, body, url: './#/checkup' });
}

async function sendNotice(n) {
  try {
    if (NATIVE.isNative()) {
      if ((await NATIVE.notifyPermission(false)) === 'granted') await NATIVE.notifyNow(n);
      return;
    }
    if (globalThis.Notification?.permission !== 'granted') return;
    const reg = await navigator.serviceWorker?.ready;
    if (reg?.showNotification) await reg.showNotification(n.title, { body: n.body, tag: `sikdan-${n.id}`, icon: 'icons/icon-192.png', data: { url: n.url } });
  } catch {
    // 알림을 못 보내도 화면 위 안내로 보인다
  }
}

// 다른 화면에서도 보이는 '식단 짜는 중 / 다 짰어요' 띠
function paintBanner() {
  const el = $('#plan-banner');
  if (!el) return;
  const job = planner.get();
  const show = Boolean(job) && currentView().key !== 'checkup' && (job.status === 'running' || !job.seen);
  el.hidden = !show;
  el.className = show ? `plan-banner ${job.status}` : 'plan-banner';
  el.innerHTML = show
    ? `<a href="#/checkup">${job.status === 'running' ? '<span class="spin" aria-hidden="true"></span>' : icon('spark')}<span>${esc(progressText(job))}</span><b>${job.status === 'running' ? '보기' : '확인'}</b></a>`
    : '';
}

// 고친 것이 기기에 저장되지 않았을 때 화면 맨 위에 계속 보이는 띠. 저장되면 사라진다.
function paintSaveError(e) {
  const el = $('#save-banner');
  if (!el) return;
  el.hidden = !e;
  if (!e) {
    el.innerHTML = '';
    return;
  }
  const full = e.name === 'QuotaExceededError';
  el.innerHTML = `<p><b>고친 내용을 저장하지 못했어요.</b> ${full ? '기기 저장 공간이 모자라요. 공간을 비우고 다시 저장해 주세요.' : '다시 저장해 보고, 계속 안 되면 백업 파일을 받아 두세요.'} 저장되기 전에 앱을 닫으면 방금 고친 것은 사라져요.</p>
    <div class="row end"><button type="button" class="btn ghost small" id="save-backup">백업 파일 받기</button><button type="button" class="btn small" id="save-retry">다시 저장</button></div>`;
  $('#save-backup').onclick = () => saveText(`sikdan-backup-${today()}.json`, exportBackup(store.get()));
  $('#save-retry').onclick = async () => { if (await store.retrySave()) toast('저장했어요.'); };
}

// ---------- 설정 ----------

const STYLE_LABELS = { simple: '메인 하나 + 반찬 하나', school: '밥·국·반찬 (급식형)', bowl: '한 그릇 요리' };

function renderSettings(s) {
  const st = s.settings;
  const cookSet = new Set(st.defaultCookSlots);
  return `
    <form id="settings" class="card form">
      <h2>식사</h2>
      <label>기본 인원<input name="people" type="number" min="1" max="12" value="${st.people}"></label>
      <fieldset><legend>식단표에 보일 끼니</legend>
        ${M.MEALS.map((m) => `<label class="check"><input type="checkbox" name="visibleMeals" value="${m.key}" ${st.visibleMeals.includes(m.key) ? 'checked' : ''}> ${m.label}</label>`).join('')}
      </fieldset>
      <fieldset><legend>새 주를 열 때 기본으로 요리할 칸</legend>
        <table class="slotpick"><thead><tr><th></th>${M.MEALS.map((m) => `<th>${m.label}</th>`).join('')}</tr></thead><tbody>
        ${M.DAYS.map((d) => `<tr><th>${d.label}</th>${M.MEALS.map((m) => { const k = M.slotKey(d.key, m.key); return `<td><input type="checkbox" name="defaultCookSlots" value="${k}" aria-label="${d.label} ${m.label}" ${cookSet.has(k) ? 'checked' : ''}></td>`; }).join('')}</tr>`).join('')}
        </tbody></table>
      </fieldset>
      <div class="grid2">
        <label>평일 한 끼<select name="weekdayStyle">${Object.entries(STYLE_LABELS).map(([k, v]) => `<option value="${k}" ${k === st.weekdayStyle ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label>주말 한 끼<select name="weekendStyle">${Object.entries(STYLE_LABELS).map(([k, v]) => `<option value="${k}" ${k === st.weekendStyle ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      </div>
      <div class="grid2">
        <label>식단 계획 요일<select name="checkupDay">${M.DAYS.map((d) => `<option value="${d.key}" ${d.key === st.checkupDay ? 'selected' : ''}>${d.label}요일</option>`).join('')}</select></label>
        <label>평일 조리 시간 한도(분)<input name="weekdayCookMinutes" type="number" min="5" step="5" value="${st.weekdayCookMinutes}"></label>
      </div>
      <label>싫어하는 재료 <small class="muted">쉼표로 구분</small><input name="dislikes" value="${esc(st.dislikes.join(', '))}"></label>
      <label>늘 있는 양념·상비 재료 <small class="muted">재고에 안 적어도 있다고 봐요</small><textarea name="staples" rows="2">${esc(st.staples.join(', '))}</textarea></label>
      <label>주간 장보기 예산(원) <small class="muted">비우면 쓰지 않아요</small><input name="weeklyBudget" inputmode="numeric" value="${st.weeklyBudget ? st.weeklyBudget.toLocaleString('ko-KR') : ''}" placeholder="예: 100,000"></label>
      <label class="check"><input type="checkbox" name="batchSides" ${st.batchSides ? 'checked' : ''}> 평일 반찬은 주말에 몰아 만들 수 있는 것으로 짜기</label>
      <label class="check"><input type="checkbox" name="webRecipe" ${st.webRecipe !== false ? 'checked' : ''}> 레시피는 AI가 웹·유튜브에서 찾아 사진·영상·출처 링크와 함께 보여 주기</label>
      <label class="check"><input type="checkbox" name="videoSteps" ${st.videoSteps !== false ? 'checked' : ''}> 레시피 영상에서 단계마다 몇 분인지도 찾기 <small class="muted">Gemini만, 시간이 조금 더 걸려요</small></label>

      <h2>AI</h2>
      <label>AI 회사<select name="aiProvider"><option value="gemini" ${st.aiProvider === 'gemini' ? 'selected' : ''}>Google Gemini</option><option value="claude" ${st.aiProvider === 'claude' ? 'selected' : ''}>Anthropic Claude</option></select></label>
      <label>API 키<input name="aiKey" type="password" autocomplete="off" value="${esc(st.aiKey)}" placeholder="키를 붙여 넣으세요"></label>
      <label>모델 <small class="muted">비우면 기본: Gemini ${AI.PROVIDERS.gemini.defaultModel}, Claude ${AI.PROVIDERS.claude.defaultModel}</small><input name="aiModel" autocomplete="off" value="${esc(st.aiModel || '')}"></label>
      <p class="muted small">Gemini 키는 Google AI Studio(aistudio.google.com/apikey)에서 구글 계정으로 무료로 만들 수 있어요. Claude 키는 Anthropic Console에서 만들고 쓴 만큼 돈이 나가요. 키는 이 기기에만 저장되고 백업 파일에는 빠져요.</p>
      <div class="row"><button type="button" class="btn ghost" id="ai-test">${icon('spark')}AI 연결 시험</button></div>

      <h2>알림</h2>
      <label class="check"><input type="checkbox" name="notify" ${st.notify ? 'checked' : ''}> 하루 한 번 알림 받기 <small class="muted">식단 계획 날, 기한이 다가온 재료·남은 음식</small></label>
      ${NATIVE.isNative() ? `<label>알림 시각<input type="time" name="notifyTime" value="${esc(st.notifyTime || '09:00')}"></label>` : ''}
      <label class="check"><input type="checkbox" name="cookRemind" ${st.cookRemind ? 'checked' : ''}> 요리하기 전에 알림 받기 <small class="muted">식단표에 넣은 요리, 끼니 시각보다 먼저</small></label>
      <label>얼마나 먼저<select name="cookLead">${[15, 30, 45, 60, 90, 120].map((m) => `<option value="${m}" ${Number(st.cookLead ?? 60) === m ? 'selected' : ''}>${m < 60 ? `${m}분` : `${Math.floor(m / 60)}시간${m % 60 ? ' 반' : ''}`} 전</option>`).join('')}</select></label>
      <div class="grid3">${M.MEALS.map((m) => `<label>${m.label} 시각<input type="time" name="meal-${m.key}" value="${esc(st.mealTimes?.[m.key] || globalThis.sikdanMealTimes?.[m.key] || '')}"></label>`).join('')}</div>
      ${NATIVE.isNative() ? '' : '<p class="muted small">웹에서는 요리 전 알림이 앱(사이트)을 열어 둔 동안만 와요. 정확한 시각 알림은 안드로이드 앱에서 돼요.</p>'}
      <p class="muted small" id="notify-state">${esc(notifyStatus())}</p>
      <div class="row"><button type="button" class="btn ghost" id="notify-test">${icon('bell')}알림 시험</button></div>

      <h2>헬리오스에서 가져오기</h2>
      <p class="muted small">헬리오스 캘린더에 적어 둔 점심·저녁 계획을 식단표에 넣고, 먹었다고 적은 메뉴는 만든 것으로 표시해요. ${heliosLinked() ? `연결돼 있어요. 마지막으로 읽은 때 ${fmtTime(heliosMeta().readAt)}` : NATIVE.has('pick') ? '파일을 한 번 고르면 앱을 열 때마다 알아서 맞춰요.' : '웹에서는 가져올 때마다 파일을 골라요.'}</p>
      ${heliosMeta().error ? `<p class="notice warn">${esc(heliosMeta().error)}</p>` : ''}
      <div class="row"><button type="button" class="btn ghost" id="helios-in">${icon('inbox')}헬리오스에서 가져오기</button></div>

      <h2>기기 간 동기화</h2>
      ${NATIVE.has('drive')
        ? '<p class="muted small">구글 드라이브의 이 앱 전용 숨은 폴더에 기록을 파일 하나로 저장해서, 폰과 컴퓨터에서 같은 냉장고·식단을 봐요. 앱에서는 휴대폰에 로그인된 구글 계정으로 연결해요. 처음 한 번 구글 클라우드에 이 앱을 등록해야 해요. <a href="https://github.com/simbio11/sikdan/blob/main/docs/ANDROID.md#구글-드라이브-동기화" target="_blank" rel="noopener">등록하는 방법</a></p>'
        : '<p class="muted small">구글 드라이브의 이 앱 전용 숨은 폴더에 기록을 파일 하나로 저장해서, 폰과 컴퓨터에서 같은 냉장고·식단을 봐요. 처음 한 번 구글 클라우드에서 클라이언트 ID를 만들어 넣어야 해요. <a href="https://github.com/simbio11/sikdan/blob/main/docs/DRIVE-SYNC.md" target="_blank" rel="noopener">만드는 방법</a></p>'}
      <label ${NATIVE.has('drive') ? 'hidden' : ''}>구글 클라이언트 ID<input name="googleClientId" autocomplete="off" spellcheck="false" placeholder="123456-abc.apps.googleusercontent.com" value="${esc(st.googleClientId || '')}"></label>
      <label class="check"><input type="checkbox" name="driveAuto" ${st.driveAuto !== false ? 'checked' : ''}> 연결돼 있으면 고칠 때마다 자동으로 올리기</label>
      <p class="small" id="sync-state">${esc(syncTitle())}</p>
      <div class="row wrap"><button type="button" class="btn ghost" id="sync-go">${icon('cloud')}드라이브와 맞추기</button>
        ${canAutoSync() ? '<button type="button" class="btn ghost" id="sync-off">연결 끊기</button>' : ''}
        ${globalThis.localStorage?.getItem(BEFORE_SYNC) ? '<button type="button" class="btn ghost" id="sync-before">받기 전 기록 파일로 받기</button>' : ''}</div>
      <p class="muted small">AI 키와 클라이언트 ID는 드라이브에 올리지 않아요. 두 기기에서 같이 고치면 나중에 고친 쪽이 남아요.</p>

      <h2>화면</h2>
      <label>테마<select name="theme"><option value="auto" ${st.theme === 'auto' ? 'selected' : ''}>기기 설정 따르기</option><option value="light" ${st.theme === 'light' ? 'selected' : ''}>밝게</option><option value="dark" ${st.theme === 'dark' ? 'selected' : ''}>어둡게</option></select></label>
      <div class="row end"><button type="button" class="btn" id="settings-save">저장</button></div>
    </form>
    <section class="card">
      <h2>데이터</h2>
      <p class="muted small">기록은 이 기기에 저장돼요. 드라이브와 맞추기를 켜지 않았다면 폰을 바꾸거나 브라우저 데이터를 지우기 전에 백업해 두세요.</p>
      <div class="row">
        <button type="button" class="btn ghost" id="backup">백업 파일 받기</button>
        <label class="btn ghost file">백업 불러오기<input type="file" id="restore" accept="application/json,.json" hidden></label>
      </div>
      <div class="row"><button type="button" class="btn danger" id="wipe">모두 지우기</button></div>
    </section>
    <p class="muted small center">식단 v0.10.1 · 안드로이드 앱</p>`;
}

bind.settings = () => {
  $('#settings-save').onclick = () => {
    const form = $('#settings');
    if (!form.reportValidity()) return;
    const f = new FormData(form);
    const list = (v) => String(v || '').split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
    const visible = f.getAll('visibleMeals');
    store.update((s) => ({
      ...s,
      settings: {
        ...s.settings,
        people: Math.max(1, Number(f.get('people')) || 1),
        visibleMeals: visible.length ? visible : ['dinner'],
        defaultCookSlots: f.getAll('defaultCookSlots'),
        weekdayStyle: f.get('weekdayStyle'),
        weekendStyle: f.get('weekendStyle'),
        checkupDay: f.get('checkupDay'),
        weekdayCookMinutes: Number(f.get('weekdayCookMinutes')) || 30,
        dislikes: list(f.get('dislikes')),
        staples: list(f.get('staples')),
        aiProvider: f.get('aiProvider'),
        aiKey: String(f.get('aiKey') || '').trim(),
        aiModel: String(f.get('aiModel') || '').trim(),
        theme: f.get('theme'),
        googleClientId: String(f.get('googleClientId') || '').trim(),
        driveAuto: f.get('driveAuto') === 'on',
        weeklyBudget: E.parsePrice(f.get('weeklyBudget')) || 0,
        batchSides: f.get('batchSides') === 'on',
        webRecipe: f.get('webRecipe') === 'on',
        videoSteps: f.get('videoSteps') === 'on',
        cookRemind: f.get('cookRemind') === 'on',
        cookLead: Number(f.get('cookLead')) || 60,
        mealTimes: Object.fromEntries(M.MEALS.map((m) => {
          const v = String(f.get(`meal-${m.key}`) || '');
          return [m.key, /^\d{2}:\d{2}$/.test(v) ? v : s.settings.mealTimes?.[m.key] || globalThis.sikdanMealTimes[m.key]];
        })),
        notify: f.get('notify') === 'on',
        notifyTime: /^\d{2}:\d{2}$/.test(String(f.get('notifyTime') || '')) ? String(f.get('notifyTime')) : s.settings.notifyTime || '09:00',
      },
    }));
    toast('저장했어요.');
    const want = f.get('notify') === 'on' || f.get('cookRemind') === 'on';
    if (want || NATIVE.isNative()) setupAlerts(want);
  };
  $('#notify-test').onclick = async () => {
    const ok = await askNotify();
    if (!ok) return toast(NATIVE.isNative() ? '알림이 꺼져 있어요. 휴대폰 설정 → 앱 → 식단 → 알림을 켜 주세요.' : '알림이 허용되지 않았어요. 브라우저 설정에서 이 사이트 알림을 허용해 주세요.', 4500);
    const list = globalThis.sikdanAlerts(store.get(), today());
    const first = list[0] || { title: '식단 알림 시험', body: '알림이 이렇게 와요. 오늘은 알릴 것이 없어요.', url: './#/home' };
    if (NATIVE.isNative()) {
      await NATIVE.notifyNow(first).catch((e) => toast(e.message || '알림을 보내지 못했어요.'));
      return;
    }
    const reg = await navigator.serviceWorker?.ready;
    if (reg?.showNotification) await reg.showNotification(first.title, { body: first.body, tag: 'sikdan-test', icon: 'icons/icon-192.png', data: { url: first.url } });
    else new Notification(first.title, { body: first.body });
    const el = $('#notify-state');
    if (el) el.textContent = notifyStatus();
  };
  $('#helios-in').onclick = () => openHeliosIn();
  $('#sync-go').onclick = () => {
    const f = new FormData($('#settings'));
    const id = String(f.get('googleClientId') || '').trim();
    if (!NATIVE.has('drive') && !S.looksLikeClientId(id)) return toast('클라이언트 ID는 "숫자-글자.apps.googleusercontent.com" 모양이에요.', 4000);
    if (id !== store.get().settings.googleClientId || (f.get('driveAuto') === 'on') !== store.get().settings.driveAuto) {
      store.update((st) => ({ ...st, settings: { ...st.settings, googleClientId: id, driveAuto: f.get('driveAuto') === 'on' } }));
    }
    syncNow({ interactive: true });
  };
  $('#sync-off')?.addEventListener('click', () => {
    S.revokeToken(sync.token);
    setNativeDriveLinked(false);
    sync.token = null;
    sync.expiresAt = 0;
    render();
    toast('드라이브 연결을 끊었어요. 기록은 이 기기와 드라이브에 그대로 있어요.');
  });
  $('#sync-before')?.addEventListener('click', () => saveText(`sikdan-before-sync-${today()}.json`, globalThis.localStorage.getItem(BEFORE_SYNC)));
  $('#ai-test').onclick = async (e) => {
    const f = new FormData($('#settings'));
    const trial = { ...store.get().settings, aiProvider: f.get('aiProvider'), aiKey: String(f.get('aiKey') || '').trim(), aiModel: String(f.get('aiModel') || '').trim() };
    if (!AI.hasKey(trial)) return toast('API 키를 먼저 넣어 주세요.');
    const btn = e.currentTarget;
    const label = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = '확인하는 중…';
    try {
      await AI.askJson(trial, { system: '답은 JSON 하나만 보냅니다.', user: '{"ok":true} 라고만 답해 주세요.', maxTokens: 200 }, (d) => (d && d.ok === true ? { ok: true, value: true } : { ok: false, errors: ['ok 가 true 가 아님'] }));
      toast(`연결됐어요(${AI.modelFor(trial)}). 저장을 눌러 키를 저장해 주세요.`, 4000);
    } catch (err) {
      toast(err instanceof AI.AIError ? err.message : '연결하지 못했어요.', 4500);
    } finally {
      btn.disabled = false;
      btn.innerHTML = label;
    }
  };
  $('#backup').onclick = () => saveText(`sikdan-backup-${today()}.json`, exportBackup(store.get()));
  $('#restore').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const next = importBackup(await file.text(), store.get());
      if (!confirm(`지금 기록을 백업 파일 내용으로 바꿀까요?\n\n백업 파일: ${M.recordSummary(next)}\n지금 기록: ${M.recordSummary(store.get())}`)) return;
      store.replace(next);
      toast('백업을 불러왔어요.');
    } catch (err) {
      toast(err.message || '불러오지 못했어요.');
    }
  };
  $('#wipe').onclick = () => {
    if (!confirm('재료, 메모, 식단, 설정을 모두 지울까요? 되돌릴 수 없어요.')) return;
    store.replace(M.emptyState());
    toast('모두 지웠어요.');
  };
};

// ---------- 드라이브 동기화 ----------

// last: 지금 화면의 기록이 드라이브와 마지막으로 맞았던 updatedAt
const sync = { token: null, expiresAt: 0, busy: false, timer: null, error: '', last: null };
const SYNC_META = 'sikdan:sync';
const BEFORE_SYNC = 'sikdan:before-sync';

function syncMeta() {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(SYNC_META) || '{}') || {};
  } catch {
    return {};
  }
}

function setSyncMeta(m) {
  try {
    globalThis.localStorage?.setItem(SYNC_META, JSON.stringify({ ...syncMeta(), ...m }));
  } catch {
    // 저장 못 해도 다음에 다시 맞추면 된다
  }
}

// 맞춘 시각은 그 기록이 이 기기에 저장된 뒤에만 적어 둔다. 저장이 안 됐는데 적으면,
// 다음에 열었을 때 예전 기록을 '이 기기에서 고친 것'으로 보고 드라이브의 새 기록 위에 올린다.
function keepSynced() {
  if (sync.last && !store.saveError() && syncMeta().lastSynced !== sync.last) setSyncMeta({ lastSynced: sync.last });
}

const tokenValid = () => !!sync.token && Date.now() < sync.expiresAt - 60000;
// 안드로이드 앱에서 드라이브를 한 번 연결했는지 (그러면 토큰이 끝나도 조용히 다시 받는다)
const NATIVE_DRIVE = 'sikdan:native-drive';
const nativeDriveLinked = () => NATIVE.has('drive') && globalThis.localStorage?.getItem(NATIVE_DRIVE) === '1';
function setNativeDriveLinked(on) {
  try {
    if (on) globalThis.localStorage?.setItem(NATIVE_DRIVE, '1');
    else globalThis.localStorage?.removeItem(NATIVE_DRIVE);
  } catch {
    // 무시
  }
}
const canAutoSync = () => tokenValid() || nativeDriveLinked();

function syncClass() {
  if (sync.busy) return 'busy';
  if (sync.error) return 'err';
  return tokenValid() ? 'on' : 'off';
}

function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function syncTitle() {
  const meta = syncMeta();
  if (sync.busy) return '드라이브와 맞추는 중';
  if (sync.error) return sync.error;
  const last = meta.at ? `마지막으로 맞춘 때 ${fmtTime(meta.at)}` : '아직 맞춘 적 없어요';
  return tokenValid() ? `${last} · 연결됨` : `${last} · 눌러서 연결`;
}

function paintSync() {
  const b = $('#sync-btn');
  if (b) {
    b.className = `icon-btn gear sync ${syncClass()}`;
    b.title = syncTitle();
  }
  const st = $('#sync-state');
  if (st) st.textContent = syncTitle();
}

// 받아 오기 전에 이 기기 기록을 한 벌 남겨 둔다(설정에서 파일로 받을 수 있음).
function keepBeforeSync(state) {
  try {
    globalThis.localStorage?.setItem(BEFORE_SYNC, exportBackup(state));
  } catch {
    // 너무 크면 남기지 못한다
  }
}

async function syncNow({ interactive = false, choice = null } = {}) {
  const id = store.get().settings.googleClientId;
  const native = NATIVE.has('drive');
  if (!native && !S.looksLikeClientId(id)) {
    if (interactive) toast('설정에서 구글 클라이언트 ID를 먼저 넣어 주세요.');
    return;
  }
  if (sync.busy) return;
  if (!tokenValid()) {
    // 앱은 한 번 허용해 두면 휴대폰이 조용히 새 토큰을 준다
    if (!interactive && !(native && nativeDriveLinked())) return;
    try {
      const t = native ? await NATIVE.googleToken({ interactive }) : await S.requestToken(id);
      sync.token = t.token;
      sync.expiresAt = t.expiresAt;
      if (native) setNativeDriveLinked(true);
    } catch (e) {
      if (!interactive) return;
      sync.error = e.message;
      paintSync();
      toast(e.message, 4500);
      return;
    }
  }
  sync.busy = true;
  sync.error = '';
  paintSync();
  try {
    await store.flush();
    const r = await S.syncOnce({ state: store.get(), token: sync.token, lastSynced: sync.last, choice });
    if (r.action === 'ask') {
      sync.busy = false;
      paintSync();
      askFirstSync(r);
      return;
    }
    const at = new Date().toISOString();
    if (r.action === 'pull') {
      keepBeforeSync(store.get());
      await store.flush();
      sync.last = r.lastSynced;
      setSyncMeta({ fileId: r.fileId, at });
      await store.replace(r.state, { keepStamp: true });
      toast(r.conflict ? '두 기기에서 고쳐서, 나중에 고친 드라이브 기록을 받았어요.' : '드라이브에서 새 기록을 받았어요.', 3500);
    } else {
      sync.last = r.lastSynced;
      setSyncMeta({ fileId: r.fileId, at });
      keepSynced();
      if (r.action === 'push' && r.conflict) toast('두 기기에서 고쳐서, 나중에 고친 이 기기 기록을 올렸어요.', 3500);
      else if (interactive) toast(r.action === 'push' ? '드라이브에 올렸어요.' : '드라이브와 같아요.');
    }
  } catch (e) {
    if (e.code === 'auth') sync.token = null;
    sync.error = e.message || '드라이브와 맞추지 못했어요.';
    if (interactive || e.code === 'auth') toast(sync.error, 4500);
  } finally {
    sync.busy = false;
    paintSync();
  }
}

function askFirstSync(r) {
  openDialog(`
    <h2>어느 기록을 남길까요?</h2>
    <p>드라이브에 이미 식단 기록이 있고${r.remoteUpdatedAt ? `(${fmtTime(r.remoteUpdatedAt)}에 고침)` : ''}, 이 기기에도 기록이 있어요(${fmtTime(store.get().updatedAt)}에 고침).</p>
    <ul class="plain small"><li><b>드라이브:</b> ${M.recordSummary(r.remoteState)}</li><li><b>이 기기:</b> ${M.recordSummary(store.get())}</li></ul>
    <p class="muted small">하나를 고르면 다른 쪽은 그 내용으로 바뀌어요. 드라이브 기록을 받으면 지금 이 기기 기록은 설정에서 파일로 한 번 받을 수 있게 남겨 둬요.</p>
    <div class="row end wrap">
      <button value="cancel" class="btn ghost">닫기</button>
      <button type="button" class="btn ghost" data-act="push">이 기기 기록 올리기</button>
      <button type="button" class="btn" data-act="pull">드라이브 기록 받기</button>
    </div>`, (form, close) => {
    form.querySelector('[data-act="push"]').onclick = () => { close(); syncNow({ interactive: true, choice: 'push' }); };
    form.querySelector('[data-act="pull"]').onclick = () => { close(); syncNow({ interactive: true, choice: 'pull' }); };
  });
}

// 연결돼 있으면 고친 뒤 몇 초 있다가 올리고, 앱으로 돌아오면 새 기록이 있는지 본다.
function watchSync() {
  // 기기에 기록이 없는데 맞춘 적이 있다고 남아 있으면 기록이 사라진 것이다. 처음 맞추는 기기로 본다(드라이브 것을 받거나 물어봄).
  if (store.isFresh()) setSyncMeta({ lastSynced: null });
  sync.last = syncMeta().lastSynced || null;
  store.onSave(keepSynced);
  store.subscribe((st) => {
    if (!st.settings.driveAuto || !canAutoSync()) return;
    if (st.updatedAt && st.updatedAt === sync.last) return;
    clearTimeout(sync.timer);
    sync.timer = setTimeout(() => syncNow(), 4000);
  });
  document.addEventListener?.('visibilitychange', () => {
    if (document.visibilityState === 'visible' && canAutoSync()) syncNow();
  });
}

// 드라이브 동기화가 끝난 기록에 헬리오스 계획을 합친다(먼저 합치면 다른 기기 기록과 엇갈린다)
async function openRefresh() {
  if (!heliosLinked()) return;
  for (let i = 0; i < 40 && sync.busy; i++) await new Promise((r) => setTimeout(r, 250));
  await refreshHelios();
}

// ---------- 시작 ----------

function readShare() {
  const params = new URLSearchParams(location.search);
  if (!params.has('share')) return;
  const text = M.shareToText({ title: params.get('title'), text: params.get('text'), url: params.get('url') });
  history.replaceState(null, '', `${location.pathname}#/memo`);
  if (text) {
    ui.memoDraft = text;
    ui.memoFilter = 'waiting';
  }
}

// ---------- 알림 ----------

function notifyStatus() {
  if (NATIVE.isNative()) return '정한 시각에 휴대폰 알림이 와요. 안 오면 휴대폰 설정 → 앱 → 식단 → 알림을 켜 주세요. 배터리 절약 모드에서는 조금 늦을 수 있어요.';
  if (!('Notification' in globalThis)) return '이 브라우저는 알림을 지원하지 않아요.';
  if (Notification.permission === 'denied') return '알림이 막혀 있어요. 브라우저 설정에서 이 사이트 알림을 허용해 주세요.';
  const bg = 'serviceWorker' in navigator && 'periodicSync' in (globalThis.ServiceWorkerRegistration?.prototype || {});
  return bg
    ? '홈 화면에 설치한 앱이면 하루 한 번쯤 브라우저가 알맞은 때에 알려 줘요. 정확한 시간은 정할 수 없어요.'
    : '이 기기는 앱이 닫혀 있을 때 알림을 보낼 수 없어요(아이폰 등). 앱을 열면 홈 화면에 같은 내용이 보여요.';
}

async function askNotify() {
  if (NATIVE.isNative()) return (await NATIVE.notifyPermission(true)) === 'granted';
  if (!('Notification' in globalThis)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  return (await Notification.requestPermission()) === 'granted';
}

// 안드로이드 앱: 앞으로 7일 치 알림을 정한 시각에 걸어 둔다. 기록이 바뀌면 다시 계산해 바꿔 건다.
async function setupNativeAlerts(ask) {
  const st = store.get();
  const ids = [...globalThis.sikdanAlertPlanIds(7), ...globalThis.sikdanCookPlanIds(7)];
  if (!st.settings.notify && !st.settings.cookRemind) return NATIVE.cancelAlerts(ids);
  const perm = await NATIVE.notifyPermission(ask);
  if (perm !== 'granted') {
    if (ask) toast('알림이 꺼져 있어요. 휴대폰 설정 → 앱 → 식단 → 알림을 켜 주세요.', 4000);
    return;
  }
  const plan = [
    ...(st.settings.notify ? globalThis.sikdanAlertPlan(st, new Date(), { time: st.settings.notifyTime, days: 7 }) : []),
    ...(st.settings.cookRemind ? globalThis.sikdanCookPlan(st, new Date(), { days: 7 }) : []),
  ];
  await NATIVE.scheduleAlerts(plan, ids);
}

// 웹: 요리 전 알림은 열어 둔 동안만, 오늘·내일 것을 시계로 걸어 둔다.
let webCookTimers = [];
function setupWebCookTimers() {
  webCookTimers.forEach((t) => clearTimeout(t));
  webCookTimers = [];
  const st = store.get();
  if (NATIVE.isNative() || !st.settings.cookRemind || globalThis.Notification?.permission !== 'granted') return;
  for (const a of globalThis.sikdanCookPlan(st, new Date(), { days: 2 })) {
    const ms = a.at - Date.now();
    if (ms > 0 && ms < 2 ** 31 - 1) webCookTimers.push(setTimeout(() => sendNotice(a), ms));
  }
}

async function setupAlerts(ask = false) {
  try {
    if (NATIVE.isNative()) return await setupNativeAlerts(ask);
    const set = store.get().settings;
    if (!set.notify && !set.cookRemind) return setupWebCookTimers();
    if (ask && !(await askNotify())) return toast('알림이 허용되지 않았어요.', 3000);
    setupWebCookTimers();
    if (!set.notify) return;
    if (Notification?.permission !== 'granted') return;
    const reg = await navigator.serviceWorker?.ready;
    if (!reg?.periodicSync) return;
    const perm = await navigator.permissions?.query({ name: 'periodic-background-sync' }).catch(() => null);
    if (perm && perm.state !== 'granted') return;
    await reg.periodicSync.register('sikdan-daily', { minInterval: 12 * 60 * 60 * 1000 });
  } catch {
    // 지원하지 않는 기기는 조용히 넘어간다
  }
}

// 다른 앱의 '공유'로 받은 글·링크(유튜브 등)를 메모함 입력 칸에 넣는다
function receiveShare(s) {
  const text = M.shareToText({ title: s.title, text: s.text });
  if (!text) return;
  ui.memoDraft = text;
  ui.memoFilter = 'waiting';
  if (location.hash === '#/memo') render();
  else location.hash = '#/memo';
}

// 안드로이드 앱에서만: 공유 받기, 알림, 드라이브 자동 연결
async function startNative() {
  const first = await NATIVE.initShare(receiveShare);
  if (first) receiveShare(first);
  NATIVE.initNotificationTap((url) => {
    const i = String(url).indexOf('#');
    location.hash = i >= 0 ? String(url).slice(i) : '#/home';
  });
  setupAlerts();
  let alertTimer = null;
  store.subscribe(() => {
    clearTimeout(alertTimer);
    alertTimer = setTimeout(() => setupAlerts(), 3000);
  });
  if (nativeDriveLinked() && store.get().settings.driveAuto) syncNow();
  openRefresh();
  document.addEventListener?.('visibilitychange', () => {
    if (document.visibilityState === 'visible') openRefresh();
  });
}

// 기록을 읽지 못했을 때. 다른 화면은 열지 않는다(고치면 빈 기록이 원래 기록 위에 저장된다).
// 잠깐의 문제가 많아서 먼저 다시 시도하게 하고, 그래도 안 되면 백업이나 빈 기록으로 시작할 길을 보여 준다.
let loadFails = 0;
function renderLoadFail(e) {
  loadFails++;
  app.innerHTML = `<main class="view load-fail"><section class="card">
    <h2>기록을 불러오지 못했어요</h2>
    <p><b>저장해 둔 기록은 지우거나 바꾸지 않았어요.</b> 빈 화면에서 고치면 원래 기록이 지워질 수 있어서 여기서 멈췄어요.</p>
    <p>다시 시도해 보세요. 계속 안 되면 앱을 완전히 닫았다가 다시 열어 주세요. 기기 저장 공간이 거의 찼을 때도 이럴 수 있어요.</p>
    <div class="row end"><button type="button" class="btn" id="load-retry">다시 시도</button></div>
    ${loadFails > 1 ? `<h3>그래도 안 되면</h3>
    <p class="muted small">아래 둘은 읽지 못한 기록을 새 기록으로 바꿔요. 앱을 다시 열어 봐도 안 될 때만 쓰세요. AI 키는 다시 넣어야 해요.</p>
    <div class="row wrap"><label class="btn ghost small file">백업 불러오기<input type="file" id="load-restore" accept="application/json,.json" hidden></label>
      <button type="button" class="btn danger small" id="load-blank">빈 기록으로 시작</button></div>` : ''}
    <p class="muted small">오류: ${esc(e?.message || e?.name || '알 수 없음')}</p>
  </section></main>`;
  $('#load-retry').onclick = () => {
    app.innerHTML = '<p class="loading">불러오는 중…</p>';
    openRecord();
  };
  if (loadFails < 2) return;
  $('#load-restore').onchange = async (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    try {
      const next = importBackup(await file.text(), null);
      if (!confirm(`읽지 못한 기록 대신 이 백업으로 시작할까요? 읽지 못한 기록은 되돌릴 수 없어요.\n\n백업 파일: ${M.recordSummary(next)}`)) return;
      store.startWith(next);
      run();
    } catch (err) {
      toast(err.message || '불러오지 못했어요.');
    }
  };
  $('#load-blank').onclick = () => {
    if (!confirm('빈 기록으로 시작할까요? 읽지 못한 기록은 되돌릴 수 없어요.')) return;
    store.startWith();
    run();
  };
}

async function openRecord() {
  try {
    await store.init();
  } catch (e) {
    console.warn(e);
    renderLoadFail(e);
    return;
  }
  run();
}

function start() {
  readShare();
  openRecord();
}

// 기록을 읽은 뒤에만: 화면, 동기화, 식단 짜기, 알림
function run() {
  store.subscribe(render);
  store.onSave((e) => {
    paintSaveError(e);
    if (e) toast('저장하지 못했어요. 화면 위 안내를 봐 주세요.', 3500);
  });
  watchSync();
  window.addEventListener('hashchange', () => {
    // 다른 화면으로 가면 열려 있던 창은 닫는다.
    const dlg = $('#dialog');
    if (dlg?.open) dlg.close();
    render();
  });
  render();
  // 식단 짜기: 다른 화면에서도 띠로 보이고, 식단 계획 화면은 진행에 맞춰 다시 그린다
  planner.subscribe(() => {
    paintBanner();
    if (currentView().key === 'checkup') render();
  });
  // 앱이 닫혀 멈췄던 식단 짜기는 다시 열면 이어서 한다
  planner.resume();
  paintBanner();
  if (NATIVE.isNative()) startNative();
  else {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').then(() => setupAlerts()).catch(() => {});
    let cookTimer = null;
    store.subscribe(() => {
      clearTimeout(cookTimer);
      cookTimer = setTimeout(() => setupWebCookTimers(), 3000);
    });
  }
  navigator.storage?.persist?.().catch(() => {});
}

// 화면 시험(test/ui-smoke)에서 창을 바로 열어 보려고 둔다.
globalThis.__sikdan = { fillShop, openFillByHand, store, openRecipe, openCookMode, openBatch, openHeliosIn, openPhotoAdd, openSavedRecipe, planner };

start();
