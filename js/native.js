// 안드로이드 앱(Capacitor) 연결. 웹(PWA)에서는 아무것도 하지 않는다(is=false).
// 앱이 화면에 넣어 주는 연결 코드는 플러그인을 window.Capacitor.Plugins 아래에 둔다.
// - Sikdan: 직접 만든 것(android-app/.../SikdanPlugin.java) — 공유 받기, 보내기, 복사, 파일 저장, 고른 파일 다시 읽기, 구글 드라이브 연결
// - LocalNotifications: 정한 시각에 휴대폰 알림

function cap() {
  return globalThis.Capacitor || null;
}

export function isNative() {
  const c = cap();
  return Boolean(c && typeof c.isNativePlatform === 'function' && c.isNativePlatform());
}

function plug(name) {
  if (!isNative()) return null;
  const c = cap();
  if (c.Plugins && c.Plugins[name]) return c.Plugins[name];
  if (typeof c.registerPlugin === 'function') {
    try {
      return c.registerPlugin(name);
    } catch {
      return null;
    }
  }
  return null;
}

function need(name) {
  const p = plug(name);
  if (!p) throw new Error('이 기능은 식단 앱을 업데이트해야 쓸 수 있어요.');
  return p;
}

export function has(feature) {
  const p = plug(feature === 'notify' ? 'LocalNotifications' : 'Sikdan');
  if (!p) return false;
  const method = { notify: 'schedule', share: 'shareText', copy: 'copyText', save: 'saveFile', drive: 'googleToken', receive: 'takeShare', pick: 'pickFile' }[feature];
  return typeof p[method] === 'function';
}

// 다른 앱의 '공유'로 받은 글·링크. 앱이 이미 열려 있을 때 받은 것은 onShare 로, 공유로 앱이 열렸으면 바로 돌려준다.
export async function initShare(onShare) {
  const sk = plug('Sikdan');
  if (!sk) return null;
  try {
    await sk.addListener('share', (s) => onShare(s || {}));
  } catch {
    // 예전 앱
  }
  try {
    const r = await sk.takeShare();
    return (r && r.share) || null;
  } catch {
    return null;
  }
}

// 알림을 누르면 그 화면(url 의 #/…)으로
export async function initNotificationTap(onOpen) {
  const ln = plug('LocalNotifications');
  if (!ln) return;
  try {
    await ln.addListener('localNotificationActionPerformed', (e) => {
      const url = e?.notification?.extra?.url;
      if (url) onOpen(url);
    });
  } catch {
    // 없음
  }
}

export async function notifyPermission(ask = false) {
  const ln = plug('LocalNotifications');
  if (!ln) return 'unsupported';
  try {
    let p = await ln.checkPermissions();
    if (p.display !== 'granted' && ask) p = await ln.requestPermissions();
    return p.display; // granted | denied | prompt
  } catch {
    return 'unsupported';
  }
}

// 하루 알림(plan: alerts.js sikdanAlertPlan 결과)을 통째로 바꿔 건다. oldIds 는 지울 예전 id.
export async function scheduleAlerts(plan, oldIds = []) {
  const ln = need('LocalNotifications');
  if (oldIds.length) await ln.cancel({ notifications: oldIds.map((id) => ({ id })) }).catch(() => {});
  if (!plan.length) return 0;
  await ln.schedule({
    notifications: plan.map((a) => ({
      id: a.id,
      title: a.title,
      body: a.body,
      schedule: { at: new Date(a.at), allowWhileIdle: true },
      extra: { url: a.url },
    })),
  });
  return plan.length;
}

export async function cancelAlerts(ids) {
  const ln = plug('LocalNotifications');
  if (!ln || !ids.length) return;
  await ln.cancel({ notifications: ids.map((id) => ({ id })) }).catch(() => {});
}

// 지금 바로 한 번 (알림 시험)
export async function notifyNow({ id = 1, title, body, url }) {
  const ln = need('LocalNotifications');
  await ln.schedule({ notifications: [{ id, title, body, schedule: { at: new Date(Date.now() + 1000), allowWhileIdle: true }, extra: { url } }] });
}

// 요리 타이머: 끝나는 시각에 알림. id 는 타이머 id 로 정한 숫자
export function timerNoticeId(timerId) {
  let h = 0;
  for (const ch of String(timerId)) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return 100000 + (Math.abs(h) % 100000);
}

export async function scheduleTimer(tm) {
  const ln = plug('LocalNotifications');
  if (!ln) return;
  try {
    const p = await ln.checkPermissions();
    if (p.display !== 'granted') return;
    await ln.schedule({ notifications: [{ id: timerNoticeId(tm.id), title: '타이머 끝', body: `${tm.dish} · ${tm.label}`, schedule: { at: new Date(tm.end), allowWhileIdle: true }, extra: { url: './#/' } }] });
  } catch {
    // 알림 없이도 화면 타이머는 돈다
  }
}

export async function cancelTimer(tm) {
  await cancelAlerts([timerNoticeId(tm.id)]);
}

// 식단 계획을 AI 가 짜는 동안 다른 앱으로 가도 멈추지 않게, 휴대폰 알림줄에 '짜는 중' 알림을 띄워 둔다.
// (안드로이드는 앱이 뒤로 가면 잠시 뒤 멈추게 하는데, 이 알림이 떠 있는 동안은 계속 돈다)
export async function keepAlive(on, text = '') {
  const sk = plug('Sikdan');
  if (!sk || typeof sk.keepAlive !== 'function') return false;
  try {
    await sk.keepAlive({ on: Boolean(on), title: '식단 계획', text: String(text || 'AI가 식단을 짜는 중이에요') });
    return true;
  } catch {
    return false;
  }
}

export async function shareText(text, title = '식단') {
  await need('Sikdan').shareText({ text, title });
}

export async function copyText(text) {
  await need('Sikdan').copyText({ text });
}

// 파일로 저장 (휴대폰 '파일' 화면에서 둘 곳을 고른다). 저장했으면 true
export async function saveFile(name, text, mime = 'application/json') {
  const r = await need('Sikdan').saveFile({ name, text, mime });
  return Boolean(r && r.saved);
}

// 휴대폰 '파일' 화면에서 고른 파일 하나를 기억해 두고(key 마다 하나) 다음부터는 묻지 않고 다시 읽는다. 읽기만 한다.
// 드라이브 앱이 깔려 있으면 드라이브 파일도 고를 수 있어서, 구글 클라우드 등록 없이 그 파일만 볼 수 있다.
// → { name, modified, bytes } 또는 null(고르지 않음 / 고른 적 없음)
export async function pickFile(key) {
  return pickedResult(await need('Sikdan').pickFile({ key }));
}

export async function readPicked(key) {
  return pickedResult(await need('Sikdan').readPicked({ key }));
}

export async function forgetPicked(key) {
  await need('Sikdan').forgetPicked({ key });
}

function pickedResult(r) {
  if (!r || !r.data) return null;
  const bin = atob(r.data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { name: r.name || '', modified: Number(r.modified) || 0, bytes };
}

// 구글 드라이브 권한(drive.appdata). interactive=false 면 이미 허용한 경우에만 조용히 받는다.
// → { token, expiresAt }. 토큰 수명은 따로 알려 주지 않아서 50분으로 본다(다시 부르면 휴대폰이 새로 준다).
export async function googleToken({ interactive = false } = {}) {
  try {
    const r = await need('Sikdan').googleToken({ interactive });
    if (!r || !r.token) throw new Error('구글 연결을 마치지 못했어요.');
    return { token: r.token, expiresAt: Date.now() + 50 * 60 * 1000 };
  } catch (e) {
    const err = new Error(e?.message || '구글 연결을 하지 못했어요.');
    err.code = 'auth';
    throw err;
  }
}
