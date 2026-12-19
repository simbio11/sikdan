// 레시피 영상을 앱 안에서 끊기지 않고 재생하고, 단계를 옮기면 그 단계 구간으로 영상을 옮긴다.
// 유튜브 플레이어는 player.html(이 사이트의 작은 페이지) 안에 띄우고, 이 화면은 그 페이지에
// '여기로 가기(seek)'만 보낸다. 영상을 새로 불러오지 않으니 끊기지 않는다.
// 안드로이드 앱 화면 주소(https://localhost)는 유튜브가 받아 주지 않을 때가 있어서,
// 앱에서는 공개 사이트에 올라간 player.html 을 쓴다.

export const REMOTE_PLAYER = 'https://simbio11.github.io/sikdan/player.html';
const ID_RE = /^[\w-]{6,20}$/;

export function playerSrc(id, start = 0, { native = false, base = globalThis.location?.href, autoplay = true } = {}) {
  if (!ID_RE.test(String(id || ''))) return '';
  const t = Number.isFinite(start) && start > 0 ? Math.floor(start) : 0;
  const q = `?v=${encodeURIComponent(id)}${t ? `&t=${t}` : ''}${autoplay ? '' : '&a=0'}`;
  if (!native && base && /^https?:/i.test(String(base))) {
    try {
      return new URL(`player.html${q}`, base).href;
    } catch {
      // 아래 공개 주소로
    }
  }
  return REMOTE_PLAYER + q;
}

export function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

// 단계 i 의 영상 시각(모르면 null)
export function seekFor(times, i) {
  const t = Array.isArray(times) ? times[i] : null;
  return Number.isFinite(t) && t >= 0 ? t : null;
}

// 지금 재생 시각(초)이 몇 번째 단계인지: 시작 시각이 지난 단계 중 가장 늦게 시작하는 것. 없으면 -1
export function stepAt(times, sec) {
  if (!Array.isArray(times) || !Number.isFinite(sec)) return -1;
  let at = -1;
  let best = -Infinity;
  times.forEach((t, i) => {
    if (Number.isFinite(t) && t <= sec + 0.5 && t >= best) {
      best = t;
      at = i;
    }
  });
  return at;
}

export function hasStepTimes(recipe) {
  return Boolean(recipe?.video?.id && Array.isArray(recipe.stepTimes) && recipe.stepTimes.some((t) => Number.isFinite(t)));
}

// 한 번에 플레이어 하나만 둔다(새로 띄우면 앞의 것은 닫는다)
let current = null;

// box 안에 플레이어를 띄운다. 돌려주는 것: { seek(t), pause(), destroy(), get ready }
export function mountPlayer(box, { id, start = 0, native = false, autoplay = true, onTime, onError, base } = {}) {
  const src = playerSrc(id, start, { native, autoplay, ...(base !== undefined ? { base } : {}) });
  if (!box || !src) return null;
  current?.destroy();
  const origin = originOf(src);
  box.innerHTML = `<iframe src="${src.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}" title="요리 영상" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
  let frame = box.querySelector?.('iframe') || null;
  let ready = false;
  let plainMode = false;
  let queued = null;
  const mountedAt = Date.now();
  const reload = (t) => {
    if (frame) frame.src = playerSrc(id, t, { native, ...(base !== undefined ? { base } : {}) });
  };
  const send = (msg) => {
    try {
      frame?.contentWindow?.postMessage({ sikdan: 'player', ...msg }, origin || '*');
    } catch {
      // 창이 닫혔으면 무시
    }
  };
  const onMsg = (e) => {
    if (!frame || e.source !== frame.contentWindow) return;
    if (origin && e.origin !== origin) return;
    const d = e.data;
    if (!d || d.sikdan !== 'player-frame') return;
    if (d.type === 'ready') {
      ready = true;
      plainMode = false;
      if (queued) send(queued);
      queued = null;
    } else if (d.type === 'time' && Number.isFinite(d.t)) {
      onTime?.(d.t);
    } else if (d.type === 'error') {
      // 'api' 는 제어 없이 영상만 나오는 경우(단계 이동 때 새로 불러옴)
      if (d.code === 'api') {
        ready = false;
        plainMode = true;
        if (queued) reload(queued.t);
        queued = null;
      } else onError?.(d.code);
    }
  };
  globalThis.addEventListener?.('message', onMsg);
  const api = {
    get ready() {
      return ready;
    },
    seek(t) {
      if (!Number.isFinite(t) || t < 0) return;
      if (ready) return send({ type: 'seek', t });
      // 막 띄워서 준비 중이면 준비되는 대로 옮긴다
      if (!plainMode && Date.now() - mountedAt < 12000) {
        queued = { type: 'seek', t };
        return undefined;
      }
      // 제어가 안 되면 그 시각부터 새로 불러온다
      queued = null;
      return reload(t);
    },
    pause() {
      if (ready) send({ type: 'pause' });
    },
    destroy() {
      globalThis.removeEventListener?.('message', onMsg);
      if (current === api) current = null;
      frame = null;
      box.innerHTML = '';
    },
  };
  current = api;
  return api;
}
