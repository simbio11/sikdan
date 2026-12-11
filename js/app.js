import * as M from './model.js';
import * as K from './kitchen.js';
import * as AI from './ai.js';
import * as D from './dashboard.js';
import * as S from './sync.js';
import { createStore, exportBackup, importBackup } from './store.js';

const store = createStore();
const $ = (sel, root = document) => root.querySelector(sel);
const app = $('#app');

const ui = {
  fridgeFilter: 'all',
  fridgeQuery: '',
  memoFilter: 'waiting',
  weekOffset: 0,
  checkup: null, // 주간 점검 진행 상태
  shopWeek: null,
};

const today = () => M.toISODate(new Date());

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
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
  { key: 'checkup', label: '주간 점검', render: renderCheckup },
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
function openDialog(html, onMount) {
  const dlg = $('#dialog');
  dlg.innerHTML = `<form method="dialog" class="sheet">${html}</form>`;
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
  // 끝낸 점검에 다시 들어오면 처음부터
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
  const memos = D.newMemos(s);

  const dayKey = M.dayKeyOf(t);
  const todayDishes = meals.length
    ? meals.map((m) => `<div class="meal"><b>${m.label}</b>${m.slot.dishes.length
        ? m.slot.dishes.map((d) => dishButton(start, M.slotKey(dayKey, m.key), d)).join('')
        : '<a class="muted small" href="#/plan">메뉴 정하기</a>'}</div>`).join('')
    : '<p class="muted">오늘은 요리할 끼니가 없어요.</p>';
  let nextLine = '';
  if (next && next.date === t) {
    nextLine = next.missing.length
      ? `<p class="need">${icon('shop')}<span>${next.meal.label}에 사야 할 것: <b>${esc(next.missing.join(', '))}</b></span></p>`
      : next.known ? `<p class="need ok">${icon('check')}<span>${next.meal.label} 재료는 집에 다 있어요.</span></p>` : '';
  } else if (next) {
    nextLine = `<p class="next">다음 요리는 <b>${whenLabel(next.date, t)} ${next.meal.label}</b> ${next.dishes.map((d) => dishButton(next.start, next.key, d)).join('')}
      ${next.missing.length ? `<small class="muted">사야 할 것: ${esc(next.missing.join(', '))}</small>` : ''}</p>`;
  }
  if (meals.some((m) => m.slot.dishes.some((d) => !d.cookedAt))) nextLine += '<p class="muted small">메뉴를 누르면 레시피를 보고, 다 만들면 재고에서 빼요.</p>';

  const target = K.checkupTarget(t, s.settings.checkupDay);
  const done = s.settings.lastCheckup === target;

  const weekRows = M.weekDates(start).map((d) => {
    const cells = M.MEALS.map((m) => ({ m, slot: M.getSlot(week, M.slotKey(d.key, m.key)) }))
      .filter((c) => c.slot.cook);
    const body = cells.length
      ? cells.map((c) => `<span class="mini"><i>${c.m.label}</i> ${c.slot.dishes.length ? c.slot.dishes.map((x) => `<span class="${x.cookedAt ? 'done' : ''}">${x.cookedAt ? icon('check', 'tiny') : ''}${esc(x.name)}</span>`).join(', ') : '<em>비어 있음</em>'}</span>`).join('')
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
      ${nextLine}
    </section>
    <nav class="stats">${stats.map((x) => `<a href="${x.href}">${icon(x.icon)}<b>${x.value}</b><small>${x.label}</small></a>`).join('')}</nav>
    ${unrated.length ? `<section class="card">
      <div class="card-head"><h2>어땠어요?</h2><small class="muted">다음 식단에 반영해요</small></div>
      <ul class="rate-list">${unrated.slice(0, 3).map((x) => `<li><span><small class="muted">${x.day.label} ${x.meal.label}</small> ${esc(x.dish.name)}</span>
        <span class="row"><button type="button" class="chip" data-rate="${x.start}|${x.key}|${x.dish.id}|good">좋았어요</button><button type="button" class="chip" data-rate="${x.start}|${x.key}|${x.dish.id}|bad">별로</button></span></li>`).join('')}</ul>
      ${unrated.length > 3 ? `<p class="muted small">${unrated.length - 3}개 더 있어요. 주간 점검에서 한꺼번에 할 수 있어요.</p>` : ''}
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
      <div class="card-head"><h2>장보기 <small>${M.weekLabel(shop.week)}</small></h2><a href="#/shop" class="link">목록</a></div>
      ${shop.left ? `<p>살 것 ${shop.left}개가 남았어요.</p><div class="chips">${shop.names.map((n) => `<span class="chip">${esc(n)}</span>`).join('')}${shop.left > shop.names.length ? `<span class="chip muted">외 ${shop.left - shop.names.length}개</span>` : ''}</div>` : '<p>목록에 있는 것을 다 샀어요.</p>'}
    </section>` : ''}
    ${memos.length ? `<section class="card">
      <div class="card-head"><h2>먹고 싶은 것</h2><a href="#/memo" class="link">메모함</a></div>
      <ul class="memo-mini">${memos.map((m) => `<li>${m.youtubeId ? icon('play', 'tiny') : ''}${esc(m.dish || m.title)}</li>`).join('')}</ul>
      ${waiting.length > memos.length ? `<p class="muted small">모두 ${waiting.length}개가 기다리고 있어요.</p>` : ''}
    </section>` : ''}
    <section class="card checkup">
      <h2>주간 점검</h2>
      <p>${done ? `${M.weekLabel(target)} 식단은 점검을 마쳤어요.` : checkupDays === 0 ? '오늘이 점검일이에요.' : `다음 점검은 ${M.formatMonthDay(checkup)}(${M.DAYS.find((d) => d.key === s.settings.checkupDay).label}), ${checkupDays}일 뒤예요.`}
      메모함에 고를 메뉴가 ${waiting.length}개 있어요.</p>
      <p class="muted small">지난주 돌아보기, 냉장고 확인, 요리할 칸과 메모 고르기를 하면 AI가 ${M.weekLabel(target)} 식단 초안과 장보기 목록을 만들어요.</p>
      <div class="row"><a class="btn" href="#/checkup">${done ? '다시 점검하기' : '점검 시작'}</a><a class="btn ghost" href="#/plan">식단표</a></div>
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

bind.home = () => {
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

// AI 가 나눈 재료를 보여 주고 고른 것만 넣는다.
function previewIngredients(items, loc) {
  const t = today();
  const ings = items.map((it) => M.makeIngredient({
    name: it.name,
    qty: it.qty,
    unit: it.unit,
    location: loc || it.location || undefined,
    expiresAt: it.days != null ? M.addDays(t, it.days) : '',
    expiryGuessed: it.days != null ? true : undefined,
  }, t));
  openDialog(`
    <h2>이렇게 넣을까요?</h2>
    <p class="muted small">AI가 나눈 결과예요. 뺄 것은 체크를 풀어 주세요. 양이나 기한은 넣은 뒤에도 고칠 수 있어요.</p>
    <ul class="preview">${ings.map((ing, i) => `<li><label class="check"><input type="checkbox" name="pick" value="${i}" checked>
      <span><b>${esc(ing.name)}</b> ${esc(M.formatQty(ing))}
      <small class="muted">${M.LOCATIONS.find((l) => l.key === ing.location)?.label || ''} · ${ing.expiresAt ? `${M.formatMonthDay(ing.expiresAt)}까지(추정)` : '기한 없음'}</small></span></label></li>`).join('')}</ul>
    <div class="row end"><button value="cancel" class="btn ghost">닫기</button><button type="button" class="btn" data-act="save">넣기</button></div>`,
  (form, close) => {
    form.querySelector('[data-act="save"]').onclick = () => {
      const picked = new FormData(form).getAll('pick').map(Number);
      if (!picked.length) return toast('넣을 재료를 골라 주세요.');
      addIngredients(picked.map((i) => ings[i]));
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
          ${slot.dishes.length ? slot.dishes.map((x) => `<span class="${x.cookedAt ? 'done' : ''}">${x.locked ? icon('lock', 'tiny') : ''}${x.cookedAt ? icon('check', 'tiny') : ''}${esc(x.name)}</span>`).join('') : slot.cook ? '<em>+</em>' : '<em class="off">·</em>'}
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
    <table class="plan"><thead><tr><th></th>${meals.map((m) => `<th scope="col">${m.label}</th>`).join('')}</tr></thead>
      <tbody>${rows}</tbody></table>
    ${ui.weekOffset !== 0 ? '<div class="row center"><button class="btn ghost" id="wk-now">이번 주로</button></div>' : ''}`;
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
  const info = (d) => [K.ROLES[d.role], d.minutes ? `${d.minutes}분` : '', d.cookedAt ? `${M.formatMonthDay(d.cookedAt)} 만듦` : '', d.rating === 'good' ? '좋았어요' : d.rating === 'bad' ? '별로였어요' : ''].filter(Boolean).join(' · ');
  openDialog(`
    <h2>${slotName(key)} <small>${M.weekLabel(start)}</small></h2>
    <label class="check"><input type="checkbox" name="cook" ${slot.cook ? 'checked' : ''}> 이 끼니에 요리해요</label>
    ${slot.dishes.length ? `<ul class="dish-list">${slot.dishes.map((d) => `<li class="${d.cookedAt ? 'done' : ''}">
      <div><b>${esc(d.name)}</b>${info(d) ? `<small class="muted">${esc(info(d))}</small>` : ''}</div>
      <div class="row"><button type="button" class="btn small" data-recipe="${d.id}">레시피</button>
      <button type="button" class="btn ghost small ${d.locked ? 'on' : ''}" data-lock="${d.id}" aria-pressed="${d.locked ? 'true' : 'false'}">${icon('lock')}${d.locked ? '고정됨' : '고정'}</button></div></li>`).join('')}</ul>` : ''}
    <label>메뉴 <small class="muted">한 줄에 하나</small><textarea name="dishes" rows="3" placeholder="김치찌개&#10;계란말이">${esc(slot.dishes.map((d) => d.name).join('\n'))}</textarea></label>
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
      store.update((st) => K.applyDraft(st, start, draft, [key]));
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

function openRecipe(start, key, dishId, opts = {}) {
  const t = today();
  let s = store.get();
  const dish = K.findDish(s, start, key, dishId);
  if (!dish) return;
  let recipe = dish.recipeId ? s.recipes[dish.recipeId] : null;
  if (!recipe) {
    const old = K.findRecipeByName(s, dish.name);
    if (old) {
      store.update((st) => K.attachRecipe(st, start, key, dishId, old).state);
      s = store.get();
      recipe = old;
    }
  }
  const slot = M.getSlot(M.getWeek(s, start), key);
  const servings = opts.servings || K.slotServings(s, slot);
  const list = recipe
    ? K.markHave(s, recipe.ingredients.map((i) => ({ ...i, qty: i.qty == null ? null : Math.round((i.qty * servings) / (recipe.servings || servings) * 100) / 100 })), t)
    : K.markHave(s, K.dishIngredients(s, dish, servings), t);
  const need = list.filter((i) => i.have === 'no' || i.have === 'some').length;
  openDialog(`
    <h2>${esc(dish.name)} <small>${slotName(key)}</small></h2>
    ${opts.notice ? `<p class="notice">${esc(opts.notice)}</p>` : ''}
    <div class="row between">
      <div class="stepper"><button type="button" class="icon-btn" data-srv="-1" aria-label="한 인분 줄이기">−</button><b>${servings}인분</b><button type="button" class="icon-btn" data-srv="1" aria-label="한 인분 늘리기">+</button></div>
      <span class="muted small">${recipe?.minutes || dish.minutes ? `${recipe?.minutes || dish.minutes}분` : ''}</span>
    </div>
    ${list.length ? `<h3>재료 ${need ? `<small class="muted">${need}개는 사야 해요</small>` : ''}</h3>
    <ul class="ing-list">${list.map((i) => `<li><span>${esc(i.name)} <small>${esc(M.formatQty(i))}</small></span><span class="have ${i.have}">${HAVE_LABEL[i.have]}</span></li>`).join('')}</ul>`
    : '<p class="muted">아직 재료를 몰라요. 레시피를 만들면 재료와 순서가 나와요.</p>'}
    ${recipe?.substitutes?.length ? `<h3>없으면 이걸로</h3><ul class="plain">${recipe.substitutes.map((x) => `<li>${esc(x.missing)} 대신 ${esc(x.use)}</li>`).join('')}</ul>` : ''}
    ${recipe ? `<h3>만드는 순서</h3><ol class="steps">${recipe.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}
    ${recipe?.tips?.length ? `<h3>요령</h3><ul class="plain">${recipe.tips.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${recipe?.source && /^https?:\/\//.test(recipe.source) ? `<p><a href="${esc(recipe.source)}" target="_blank" rel="noopener">메모에 남긴 원래 링크 보기</a></p>` : ''}
    ${recipe ? '<p class="muted small">AI가 만든 레시피예요. 간과 익힘은 맛보며 맞춰 주세요.</p>' : ''}
    ${dish.cookedAt ? `<div class="rate"><span>${M.formatMonthDay(dish.cookedAt)}에 만들었어요. 어땠어요?</span>
      <div class="row"><button type="button" class="chip ${dish.rating === 'good' ? 'on' : ''}" data-rate="good">좋았어요</button><button type="button" class="chip ${dish.rating === 'bad' ? 'on' : ''}" data-rate="bad">별로였어요</button></div></div>` : ''}
    <div class="row end wrap">
      <button value="cancel" class="btn ghost">닫기</button>
      <button type="button" class="btn ghost" data-act="gen">${icon('spark')}${recipe ? '레시피 다시 만들기' : 'AI 레시피 만들기'}</button>
      ${dish.cookedAt
        ? '<button type="button" class="btn ghost" data-act="uncook">완료 취소</button>'
        : `<button type="button" class="btn" data-act="cook">${icon('check')}요리 완료</button>`}
    </div>`, (form) => {
    form.querySelectorAll('[data-srv]').forEach((b) => {
      b.onclick = () => openRecipe(start, key, dishId, { servings: Math.max(1, servings + Number(b.dataset.srv)) });
    });
    form.querySelectorAll('[data-rate]').forEach((b) => {
      b.onclick = () => {
        store.update((st) => K.rateDish(st, start, key, dishId, b.dataset.rate));
        openRecipe(start, key, dishId, { servings: opts.servings });
      };
    });
    form.querySelector('[data-act="gen"]').onclick = async (e) => {
      const made = await runAI(e.currentTarget, () => AI.recipeAI(store.get(), dish, servings, today()));
      if (!made) return;
      store.update((st) => K.attachRecipe(st, start, key, dishId, made).state);
      openRecipe(start, key, dishId, { servings: opts.servings });
    };
    form.querySelector('[data-act="cook"]')?.addEventListener('click', () => {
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
      openRecipe(start, key, dishId, { servings: opts.servings, notice: parts.join(' ') });
    });
    form.querySelector('[data-act="uncook"]')?.addEventListener('click', () => {
      store.update((st) => K.uncookDish(st, start, key, dishId));
      openRecipe(start, key, dishId, { servings: opts.servings, notice: '완료 표시만 풀었어요. 이미 뺀 재고는 냉장고에서 고쳐 주세요.' });
    });
  });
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

function shopWeekOf(s) {
  return ui.shopWeek || s.shopping?.week || M.weekStart(today());
}

function renderShop(s) {
  const week = shopWeekOf(s);
  const thisWeek = M.weekStart(today());
  const has = s.shopping && s.shopping.week === week;
  const items = has ? s.shopping.items : [];
  const checked = items.filter((i) => i.checked).length;
  const unknown = K.weekDishes(s, week)
    .filter((x) => M.getSlot(M.getWeek(s, week), x.key).cook && !x.dish.cookedAt)
    .filter((x) => !K.dishIngredients(s, x.dish, 1).length)
    .map((x) => x.dish.name);
  const groups = [...K.SECTIONS.map((g) => g.key), 'etc']
    .map((key) => ({ key, items: items.filter((i) => (i.section || 'etc') === key) }))
    .filter((g) => g.items.length);
  return `
    <div class="seg">
      ${[thisWeek, M.addDays(thisWeek, 7)].map((w, i) => `<button data-week="${w}" class="${w === week ? 'on' : ''}">${i ? '다음 주' : '이번 주'} ${M.weekLabel(w)}</button>`).join('')}
    </div>
    <section class="card">
      <p class="small">${has ? `식단표에서 아직 안 만든 요리의 재료를 모으고, 냉장고에 있는 만큼 뺐어요. 식단을 바꿨으면 다시 계산해 주세요.` : '이 주 장보기 목록이 아직 없어요. 식단표에 메뉴를 넣고 계산해 보세요.'}</p>
      ${unknown.length ? `<p class="muted small">재료를 몰라 빠진 메뉴: ${esc(unknown.join(', '))}. 레시피를 만들면 들어가요.</p>` : ''}
      <div class="row"><button type="button" class="btn" id="shop-calc">식단표로 ${has ? '다시 ' : ''}계산</button>${items.length ? '<button type="button" class="btn ghost" id="shop-copy">목록 복사</button>' : ''}</div>
    </section>
    <div class="row add-line"><input id="shop-text" placeholder="더 살 것: 우유 1개, 키친타월"><button type="button" class="btn ghost" id="shop-add">${icon('plus')}더하기</button></div>
    ${groups.length ? groups.map((g) => `
      <section class="card shop-group"><h3>${K.sectionLabel(g.key)}</h3>
        <ul class="shop-list">${g.items.map((i) => `<li class="${i.checked ? 'checked' : ''}">
          <label class="check"><input type="checkbox" data-buy="${i.id}" ${i.checked ? 'checked' : ''}>
            <span><b>${esc(i.name)}</b> ${i.qty != null ? `<small>${esc(M.formatQty(i))}</small>` : ''}
            ${i.dishes?.length || i.have ? `<small class="muted sub">${esc([i.dishes?.length ? i.dishes.join(', ') : '', i.have ? `집에 ${i.have}` : ''].filter(Boolean).join(' · '))}</small>` : ''}</span></label>
          <button type="button" class="icon-btn" data-del="${i.id}" aria-label="${esc(i.name)} 빼기">×</button></li>`).join('')}</ul>
      </section>`).join('') : `<p class="empty">${has ? '살 것이 없어요. 냉장고에 다 있어요.' : ''}</p>`}
    ${checked ? `<div class="row center"><button type="button" class="btn" id="shop-stock">${icon('fridge')}체크한 ${checked}개 냉장고에 넣기</button></div>` : ''}`;
}

bind.shop = (s) => {
  const week = shopWeekOf(s);
  document.querySelectorAll('[data-week]').forEach((b) => { b.onclick = () => { ui.shopWeek = b.dataset.week; render(); }; });
  $('#shop-calc').onclick = () => {
    store.update((st) => K.refreshShopping(M.ensureWeek(st, week), week, today()));
    toast('장보기 목록을 새로 계산했어요.');
  };
  $('#shop-copy')?.addEventListener('click', async () => {
    const st = store.get();
    const text = [...K.SECTIONS.map((g) => g.key), 'etc'].map((key) => {
      const its = st.shopping.items.filter((i) => (i.section || 'etc') === key && !i.checked);
      return its.length ? `[${K.sectionLabel(key)}]\n${its.map((i) => `- ${i.name}${i.qty != null ? ` ${M.formatQty(i)}` : ''}`).join('\n')}` : '';
    }).filter(Boolean).join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      toast('목록을 복사했어요.');
    } catch {
      toast('복사하지 못했어요.');
    }
  });
  $('#shop-add').onclick = () => {
    const text = $('#shop-text').value;
    if (!text.trim()) return toast('살 것을 적어 주세요.');
    store.update((st) => {
      const base = st.shopping && st.shopping.week === week ? st : { ...st, shopping: { week, items: [] } };
      return K.addShoppingItem(base, text, week);
    });
  };
  document.querySelectorAll('[data-buy]').forEach((c) => {
    c.onchange = () => store.update((st) => ({ ...st, shopping: { ...st.shopping, items: st.shopping.items.map((i) => (i.id === c.dataset.buy ? { ...i, checked: c.checked } : i)) } }));
  });
  document.querySelectorAll('[data-del]').forEach((b) => {
    b.onclick = () => store.update((st) => ({ ...st, shopping: { ...st.shopping, items: st.shopping.items.filter((i) => i.id !== b.dataset.del) } }));
  });
  $('#shop-stock')?.addEventListener('click', () => {
    let count = 0;
    store.update((st) => {
      const r = K.stockChecked(st, today());
      count = r.count;
      return r.state;
    });
    toast(`${count}개를 냉장고에 넣었어요. 기한은 추정값이에요.`, 3000);
  });
};

// ---------- 주간 점검 ----------

const CHECKUP_STEPS = ['지난주 돌아보기', '냉장고 확인', '요리할 칸', '먹고 싶은 메뉴', 'AI 식단 초안', '끝'];

// 점검하는 주가 이번 주면 이미 지난 날은 고르지 않는다.
function pastDays(target) {
  const t = today();
  return M.DAYS.filter((d, i) => M.addDays(target, i) < t).map((d) => d.key);
}

function checkupState(s) {
  const target = K.checkupTarget(today(), s.settings.checkupDay);
  if (!ui.checkup || ui.checkup.target !== target) {
    const past = pastDays(target);
    const keys = K.cookKeys(s, target).filter((k) => !past.some((d) => k.startsWith(d + '-')));
    ui.checkup = { step: 0, target, keys, memoIds: [], carry: [], carried: false, draft: null };
  }
  return ui.checkup;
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
      ${M.DAYS.map((d, i) => { const gone = past.includes(d.key); return `<tr${gone ? ' class="muted"' : ''}><th>${d.label}<small>${M.formatMonthDay(M.addDays(c.target, i))}</small></th>${meals.map((m) => { const k = M.slotKey(d.key, m.key); return `<td><input type="checkbox" data-slot="${k}" aria-label="${d.label} ${m.label}" ${c.keys.includes(k) ? 'checked' : ''} ${gone ? 'disabled' : ''}></td>`; }).join('')}</tr>`; }).join('')}
      </tbody></table>
      <p class="muted small">요리할 칸 ${c.keys.length}개 · 끼니별 인원은 식단표에서 칸을 눌러 바꿔요(기본 ${s.settings.people}명).</p>`;
  } else if (c.step === 3) {
    const waiting = s.memos.filter((m) => m.status === 'waiting');
    body = `<p>이번 식단에 꼭 넣을 메뉴를 메모함에서 골라요.</p>
      ${waiting.length ? `<ul class="plain picks">${waiting.map((m) => `<li><label class="check"><input type="checkbox" data-pick="${m.id}" ${c.memoIds.includes(m.id) ? 'checked' : ''}> ${esc(m.dish || m.title)}${m.carried ? ' <small class="muted">지난주에서 넘어옴</small>' : ''}</label></li>`).join('')}</ul>`
        : '<p class="muted">메모함에 기다리는 메뉴가 없어요.</p>'}`;
  } else if (c.step === 4) {
    if (!AI.hasKey(s.settings)) {
      body = `<p>AI 키가 없어서 식단 초안은 만들 수 없어요. <a href="#/settings">설정</a>에서 키를 넣으면 돼요.</p>
        <p class="muted small">지금은 고른 칸만 식단표에 표시하고 메뉴는 직접 적을 수 있어요.</p>
        <div class="row"><button type="button" class="btn" id="ck-manual">칸만 정하고 끝내기</button></div>`;
    } else if (!c.draft) {
      body = `<p>요리할 칸 ${c.keys.length}개, 꼭 넣을 메뉴 ${c.memoIds.length}개로 식단 초안을 짜요. 냉장고에서 기한이 가까운 재료를 먼저 쓰고, 재료를 여러 끼니에 나눠 쓰게 해요.</p>
        <div class="row center"><button type="button" class="btn big" id="ck-draft">${icon('spark')}AI로 식단 짜기</button></div>`;
    } else {
      body = `${c.draft.note ? `<p class="notice">${esc(c.draft.note)}</p>` : ''}
        <ul class="draft">${c.draft.slots.map((x) => `<li><small class="muted">${slotName(x.slot)}</small>
          <div>${x.dishes.map((d) => `<span class="dish-chip">${esc(d.name)}${d.role ? ` <small>${K.ROLES[d.role]}</small>` : ''}${d.minutes ? ` <small>${d.minutes}분</small>` : ''}${d.memoId ? ' <small>메모</small>' : ''}</span>`).join('')}</div></li>`).join('')}</ul>
        <p class="muted small">넣으면 고른 칸에 있던 메뉴는 고정한 것만 남고 바뀌어요. 넣은 뒤에도 칸마다 고정하거나 다른 메뉴로 바꿀 수 있어요.</p>
        <div class="row center"><button type="button" class="btn ghost" id="ck-draft">${icon('spark')}다시 짜기</button><button type="button" class="btn" id="ck-apply">식단표에 넣기</button></div>`;
    }
  } else {
    const left = s.shopping && s.shopping.week === c.target ? s.shopping.items.length : 0;
    body = `<p class="notice">${M.weekLabel(c.target)} 식단을 식단표에 넣었어요.${left ? ` 장볼 것이 ${left}개예요.` : ''}</p>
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
      c.draft = null;
      render();
    };
  });
  document.querySelectorAll('[data-pick]').forEach((cb) => {
    cb.onchange = () => { c.memoIds = cb.checked ? [...c.memoIds, cb.dataset.pick] : c.memoIds.filter((k) => k !== cb.dataset.pick); c.draft = null; };
  });
  $('#ck-draft')?.addEventListener('click', async (e) => {
    const order = M.DAYS.flatMap((d) => M.MEALS.map((m) => M.slotKey(d.key, m.key)));
    const keys = [...c.keys].sort((a, b) => order.indexOf(a) - order.indexOf(b));
    const draft = await runAI(e.currentTarget, () => AI.draftWeekAI(M.ensureWeek(store.get(), c.target), c.target, keys, c.memoIds, today()));
    if (!draft) return;
    c.draft = draft;
    render();
  });
  const finish = (withDraft) => {
    store.update((st) => {
      let n = M.ensureWeek(st, c.target);
      const past = pastDays(c.target);
      const keep = K.cookKeys(n, c.target).filter((k) => past.some((d) => k.startsWith(d + '-')));
      n = K.setCookSlots(n, c.target, [...keep, ...c.keys]);
      if (withDraft) n = K.applyDraft(n, c.target, c.draft, c.keys);
      n = K.refreshShopping(n, c.target, today());
      return { ...n, settings: { ...n.settings, lastCheckup: c.target } };
    });
    ui.shopWeek = c.target;
    go(5);
  };
  $('#ck-apply')?.addEventListener('click', () => finish(true));
  $('#ck-manual')?.addEventListener('click', () => finish(false));
  $('#ck-plan')?.addEventListener('click', () => {
    ui.weekOffset = Math.round(M.daysBetween(M.weekStart(today()), c.target) / 7);
    location.hash = '#/plan';
  });
};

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
        <label>정기점검 요일<select name="checkupDay">${M.DAYS.map((d) => `<option value="${d.key}" ${d.key === st.checkupDay ? 'selected' : ''}>${d.label}요일</option>`).join('')}</select></label>
        <label>평일 조리 시간 한도(분)<input name="weekdayCookMinutes" type="number" min="5" step="5" value="${st.weekdayCookMinutes}"></label>
      </div>
      <label>싫어하는 재료 <small class="muted">쉼표로 구분</small><input name="dislikes" value="${esc(st.dislikes.join(', '))}"></label>
      <label>늘 있는 양념·상비 재료 <small class="muted">재고에 안 적어도 있다고 봐요</small><textarea name="staples" rows="2">${esc(st.staples.join(', '))}</textarea></label>

      <h2>AI</h2>
      <label>AI 회사<select name="aiProvider"><option value="gemini" ${st.aiProvider === 'gemini' ? 'selected' : ''}>Google Gemini</option><option value="claude" ${st.aiProvider === 'claude' ? 'selected' : ''}>Anthropic Claude</option></select></label>
      <label>API 키<input name="aiKey" type="password" autocomplete="off" value="${esc(st.aiKey)}" placeholder="키를 붙여 넣으세요"></label>
      <label>모델 <small class="muted">비우면 기본: Gemini ${AI.PROVIDERS.gemini.defaultModel}, Claude ${AI.PROVIDERS.claude.defaultModel}</small><input name="aiModel" autocomplete="off" value="${esc(st.aiModel || '')}"></label>
      <p class="muted small">Gemini 키는 Google AI Studio(aistudio.google.com/apikey)에서 구글 계정으로 무료로 만들 수 있어요. Claude 키는 Anthropic Console에서 만들고 쓴 만큼 돈이 나가요. 키는 이 기기에만 저장되고 백업 파일에는 빠져요.</p>
      <div class="row"><button type="button" class="btn ghost" id="ai-test">${icon('spark')}AI 연결 시험</button></div>

      <h2>기기 간 동기화</h2>
      <p class="muted small">구글 드라이브의 이 앱 전용 숨은 폴더에 기록을 파일 하나로 저장해서, 폰과 컴퓨터에서 같은 냉장고·식단을 봐요. 처음 한 번 구글 클라우드에서 클라이언트 ID를 만들어 넣어야 해요. <a href="https://github.com/simbio11/sikdan/blob/main/docs/DRIVE-SYNC.md" target="_blank" rel="noopener">만드는 방법</a></p>
      <label>구글 클라이언트 ID<input name="googleClientId" autocomplete="off" spellcheck="false" placeholder="123456-abc.apps.googleusercontent.com" value="${esc(st.googleClientId || '')}"></label>
      <label class="check"><input type="checkbox" name="driveAuto" ${st.driveAuto !== false ? 'checked' : ''}> 연결돼 있으면 고칠 때마다 자동으로 올리기</label>
      <p class="small" id="sync-state">${esc(syncTitle())}</p>
      <div class="row wrap"><button type="button" class="btn ghost" id="sync-go">${icon('cloud')}드라이브와 맞추기</button>
        ${tokenValid() ? '<button type="button" class="btn ghost" id="sync-off">연결 끊기</button>' : ''}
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
    <p class="muted small center">식단 v0.3 · 3단계</p>`;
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
      },
    }));
    toast('저장했어요.');
  };
  $('#sync-go').onclick = () => {
    const f = new FormData($('#settings'));
    const id = String(f.get('googleClientId') || '').trim();
    if (!S.looksLikeClientId(id)) return toast('클라이언트 ID는 "숫자-글자.apps.googleusercontent.com" 모양이에요.', 4000);
    if (id !== store.get().settings.googleClientId || (f.get('driveAuto') === 'on') !== store.get().settings.driveAuto) {
      store.update((st) => ({ ...st, settings: { ...st.settings, googleClientId: id, driveAuto: f.get('driveAuto') === 'on' } }));
    }
    syncNow({ interactive: true });
  };
  $('#sync-off')?.addEventListener('click', () => {
    S.revokeToken(sync.token);
    sync.token = null;
    sync.expiresAt = 0;
    render();
    toast('드라이브 연결을 끊었어요. 기록은 이 기기와 드라이브에 그대로 있어요.');
  });
  $('#sync-before')?.addEventListener('click', () => {
    const blob = new Blob([globalThis.localStorage.getItem(BEFORE_SYNC)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `sikdan-before-sync-${today()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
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
  $('#backup').onclick = () => {
    const blob = new Blob([exportBackup(store.get())], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `sikdan-backup-${today()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('#restore').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const next = importBackup(await file.text(), store.get());
      if (!confirm('지금 기록을 백업 파일 내용으로 바꿀까요?')) return;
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

const sync = { token: null, expiresAt: 0, busy: false, timer: null, error: '' };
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

const tokenValid = () => !!sync.token && Date.now() < sync.expiresAt - 60000;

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
  if (!S.looksLikeClientId(id)) {
    if (interactive) toast('설정에서 구글 클라이언트 ID를 먼저 넣어 주세요.');
    return;
  }
  if (sync.busy) return;
  if (!tokenValid()) {
    if (!interactive) return;
    try {
      const t = await S.requestToken(id);
      sync.token = t.token;
      sync.expiresAt = t.expiresAt;
    } catch (e) {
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
    const r = await S.syncOnce({ state: store.get(), token: sync.token, lastSynced: syncMeta().lastSynced || null, choice });
    if (r.action === 'ask') {
      sync.busy = false;
      paintSync();
      askFirstSync(r);
      return;
    }
    const at = new Date().toISOString();
    if (r.action === 'pull') {
      keepBeforeSync(store.get());
      setSyncMeta({ lastSynced: r.lastSynced, fileId: r.fileId, at });
      await store.replace(r.state, { keepStamp: true });
      toast(r.conflict ? '두 기기에서 고쳐서, 나중에 고친 드라이브 기록을 받았어요.' : '드라이브에서 새 기록을 받았어요.', 3500);
    } else {
      setSyncMeta({ lastSynced: r.lastSynced, fileId: r.fileId, at });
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
  store.subscribe((st) => {
    if (!st.settings.driveAuto || !tokenValid()) return;
    if (st.updatedAt && st.updatedAt === syncMeta().lastSynced) return;
    clearTimeout(sync.timer);
    sync.timer = setTimeout(() => syncNow(), 4000);
  });
  document.addEventListener?.('visibilitychange', () => {
    if (document.visibilityState === 'visible' && tokenValid()) syncNow();
  });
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

async function start() {
  readShare();
  await store.init();
  store.subscribe(render);
  watchSync();
  window.addEventListener('hashchange', render);
  render();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
  navigator.storage?.persist?.().catch(() => {});
}

start();
