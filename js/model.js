// 순수 함수 모음: 날짜, 재료, 메모, 주간 식단. 화면·저장소와 분리해 테스트한다.

export const SCHEMA_VERSION = 1;

export const DAYS = [
  { key: 'mon', label: '월' },
  { key: 'tue', label: '화' },
  { key: 'wed', label: '수' },
  { key: 'thu', label: '목' },
  { key: 'fri', label: '금' },
  { key: 'sat', label: '토' },
  { key: 'sun', label: '일' },
];

export const MEALS = [
  { key: 'breakfast', label: '아침' },
  { key: 'lunch', label: '점심' },
  { key: 'dinner', label: '저녁' },
];

export const LOCATIONS = [
  { key: 'fridge', label: '냉장' },
  { key: 'freezer', label: '냉동' },
  { key: 'pantry', label: '실온' },
];

export const MEMO_STATUS = [
  { key: 'waiting', label: '대기' },
  { key: 'planned', label: '식단에 넣음' },
  { key: 'eaten', label: '먹음' },
];

export const DEFAULT_STAPLES = [
  '소금', '설탕', '간장', '고추장', '된장', '고춧가루', '식용유', '참기름', '다진마늘', '후추', '식초',
];

export function defaultSettings() {
  return {
    people: 2,
    visibleMeals: ['breakfast', 'lunch', 'dinner'],
    defaultCookSlots: DAYS.map((d) => `${d.key}-dinner`),
    weekdayStyle: 'simple', // 메인 하나 + 반찬 하나
    weekendStyle: 'school', // 밥·국·반찬 급식형
    checkupDay: 'sun',
    weekdayCookMinutes: 30,
    dislikes: [],
    staples: [...DEFAULT_STAPLES],
    aiProvider: 'gemini',
    aiKey: '',
    aiModel: '', // 비우면 기본 모델
    theme: 'auto',
    googleClientId: '', // 드라이브 동기화용(기기마다)
    driveAuto: true, // 고칠 때마다 드라이브에 올리기(기기마다)
    weeklyBudget: 0, // 한 주 장보기 예산(원). 0 이면 안 씀
    batchSides: false, // 평일 반찬을 주말에 몰아 만들 저장 반찬으로 짜기
    webRecipe: true, // 레시피를 웹에서 찾아 출처와 함께
    notify: false, // 알림(기기마다)
    notifyTime: '09:00', // 안드로이드 앱 알림 시각(기기마다)
    cookRemind: false, // 요리 전 알림(기기마다)
    cookLead: 60, // 끼니 몇 분 전에 알릴지
    mealTimes: { breakfast: '08:00', lunch: '12:30', dinner: '19:00' }, // 끼니 시각
    videoSteps: true, // 레시피 영상에서 단계별 구간 찾기(Gemini)
  };
}

export function emptyState() {
  return {
    version: SCHEMA_VERSION,
    ingredients: [],
    memos: [],
    weeks: {},
    recipes: {},
    shopping: null,
    leftovers: [],
    purchases: [],
    settings: defaultSettings(),
  };
}

// 예전 버전이나 일부만 있는 데이터를 현재 형태로 맞춘다.
export function normalizeState(raw) {
  const base = emptyState();
  if (!raw || typeof raw !== 'object') return base;
  return {
    version: SCHEMA_VERSION,
    ingredients: Array.isArray(raw.ingredients) ? raw.ingredients.filter(isObj) : [],
    memos: Array.isArray(raw.memos) ? raw.memos.filter(isObj) : [],
    weeks: isObj(raw.weeks) ? raw.weeks : {},
    recipes: isObj(raw.recipes) ? raw.recipes : {},
    shopping: isObj(raw.shopping) && Array.isArray(raw.shopping.items) ? raw.shopping : null,
    leftovers: Array.isArray(raw.leftovers) ? raw.leftovers.filter(isObj) : [],
    purchases: Array.isArray(raw.purchases) ? raw.purchases.filter(isObj) : [],
    ...(isObj(raw.helios) ? { helios: raw.helios } : {}), // 헬리오스에서 가져온 식단 기록(helios.js)
    settings: { ...base.settings, ...currentSettings(raw.settings) },
    ...(typeof raw.updatedAt === 'string' ? { updatedAt: raw.updatedAt } : {}),
  };
}

// 저장된 것·백업·드라이브 파일이 식단 기록인지. 아니면 빈 기록으로 바꿔 읽지 말고 읽기 실패로 다룬다.
export function looksLikeRecord(v) {
  return isObj(v) && ['ingredients', 'memos', 'weeks', 'settings'].some((k) => k in v);
}

// 기록에 무엇이 얼마나 들어 있는지 한 줄로(어느 기록을 남길지 고를 때 보여 준다)
export function recordSummary(state) {
  const dishes = Object.values(state.weeks).flatMap((w) => Object.values(w?.slots || {})).reduce((n, s) => n + (s?.dishes?.length || 0), 0);
  const parts = [['재료', state.ingredients.length], ['메모', state.memos.length], ['식단표 메뉴', dishes], ['레시피', Object.keys(state.recipes).length]];
  return parts.filter(([, n]) => n).map(([name, n]) => `${name} ${n}개`).join(', ') || '비어 있음';
}

// 없앤 설정(헬리오스로 바로 보내기의 주소·토큰)은 예전 기록에 있어도 버린다. 남겨 두면 토큰이 백업·드라이브로 나간다.
function currentSettings(raw) {
  if (!isObj(raw)) return {};
  const { heliosUrl, heliosToken, ...rest } = raw;
  return rest;
}

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

export function uid(prefix = 'id') {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}${rand}`;
}

// ---------- 날짜 (모두 기기 현지 시간 기준 YYYY-MM-DD) ----------

export function toISODate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseISODate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(iso, n) {
  const d = parseISODate(iso);
  d.setDate(d.getDate() + n);
  return toISODate(d);
}

export function daysBetween(fromIso, toIso) {
  const a = parseISODate(fromIso);
  const b = parseISODate(toIso);
  return Math.round((b - a) / 86400000);
}

// 월요일 시작 주의 첫날
export function weekStart(iso) {
  const d = parseISODate(iso);
  const dow = (d.getDay() + 6) % 7; // 월=0 … 일=6
  d.setDate(d.getDate() - dow);
  return toISODate(d);
}

export function dayKeyOf(iso) {
  const dow = (parseISODate(iso).getDay() + 6) % 7;
  return DAYS[dow].key;
}

export function weekDates(startIso) {
  return DAYS.map((d, i) => ({ ...d, date: addDays(startIso, i) }));
}

export function formatMonthDay(iso) {
  const d = parseISODate(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function weekLabel(startIso) {
  return `${formatMonthDay(startIso)} ~ ${formatMonthDay(addDays(startIso, 6))}`;
}

// ---------- 재료 ----------

const NUM_WORDS = { 반: 0.5, 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6 };
const UNITS = [
  '큰술', '작은술', '봉지', '포기', '마리', '개', '모', '단', '팩', '봉', 'kg', 'g', 'ml', 'L', 'l',
  '컵', '알', '통', '줄', '장', '캔', '병', '쪽', '근', '덩이', '송이', '묶음', '판',
];

// 보관 기간 대략치(일). 사용자가 언제든 고칠 수 있는 추정값이다.
const SHELF_DAYS = [
  [['계란', '달걀'], 21, 'fridge'],
  [['두부'], 5, 'fridge'],
  [['우유'], 7, 'fridge'],
  [['요거트', '요구르트'], 10, 'fridge'],
  [['치즈'], 21, 'fridge'],
  [['돼지', '소고기', '쇠고기', '닭', '삼겹', '목살', '앞다리', '다짐육', '고기'], 3, 'fridge'],
  [['생선', '고등어', '연어', '오징어', '새우', '조개'], 2, 'fridge'],
  [['대파', '쪽파', '부추'], 7, 'fridge'],
  [['양파', '감자', '고구마', '마늘'], 21, 'pantry'],
  [['당근', '무', '양배추', '애호박', '호박', '오이', '버섯', '배추', '브로콜리', '파프리카', '시금치', '상추', '콩나물', '숙주'], 6, 'fridge'],
  [['김치'], 30, 'fridge'],
  [['햄', '소시지', '베이컨', '어묵'], 7, 'fridge'],
  [['만두', '냉동'], 60, 'freezer'],
  [['쌀', '라면', '파스타', '국수', '밀가루'], 180, 'pantry'],
];

export function guessShelf(name) {
  for (const [words, days, location] of SHELF_DAYS) {
    if (words.some((w) => name.includes(w))) return { days, location };
  }
  return null;
}

function parseQty(token) {
  if (token == null || token === '') return null;
  if (token in NUM_WORDS) return NUM_WORDS[token];
  if (token.includes('/')) {
    const [a, b] = token.split('/').map(Number);
    return b ? a / b : null;
  }
  const n = Number(token);
  return Number.isFinite(n) ? n : null;
}

// "계란 10개, 두부 1모, 대파 반 단" → [{name, qty, unit}]
export function parseIngredientLine(text) {
  const unitRe = UNITS.map((u) => u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const digits = '\\d+\\/\\d+|\\d+(?:\\.\\d+)?';
  const words = '반|한|두|세|네|다섯|여섯';
  // 이름 끝 글자를 수나 단위로 잘못 읽지 않게(간장, 만두) 한글 수와 단위는 띄어 썼거나 둘이 같이 있을 때만 본다
  const forms = [
    [new RegExp(`^(.*?)\\s*(${digits})\\s*(${unitRe})?$`), 2, 3],
    [new RegExp(`^(.*?)\\s*(${words})\\s*(${unitRe})$`), 2, 3],
    [new RegExp(`^(.*?)\\s+(${words})$`), 2, 0],
    [new RegExp(`^(.*?)\\s+(${unitRe})$`), 0, 2],
  ];
  return String(text)
    .split(/[,\n·;]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((part) => {
      const [m, q, u] = forms.map(([re, qi, ui]) => [part.match(re), qi, ui]).find(([hit]) => hit) || [];
      let name = (m && m[1] ? m[1] : m ? '' : part).trim();
      let qty = m && q ? parseQty(m[q]) : null;
      let unit = (m && u && m[u]) || '';
      if (!name) {
        name = part;
        qty = null;
        unit = '';
      }
      if (qty == null && unit) qty = 1;
      return { name, qty, unit };
    });
}

export function makeIngredient(input, today) {
  const name = String(input.name || '').trim();
  const shelf = guessShelf(name);
  const location = input.location || (shelf ? shelf.location : 'fridge');
  const boughtAt = input.boughtAt || today;
  let expiresAt = input.expiresAt || '';
  let expiryGuessed = false;
  if (!expiresAt && shelf && location !== 'freezer') {
    expiresAt = addDays(boughtAt, shelf.days);
    expiryGuessed = true;
  } else if (!expiresAt && shelf && location === 'freezer') {
    expiresAt = addDays(boughtAt, Math.max(shelf.days, 60));
    expiryGuessed = true;
  }
  return {
    id: input.id || uid('ing'),
    name,
    qty: input.qty === '' || input.qty == null ? null : Number(input.qty),
    unit: input.unit || '',
    location,
    boughtAt,
    expiresAt,
    expiryGuessed: input.expiryGuessed ?? expiryGuessed,
  };
}

export function expiryStatus(ing, today) {
  if (!ing.expiresAt) return { level: 'none', daysLeft: null, label: '기한 없음' };
  const daysLeft = daysBetween(today, ing.expiresAt);
  if (daysLeft < 0) return { level: 'expired', daysLeft, label: `${-daysLeft}일 지남` };
  if (daysLeft === 0) return { level: 'soon', daysLeft, label: '오늘까지' };
  if (daysLeft <= 3) return { level: 'soon', daysLeft, label: `${daysLeft}일 남음` };
  return { level: 'ok', daysLeft, label: `${daysLeft}일 남음` };
}

// 기한 지난 것 → 임박 → 여유 → 기한 없음, 같은 단계는 남은 날 적은 순, 그다음 이름순
export function sortByExpiry(list, today) {
  const rank = { expired: 0, soon: 1, ok: 2, none: 3 };
  return [...list].sort((a, b) => {
    const sa = expiryStatus(a, today);
    const sb = expiryStatus(b, today);
    if (rank[sa.level] !== rank[sb.level]) return rank[sa.level] - rank[sb.level];
    if (sa.daysLeft != null && sb.daysLeft != null && sa.daysLeft !== sb.daysLeft) {
      return sa.daysLeft - sb.daysLeft;
    }
    return a.name.localeCompare(b.name, 'ko');
  });
}

export function useSoon(list, today, withinDays = 3) {
  return sortByExpiry(
    list.filter((i) => {
      const s = expiryStatus(i, today);
      return s.daysLeft != null && s.daysLeft <= withinDays && i.location !== 'freezer';
    }),
    today,
  );
}

export function formatQty(ing) {
  if (ing.qty == null) return ing.unit || '';
  const q = Number.isInteger(ing.qty) ? String(ing.qty) : String(Math.round(ing.qty * 100) / 100);
  return `${q}${ing.unit || ''}`;
}

// 같은 이름·단위·보관 위치가 이미 있으면 양을 더한다.
export function mergeIngredient(list, ing) {
  const found = list.find(
    (x) => x.name === ing.name && x.unit === ing.unit && x.location === ing.location,
  );
  if (!found || found.qty == null || ing.qty == null) return [...list, ing];
  return list.map((x) =>
    x === found
      ? {
          ...x,
          qty: x.qty + ing.qty,
          expiresAt: earlier(x.expiresAt, ing.expiresAt),
          expiryGuessed: x.expiryGuessed && ing.expiryGuessed,
        }
      : x,
  );
}

function earlier(a, b) {
  if (!a) return b;
  if (!b) return a;
  return a < b ? a : b;
}

// ---------- 메모 ----------

const URL_RE = /https?:\/\/[^\s]+/gi;

export function extractLinks(text) {
  return String(text).match(URL_RE) || [];
}

export function youtubeId(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\.|^m\./, '');
    if (host === 'youtu.be') return u.pathname.slice(1).split('/')[0] || null;
    if (host === 'youtube.com' || host === 'music.youtube.com') {
      if (u.pathname === '/watch') return u.searchParams.get('v');
      const m = u.pathname.match(/^\/(shorts|embed|live)\/([^/?#]+)/);
      if (m) return m[2];
    }
  } catch {
    return null;
  }
  return null;
}

export function makeMemo(text, now = new Date()) {
  const raw = String(text).trim();
  const links = extractLinks(raw);
  const yt = links.map(youtubeId).find(Boolean) || null;
  const withoutLinks = raw.replace(URL_RE, '').replace(/\s+/g, ' ').trim();
  return {
    id: uid('memo'),
    text: raw,
    title: cleanMemoTitle(withoutLinks) || (yt ? '유튜브 영상' : raw),
    links,
    youtubeId: yt,
    status: 'waiting',
    createdAt: now.toISOString(),
  };
}

// 공유하기로 들어온 title/text/url 을 메모 한 줄로 합친다.
export function shareToText({ title, text, url } = {}) {
  const parts = [title, text, url].map((s) => (s || '').trim()).filter(Boolean);
  // 다른 값에 통째로 들어 있는 값은 뺀다(같은 값이 두 번이면 처음 것만 남김).
  const unique = parts.filter(
    (p, i) => !parts.some((q, j) => j !== i && q.includes(p) && (q !== p || j < i)),
  );
  return unique.join(' ');
}

// ---------- 주간 식단 ----------

export function slotKey(dayKey, mealKey) {
  return `${dayKey}-${mealKey}`;
}

// 아직 저장 안 된 주는 설정의 기본 요리 칸으로 보여 준다(저장은 ensureWeek).
function defaultWeek(settings) {
  const slots = {};
  for (const key of settings?.defaultCookSlots || []) slots[key] = { cook: true, dishes: [] };
  return { slots };
}

export function getWeek(state, startIso) {
  return state.weeks[startIso] || defaultWeek(state.settings);
}

export function getSlot(week, key) {
  return week.slots[key] || { cook: false, dishes: [] };
}

// 처음 여는 주는 설정의 기본 요리 칸으로 채운다.
export function ensureWeek(state, startIso) {
  if (state.weeks[startIso]) return state;
  return { ...state, weeks: { ...state.weeks, [startIso]: defaultWeek(state.settings) } };
}

export function setSlot(state, startIso, key, slot) {
  const week = getWeek(state, startIso);
  const prev = getSlot(week, key);
  const dishes = (slot.dishes || [])
    .map((d) => (typeof d === 'string' ? { id: uid('dish'), name: d } : d))
    .map((d) => ({ ...d, name: String(d.name).trim() }))
    .filter((d) => d.name);
  return {
    ...state,
    weeks: {
      ...state.weeks,
      [startIso]: { ...week, slots: { ...week.slots, [key]: { ...keepExtras(prev), ...keepExtras(slot), ...(prev.out && !slot.cook && !dishes.length ? { out: prev.out } : {}), cook: !!slot.cook, dishes } } },
    },
  };
}

// 칸의 인분·식단 형태 같은 덧붙인 값은 내용을 고쳐도 남긴다. (out: 외식처럼 요리하지 않는 끼니 표시는 요리하지 않는 동안만)
function keepExtras(slot) {
  const out = {};
  if (slot && slot.servings) out.servings = slot.servings;
  if (slot && slot.style) out.style = slot.style;
  return out;
}

// 두 칸의 내용을 맞바꾼다(끌어서 옮기기).
export function swapSlots(state, startIso, keyA, keyB) {
  if (keyA === keyB) return state;
  const week = getWeek(state, startIso);
  const a = getSlot(week, keyA);
  const b = getSlot(week, keyB);
  return {
    ...state,
    weeks: {
      ...state.weeks,
      [startIso]: { ...week, slots: { ...week.slots, [keyA]: b, [keyB]: a } },
    },
  };
}

export function cookSlotCount(week) {
  return Object.values(week.slots).filter((s) => s.cook).length;
}

export function filledSlotCount(week) {
  return Object.values(week.slots).filter((s) => s.cook && s.dishes.length).length;
}

// 메모를 식단 칸에 넣으면 메모 상태를 '식단에 넣음'으로 바꾼다.
export function addMemoToSlot(state, startIso, key, memoId) {
  const memo = state.memos.find((m) => m.id === memoId);
  if (!memo) return state;
  const week = getWeek(state, startIso);
  const slot = getSlot(week, key);
  const next = setSlot(state, startIso, key, {
    cook: true,
    dishes: [...slot.dishes, { id: uid('dish'), name: memo.title, memoId }],
  });
  return {
    ...next,
    memos: next.memos.map((m) => (m.id === memoId ? { ...m, status: 'planned' } : m)),
  };
}

export function todaysMeals(state, todayIso) {
  const start = weekStart(todayIso);
  const week = getWeek(state, start);
  const day = dayKeyOf(todayIso);
  return MEALS.map((m) => ({ ...m, slot: getSlot(week, slotKey(day, m.key)) })).filter(
    (m) => m.slot.cook || m.slot.dishes.length,
  );
}

// 다음 식단 계획 날짜(오늘이 계획 요일이면 오늘)
export function nextCheckup(todayIso, checkupDay) {
  for (let i = 0; i < 7; i++) {
    const d = addDays(todayIso, i);
    if (dayKeyOf(d) === checkupDay) return d;
  }
  return todayIso;
}

// ---------- 글 ----------

// 마지막 글자에 받침이 있으면 '은', 없으면 '는'을 붙인다. 괄호 안 글자도 마지막 글자로 본다.
export function withTopic(word) {
  const w = String(word);
  const last = [...w.replace(/[)\]\s.,!?]+$/, '')].pop() || '';
  const code = last.charCodeAt(0) - 0xac00;
  if (code < 0 || code > 11171) return `${w}은(는)`;
  return `${w}${code % 28 ? '은' : '는'}`;
}

// "마파두부 먹고 싶다" → "마파두부". 메모 제목에서 끝의 바람 말투를 뗀다.
const WISH_TAIL = /\s*(?:을|를)?\s*(?:꼭\s*)?(?:해\s*)?(?:먹고\s*싶(?:다|어|어요|음|네)|먹고싶(?:다|어|어요|음)|해\s*먹자|해먹자|먹자|만들어\s*(?:보기|보자|볼까|먹기)|해\s*보기|레시피)\s*[.!~ㅎㅋ]*$/;

export function cleanMemoTitle(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  const cut = t.replace(WISH_TAIL, '').trim();
  return cut.length >= 1 ? cut : t;
}
