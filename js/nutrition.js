// 영양·칼로리 대략치. AI 가 알려 준 값이 있으면 그것을 쓰고, 없으면 흔한 재료 표로 어림한다.
// 숫자는 100g 당 kcal·탄수화물·단백질·지방(g). 정확한 값이 아니라 끼니를 가늠하는 정도다.
import { normName, toBase, unitKind } from './kitchen.js';

// [kcal, 탄, 단, 지]
const TABLE = {
  쌀: [356, 79, 6.5, 0.6], 밥: [143, 31, 2.7, 0.3], 현미: [350, 74, 7, 2.7], 찹쌀: [360, 80, 6.4, 0.8],
  국수: [290, 61, 9, 1], 소면: [290, 61, 9, 1], 라면: [450, 60, 9, 19], 우동면: [130, 27, 3.4, 0.4], 파스타: [355, 72, 12.5, 1.5],
  떡: [230, 50, 4, 0.5], 식빵: [270, 48, 9, 4], 빵: [270, 48, 9, 4], 감자: [66, 15, 2, 0.1], 고구마: [128, 30, 1.4, 0.2],
  밀가루: [360, 76, 10, 1.5], 부침가루: [350, 75, 9, 1.5], 튀김가루: [350, 76, 8, 1.5], 전분: [350, 87, 0.2, 0.1], 당면: [350, 87, 0.2, 0.1],
  돼지고기: [250, 0, 18, 20], 삼겹살: [330, 0, 17, 29], 목살: [230, 0, 18, 17], 앞다리살: [200, 0, 19, 13], 돼지고기앞다리살: [200, 0, 19, 13],
  소고기: [220, 0, 19, 16], 불고기용소고기: [220, 0, 19, 16], 다진소고기: [230, 0, 19, 17], 다진돼지고기: [240, 0, 18, 18],
  닭고기: [180, 0, 20, 11], 닭가슴살: [110, 0, 23, 1.5], 닭다리살: [190, 0, 18, 13], 오리고기: [300, 0, 16, 26],
  햄: [230, 4, 15, 17], 스팸: [300, 3, 13, 26], 소시지: [280, 4, 12, 24], 베이컨: [400, 1, 13, 38], 어묵: [130, 15, 9, 4],
  계란: [140, 0.5, 12.5, 9.5], 메추리알: [160, 0.5, 13, 11], 두부: [85, 2, 9, 5], 순두부: [50, 2, 5, 3], 연두부: [55, 2, 5, 3],
  고등어: [200, 0, 19, 13], 삼치: [160, 0, 19, 9], 연어: [200, 0, 20, 13], 갈치: [150, 0, 18, 8], 오징어: [90, 1, 18, 1], 새우: [90, 0, 19, 1],
  조개: [70, 3, 11, 1], 바지락: [70, 3, 11, 1], 멸치: [270, 0, 45, 6], 참치캔: [190, 0, 25, 10], 김: [190, 40, 30, 2], 미역: [15, 5, 2, 0.3],
  대파: [30, 7, 1.5, 0.3], 쪽파: [30, 6, 2, 0.4], 양파: [35, 8, 1, 0.1], 마늘: [125, 27, 7, 0.2], 다진마늘: [125, 27, 7, 0.2], 생강: [50, 11, 1.5, 0.5],
  애호박: [20, 4, 1.3, 0.2], 호박: [20, 4, 1.3, 0.2], 단호박: [60, 14, 1.5, 0.2], 당근: [35, 8, 1, 0.2], 무: [18, 4, 0.7, 0.1], 배추: [15, 3, 1, 0.1],
  양배추: [25, 6, 1.3, 0.1], 시금치: [25, 4, 3, 0.4], 콩나물: [30, 3, 4, 1], 숙주: [20, 3, 2.5, 0.1], 버섯: [25, 4, 3, 0.3], 표고버섯: [30, 6, 2, 0.3],
  팽이버섯: [35, 7, 2.5, 0.3], 느타리버섯: [25, 5, 3, 0.2], 새송이버섯: [30, 6, 3, 0.3], 가지: [20, 5, 1, 0.1], 오이: [12, 3, 0.7, 0.1],
  브로콜리: [30, 5, 3.5, 0.3], 파프리카: [25, 6, 1, 0.2], 고추: [30, 7, 2, 0.3], 청양고추: [40, 8, 2, 0.5], 토마토: [18, 4, 0.9, 0.2],
  상추: [15, 3, 1.3, 0.2], 깻잎: [40, 7, 4, 0.5], 부추: [25, 4, 2.5, 0.4], 미나리: [20, 3, 2, 0.2], 고사리: [25, 5, 3, 0.2],
  김치: [30, 5, 2, 0.5], 배추김치: [30, 5, 2, 0.5], 깍두기: [35, 7, 1.5, 0.3], 단무지: [30, 7, 0.5, 0.1],
  우유: [65, 5, 3.2, 3.6], 치즈: [330, 2, 22, 26], 버터: [740, 0.5, 0.6, 82], 생크림: [340, 3, 2, 36], 요거트: [90, 13, 3.5, 3],
  식용유: [900, 0, 0, 100], 올리브유: [900, 0, 0, 100], 참기름: [900, 0, 0, 100], 들기름: [900, 0, 0, 100],
  설탕: [390, 99, 0, 0], 올리고당: [300, 75, 0, 0], 물엿: [300, 75, 0, 0], 꿀: [300, 80, 0.3, 0],
  간장: [60, 8, 6, 0], 진간장: [60, 8, 6, 0], 국간장: [50, 6, 6, 0], 고추장: [200, 43, 4, 2], 된장: [180, 18, 12, 6], 쌈장: [190, 30, 8, 4],
  고춧가루: [330, 55, 13, 9], 굴소스: [110, 22, 3, 0.3], 케첩: [110, 26, 1.5, 0.2], 마요네즈: [680, 2, 1.5, 75], 식초: [20, 1, 0, 0], 맛술: [230, 40, 0.3, 0],
  소금: [0, 0, 0, 0], 후추: [0, 0, 0, 0], 물: [0, 0, 0, 0], 육수: [5, 0.5, 0.5, 0], 다시마: [0, 0, 0, 0],
  사과: [55, 14, 0.3, 0.2], 바나나: [90, 23, 1.1, 0.3], 견과류: [600, 20, 18, 52], 땅콩: [570, 16, 26, 49], 참깨: [580, 15, 20, 50], 깨: [580, 15, 20, 50],
};

// 개수 단위 한 개(또는 한 모·한 단)의 대략 무게(g)
const PIECE = {
  계란: 50, 메추리알: 10, 두부: 300, 순두부: 350, 연두부: 250, 대파: 80, 쪽파: 15, 양파: 200, 마늘: 5, 감자: 150, 고구마: 200,
  애호박: 300, 호박: 300, 단호박: 800, 당근: 200, 무: 1200, 배추: 2000, 양배추: 1200, 오이: 200, 가지: 150, 파프리카: 150,
  고추: 10, 청양고추: 10, 토마토: 180, 브로콜리: 300, 버섯: 100, 표고버섯: 20, 팽이버섯: 150, 새송이버섯: 80, 사과: 250, 바나나: 120,
  고등어: 300, 삼치: 400, 갈치: 300, 오징어: 250, 식빵: 35, 라면: 120, 떡: 30, 햄: 200, 스팸: 200, 소시지: 30, 김: 2.5,
};
// 한 단·한 봉 같은 묶음 단위의 무게(g)
const BUNDLE = { 대파: 600, 쪽파: 300, 시금치: 300, 부추: 200, 미나리: 200, 콩나물: 300, 숙주: 300, 깻잎: 30, 상추: 150 };
const OIL = ['식용유', '올리브유', '참기름', '들기름'];

function lookup(name) {
  const key = normName(name).replace(/\s+/g, '');
  if (TABLE[key]) return { key, v: TABLE[key] };
  // 긴 이름 안에 표의 이름이 들어 있으면 가장 긴 것으로(예: "돼지고기 앞다리살" → 앞다리살)
  let best = null;
  for (const k of Object.keys(TABLE)) {
    if (key.includes(k) && (!best || k.length > best.length)) best = k;
  }
  return best ? { key: best, v: TABLE[best] } : null;
}

// 재료 하나의 무게(g). 모르면 null.
export function gramsOf(ing) {
  if (!ing || ing.qty == null) return null;
  const kind = unitKind(ing.unit);
  const hit = lookup(ing.name);
  if (kind === 'mass') return toBase(ing.qty, ing.unit);
  if (kind === 'volume') {
    const ml = toBase(ing.qty, ing.unit);
    return OIL.includes(hit?.key) ? ml * 0.92 : ml; // 기름은 조금 가볍다
  }
  const base = hit?.key;
  if (!base) return null;
  if (['단', '봉', '봉지', '팩', '묶음'].includes(ing.unit) && BUNDLE[base]) return ing.qty * BUNDLE[base];
  if (PIECE[base]) return ing.qty * PIECE[base];
  if (!ing.unit && PIECE[base]) return ing.qty * PIECE[base];
  return null;
}

const round = (n) => Math.round(n);
const round1 = (n) => Math.round(n * 10) / 10;

// 재료 목록과 인분으로 1인분 대략치를 낸다. 모르는 재료는 빼고 이름을 알려 준다.
export function estimate(ingredients, servings = 1) {
  const sum = { kcal: 0, carbs: 0, protein: 0, fat: 0 };
  const unknown = [];
  let known = 0;
  for (const ing of ingredients || []) {
    if (!ing?.name) continue;
    const hit = lookup(ing.name);
    const g = gramsOf(ing);
    if (!hit || g == null) {
      if (!hit || hit.v[0] > 0) unknown.push(ing.name);
      continue;
    }
    const [kcal, c, p, f] = hit.v;
    sum.kcal += (kcal * g) / 100;
    sum.carbs += (c * g) / 100;
    sum.protein += (p * g) / 100;
    sum.fat += (f * g) / 100;
    known++;
  }
  const n = servings > 0 ? servings : 1;
  if (!known) return { kcal: null, carbs: null, protein: null, fat: null, unknown, source: 'table' };
  return {
    kcal: round(sum.kcal / n),
    carbs: round1(sum.carbs / n),
    protein: round1(sum.protein / n),
    fat: round1(sum.fat / n),
    unknown,
    source: 'table',
  };
}

// 요리 하나의 1인분 값: 레시피에 AI 값 → 요리에 AI 값 → 표 어림 순.
export function dishNutrition(state, dish, ingredientsForServings, servings) {
  const recipe = dish?.recipeId ? state.recipes?.[dish.recipeId] : null;
  if (recipe?.nutrition?.kcal != null) return { ...recipe.nutrition, unknown: [], source: 'ai' };
  if (dish?.kcal != null) return { kcal: dish.kcal, carbs: null, protein: null, fat: null, unknown: [], source: 'ai' };
  return estimate(ingredientsForServings, servings);
}

// 끼니·하루 합계(1인분 기준). 모르는 요리 수도 함께 알려 준다.
export function sumNutrition(list) {
  const out = { kcal: 0, carbs: 0, protein: 0, fat: 0, missing: 0, count: 0 };
  for (const n of list) {
    out.count++;
    if (!n || n.kcal == null) {
      out.missing++;
      continue;
    }
    out.kcal += n.kcal;
    out.carbs += n.carbs || 0;
    out.protein += n.protein || 0;
    out.fat += n.fat || 0;
  }
  out.kcal = round(out.kcal);
  out.carbs = round1(out.carbs);
  out.protein = round1(out.protein);
  out.fat = round1(out.fat);
  return out;
}

export function formatNutrition(n, { macros = true } = {}) {
  if (!n || n.kcal == null) return '';
  const head = `약 ${n.kcal.toLocaleString('ko-KR')}kcal`;
  if (!macros || n.carbs == null) return head;
  return `${head} · 탄 ${round(n.carbs)}g 단 ${round(n.protein)}g 지 ${round(n.fat)}g`;
}
