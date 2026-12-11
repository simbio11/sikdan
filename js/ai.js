// AI 연결: 질문(프롬프트) 만들기, 답(JSON) 꺼내고 검사하기, Gemini·Claude 부르기.
// AI 는 해석과 추천만 하고, 양 계산과 재고 차감은 kitchen.js 가 한다.
import * as M from './model.js';
import * as K from './kitchen.js';

export const PROVIDERS = {
  gemini: { label: 'Google Gemini', defaultModel: 'gemini-flash-latest', keyUrl: 'https://aistudio.google.com/apikey' },
  claude: { label: 'Anthropic Claude', defaultModel: 'claude-sonnet-5-5', keyUrl: 'https://console.anthropic.com/settings/keys' },
};

export const STYLE_TEXT = {
  simple: '메인 요리 하나 + 반찬 하나 (밥은 따로 짓는다고 봄)',
  school: '급식형: 밥 + 국이나 찌개 + 메인 + 반찬 1~2개',
  bowl: '한 그릇 요리 하나 (덮밥, 볶음밥, 면 등). 필요하면 곁들일 것 하나',
};

export class AIError extends Error {
  constructor(kind, message, detail) {
    super(message);
    this.kind = kind;
    this.detail = detail;
  }
}

export function hasKey(settings) {
  return !!String(settings?.aiKey || '').trim();
}

export function modelFor(settings) {
  const p = PROVIDERS[settings.aiProvider] || PROVIDERS.gemini;
  return String(settings.aiModel || '').trim() || p.defaultModel;
}

// ---------- 부르기 ----------

function httpError(status, body, provider) {
  const text = typeof body === 'string' ? body : JSON.stringify(body || {});
  if (status === 401 || status === 403 || /API_KEY_INVALID|invalid x-api-key|authentication/i.test(text)) {
    return new AIError('auth', 'API 키가 맞지 않아요. 설정에서 키를 다시 확인해 주세요.', text);
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|rate_limit/i.test(text)) {
    return new AIError('quota', '지금은 AI 사용 한도에 걸렸어요. 잠시 뒤에 다시 해 보세요.', text);
  }
  if (status === 404 || (status === 400 && /not_found|not found/i.test(text))) {
    return new AIError('model', `모델 이름을 찾지 못했어요(${provider}). 설정의 모델 칸을 비우면 기본 모델을 써요.`, text);
  }
  if (status >= 500) return new AIError('server', 'AI 서버가 잠깐 바빠요. 조금 뒤에 다시 해 보세요.', text);
  return new AIError('http', `AI 요청이 실패했어요(${status}).`, text);
}

async function readBody(res) {
  const raw = await res.text();
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export function buildRequest(settings, { system, user, maxTokens = 8000 }) {
  const key = String(settings.aiKey || '').trim();
  const model = modelFor(settings);
  if (settings.aiProvider === 'claude') {
    return {
      url: 'https://api.anthropic.com/v1/messages',
      init: {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': key,
          'anthropic-version': '2026-10-21',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          system,
          messages: [{ role: 'user', content: user }],
          output_config: { effort: 'low' },
        }),
      },
    };
  }
  return {
    url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    init: {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { responseMimeType: 'application/json', maxOutputTokens: maxTokens },
      }),
    },
  };
}

export function readText(provider, data) {
  if (provider === 'claude') {
    if (data?.stop_reason === 'refusal') throw new AIError('refused', 'AI가 이 요청에는 답하지 않았어요. 내용을 바꿔 다시 해 보세요.');
    const text = (data?.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
    if (!text && data?.stop_reason === 'max_tokens') throw new AIError('format', 'AI 답이 너무 길어 잘렸어요.');
    return text;
  }
  if (data?.promptFeedback?.blockReason) throw new AIError('refused', 'AI가 이 요청에는 답하지 않았어요. 내용을 바꿔 다시 해 보세요.');
  const cand = data?.candidates?.[0];
  if (cand?.finishReason === 'SAFETY') throw new AIError('refused', 'AI가 이 요청에는 답하지 않았어요. 내용을 바꿔 다시 해 보세요.');
  return (cand?.content?.parts || []).map((p) => p.text || '').join('');
}

export async function callModel(settings, prompt, fetchImpl = globalThis.fetch) {
  if (!hasKey(settings)) throw new AIError('nokey', '설정에서 AI 키를 먼저 넣어 주세요.');
  const { url, init } = buildRequest(settings, prompt);
  let res;
  try {
    res = await fetchImpl(url, init);
  } catch (e) {
    throw new AIError('network', '인터넷 연결을 확인해 주세요.', String(e));
  }
  const body = await readBody(res);
  if (!res.ok) throw httpError(res.status, body, PROVIDERS[settings.aiProvider]?.label || '');
  return readText(settings.aiProvider === 'claude' ? 'claude' : 'gemini', body);
}

// 답에서 JSON 만 꺼낸다(코드 블록이나 앞뒤 말이 붙어 와도).
export function extractJson(text) {
  const s = String(text || '').trim();
  try {
    return JSON.parse(s);
  } catch {
    // 아래에서 다시 찾는다
  }
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) {
    try {
      return JSON.parse(fence[1].trim());
    } catch {
      // 계속
    }
  }
  const start = s.search(/[[{]/);
  const end = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'));
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(s.slice(start, end + 1));
    } catch {
      // 아래
    }
  }
  return undefined;
}

// JSON 으로 묻고 검사한다. 형식이 틀리면 무엇이 틀렸는지 알려 주고 한 번 더 묻는다.
export async function askJson(settings, prompt, validate, fetchImpl = globalThis.fetch) {
  let user = prompt.user;
  let last = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callModel(settings, { ...prompt, user }, fetchImpl);
    const parsed = extractJson(text);
    const result = parsed === undefined ? { ok: false, errors: ['JSON 이 아님'] } : validate(parsed);
    if (result.ok) return result.value;
    last = result.errors;
    user = `${prompt.user}\n\n[다시 요청] 앞의 답이 형식에 맞지 않았어요: ${result.errors.slice(0, 5).join('; ')}. 설명 없이 형식에 맞는 JSON 만 다시 보내 주세요.`;
  }
  throw new AIError('format', 'AI 답의 형식이 맞지 않았어요. 다시 해 보세요.', last);
}

// ---------- 검사 ----------

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

function cleanIngredients(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((i) => i && typeof i === 'object' && str(i.name))
    .map((i) => {
      const qty = num(i.qty);
      return { name: str(i.name).slice(0, 40), qty, unit: qty == null ? '' : str(i.unit).slice(0, 10) };
    });
}

const LOC_KEYS = M.LOCATIONS.map((l) => l.key);

export function validateParsedIngredients(data) {
  const items = Array.isArray(data) ? data : data?.items;
  if (!Array.isArray(items)) return { ok: false, errors: ['items 배열이 없음'] };
  const value = items
    .filter((i) => i && typeof i === 'object' && str(i.name))
    .map((i) => {
      const qty = num(i.qty);
      const days = num(i.days);
      return {
        name: str(i.name).slice(0, 40),
        qty,
        unit: qty == null ? '' : str(i.unit).slice(0, 10),
        location: LOC_KEYS.includes(i.location) ? i.location : '',
        days: days == null ? null : Math.round(days),
      };
    });
  if (!value.length) return { ok: false, errors: ['재료가 하나도 없음'] };
  return { ok: true, value };
}

export function validateMemoInfo(data) {
  if (!data || typeof data !== 'object') return { ok: false, errors: ['객체가 아님'] };
  const dish = str(data.dish).slice(0, 40);
  if (!dish) return { ok: false, errors: ['dish 가 비어 있음'] };
  const names = (Array.isArray(data.ingredients) ? data.ingredients : [])
    .map((i) => str(typeof i === 'string' ? i : i?.name).slice(0, 40))
    .filter(Boolean);
  return { ok: true, value: { dish, ingredients: [...new Set(names)].slice(0, 12) } };
}

const ROLE_KEYS = Object.keys(K.ROLES);

function cleanDish(d, memoIds) {
  const name = str(d?.name).slice(0, 40);
  if (!name) return null;
  const minutes = num(d.minutes);
  const memoId = str(d.memoId);
  return {
    name,
    role: ROLE_KEYS.includes(d.role) ? d.role : 'main',
    minutes: minutes == null ? null : Math.round(minutes),
    ingredients: cleanIngredients(d.ingredients),
    ...(memoId && memoIds.includes(memoId) ? { memoId } : {}),
  };
}

// 식단 초안: 요청한 칸마다 요리가 하나 이상 있어야 한다.
export function validateDraft(data, keys, memoIds = []) {
  const slots = data?.slots;
  if (!Array.isArray(slots)) return { ok: false, errors: ['slots 배열이 없음'] };
  const errors = [];
  const out = [];
  for (const key of keys) {
    const found = slots.find((s) => s && s.slot === key);
    if (!found) {
      errors.push(`${key} 칸이 빠짐`);
      continue;
    }
    const dishes = (Array.isArray(found.dishes) ? found.dishes : []).map((d) => cleanDish(d, memoIds)).filter(Boolean);
    if (!dishes.length) {
      errors.push(`${key} 칸에 요리가 없음`);
      continue;
    }
    out.push({ slot: key, dishes });
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { slots: out, note: str(data.note).slice(0, 300) } };
}

export function validateRecipe(data) {
  if (!data || typeof data !== 'object') return { ok: false, errors: ['객체가 아님'] };
  const errors = [];
  const name = str(data.name);
  const ingredients = cleanIngredients(data.ingredients);
  const steps = (Array.isArray(data.steps) ? data.steps : []).map((s) => str(typeof s === 'string' ? s : s?.text)).filter(Boolean);
  if (!name) errors.push('name 이 비어 있음');
  if (!ingredients.length) errors.push('ingredients 가 비어 있음');
  if (!steps.length) errors.push('steps 가 비어 있음');
  if (errors.length) return { ok: false, errors };
  const servings = num(data.servings);
  const minutes = num(data.minutes);
  return {
    ok: true,
    value: {
      name: name.slice(0, 40),
      servings: servings && servings > 0 ? servings : 2,
      minutes: minutes == null ? null : Math.round(minutes),
      ingredients,
      steps: steps.slice(0, 20),
      tips: (Array.isArray(data.tips) ? data.tips : []).map(str).filter(Boolean).slice(0, 5),
      substitutes: (Array.isArray(data.substitutes) ? data.substitutes : [])
        .filter((s) => s && str(s.missing) && str(s.use))
        .map((s) => ({ missing: str(s.missing), use: str(s.use) }))
        .slice(0, 8),
    },
  };
}

// ---------- 질문 만들기 ----------

const BASE_SYSTEM = '당신은 한국 가정의 식단을 돕는 요리 도우미입니다. 한국어로, 집에서 흔히 하는 요리를 기준으로 답합니다. 답은 설명 없이 요청한 JSON 하나만 보냅니다.';

export function ingredientPrompt(text, today) {
  return {
    system: BASE_SYSTEM,
    user: `오늘은 ${today} 입니다. 아래는 사용자가 장 본 것이나 집에 있는 재료를 편하게 적은 글입니다. 재료마다 나눠 주세요.
- name: 재료 이름(짧게, 예: "대파", "돼지고기 앞다리살")
- qty, unit: 적혀 있으면 숫자와 단위(개, 모, 단, g, kg, ml, L, 봉, 팩 등). 없으면 qty 는 null
- location: fridge(냉장), freezer(냉동), pantry(실온) 중 보관할 곳. "냉동"이라고 적혀 있으면 freezer
- days: 오늘부터 보통 며칠 안에 먹는 게 좋은지(대략)

형식: {"items":[{"name":"","qty":null,"unit":"","location":"fridge","days":3}]}

사용자 글:
"""${text}"""`,
    maxTokens: 2000,
  };
}

export function memoPrompt(memo, videoTitle) {
  return {
    system: BASE_SYSTEM,
    user: `사용자가 "먹고 싶은 것" 메모함에 남긴 메모입니다. 어떤 요리인지와 주재료를 뽑아 주세요.
- dish: 요리 이름 하나(짧게)
- ingredients: 이 요리에 필요한 주재료 이름 3~8개(기본 양념 빼고)

형식: {"dish":"","ingredients":[""]}

메모: """${memo.text}"""${videoTitle ? `\n유튜브 영상 제목: """${videoTitle}"""` : ''}`,
    maxTokens: 1000,
  };
}

function fridgeLines(state, today) {
  return M.sortByExpiry(state.ingredients, today).map((i) => {
    const st = M.expiryStatus(i, today);
    const left = i.expiresAt ? M.daysBetween(today, i.expiresAt) : null;
    return {
      name: i.name,
      amount: M.formatQty(i) || '양 모름',
      where: M.LOCATIONS.find((l) => l.key === i.location)?.label || '',
      ...(left != null ? { daysLeft: left } : {}),
      ...(st.level === 'soon' || st.level === 'today' || (left != null && left <= 3) ? { useFirst: true } : {}),
    };
  }).filter((x) => x.daysLeft == null || x.daysLeft >= 0);
}

function slotLines(state, start, keys) {
  const s = state.settings;
  return keys.map((key) => {
    const [dayKey, mealKey] = key.split('-');
    const idx = M.DAYS.findIndex((d) => d.key === dayKey);
    const slot = M.getSlot(M.getWeek(state, start), key);
    const weekend = dayKey === 'sat' || dayKey === 'sun';
    const style = K.slotStyle(s, dayKey, slot);
    const locked = slot.dishes.filter((d) => d.locked).map((d) => d.name);
    return {
      slot: key,
      when: `${M.formatMonthDay(M.addDays(start, idx))}(${M.DAYS[idx].label}) ${M.MEALS.find((m) => m.key === mealKey)?.label}`,
      style: STYLE_TEXT[style] || style,
      servings: K.slotServings(state, slot),
      ...(weekend ? {} : { maxMinutes: s.weekdayCookMinutes }),
      ...(locked.length ? { keep: locked } : {}),
    };
  });
}

// 식단 초안에 넘길 자료
export function draftContext(state, start, keys, memoIds, today) {
  const history = K.ratingHistory(state);
  const memos = state.memos
    .filter((m) => memoIds.includes(m.id))
    .map((m) => ({ id: m.id, menu: m.dish || m.title, ...(m.ingredients?.length ? { ingredients: m.ingredients } : {}) }));
  return {
    week: M.weekLabel(start),
    slots: slotLines(state, start, keys),
    fridge: fridgeLines(state, today),
    staples: state.settings.staples,
    dislikes: state.settings.dislikes,
    mustInclude: memos,
    liked: history.liked.slice(0, 20),
    disliked: history.disliked.slice(0, 20),
    recent: K.recentDishes(state, start).slice(0, 30),
  };
}

const DRAFT_RULES = `규칙(앞에 있을수록 중요):
1. slots 에 있는 칸만 짭니다. 칸마다 style 에 맞게 요리를 고릅니다. servings 는 그 끼니 인원입니다.
2. fridge 에서 useFirst 인 재료를 이번 주 앞쪽 끼니에 먼저 씁니다.
3. mustInclude 의 메뉴는 꼭 한 번씩 넣고, 그 요리에 memoId 로 메모 id 를 적습니다.
4. 한 번 산 재료를 여러 끼니에 나눠 써서 장볼 것을 줄입니다.
5. 같은 메뉴나 같은 주재료를 이틀 연속 쓰지 않습니다. recent 에 있는 메뉴는 되도록 피합니다.
6. maxMinutes 가 있는 칸은 그 시간 안에 만들 수 있는 요리로 합니다.
7. dislikes 재료는 쓰지 않습니다. disliked 메뉴는 넣지 않고, liked 메뉴는 가끔 넣어도 좋습니다.
8. staples(기본 양념)는 집에 있다고 보고 ingredients 에 적지 않습니다.
9. keep 에 있는 요리는 이미 정해진 것이니 다시 적지 말고, 나머지만 채웁니다.
10. 요리마다 ingredients 에 그 끼니 인원(servings) 기준 양을 숫자와 단위(g, 개, 모, 단, ml, 큰술 등)로 적습니다. 밥(쌀)은 적지 않습니다.`;

const DISH_SCHEMA = '{"name":"요리 이름","role":"main|side|soup|rice|bowl","minutes":20,"memoId":"(메모 메뉴일 때만)","ingredients":[{"name":"","qty":300,"unit":"g"}]}';

export function draftPrompt(ctx) {
  return {
    system: BASE_SYSTEM,
    user: `아래 자료로 이번 주 집밥 식단 초안을 짜 주세요.

${DRAFT_RULES}

형식: {"slots":[{"slot":"칸 이름 그대로","dishes":[${DISH_SCHEMA}]}],"note":"이번 주 식단을 이렇게 짠 이유 한두 문장"}

자료:
${JSON.stringify(ctx, null, 1)}`,
    maxTokens: 16000,
  };
}

export function rerollPrompt(ctx, key, current, wish) {
  return {
    system: BASE_SYSTEM,
    user: `이번 주 식단에서 "${key}" 칸 하나만 다른 메뉴로 바꿔 주세요. 지금 메뉴(${current.join(', ') || '없음'})와 다른 것으로 하고, 다른 칸 메뉴와 겹치지 않게 합니다.${wish ? `\n사용자 바람: """${wish}"""` : ''}

${DRAFT_RULES}

형식: {"slots":[{"slot":"${key}","dishes":[${DISH_SCHEMA}]}]}

자료:
${JSON.stringify(ctx, null, 1)}`,
    maxTokens: 4000,
  };
}

export function recipePrompt({ name, servings, ingredients, fridge, staples, dislikes, memo, minutes }) {
  return {
    system: BASE_SYSTEM,
    user: `"${name}" 레시피를 ${servings}인분으로 알려 주세요. 집에 있는 재료를 되도록 쓰고, 없는 재료는 substitutes 에 대신 쓸 것을 적어 주세요.${minutes ? ` ${minutes}분 안에 만들 수 있게 해 주세요.` : ''}
- ingredients: 기본 양념까지 모두, 숫자와 단위로(소금 약간처럼 양을 못 정하면 qty 는 null)
- steps: 순서대로 한 줄씩
- tips: 맛 내는 요령 1~3개
- substitutes: [{"missing":"없는 재료","use":"대신 쓸 것"}]

형식: {"name":"","servings":${servings},"minutes":20,"ingredients":[{"name":"","qty":1,"unit":"개"}],"steps":[""],"tips":[""],"substitutes":[]}

참고:
${JSON.stringify({ plannedIngredients: ingredients || [], fridge, staples, dislikes, memo: memo || undefined }, null, 1)}`,
    maxTokens: 6000,
  };
}

// ---------- 화면에서 쓰는 묶음 ----------

export async function parseIngredientsAI(settings, text, today, fetchImpl) {
  return askJson(settings, ingredientPrompt(text, today), validateParsedIngredients, fetchImpl);
}

export async function memoInfoAI(settings, memo, videoTitle, fetchImpl) {
  return askJson(settings, memoPrompt(memo, videoTitle), validateMemoInfo, fetchImpl);
}

export async function draftWeekAI(state, start, keys, memoIds, today, fetchImpl) {
  const ctx = draftContext(state, start, keys, memoIds, today);
  return askJson(state.settings, draftPrompt(ctx), (d) => validateDraft(d, keys, memoIds), fetchImpl);
}

export async function rerollSlotAI(state, start, key, wish, today, fetchImpl) {
  const others = K.weekDishes(state, start).filter((x) => x.key !== key).map((x) => x.dish.name);
  const current = M.getSlot(M.getWeek(state, start), key).dishes.map((d) => d.name);
  const memoIds = state.memos.filter((m) => m.status === 'waiting').map((m) => m.id);
  const ctx = { ...draftContext(state, start, [key], [], today), otherSlotsThisWeek: others };
  const draft = await askJson(state.settings, rerollPrompt(ctx, key, current, wish), (d) => validateDraft(d, [key], memoIds), fetchImpl);
  return draft;
}

export async function recipeAI(state, dish, servings, today, fetchImpl) {
  const memo = dish.memoId ? state.memos.find((m) => m.id === dish.memoId) : null;
  const prompt = recipePrompt({
    name: dish.name,
    servings,
    minutes: dish.minutes,
    ingredients: dish.ingredients,
    fridge: fridgeLines(state, today).map((f) => `${f.name} ${f.amount}`),
    staples: state.settings.staples,
    dislikes: state.settings.dislikes,
    memo: memo ? memo.text : '',
  });
  const recipe = await askJson(state.settings, prompt, validateRecipe, fetchImpl);
  return { ...recipe, source: memo?.links?.[0] || '' };
}

// 유튜브 제목 가져오기(안 되면 빈 값)
export async function youtubeTitle(url, fetchImpl = globalThis.fetch) {
  try {
    const res = await fetchImpl(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`);
    if (!res.ok) return '';
    const data = await res.json();
    return typeof data.title === 'string' ? data.title : '';
  } catch {
    return '';
  }
}
