import * as M from './model.js';
import { createStore, exportBackup, importBackup } from './store.js';

const store = createStore();
const $ = (sel, root = document) => root.querySelector(sel);
const app = $('#app');

const ui = {
  fridgeFilter: 'all',
  fridgeQuery: '',
  memoFilter: 'waiting',
  weekOffset: 0,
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
};

const icon = (name, cls = '') =>
  `<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

const VIEWS = [
  { key: 'home', label: '홈', render: renderHome },
  { key: 'fridge', label: '냉장고', render: renderFridge },
  { key: 'plan', label: '식단표', render: renderPlan },
  { key: 'memo', label: '메모', render: renderMemo },
  { key: 'settings', label: '설정', render: renderSettings },
];

function currentView() {
  const key = location.hash.replace(/^#\/?/, '').split('?')[0] || 'home';
  return VIEWS.find((v) => v.key === key) || VIEWS[0];
}

// ---------- 공통 ----------

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('show'), 2200);
}

function openDialog(html, onMount) {
  const dlg = $('#dialog');
  dlg.innerHTML = `<form method="dialog" class="sheet">${html}</form>`;
  dlg.showModal();
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); }, { once: true });
  onMount?.(dlg.querySelector('form'), () => dlg.close());
}

function applyTheme(theme) {
  if (theme === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.dataset.theme = theme;
}

function render() {
  const view = currentView();
  const s = store.get();
  applyTheme(s.settings.theme);
  document.title = view.key === 'home' ? '식단' : `${view.label} · 식단`;
  app.innerHTML = `
    <header class="topbar"><h1>${view.key === 'home' ? '이번 주 식단' : esc(view.label)}</h1>
      <span class="today">${M.formatMonthDay(today())} (${M.DAYS.find((d) => d.key === M.dayKeyOf(today())).label})</span></header>
    <main class="view view-${view.key}">${view.render(s)}</main>
    <nav class="tabbar">${VIEWS.map((v) => `
      <a href="#/${v.key}" class="${v.key === view.key ? 'on' : ''}" aria-label="${v.label}">${icon(v.key)}<span>${v.label}</span></a>`).join('')}
    </nav>`;
  bind[view.key]?.(s);
}

const bind = {};

// ---------- 홈 ----------

function renderHome(s) {
  const t = today();
  const start = M.weekStart(t);
  const week = M.getWeek(s, start);
  const meals = M.todaysMeals(s, t);
  const soon = M.useSoon(s.ingredients, t);
  const waiting = s.memos.filter((m) => m.status === 'waiting');
  const checkup = M.nextCheckup(t, s.settings.checkupDay);
  const checkupDays = M.daysBetween(t, checkup);

  const todayCard = meals.length
    ? meals.map((m) => `<div class="meal"><b>${m.label}</b>${m.slot.dishes.length
        ? m.slot.dishes.map((d) => `<span class="dish">${esc(d.name)}</span>`).join('')
        : '<span class="muted">메뉴를 아직 안 정했어요</span>'}</div>`).join('')
    : '<p class="muted">오늘은 요리할 끼니가 없어요.</p>';

  const weekRows = M.weekDates(start).map((d) => {
    const cells = M.MEALS.map((m) => ({ m, slot: M.getSlot(week, M.slotKey(d.key, m.key)) }))
      .filter((c) => c.slot.cook);
    const body = cells.length
      ? cells.map((c) => `<span class="mini"><i>${c.m.label}</i> ${c.slot.dishes.length ? esc(c.slot.dishes.map((x) => x.name).join(', ')) : '<em>비어 있음</em>'}</span>`).join('')
      : '<span class="muted">쉬는 날</span>';
    return `<li class="${d.date === t ? 'is-today' : ''}"><span class="d">${d.label}</span><div>${body}</div></li>`;
  }).join('');

  return `
    <section class="card">
      <h2>오늘</h2>
      ${todayCard}
    </section>
    <section class="card">
      <div class="card-head"><h2>먼저 쓸 재료</h2><a href="#/fridge" class="link">냉장고</a></div>
      ${soon.length
        ? `<div class="chips">${soon.map((i) => { const st = M.expiryStatus(i, t); return `<span class="chip ${st.level}">${esc(i.name)} <small>${st.label}</small></span>`; }).join('')}</div>`
        : `<p class="muted">${s.ingredients.length ? '3일 안에 기한이 끝나는 재료가 없어요.' : '냉장고에 재료를 적어 두면 여기서 먼저 쓸 것을 알려 줘요.'}</p>`}
    </section>
    <section class="card">
      <div class="card-head"><h2>이번 주 <small>${M.weekLabel(start)}</small></h2><a href="#/plan" class="link">식단표</a></div>
      <p class="muted small">요리할 칸 ${M.cookSlotCount(week)}개 중 ${M.filledSlotCount(week)}개 채움</p>
      <ul class="week-list">${weekRows}</ul>
    </section>
    <section class="card checkup">
      <h2>정기점검</h2>
      <p>${checkupDays === 0 ? '오늘이 점검일이에요.' : `다음 점검은 ${M.formatMonthDay(checkup)}(${M.DAYS.find((d) => d.key === s.settings.checkupDay).label}), ${checkupDays}일 뒤예요.`}
      메모함에 고를 메뉴가 ${waiting.length}개 있어요.</p>
      <p class="muted small">AI가 식단을 짜 주는 주간 점검은 다음 단계에서 붙어요. 지금은 식단표에 직접 적을 수 있어요.</p>
      <div class="row"><a class="btn ghost" href="#/memo">메모함</a><a class="btn ghost" href="#/plan">식단표 적기</a></div>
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
      <p class="muted small">쉼표나 줄바꿈으로 여러 개를 한 번에 넣어요. 기한을 안 쓰면 흔한 보관 기간으로 추정해 두고 '추정'으로 표시해요.</p>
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

bind.fridge = () => {
  $('#quick-add').onclick = () => {
    const text = $('#quick').value;
    const parsed = M.parseIngredientLine(text);
    if (!parsed.length) return toast('재료를 적어 주세요.');
    const loc = $('#quick-loc').value;
    store.update((s) => {
      let list = s.ingredients;
      for (const p of parsed) list = M.mergeIngredient(list, M.makeIngredient({ ...p, location: loc || undefined }, today()));
      return { ...s, ingredients: list };
    });
    toast(`${parsed.length}개 넣었어요.`);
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
          ${slot.dishes.length ? slot.dishes.map((x) => `<span>${esc(x.name)}</span>`).join('') : slot.cook ? '<em>+</em>' : '<em class="off">·</em>'}
        </button></td>`;
      }).join('')}
    </tr>`).join('');
  return `
    <div class="weeknav">
      <button class="icon-btn" id="wk-prev" aria-label="지난주">${icon('left')}</button>
      <div><b>${M.weekLabel(start)}</b><small>${ui.weekOffset === 0 ? '이번 주' : ui.weekOffset === 1 ? '다음 주' : ui.weekOffset === -1 ? '지난주' : ''}</small></div>
      <button class="icon-btn" id="wk-next" aria-label="다음 주">${icon('right')}</button>
    </div>
    <p class="muted small center">요리할 칸 ${M.cookSlotCount(week)}개 중 ${M.filledSlotCount(week)}개 채움 · 칸을 눌러 메뉴를 적고, 끌어서 옮겨요.</p>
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
  const waiting = s.memos.filter((m) => m.status === 'waiting');
  const others = M.DAYS.flatMap((d) => M.MEALS.filter((m) => s.settings.visibleMeals.includes(m.key)).map((m) => M.slotKey(d.key, m.key))).filter((k) => k !== key);
  openDialog(`
    <h2>${slotName(key)} <small>${M.weekLabel(start)}</small></h2>
    <label class="check"><input type="checkbox" name="cook" ${slot.cook ? 'checked' : ''}> 이 끼니에 요리해요</label>
    <label>메뉴 <small class="muted">한 줄에 하나</small><textarea name="dishes" rows="4" placeholder="김치찌개&#10;계란말이">${esc(slot.dishes.map((d) => d.name).join('\n'))}</textarea></label>
    ${waiting.length ? `<div class="pick"><p class="small muted">메모함에서 넣기</p><div class="chips">${waiting.map((m) => `<button type="button" class="chip add" data-memo="${m.id}">${icon('plus')}${esc(m.title)}</button>`).join('')}</div></div>` : ''}
    <label>다른 칸과 바꾸기<select name="swap"><option value="">바꾸지 않음</option>${others.map((k) => `<option value="${k}">${slotName(k)}</option>`).join('')}</select></label>
    <div class="row end">
      <button value="cancel" class="btn ghost">닫기</button>
      <button type="button" class="btn" data-act="save">저장</button>
    </div>`, (form, close) => {
    const picked = new Set();
    form.querySelectorAll('[data-memo]').forEach((b) => {
      b.onclick = () => {
        const memo = s.memos.find((m) => m.id === b.dataset.memo);
        const ta = form.elements.dishes;
        ta.value = (ta.value.trim() ? `${ta.value.trim()}\n` : '') + memo.title;
        form.elements.cook.checked = true;
        picked.add(memo.id);
        b.disabled = true;
      };
    });
    form.querySelector('[data-act="save"]').onclick = () => {
      const f = new FormData(form);
      const names = String(f.get('dishes') || '').split('\n').map((x) => x.trim()).filter(Boolean);
      const prev = slot.dishes;
      const dishes = names.map((name) => {
        const keep = prev.find((d) => d.name === name);
        if (keep) return keep;
        const memo = s.memos.find((m) => picked.has(m.id) && m.title === name);
        return { id: M.uid('dish'), name, ...(memo ? { memoId: memo.id } : {}) };
      });
      store.update((st) => {
        let next = M.setSlot(st, start, key, { cook: f.get('cook') === 'on' || dishes.length > 0, dishes });
        next = { ...next, memos: next.memos.map((m) => (picked.has(m.id) && dishes.some((d) => d.memoId === m.id) ? { ...m, status: 'planned' } : m)) };
        const swap = f.get('swap');
        if (swap) next = M.swapSlots(next, start, key, swap);
        return next;
      });
      close();
    };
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
          ${m.links.filter((l) => !m.youtubeId || l !== m.links[0]).map((l) => `<a class="small" href="${esc(l)}" target="_blank" rel="noopener">${esc(l.length > 40 ? `${l.slice(0, 40)}…` : l)}</a>`).join('')}
          <div class="row">
            <select data-status="${m.id}" aria-label="상태">${M.MEMO_STATUS.map((st) => `<option value="${st.key}" ${st.key === m.status ? 'selected' : ''}>${st.label}</option>`).join('')}</select>
            ${m.status === 'waiting' ? `<button type="button" class="btn small" data-plan="${m.id}">식단에 넣기</button>` : ''}
            <button type="button" class="btn ghost small" data-edit="${m.id}">고치기</button>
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
  };
  document.querySelectorAll('.seg button').forEach((b) => { b.onclick = () => { ui.memoFilter = b.dataset.f; render(); }; });
  document.querySelectorAll('[data-status]').forEach((sel) => {
    sel.onchange = () => store.update((s) => ({ ...s, memos: s.memos.map((m) => (m.id === sel.dataset.status ? { ...m, status: sel.value } : m)) }));
  });
  document.querySelectorAll('[data-plan]').forEach((b) => { b.onclick = () => planMemo(b.dataset.plan); });
  document.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => editMemo(b.dataset.edit); });
};

function planMemo(memoId) {
  const s = store.get();
  const memo = s.memos.find((m) => m.id === memoId);
  const thisWeek = M.weekStart(today());
  const weeks = [thisWeek, M.addDays(thisWeek, 7)];
  const meals = M.MEALS.filter((m) => s.settings.visibleMeals.includes(m.key));
  openDialog(`
    <h2>식단에 넣기 <small>${esc(memo.title)}</small></h2>
    <label>주<select name="week">${weeks.map((w, i) => `<option value="${w}">${i ? '다음 주' : '이번 주'} (${M.weekLabel(w)})</option>`).join('')}</select></label>
    <div class="grid2">
      <label>요일<select name="day">${M.DAYS.map((d) => `<option value="${d.key}">${d.label}</option>`).join('')}</select></label>
      <label>끼니<select name="meal">${meals.map((m) => `<option value="${m.key}" ${m.key === 'dinner' ? 'selected' : ''}>${m.label}</option>`).join('')}</select></label>
    </div>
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
      <label>API 키<input name="aiKey" type="password" autocomplete="off" value="${esc(st.aiKey)}" placeholder="다음 단계 AI 기능에서 써요"></label>
      <p class="muted small">키는 이 기기에만 저장되고 백업 파일에는 기본으로 빠져요.</p>

      <h2>화면</h2>
      <label>테마<select name="theme"><option value="auto" ${st.theme === 'auto' ? 'selected' : ''}>기기 설정 따르기</option><option value="light" ${st.theme === 'light' ? 'selected' : ''}>밝게</option><option value="dark" ${st.theme === 'dark' ? 'selected' : ''}>어둡게</option></select></label>
      <div class="row end"><button type="button" class="btn" id="settings-save">저장</button></div>
    </form>
    <section class="card">
      <h2>데이터</h2>
      <p class="muted small">모든 기록은 이 기기 안에만 있어요. 폰을 바꾸거나 브라우저 데이터를 지우기 전에 백업해 두세요.</p>
      <div class="row">
        <button type="button" class="btn ghost" id="backup">백업 파일 받기</button>
        <label class="btn ghost file">백업 불러오기<input type="file" id="restore" accept="application/json,.json" hidden></label>
      </div>
      <div class="row"><button type="button" class="btn danger" id="wipe">모두 지우기</button></div>
    </section>
    <p class="muted small center">식단 v0.1 · 1단계</p>`;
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
        theme: f.get('theme'),
      },
    }));
    toast('저장했어요.');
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
  window.addEventListener('hashchange', render);
  render();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
  navigator.storage?.persist?.().catch(() => {});
}

start();
