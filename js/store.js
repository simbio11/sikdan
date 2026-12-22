// 저장소: 기기 안 IndexedDB 에 상태 하나를 통째로 저장한다.
// IndexedDB 를 못 쓰면 localStorage, 그것도 없으면(테스트) 메모리에 둔다.
import { emptyState, looksLikeRecord, normalizeState } from './model.js';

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
      // 저장 공간이 모자라면 error 없이 취소(abort)만 온다
      t.onabort = () => reject(t.error || new Error('저장이 취소됐어요.'));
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

// 저장소가 끝내 답하지 않을 때도 실패로 알 수 있게 한다.
function within(promise, ms) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('저장소가 답하지 않아요.')), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

export function createStore(backend = defaultBackend(), { timeout = 10000 } = {}) {
  let state = emptyState();
  let loaded = false; // 기록을 읽었거나 없다고 확인한 뒤에만 고치고 저장한다
  let fresh = true; // 이 기기에서 읽은 기록이 없음
  let saveError = null;
  const listeners = new Set();
  const saveListeners = new Set();
  let saving = Promise.resolve(true);

  // 늘 지금 state 를 통째로 저장하므로, 한 번 실패해도 다음 저장이 되면 빠진 것이 없다.
  function save() {
    if (!loaded) return Promise.resolve(false);
    saving = saving.then(async () => {
      try {
        await within(backend.save(state), timeout);
        saveError = null;
      } catch (e) {
        saveError = e || new Error('저장하지 못했어요.');
      }
      saveListeners.forEach((l) => {
        try {
          l(saveError);
        } catch (e) {
          console.error(e); // 화면 쪽 오류가 다음 저장을 막지 않게
        }
      });
      return !saveError;
    });
    return saving;
  }

  return {
    backend,
    // 기록을 읽는다. 읽지 못하면 던진다 — 빈 기록으로 시작하면 다음 저장이 원래 기록을 덮어쓴다.
    // 기록이 없는 것(처음 쓰는 기기)은 실패가 아니다. 실패한 뒤 다시 불러도 된다.
    async init() {
      const raw = await within(backend.load(), timeout);
      const none = raw === null || raw === undefined;
      if (!none && !looksLikeRecord(raw)) throw new Error('저장된 내용이 식단 기록이 아니에요.');
      state = normalizeState(raw);
      fresh = none;
      loaded = true;
      return state;
    },
    // 기록을 끝내 읽지 못해서 사용자가 대신 쓸 것을 골랐을 때만 부른다.
    // next 가 없으면 빈 기록으로 시작하고, 처음 고칠 때까지는 저장하지 않는다.
    startWith(next = null) {
      loaded = true;
      return next ? this.replace(next) : Promise.resolve(true);
    },
    isFresh() {
      return fresh;
    },
    get() {
      return state;
    },
    // fn(state) → 새 state. 바로 화면에 반영하고 저장은 순서대로 한다.
    // 고칠 때마다 updatedAt 을 남긴다(드라이브 동기화에서 어느 쪽이 새것인지 가린다).
    // 드라이브에서 받아 온 내용으로 바꿀 때는 keepStamp 로 받아 온 시각을 그대로 둔다.
    // 돌려주는 약속은 저장됐는지(true/false)이고 던지지 않는다.
    update(fn, { keepStamp = false } = {}) {
      if (!loaded) throw new Error('기록을 읽기 전에는 고칠 수 없어요.');
      const next = normalizeState(fn(state));
      if (!keepStamp) next.updatedAt = new Date().toISOString();
      state = next;
      const saved = save(); // 화면을 그리다 오류가 나도 저장은 되게 먼저 건다
      listeners.forEach((l) => l(state));
      return saved;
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
    // 마지막 저장이 실패했으면 그 오류, 됐으면 null
    saveError() {
      return saveError;
    },
    retrySave() {
      return save();
    },
    // 저장이 끝날 때마다 fn(오류 또는 null)
    onSave(fn) {
      saveListeners.add(fn);
      return () => saveListeners.delete(fn);
    },
  };
}

// 백업: 설정의 AI 키는 기본으로 빼고 내보낸다.
export function exportBackup(state, { includeKey = false } = {}) {
  const copy = structuredClone(state);
  if (!includeKey) {
    copy.settings.aiKey = '';
  }
  return JSON.stringify({ app: 'sikdan', exportedAt: new Date().toISOString(), state: copy }, null, 2);
}

export function importBackup(text, current) {
  const parsed = JSON.parse(text);
  const incoming = parsed && parsed.app === 'sikdan' ? parsed.state : parsed;
  if (!looksLikeRecord(incoming)) throw new Error('식단 앱 백업 파일이 아니에요.');
  const next = normalizeState(incoming);
  // 백업에 키가 비어 있으면 지금 기기의 키를 유지한다.
  if (!next.settings.aiKey && current) next.settings.aiKey = current.settings.aiKey;
  return next;
}
