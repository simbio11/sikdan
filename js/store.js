// 저장소: 기기 안 IndexedDB 에 상태 하나를 통째로 저장한다.
// IndexedDB 를 못 쓰면 localStorage, 그것도 없으면(테스트) 메모리에 둔다.
import { emptyState, normalizeState } from './model.js';

const DB_NAME = 'sikdan';
const STORE = 'kv';
const KEY = 'state';

export function memoryBackend(initial = null) {
  let data = initial;
  return {
    name: 'memory',
    async load() {
      return data ? structuredClone(data) : null;
    },
    async save(state) {
      data = structuredClone(state);
    },
  };
}

function idbBackend() {
  const open = () =>
    new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  const tx = async (mode, fn) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req ? req.result : undefined);
      t.onerror = () => reject(t.error);
    });
  };
  return {
    name: 'indexeddb',
    load: () => tx('readonly', (s) => s.get(KEY)),
    save: (state) => tx('readwrite', (s) => s.put(state, KEY)),
  };
}

function localStorageBackend() {
  return {
    name: 'localstorage',
    async load() {
      const raw = localStorage.getItem(`${DB_NAME}:${KEY}`);
      return raw ? JSON.parse(raw) : null;
    },
    async save(state) {
      localStorage.setItem(`${DB_NAME}:${KEY}`, JSON.stringify(state));
    },
  };
}

export function defaultBackend() {
  if (typeof indexedDB !== 'undefined') return idbBackend();
  if (typeof localStorage !== 'undefined') return localStorageBackend();
  return memoryBackend();
}

export function createStore(backend = defaultBackend()) {
  let state = emptyState();
  const listeners = new Set();
  let saving = Promise.resolve();

  return {
    backend,
    async init() {
      try {
        state = normalizeState(await backend.load());
      } catch {
        state = emptyState();
      }
      return state;
    },
    get() {
      return state;
    },
    // fn(state) → 새 state. 바로 화면에 반영하고 저장은 순서대로 한다.
    // 고칠 때마다 updatedAt 을 남긴다(드라이브 동기화에서 어느 쪽이 새것인지 가린다).
    // 드라이브에서 받아 온 내용으로 바꿀 때는 keepStamp 로 받아 온 시각을 그대로 둔다.
    update(fn, { keepStamp = false } = {}) {
      const next = normalizeState(fn(state));
      if (!keepStamp) next.updatedAt = new Date().toISOString();
      state = next;
      listeners.forEach((l) => l(state));
      saving = saving.then(() => backend.save(state)).catch(() => {});
      return saving;
    },
    replace(next, opts) {
      return this.update(() => next, opts);
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    flush() {
      return saving;
    },
  };
}

// 백업: 설정의 AI 키는 기본으로 빼고 내보낸다.
export function exportBackup(state, { includeKey = false } = {}) {
  const copy = structuredClone(state);
  if (!includeKey) {
    copy.settings.aiKey = '';
    copy.settings.heliosToken = '';
  }
  return JSON.stringify({ app: 'sikdan', exportedAt: new Date().toISOString(), state: copy }, null, 2);
}

export function importBackup(text, current) {
  const parsed = JSON.parse(text);
  const incoming = parsed && parsed.app === 'sikdan' ? parsed.state : parsed;
  const looksValid =
    incoming &&
    typeof incoming === 'object' &&
    ['ingredients', 'memos', 'weeks', 'settings'].some((k) => k in incoming);
  if (!looksValid) throw new Error('식단 앱 백업 파일이 아니에요.');
  const next = normalizeState(incoming);
  // 백업에 키가 비어 있으면 지금 기기의 키를 유지한다.
  if (!next.settings.aiKey && current) next.settings.aiKey = current.settings.aiKey;
  if (!next.settings.heliosToken && current) next.settings.heliosToken = current.settings.heliosToken || '';
  return next;
}
