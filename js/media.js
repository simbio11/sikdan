// 레시피 사진·영상. 다른 사이트의 사진은 복사해 두지 않고 그 주소를 그대로 보여 주며 출처를 함께 적는다.
// AI 가 적어 준 주소는 틀릴 수 있어서, 화면에 넣기 전에 실제로 열리는지 확인한다(checkImage).
import { youtubeId } from './model.js';

export function isHttps(url) {
  try {
    return new URL(String(url)).protocol === 'https:';
  } catch {
    return false;
  }
}

export function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\.|^m\./, '');
  } catch {
    return '';
  }
}

// 유튜브 썸네일(유튜브가 주는 공개 미리보기 사진)
export function youtubeThumb(id, size = 'hqdefault') {
  return `https://i.ytimg.com/vi/${encodeURIComponent(id)}/${size}.jpg`;
}

export function watchUrl(id, start = 0) {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(id)}${start > 0 ? `&t=${Math.floor(start)}s` : ''}`;
}

// 화면 안에서 그 구간부터 재생(유튜브 퍼가기 플레이어)
export function embedUrl(id, start = 0) {
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?playsinline=1&rel=0&autoplay=1${start > 0 ? `&start=${Math.floor(start)}` : ''}`;
}

// "1:23", "01:02:03", "83", 83 → 초. 못 읽으면 null
export function parseTime(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
  const s = String(v ?? '').trim();
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s));
  const m = s.match(/^(?:(\d{1,2}):)?(\d{1,3}):(\d{2})$/);
  if (!m) return null;
  const sec = Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  return Number(m[3]) < 60 ? sec : null;
}

export function formatTime(sec) {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

// 유튜브 주소만 영상으로 받는다 → { url, id, title }
export function cleanVideo(v) {
  const url = typeof v === 'string' ? v : v?.url;
  if (!url || !isHttps(url)) return null;
  const id = youtubeId(url);
  if (!id || !/^[\w-]{6,20}$/.test(id)) return null;
  const title = typeof v === 'object' && typeof v.title === 'string' ? v.title.trim().slice(0, 120) : '';
  return { url: watchUrl(id), id, ...(title ? { title } : {}) };
}

export function cleanImage(url) {
  const s = String(url || '').trim();
  return isHttps(s) && s.length < 1000 ? s : '';
}

// 레시피에 붙은 사진·영상을 확인해서 열리는 것만 남긴다.
// checkImage(url) → true/false(사진이 실제로 열리는지), videoTitle(url) → 영상 제목(없으면 '')
// stepTimes(recipe) → [초|null](영상 단계별 구간, 못 하면 null)
export async function checkMedia(recipe, { checkImage = async () => true, videoTitle = async () => '', stepTimes = null } = {}) {
  const out = { ...recipe };
  const steps = recipe.steps || [];
  if (out.video) {
    const v = cleanVideo(out.video);
    // 영상 주소가 맞는지: 썸네일이 열리면 있는 영상
    const ok = v && (await checkImage(youtubeThumb(v.id, 'mqdefault')).catch(() => false));
    if (ok) {
      const title = v.title || (await videoTitle(v.url).catch(() => '')) || '';
      out.video = { ...v, ...(title ? { title } : {}) };
    } else delete out.video;
  }
  if (out.image) {
    const img = cleanImage(out.image);
    out.image = img && (await checkImage(img).catch(() => false)) ? img : '';
    if (!out.image) delete out.image;
  }
  if (Array.isArray(out.stepImages)) {
    const imgs = [];
    for (let i = 0; i < steps.length; i++) {
      const u = cleanImage(out.stepImages[i]);
      imgs.push(u && (await checkImage(u).catch(() => false)) ? u : null);
    }
    if (imgs.some(Boolean)) out.stepImages = imgs;
    else delete out.stepImages;
  }
  if (out.video && stepTimes && !(Array.isArray(out.stepTimes) && out.stepTimes.some((t) => t != null))) {
    try {
      const times = await stepTimes(out);
      if (Array.isArray(times) && times.some((t) => t != null)) out.stepTimes = times;
    } catch {
      // 구간은 없어도 된다
    }
  }
  if (Array.isArray(out.stepTimes) && !out.video) delete out.stepTimes;
  return out;
}

// 대표 사진: 출처 사진, 없으면 영상 썸네일
export function coverOf(recipe) {
  if (recipe?.image) return { src: recipe.image, credit: hostOf(recipe.imagePage || recipe.image), page: recipe.imagePage || '' };
  if (recipe?.video?.id) return { src: youtubeThumb(recipe.video.id), credit: '유튜브', page: recipe.video.url, video: true };
  return null;
}

// 브라우저에서 사진이 열리는지 본다(다른 사이트가 막으면 false).
export function browserImageCheck(url, timeout = 8000) {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') return resolve(true);
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    const t = setTimeout(() => resolve(false), timeout);
    img.onload = () => {
      clearTimeout(t);
      // 유튜브는 없는 영상에도 작은 회색 사진(120x90)을 줄 때가 있다
      resolve(img.naturalWidth > 120);
    };
    img.onerror = () => {
      clearTimeout(t);
      resolve(false);
    };
    img.src = url;
  });
}
