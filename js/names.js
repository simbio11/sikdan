// 재료·메뉴 이름 맞추기(순수 함수). 장보기, 요리 완료 때 재고 빼기, '집에 있음' 표시, 헬리오스 먹은 기록이 같이 쓴다.

const ALIASES = { 달걀: '계란', 쇠고기: '소고기', 돈육: '돼지고기', 다진마늘: '다진마늘', 마늘다진것: '다진마늘' };

export function normName(name) {
  const n = String(name || '')
    .replace(/\([^)]*\)/g, '')
    .replace(/\s+/g, '')
    .trim();
  return ALIASES[n] || n;
}

// ---------- 재료 ----------

// 재료일 때만 같은 말로 보는 것(메뉴 이름에는 쓰지 않는다)
const SAME_INGREDIENT = {
  파: '대파', 닭: '닭고기', 생닭: '닭고기', 닭볶음탕용닭: '닭고기', 백미: '쌀', 흰쌀: '쌀', 소세지: '소시지', 숙주나물: '숙주',
  후춧가루: '후추', 후추가루: '후추', 고추가루: '고춧가루', 올리브오일: '올리브유', 모차렐라: '모짜렐라', 모차렐라치즈: '모짜렐라치즈',
};

export function ingredientName(name) {
  const n = normName(name);
  return Object.hasOwn(SAME_INGREDIENT, n) ? SAME_INGREDIENT[n] : n;
}

// 우리말 재료 이름은 뒤쪽이 무엇인지를 말한다(다진 돼지고기 = 돼지고기, 고추장 ≠ 고추). 그래서
// - 뒤가 같으면 같은 재료로 본다. 뒤가 같아도 다른 것은 OTHER_KIND 에 적는다(양배추 ≠ 배추).
// - 앞이 같으면 다른 재료로 본다. 뒤에 붙은 말이 부위·손질·포장일 때만 같다(돼지고기 앞다리살 = 돼지고기).
const OTHER_KIND = {
  배추: ['양배추'],
  두부: ['순두부', '연두부', '건두부', '포두부', '언두부'],
  상추: ['양상추'],
  토마토: ['방울토마토', '홀토마토', '썬드라이토마토'],
  감자: ['돼지감자'],
  호박: ['단호박', '늙은호박'],
  김치: ['파김치', '열무김치', '물김치', '백김치', '총각김치', '갓김치', '오이김치', '부추김치', '깻잎김치', '고구마김치'],
  고추: ['건고추', '마른고추'],
  새우: ['건새우', '마른새우'],
  오징어: ['마른오징어', '건오징어', '반건조오징어'],
  연어: ['훈제연어'],
  고추장: ['초고추장', '비빔고추장', '볶음고추장'],
  갈비: ['닭갈비', '떡갈비'],
  치즈: ['크림치즈'],
  버터: ['땅콩버터'],
  우유: ['딸기우유', '초코우유', '바나나우유', '커피우유'],
  국수: ['쌀국수', '칼국수', '메밀국수', '콩국수'],
  라면: ['컵라면'],
  육수: ['냉면육수', '쌀국수육수'],
  비빔장: ['냉면비빔장'],
  사리: ['고사리'],
  김가루: ['튀김가루'],
  삼겹: ['우삼겹'],
  파스타소스: ['로제파스타소스'],
  소스: ['굴소스', '파스타소스', '돈까스소스', '토마토소스', '스파게티소스', '스테이크소스'],
  드레싱: ['요거트드레싱'],
  피클: ['할라피뇨피클'],
};
// 뒤에 붙어도 같은 재료인 말
const FORM = /^(?:.{0,4}용|채|살|순살|포|캔|통조림|류|슬라이스|토막|조각|손질|다진것|간것|갈은것|썬것|흰?부분|흰대|노른자|흰자|국물|버섯|박이|고기|안심|등심|가슴살|다리살)$/;
// 양·크기·산지·보관을 이름 뒤에 붙여 적은 것: '계란 30구', '양파 반 쪽', '소고기 호주산'
const NOTE = /^(?:\d.*|(?:반|한|두|세|네|몇|여러)(?:개|모|단|봉|봉지|팩|통|판|쪽|포기|마리|줌|망|박스|덩이|토막|장)|조금|약간|많이|남은[것거]|자투리|대용량|특대|큰[것거]|작은[것거]|소포장|냉동|냉장|생것|말린것|국산|수입산?|.{1,3}산)$/;
const MEATS = ['고기', '돼지고기', '소고기', '닭고기', '오리고기', '돼지', '한우', '한돈'];
const CUT = /(?:살|심|거리|용|감|다짐육|분쇄육|정육|양지|사태|우둔|설도|박이|갈비|다리|채끝|토막|슬라이스|대패|뼈|목|전지|후지|고기|불고기|것|조각)$/;
const NOODLES = ['파스타', '스파게티', '우동', '칼국수', '쌀국수', '메밀국수', '냉면', '쫄면', '당면', '소바'];
const CHEESES = ['모짜렐라', '체다', '파마산', '파르메산', '리코타', '페타', '고다', '브리'];
// 정해진 말 뒤에서만 같은 것
const FORM_OF = [
  [NOODLES, /^(?:면|사리)$/],
  [CHEESES, /^치즈$/],
  [['카레', '짜장', '파슬리', '바질'], /^(?:가루|분말)$/],
  [['레몬', '라임', '생강'], /^즙$/],
  [['샐러드'], /^채소$/],
  [['바게트', '치아바타', '모닝'], /^빵$/],
  [['명란'], /^젓$/],
  [['해물', '해산물', '견과'], /^믹스$/],
  [['유부초밥'], /^용유부$/],
];
// 앞이 같고 뒤가 손질 말이어도 다른 것
const NOT_FORM = ['오징어채', '토마토통조림'];

// long 안의 short 가 같은 재료를 가리키는지
function isKindOf(long, short) {
  for (let i = long.indexOf(short); i >= 0; i = long.indexOf(short, i + 1)) {
    const head = long.slice(0, i + short.length);
    const tail = long.slice(i + short.length);
    if ((OTHER_KIND[short] || []).some((w) => head.endsWith(w))) continue;
    if (!tail) return true;
    if (NOT_FORM.includes(short + tail)) continue;
    if (MEATS.includes(short) && CUT.test(tail)) return true;
    if (FORM.test(tail) || NOTE.test(tail) || FORM_OF.some(([words, re]) => words.includes(short) && re.test(tail))) return true;
  }
  return false;
}

// 같은 재료로 볼지. 한 글자 이름(무, 김, 쌀)은 똑같을 때만 맞춘다.
export function sameIngredient(a, b) {
  const x = ingredientName(a);
  const y = ingredientName(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if (x.length < 2 || y.length < 2 || x.length === y.length) return false;
  return x.length > y.length ? isKindOf(x, y) : isKindOf(y, x);
}

// 재료 뒤에 붙으면 다른 재료가 되는 말. '고추장찌개'는 고추를 쓰는 요리가 아니다.
const BECOMES = {
  고추: /^(?:장|가루|기름|냉이|참치)/,
  새우: /^젓/,
  참치: /^액/,
  멸치: /^액젓/,
  김치: /^만두/,
  고기: /^만두/,
  감자: /^탕/, // 감자탕은 돼지등뼈 요리
  토마토: /^(?:케첩|소스)/,
};

// 메뉴 이름에 그 재료가 들어 있는지(재료를 모르는 메뉴에서 쓴다): '두부조림' → 두부
export function dishUses(dishName, ingredient) {
  const dish = normName(dishName);
  const ing = ingredientName(ingredient);
  if (!dish || ing.length < 2) return false;
  if (sameIngredient(dish, ing)) return true;
  for (let i = dish.indexOf(ing); i >= 0; i = dish.indexOf(ing, i + 1)) {
    const head = dish.slice(0, i + ing.length);
    if ((OTHER_KIND[ing] || []).some((w) => head.endsWith(w))) continue;
    if (BECOMES[ing]?.test(dish.slice(i + ing.length))) continue;
    return true;
  }
  return false;
}

// ---------- 메뉴 ----------

// 이름만 다르고 같은 요리. 앞의 것으로 모은다.
const SAME_DISH = [
  ['마파두부', '마파두부밥', '마파두부덮밥'],
  ['카레', '카레밥', '카레라이스', '카레덮밥'],
  ['짜장밥', '자장밥', '짜장덮밥', '짜장'],
  ['짜장면', '자장면'],
  ['제육볶음', '제육'],
  ['돈까스', '돈가스', '돈카츠'],
  ['떡볶이', '떡볶기', '떡뽁이'],
  ['닭볶음탕', '닭도리탕'],
  ['계란후라이', '계란프라이'],
  ['김치찌개', '김치찌게'],
  ['된장찌개', '된장찌게'],
  ['소시지야채볶음', '소세지야채볶음', '쏘야'],
  ['밥', '공기밥', '쌀밥', '흰밥', '백미밥'],
];
const DISH_OF = new Map(SAME_DISH.flatMap(([first, ...rest]) => rest.map((n) => [n, first])));
const WITH_RICE = /\s+(?:공기밥|쌀밥|흰밥|백미밥|흑미밥|현미밥|잡곡밥|밥)$/;

// 같은 요리인지 가릴 때 쓰는 이름. '마파두부 밥'과 '마파두부'는 같은 요리다(보여 주는 이름은 그대로 둔다).
export function dishCore(name) {
  let t = String(name || '').replace(/\([^)]*\)/g, ' ').trim();
  while (WITH_RICE.test(t)) t = t.replace(WITH_RICE, '').trim();
  const n = normName(t).replaceAll('달걀', '계란');
  return DISH_OF.get(n) || n;
}
