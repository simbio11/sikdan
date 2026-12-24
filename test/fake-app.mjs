// 시험용 도우미: 일부러 고장 낼 수 있는 가짜 IndexedDB 와, app.js 를 띄우는 가짜 화면.
// (파일 이름이 .test.mjs 가 아니라서 혼자 돌지 않는다)

const err = (name) => Object.assign(new Error(name), { name });

// fail.open: 'error' | 'hang', fail.get: 'error', fail.put: 'error' | 'quota'
// 'quota' 는 크롬이 저장 공간이 모자랄 때 하는 대로 요청은 성공한 뒤 묶음(transaction)이 취소(abort)되고 error 이벤트는 오지 않는다.
export function fakeIndexedDB(data = {}) {
  const fail = {};
  const later = (fn) => setTimeout(fn, 0);
  const db = {
    transaction() {
      const t = { error: null };
      const request = (kind, run) => {
        const req = {};
        const mode = fail[kind];
        later(() => {
          if (mode === 'error') {
            t.error = err('UnknownError');
            t.onerror?.();
            later(() => t.onabort?.());
            return;
          }
          if (mode === 'quota') {
            t.error = err('QuotaExceededError');
            t.onabort?.();
            return;
          }
          req.result = run();
          req.onsuccess?.();
          later(() => t.oncomplete?.());
        });
        return req;
      };
      t.objectStore = () => ({
        get: (k) => request('get', () => (data[k] === undefined ? undefined : structuredClone(data[k]))),
        put: (v, k) => {
          const copy = structuredClone(v);
          return request('put', () => { data[k] = copy; });
        },
      });
      return t;
    },
  };
  return {
    data,
    fail,
    open() {
      const req = {};
      if (fail.open === 'hang') return req;
      later(() => {
        if (fail.open === 'error') {
          req.error = err('UnknownError');
          req.onerror?.();
        } else {
          req.result = db;
          req.onsuccess?.();
        }
      });
      return req;
    },
  };
}

function fakeEl() {
  return {
    innerHTML: '', textContent: '', value: '', checked: false, disabled: false, hidden: false, dataset: {},
    classList: { add() {}, remove() {} },
    elements: {},
    focus() {}, setSelectionRange() {}, showModal() {}, close() {}, click() {},
    addEventListener() {}, reportValidity: () => true,
    querySelector: () => fakeEl(), querySelectorAll: () => [],
  };
}

// 누를 수 있는 화면: innerHTML 에서 버튼·입력 칸을 찾아 준다. 같은 내용이면 같은 요소를 돌려줘 onclick 이 남는다.
// 고르개는 앱이 쓰는 #id, [data-이름], [data-이름="값"], form 만 안다.
function liveEl() {
  const el = fakeEl();
  let html = '';
  let nodes = [];
  Object.defineProperty(el, 'innerHTML', {
    get: () => html,
    set: (v) => {
      html = String(v);
      nodes = [...html.matchAll(/<(button|input|select|textarea|a)\b([^>]*)>/g)].map(([, tag, raw]) => {
        const attrs = Object.fromEntries([...raw.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map(([, k, x]) => [k, x ?? '']));
        const on = {};
        return {
          ...fakeEl(), tag, attrs, value: attrs.value ?? '', checked: 'checked' in attrs, disabled: 'disabled' in attrs, isConnected: true,
          dataset: Object.fromEntries(Object.entries(attrs).filter(([k]) => k.startsWith('data-')).map(([k, x]) => [k.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase()), x])),
          addEventListener: (t, fn) => { on[t] = fn; },
          press() { const e = { currentTarget: this, target: this, preventDefault() {} }; return this.onclick ? this.onclick(e) : on.click?.(e); },
        };
      });
    },
  });
  el.querySelectorAll = (sel) => {
    const m = sel.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/);
    if (m) return nodes.filter((n) => m[1] in n.attrs && (m[2] === undefined || n.attrs[m[1]] === m[2]));
    return sel.startsWith('#') ? nodes.filter((n) => n.attrs.id === sel.slice(1)) : [];
  };
  el.querySelector = (sel) => (sel === 'form' ? el : el.querySelectorAll(sel)[0] || null);
  el.showModal = () => { el.open = true; };
  el.close = () => { el.open = false; };
  return el;
}

export const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

// 가짜 화면을 깔고 app.js 를 새로 띄운다. 다시 부르면 앱을 껐다 켠 것과 같다(idb·localStorage 는 넘겨준 것을 그대로 쓴다).
let runs = 0;
export async function openApp({ idb, local = {}, plugins = null, fetchImpl = null, confirm = () => true, hash = '#/home', live = false }) {
  const els = {};
  const handlers = {};
  const listen = (t, fn) => { (handlers[t] ??= []).push(fn); };
  const screens = live ? { '#app': liveEl(), '#dialog': liveEl() } : {};
  const find = (sel) => Object.values(screens).flatMap((x) => x.querySelectorAll(sel));
  const $ = (sel) => screens[sel] || (live && find(sel)[0]) || (els[sel] ??= fakeEl());
  globalThis.indexedDB = idb;
  globalThis.localStorage = {
    getItem: (k) => local[k] ?? null,
    setItem: (k, v) => { local[k] = String(v); },
    removeItem: (k) => { delete local[k]; },
  };
  globalThis.location = { hash, search: '', pathname: '/' };
  globalThis.history = { replaceState() {} };
  globalThis.window = { addEventListener: listen };
  globalThis.document = {
    title: '', visibilityState: 'visible',
    documentElement: { dataset: {}, removeAttribute() {} },
    querySelector: $, querySelectorAll: (sel) => find(sel), createElement: () => fakeEl(),
    addEventListener: listen,
  };
  globalThis.confirm = confirm;
  Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
  globalThis.Capacitor = plugins ? { isNativePlatform: () => true, Plugins: plugins } : undefined;
  if (fetchImpl) globalThis.fetch = fetchImpl;
  await import(`../js/app.js?run=${++runs}`);
  // 기록을 읽어 첫 화면이 그려질 때까지(컴퓨터가 바쁘면 더 걸린다). 일부러 멈춘 저장소는 기다리지 않는다.
  for (let i = 0; i < 10 && !$('#app').innerHTML; i++) await tick();
  const fire = (t) => (handlers[t] || []).forEach((fn) => fn());
  return {
    $, local, fire,
    html: () => $('#app').innerHTML,
    go: (key) => { location.hash = `#/${key}`; fire('hashchange'); },
  };
}
