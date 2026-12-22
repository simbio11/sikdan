// 구글 드라이브 동기화: 앱 전용 숨은 폴더(appDataFolder)에 JSON 파일 하나로 저장·불러오기.
// 어느 쪽을 남길지는 기록의 updatedAt 으로 가린다(두 기기에서 같이 고쳤으면 나중 것이 이김).
import { looksLikeRecord, normalizeState } from './model.js';

export const DRIVE_FILE = 'sikdan-data.json';
export const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';

// 기기마다 다른 설정: 드라이브에 올리지 않고, 받아 올 때도 이 기기 값을 지킨다.
export const DEVICE_KEYS = ['aiKey', 'googleClientId', 'driveAuto', 'notify', 'notifyTime', 'cookRemind'];

export class SyncError extends Error {
  constructor(message, code = 'error') {
    super(message);
    this.code = code;
  }
}

// 구글 클라이언트 ID 모양 확인(숫자-영문.apps.googleusercontent.com)
export function looksLikeClientId(id) {
  return /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/i.test(String(id || '').trim());
}

export function toRemote(state, now = new Date()) {
  const copy = structuredClone(state);
  for (const k of DEVICE_KEYS) delete copy.settings[k];
  return JSON.stringify({ app: 'sikdan', savedAt: now.toISOString(), state: copy });
}

export function fromRemote(text, local) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new SyncError('드라이브 파일을 읽지 못했어요.', 'bad-file');
  }
  if (!parsed || parsed.app !== 'sikdan' || !looksLikeRecord(parsed.state)) throw new SyncError('드라이브 파일이 식단 앱 기록이 아니에요.', 'bad-file');
  const next = normalizeState(parsed.state);
  for (const k of DEVICE_KEYS) {
    if (local?.settings && k in local.settings) next.settings[k] = local.settings[k];
    else delete next.settings[k];
  }
  return next;
}

// 무엇을 할지 정한다. local·remote 는 각 기록의 updatedAt(없으면 null), lastSynced 는 이 기기가 마지막으로 맞춘 updatedAt.
// 결과 action: push(올림) | pull(받음) | none | ask(이 기기에서 처음이라 사용자에게 물음)
export function decide({ local, remote, hasRemote, lastSynced }) {
  if (!hasRemote) return { action: local ? 'push' : 'none', conflict: false };
  // 이 기기에 고친 기록이 없으면(새 기기이거나 기기 기록이 사라짐) 올릴 것이 없다. 전에 맞춘 적이 있어도 받는다.
  if (!local) return { action: remote ? 'pull' : 'none', conflict: false };
  if (local === remote) return { action: 'none', conflict: false };
  const localChanged = local !== lastSynced;
  const remoteChanged = !!remote && remote !== lastSynced;
  if (!lastSynced && remote) return { action: 'ask', conflict: true };
  if (!localChanged && !remoteChanged) return { action: 'none', conflict: false };
  if (localChanged && !remoteChanged) return { action: 'push', conflict: false };
  if (!localChanged && remoteChanged) return { action: 'pull', conflict: false };
  return { action: local >= remote ? 'push' : 'pull', conflict: true };
}

// ---------- 드라이브 API ----------

export function driveApi(token, fetchImpl = globalThis.fetch) {
  const call = async (url, init = {}) => {
    let res;
    try {
      res = await fetchImpl(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers || {}) } });
    } catch {
      throw new SyncError('인터넷 연결을 확인해 주세요.', 'network');
    }
    if (res.status === 401) throw new SyncError('구글 로그인이 끝났어요. 다시 연결해 주세요.', 'auth');
    if (res.status === 403) throw new SyncError('드라이브가 요청을 막았어요. 클라이언트 ID와 Drive API 사용 설정을 확인해 주세요.', 'forbidden');
    if (!res.ok) throw new SyncError(`드라이브 오류(${res.status})가 났어요. 잠시 뒤 다시 해 보세요.`, 'http');
    return res;
  };
  return {
    async find() {
      const q = encodeURIComponent(`name='${DRIVE_FILE}' and trashed=false`);
      const res = await call(`${API}?spaces=appDataFolder&q=${q}&fields=files(id,modifiedTime)&orderBy=modifiedTime%20desc`);
      const data = await res.json();
      return data.files && data.files[0] ? data.files[0] : null;
    },
    async download(id) {
      const res = await call(`${API}/${encodeURIComponent(id)}?alt=media`);
      return res.text();
    },
    async create(content) {
      const boundary = `sikdan${Math.random().toString(36).slice(2)}`;
      const meta = JSON.stringify({ name: DRIVE_FILE, parents: ['appDataFolder'], mimeType: 'application/json' });
      const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${content}\r\n--${boundary}--`;
      const res = await call(`${UPLOAD}?uploadType=multipart&fields=id`, {
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body,
      });
      return (await res.json()).id;
    },
    async update(id, content) {
      await call(`${UPLOAD}/${encodeURIComponent(id)}?uploadType=media`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: content,
      });
      return id;
    },
  };
}

// 한 번 맞추기. choice 는 ask 일 때 사용자가 고른 것('push' | 'pull').
// 반환: { action, conflict, state?(받아 온 기록), lastSynced, fileId }
export async function syncOnce({ state, token, lastSynced = null, choice = null, fetchImpl = globalThis.fetch }) {
  const api = driveApi(token, fetchImpl);
  const file = await api.find();
  let remoteState = null;
  if (file) remoteState = fromRemote(await api.download(file.id), state);
  let { action, conflict } = decide({
    local: state.updatedAt || null,
    remote: remoteState?.updatedAt || null,
    hasRemote: !!file,
    lastSynced,
  });
  if (action === 'ask') {
    if (!choice) return { action: 'ask', conflict: true, fileId: file.id, remoteUpdatedAt: remoteState.updatedAt || null, remoteState };
    action = choice;
  }
  if (action === 'push') {
    const content = toRemote(state);
    const fileId = file ? await api.update(file.id, content) : await api.create(content);
    return { action, conflict, lastSynced: state.updatedAt || null, fileId };
  }
  if (action === 'pull') {
    return { action, conflict, state: remoteState, lastSynced: remoteState.updatedAt || null, fileId: file.id };
  }
  return { action: 'none', conflict: false, lastSynced: state.updatedAt || lastSynced, fileId: file ? file.id : null };
}

// ---------- 구글 로그인(브라우저에서만) ----------

let gisLoading = null;

function loadGis(doc = globalThis.document) {
  if (globalThis.google?.accounts?.oauth2) return Promise.resolve();
  if (gisLoading) return gisLoading;
  gisLoading = new Promise((resolve, reject) => {
    const s = doc.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      gisLoading = null;
      reject(new SyncError('구글 로그인 도구를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.', 'network'));
    };
    doc.head.appendChild(s);
  });
  return gisLoading;
}

// 사용자가 버튼을 눌렀을 때 불러야 팝업이 막히지 않는다.
export async function requestToken(clientId, { prompt = '' } = {}) {
  await loadGis();
  return new Promise((resolve, reject) => {
    const client = globalThis.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      prompt,
      callback: (r) => {
        if (r && r.access_token) resolve({ token: r.access_token, expiresAt: Date.now() + (Number(r.expires_in) || 3600) * 1000 });
        else reject(new SyncError('구글 연결을 마치지 못했어요.', 'auth'));
      },
      error_callback: (e) => reject(new SyncError(e?.type === 'popup_closed' ? '구글 로그인 창을 닫았어요.' : '구글 로그인 창을 열지 못했어요. 팝업 차단을 확인해 주세요.', 'auth')),
    });
    client.requestAccessToken();
  });
}

export function revokeToken(token) {
  try {
    globalThis.google?.accounts?.oauth2?.revoke?.(token, () => {});
  } catch {
    // 무시
  }
}
