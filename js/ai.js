// AI 연결: 질문(프롬프트) 만들기, 답(JSON) 꺼내고 검사하기, Gemini·Claude 부르기.
// AI 는 해석과 추천만 하고, 양 계산과 재고 차감은 kitchen.js 가 한다.
import * as M from './model.js';
import * as K from './kitchen.js';
import * as MEDIA from './media.js';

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

// prompt: { system, user, maxTokens, images?: [{mime, data(base64)}], search?: true, messages?(Claude 이어 묻기), video?(Gemini: 유튜브 주소) }
export function buildRequest(settings, { system, user, maxTokens = 8000, images = [], search = false, messages = null, video = '' }) {
  const key = String(settings.aiKey || '').trim();
  const model = modelFor(settings);
  if (settings.aiProvider === 'claude') {
    const content = images.length
      ? [...images.map((im) => ({ type: 'image', source: { type: 'base64', media_type: im.mime, data: im.data } })), { type: 'text', text: user }]
      : user;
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
          messages: messages || [{ role: 'user', content }],
          output_config: { effort: 'low' },
          ...(search ? { tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 3 }] } : {}),
        }),
      },
    };
  }
  const parts = [
    ...(video ? [{ file_data: { file_uri: video } }] : []),
    ...images.map((im) => ({ inline_data: { mime_type: im.mime, data: im.data } })),
    { text: user },
  ];
  const gen = search ? { maxOutputTokens: maxTokens } : { responseMimeType: 'application/json', maxOutputTokens: maxTokens };
  // 영상은 낮은 화질로 보면 토큰을 훨씬 덜 쓴다(단계 구간 찾기에는 충분)
  if (video) gen.mediaResolution = 'MEDIA_RESOLUTION_LOW';
  return {
    url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    init: {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts }],
        // 구글 검색을 쓸 때는 JSON 형식을 강제하지 않는다(검색 근거가 빠지는 일이 있어서). 답에서 JSON 을 꺼낸다.
        generationConfig: gen,
        ...(search ? { tools: [{ google_search: {} }] } : {}),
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

// 웹 검색 근거(출처)를 꺼낸다. 같은 주소는 한 번만.
export function readSources(provider, data) {
  const out = [];
  const add = (url, title) => {
    if (!/^https?:\/\//i.test(String(url || ''))) return;
    if (out.some((x) => x.url === url)) return;
    out.push({ url, title: String(title || '').trim() || hostOf(url) });
  };
  if (provider === 'claude') {
    for (const b of data?.content || []) {
      if (b.type === 'text') for (const c of b.citations || []) add(c.url, c.title);
    }
    for (const b of data?.content || []) {
      if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) for (const r of b.content) add(r.url, r.title);
    }
    return { sources: out, searchHtml: '', queries: [] };
  }
  const meta = data?.candidates?.[0]?.groundingMetadata;
  for (const c of meta?.groundingChunks || []) add(c.web?.uri, c.web?.title);
  return { sources: out, searchHtml: meta?.searchEntryPoint?.renderedContent || '', queries: meta?.webSearchQueries || [] };
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

async function post(settings, prompt, fetchImpl) {
  const { url, init } = buildRequest(settings, prompt);
  let res;
  try {
    res = await fetchImpl(url, init);
  } catch (e) {
    throw new AIError('network', '인터넷 연결을 확인해 주세요.', String(e));
  }
  const body = await readBody(res);
  if (!res.ok) throw httpError(res.status, body, PROVIDERS[settings.aiProvider]?.label || '');
  return body;
}

// 답 글과 (검색했으면) 출처를 함께 돌려준다.
export async function callModelRaw(settings, prompt, fetchImpl = globalThis.fetch) {
  if (!hasKey(settings)) throw new AIError('nokey', '설정에서 AI 키를 먼저 넣어 주세요.');
  const provider = settings.aiProvider === 'claude' ? 'claude' : 'gemini';
  let body = await post(settings, prompt, fetchImpl);
  if (provider === 'claude' && prompt.search) {
    // 서버 쪽 검색이 길어지면 pause_turn 으로 멈춘다. 받은 내용을 붙여 이어서 묻는다.
    const blocks = [];
    let messages = [{ role: 'user', content: prompt.user }];
    for (let i = 0; i < 3 && body?.stop_reason === 'pause_turn'; i++) {
      blocks.push(...(body.content || []));
      messages = [{ role: 'user', content: prompt.user }, { role: 'assistant', content: body.content }];
      body = await post(settings, { ...prompt, messages }, fetchImpl);
    }
    if (blocks.length) body = { ...body, content: [...blocks, ...(body.content || [])] };
  }
  return { text: readText(provider, body), ...readSources(provider, body) };
}

export async function callModel(settings, prompt, fetchImpl = globalThis.fetch) {
  return (await callModelRaw(settings, prompt, fetchImpl)).text;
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
// withMeta 면 { value, sources, searchHtml } 을 돌려준다.
export async function askJson(settings, prompt, validate, fetchImpl = globalThis.fetch, { withMeta = false } = {}) {
  let user = prompt.user;
  let last = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await callModelRaw(settings, { ...prompt, user }, fetchImpl);
    const parsed = extractJson(raw.text);
    const result = parsed === undefined ? { ok: false, errors: ['JSON 이 아님'] } : validate(parsed);
    if (result.ok) return withMeta ? { value: result.value, sources: raw.sources, searchHtml: raw.searchHtml } : result.value;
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
        ...(num(i.price) ? { price: Math.round(num(i.price)) } : {}),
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
  const kcal = num(d.kcal);
  return {
    name,
    role: ROLE_KEYS.includes(d.role) ? d.role : 'main',
    minutes: minutes == null ? null : Math.round(minutes),
    ingredients: cleanIngredients(d.ingredients),
    ...(kcal && kcal <= 3000 ? { kcal: Math.round(kcal) } : {}),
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
  const rawSteps = (Array.isArray(data.steps) ? data.steps : []).filter((s) => str(typeof s === 'string' ? s : s?.text));
  const steps = rawSteps.map((s) => str(typeof s === 'string' ? s : s.text));
  if (!name) errors.push('name 이 비어 있음');
  if (!ingredients.length) errors.push('ingredients 가 비어 있음');
  if (!steps.length) errors.push('steps 가 비어 있음');
  if (errors.length) return { ok: false, errors };
  const servings = num(data.servings);
  const minutes = num(data.minutes);
  const kcal = num(data.kcal);
  const nutrition = kcal && kcal <= 3000
    ? { kcal: Math.round(kcal), carbs: num(data.carbs), protein: num(data.protein), fat: num(data.fat) }
    : null;
  return {
    ok: true,
    value: {
      name: name.slice(0, 40),
      ...(nutrition ? { nutrition } : {}),
      servings: servings && servings > 0 ? servings : 2,
      minutes: minutes == null ? null : Math.round(minutes),
      ingredients,
      steps: steps.slice(0, 20),
      tips: (Array.isArray(data.tips) ? data.tips : []).map(str).filter(Boolean).slice(0, 5),
      substitutes: (Array.isArray(data.substitutes) ? data.substitutes : [])
        .filter((s) => s && str(s.missing) && str(s.use))
        .map((s) => ({ missing: str(s.missing), use: str(s.use) }))
        .slice(0, 8),
      ...recipeMedia(data, rawSteps.slice(0, 20)),
    },
  };
}

// 레시피에 딸린 사진·영상 주소(확인은 media.checkMedia 에서). 단계 사진은 단계 순서에 맞춘 배열.
function recipeMedia(data, rawSteps) {
  const out = {};
  const image = MEDIA.cleanImage(data.image);
  if (image) out.image = image;
  const page = str(data.imagePage);
  if (image && MEDIA.isHttps(page)) out.imagePage = page;
  const video = MEDIA.cleanVideo(data.video);
  if (video) out.video = video;
  const imgs = rawSteps.map((s) => (typeof s === 'object' ? MEDIA.cleanImage(s.image) || null : null));
  if (imgs.some(Boolean)) out.stepImages = imgs;
  return out;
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

function slotLines(state, start, keys, { keepMine = true } = {}) {
  const s = state.settings;
  return keys.map((key) => {
    const [dayKey, mealKey] = key.split('-');
    const idx = M.DAYS.findIndex((d) => d.key === dayKey);
    const slot = M.getSlot(M.getWeek(state, start), key);
    const weekend = dayKey === 'sat' || dayKey === 'sun';
    const style = K.slotStyle(s, dayKey, slot);
    // 고정했거나 사용자가 미리 적어 둔 요리는 AI 가 바꾸지 않고 구체화만 한다
    const locked = slot.dishes.filter((d) => K.keptDish(d, keepMine) && !d.leftover).map((d) => d.name);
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
export function draftContext(state, start, keys, memoIds, today, { keepMine = true } = {}) {
  const history = K.ratingHistory(state);
  const memos = state.memos
    .filter((m) => memoIds.includes(m.id))
    .map((m) => ({ id: m.id, menu: m.dish || m.title, ...(m.ingredients?.length ? { ingredients: m.ingredients } : {}) }));
  return {
    week: M.weekLabel(start),
    slots: slotLines(state, start, keys, { keepMine }),
    fridge: fridgeLines(state, today),
    staples: state.settings.staples,
    dislikes: state.settings.dislikes,
    mustInclude: memos,
    liked: history.liked.slice(0, 20),
    disliked: history.disliked.slice(0, 20),
    recent: K.recentDishes(state, start).slice(0, 30),
    leftovers: (state.leftovers || []).filter((l) => !l.expiresAt || l.expiresAt >= today)
      .map((l) => ({ name: l.name, servings: l.servings, useBy: l.expiresAt })),
    ...(state.settings.batchSides ? { batchSides: true } : {}),
    saved: K.savedRecipes(state).filter((r) => r.rating !== 'bad').map((r) => r.name).slice(0, 30),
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
9. keep 에 있는 요리는 사용자가 미리 정했거나 고정한 것입니다. 바꾸거나 빼지 말고 이름을 그대로 그 칸 dishes 에 넣어 role·minutes·kcal·ingredients 를 채운 뒤, 칸 style 에 모자란 요리만 더합니다. keep 요리의 재료도 냉장고 재료를 먼저 쓰고 다른 끼니와 나눠 쓰는 계획(규칙 2, 4)에 넣습니다.
10. 요리마다 ingredients 에 그 끼니 인원(servings) 기준 양을 숫자와 단위(g, 개, 모, 단, ml, 큰술 등)로 적습니다. 밥(쌀)은 적지 않습니다.
11. kcal 에는 그 요리 1인분의 대략 열량(밥 빼고)을 적습니다.
12. leftovers 는 이미 만들어 둔 음식입니다. 기한(useBy) 안 끼니에서는 그만큼 요리를 줄여도 됩니다(다시 만들지 않음).
13. batchSides 가 true 면 평일 칸의 반찬(side)은 주말에 한꺼번에 만들어 3~4일 두고 먹는 저장 반찬 2~3가지로 정하고, 같은 이름으로 여러 칸에 넣습니다(이 경우 규칙 5의 연속 금지는 반찬에 적용하지 않음).
14. saved 는 전에 만들어 본 레시피 보관함 요리입니다. 어울리면 가끔 넣어도 좋고, 넣을 때는 이름을 그대로 씁니다.`;

const DISH_SCHEMA = '{"name":"요리 이름","role":"main|side|soup|rice|bowl","minutes":20,"kcal":400,"memoId":"(메모 메뉴일 때만)","ingredients":[{"name":"","qty":300,"unit":"g"}]}';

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

const RECIPE_FIELDS = `- ingredients: 기본 양념까지 모두, 숫자와 단위로(소금 약간처럼 양을 못 정하면 qty 는 null)
- steps: 순서대로 한 줄씩. 불 세기와 시간(예: 중불에서 5분)을 함께 적기
- tips: 맛 내는 요령 1~3개
- substitutes: [{"missing":"없는 재료","use":"대신 쓸 것"}]
- kcal, carbs, protein, fat: 1인분 대략 열량(kcal)과 탄수화물·단백질·지방(g)`;

function recipeSchema(servings) {
  return `{"name":"","servings":${servings},"minutes":20,"kcal":450,"carbs":50,"protein":25,"fat":15,"ingredients":[{"name":"","qty":1,"unit":"개"}],"steps":[""],"tips":[""],"substitutes":[]}`;
}

export function recipePrompt({ name, servings, ingredients, fridge, staples, dislikes, memo, minutes }) {
  return {
    system: BASE_SYSTEM,
    user: `"${name}" 레시피를 ${servings}인분으로 알려 주세요. 집에 있는 재료를 되도록 쓰고, 없는 재료는 substitutes 에 대신 쓸 것을 적어 주세요.${minutes ? ` ${minutes}분 안에 만들 수 있게 해 주세요.` : ''}
${RECIPE_FIELDS}

형식: ${recipeSchema(servings)}

참고:
${JSON.stringify({ plannedIngredients: ingredients || [], fridge, staples, dislikes, memo: memo || undefined }, null, 1)}`,
    maxTokens: 6000,
  };
}

// 웹 레시피에서 사진·영상도 받는다. 주소는 검색에서 실제로 본 것만(지어내지 않기).
const WEB_MEDIA_FIELDS = `- video: 이 요리를 만드는 실제 유튜브 영상(youtube.com/watch 또는 youtu.be 주소)을 찾았으면 {"url":"","title":""}, 없으면 null. 레시피 단계는 되도록 이 영상과 같은 순서로
- image: 참고한 레시피 페이지의 완성 사진 이미지 주소(https 로 시작하는 .jpg/.png/.webp 등 그림 파일 주소). 페이지에서 실제로 본 주소만, 모르면 빈 값
- imagePage: 그 사진이 있던 페이지 주소
- steps: [{"text":"단계 설명","image":"그 단계 사진 주소(페이지에 단계별 사진이 있을 때만, 없으면 빈 값)"}]`;

function webRecipeSchema(servings) {
  return `{"name":"","servings":${servings},"minutes":20,"kcal":450,"carbs":50,"protein":25,"fat":15,"video":{"url":"","title":""},"image":"","imagePage":"","ingredients":[{"name":"","qty":1,"unit":"개"}],"steps":[{"text":"","image":""}],"tips":[""],"substitutes":[]}`;
}

// 웹에서 실제 레시피를 찾아 정리한다. 출처 주소는 검색 결과(근거)에서 따로 받는다.
export function webRecipePrompt({ name, servings, ingredients, fridge, staples, dislikes, memo, minutes, video }) {
  return {
    system: '당신은 한국 가정의 식단을 돕는 요리 도우미입니다. 웹 검색으로 실제 레시피를 찾아 한국어로 정리합니다. 마지막 답은 설명 없이 요청한 JSON 하나만 보냅니다.',
    user: `웹에서 "${name}" 레시피를 찾아 주세요. 한국 레시피 사이트, 요리 블로그, 유튜브 요리 영상처럼 실제로 사람들이 만들어 본 레시피를 1~3곳 참고해 ${servings}인분으로 정리합니다.${video ? `\n사용자가 메모에 남긴 영상이 있으니 이 영상의 레시피를 먼저 참고해 주세요: ${video.title ? `"${video.title}" ` : ''}${video.url}` : ''}${minutes ? `\n${minutes}분 안에 만들 수 있는 방법이면 더 좋아요.` : ''}
집에 있는 재료를 되도록 쓰고, 없는 재료는 substitutes 에 대신 쓸 것을 적어 주세요. 찾은 레시피의 양을 ${servings}인분에 맞게 바꿉니다.
${RECIPE_FIELDS}
${WEB_MEDIA_FIELDS}

형식(JSON 만): ${webRecipeSchema(servings)}

참고:
${JSON.stringify({ plannedIngredients: ingredients || [], fridge, staples, dislikes, memo: memo || undefined }, null, 1)}`,
    maxTokens: 8000,
    search: true,
  };
}

// 유튜브 영상을 보고 레시피 단계마다 영상 몇 분 몇 초인지 찾는다(Gemini 만 영상을 볼 수 있다).
export function videoStepsPrompt(recipe, video) {
  return {
    system: BASE_SYSTEM,
    user: `이 유튜브 영상은 "${recipe.name}" 만드는 영상입니다. 아래 레시피 단계마다 영상에서 그 단계가 시작되는 시각을 찾아 주세요.
- time: "분:초" (예: "1:05"). 영상에 그 단계가 없으면 null
- 단계 번호(step)는 1부터, 아래 순서 그대로

단계:
${recipe.steps.map((t, i) => `${i + 1}. ${t}`).join('\n')}

형식: {"steps":[{"step":1,"time":"0:42"}]}`,
    maxTokens: 2000,
    video: recipe.video.url,
  };
}

export function validateStepTimes(data, count) {
  const list = Array.isArray(data) ? data : data?.steps;
  if (!Array.isArray(list)) return { ok: false, errors: ['steps 배열이 없음'] };
  const times = Array.from({ length: count }, () => null);
  for (const x of list) {
    const i = Math.round(Number(x?.step)) - 1;
    if (i >= 0 && i < count) {
      const t = MEDIA.parseTime(x.time);
      times[i] = t != null && t < 4 * 3600 ? t : null;
    }
  }
  return { ok: true, value: times };
}

export async function videoStepTimesAI(settings, recipe, fetchImpl) {
  if (settings.aiProvider === 'claude' || !recipe?.video?.url || !recipe.steps?.length) return null;
  return askJson(settings, videoStepsPrompt(recipe, recipe.video), (d) => validateStepTimes(d, recipe.steps.length), fetchImpl);
}

// 메뉴 이름만 보고 장볼 재료를 정한다(레시피는 만들지 않아 한 번에 여러 메뉴를 물을 수 있다)
export function dishIngredientsPrompt(state, dishes, today) {
  return {
    system: BASE_SYSTEM,
    user: `아래 메뉴마다 장볼 때 필요한 재료와 양을 적어 주세요.
- dishes 의 순서 번호(no)를 그대로 쓰고, 메뉴를 바꾸거나 빼지 않습니다.
- 양은 그 메뉴의 servings(인원) 전체에 드는 양을 숫자와 단위(g, 개, 모, 단, 봉, ml, 큰술 등)로 적습니다.
- staples(기본 양념)는 집에 있다고 보고 적지 않습니다. 밥과 같이 먹는 요리는 밥(쌀)도 적지 않고, 덮밥·볶음밥처럼 밥이 들어가는 요리만 쌀을 적습니다.
- fridge 에 있는 재료와 같은 것이면 그 이름을 그대로 씁니다. 여러 메뉴에 드는 같은 재료는 이름과 단위를 똑같이 적습니다.
- dislikes 재료는 메뉴 이름에 들어 있을 때만 적습니다.
- 어떤 음식인지 알 수 없으면 ingredients 를 빈 배열로 둡니다.

형식: {"dishes":[{"no":1,"ingredients":[{"name":"","qty":300,"unit":"g"}]}]}

자료:
${JSON.stringify({ dishes: dishes.map((d, i) => ({ no: i + 1, name: d.name, servings: d.servings })), fridge: fridgeLines(state, today).map((f) => `${f.name} ${f.amount}`), staples: state.settings.staples, dislikes: state.settings.dislikes }, null, 1)}`,
    maxTokens: 8000,
  };
}

// → 메뉴 순서대로 재료 목록(모르는 메뉴는 빈 목록)
export function validateDishIngredients(data, count) {
  const list = Array.isArray(data) ? data : data?.dishes;
  if (!Array.isArray(list)) return { ok: false, errors: ['dishes 배열이 없음'] };
  const out = Array.from({ length: count }, () => []);
  let hit = 0;
  for (const x of list) {
    const i = Math.round(Number(x?.no)) - 1;
    if (!(i >= 0 && i < count)) continue;
    hit++;
    out[i] = cleanIngredients(x.ingredients).slice(0, 25);
  }
  return hit ? { ok: true, value: out } : { ok: false, errors: ['no 가 맞는 메뉴가 없음'] };
}

// 사진(냉장고·장바구니·영수증)에서 재료 뽑기
export function photoPrompt(today, kind = 'fridge') {
  const what = kind === 'receipt'
    ? '장 본 영수증 사진입니다. 먹는 것(식재료)만 골라 주세요. 봉투, 세제 같은 것은 빼고, 할인 줄이나 합계 줄도 빼 주세요. price 에는 그 줄의 실제로 낸 값(원, 할인 반영)을 숫자로 적어 주세요.'
    : '냉장고 안이나 장 본 식재료 사진입니다. 보이는 식재료를 골라 주세요. 잘 안 보이거나 무엇인지 확실하지 않은 것은 빼 주세요. 양은 보이는 만큼 대략 적고, 모르면 qty 는 null.';
  return {
    system: BASE_SYSTEM,
    user: `오늘은 ${today} 입니다. ${what}
- name: 재료 이름(짧게, 상품명 말고 일반 이름. 예: "서울우유 1L" → "우유")
- qty, unit: 숫자와 단위(개, 모, 단, g, kg, ml, L, 봉, 팩 등). 모르면 qty 는 null
- location: fridge(냉장), freezer(냉동), pantry(실온) 중 보관할 곳
- days: 오늘부터 보통 며칠 안에 먹는 게 좋은지(대략)${kind === 'receipt' ? '\n- price: 낸 값(원)' : ''}

형식: {"items":[{"name":"","qty":null,"unit":"","location":"fridge","days":3${kind === 'receipt' ? ',"price":3000' : ''}}]}`,
    maxTokens: 3000,
  };
}

// ---------- 화면에서 쓰는 묶음 ----------

export async function parseIngredientsAI(settings, text, today, fetchImpl) {
  return askJson(settings, ingredientPrompt(text, today), validateParsedIngredients, fetchImpl);
}

// 이름만 있는 메뉴들의 재료를 한 번에 묻는다. dishes: [{ name, servings }] → { 정리한 이름: { ingredients, servings, from } }
export async function dishIngredientsAI(state, dishes, today, fetchImpl) {
  const found = await askJson(state.settings, dishIngredientsPrompt(state, dishes, today), (d) => validateDishIngredients(d, dishes.length), fetchImpl);
  const out = {};
  dishes.forEach((d, i) => {
    if (found[i]?.length) out[K.normName(d.name)] = { ingredients: found[i], servings: d.servings, from: 'ai' };
  });
  return out;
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
  const ctx = { ...draftContext(state, start, [key], [], today, { keepMine: false }), otherSlotsThisWeek: others };
  const draft = await askJson(state.settings, rerollPrompt(ctx, key, current, wish), (d) => validateDraft(d, [key], memoIds), fetchImpl);
  return draft;
}

function recipeInput(state, dish, servings, today) {
  const memo = dish.memoId ? state.memos.find((m) => m.id === dish.memoId) : null;
  return {
    memo,
    input: {
      name: dish.name,
      servings,
      minutes: dish.minutes,
      ingredients: dish.filled === 'table' ? [] : dish.ingredients, // 어림으로 채운 재료에는 맞추지 않는다
      fridge: fridgeLines(state, today).map((f) => `${f.name} ${f.amount}`),
      staples: state.settings.staples,
      dislikes: state.settings.dislikes,
      memo: memo ? memo.text : '',
    },
  };
}

function memoSource(memo) {
  const url = memo?.links?.[0];
  if (!url) return null;
  return { url, title: memo.youtubeId ? '메모에 남긴 영상' : '메모에 남긴 링크', memo: true };
}

// AI 가 직접 쓰는 레시피(검색 없음)
export async function recipeAI(state, dish, servings, today, fetchImpl) {
  const { memo, input } = recipeInput(state, dish, servings, today);
  const recipe = await askJson(state.settings, recipePrompt(input), validateRecipe, fetchImpl);
  const ms = memoSource(memo);
  const memoVideo = memo?.youtubeId ? MEDIA.cleanVideo({ url: memo.links[0], title: memo.videoTitle || '' }) : null;
  return { ...recipe, ...(memoVideo ? { video: memoVideo } : {}), source: memo?.links?.[0] || '', sources: ms ? [ms] : [], web: false };
}

// 웹에서 찾은 레시피. 검색이 안 되면(형식·모델·서버 문제) AI 가 쓰는 레시피로 바꿔서 알려 준다.
// 키·한도·인터넷 문제는 다시 해도 같으니 그대로 알린다.
export async function webRecipeAI(state, dish, servings, today, fetchImpl, { videoTitle = '' } = {}) {
  const { memo, input } = recipeInput(state, dish, servings, today);
  const ms = memoSource(memo);
  const video = ms ? { url: ms.url, title: videoTitle } : null;
  try {
    const r = await askJson(state.settings, webRecipePrompt({ ...input, video }), validateRecipe, fetchImpl, { withMeta: true });
    const sources = [...(ms ? [ms] : []), ...r.sources.filter((x) => x.url !== ms?.url)].slice(0, 6);
    // 메모에 남긴 유튜브 영상이 있으면 그 영상을 우선한다
    const memoVideo = memo?.youtubeId ? MEDIA.cleanVideo({ url: memo.links[0], title: videoTitle }) : null;
    return { ...r.value, ...(memoVideo ? { video: memoVideo } : {}), source: memo?.links?.[0] || '', sources, searchHtml: r.searchHtml || '', web: true, fellBack: false };
  } catch (e) {
    if (e instanceof AIError && ['auth', 'quota', 'nokey', 'network', 'refused'].includes(e.kind)) throw e;
    const recipe = await recipeAI(state, dish, servings, today, fetchImpl);
    return { ...recipe, fellBack: true };
  }
}

// 설정대로(웹에서 찾기 / AI 가 쓰기) 레시피 하나. 식단 계획에서 미리 찾을 때와 레시피 창에서 같이 쓴다.
export async function dishRecipeAI(state, dish, servings, today, fetchImpl, { videoTitle = '' } = {}) {
  if (state.settings.webRecipe === false) return recipeAI(state, dish, servings, today, fetchImpl);
  return webRecipeAI(state, dish, servings, today, fetchImpl, { videoTitle });
}

export async function photoIngredientsAI(settings, images, today, kind, fetchImpl) {
  return askJson(settings, { ...photoPrompt(today, kind), images }, validateParsedIngredients, fetchImpl);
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
