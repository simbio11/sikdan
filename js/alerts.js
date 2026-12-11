// 알림으로 보낼 내용 고르기. 앱 화면(app.js)과 서비스 워커(sw.js)가 같이 쓰도록
// 모듈이 아닌 보통 스크립트로 둔다(서비스 워커는 importScripts 로 읽는다).
(function (root) {
  var DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  var DAY_LABEL = { mon: '월', tue: '화', wed: '수', thu: '목', fri: '금', sat: '토', sun: '일' };

  function parse(iso) {
    var p = String(iso).split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2]);
  }
  function iso(d) {
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }
  function addDays(s, n) {
    var d = parse(s);
    d.setDate(d.getDate() + n);
    return iso(d);
  }
  function weekStart(s) {
    var d = parse(s);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return iso(d);
  }
  // 식단 계획 요일 당일에 계획하는 주는 다음 주(kitchen.checkupTarget 과 같은 규칙)
  function checkupTarget(today) {
    return addDays(weekStart(today), 7);
  }
  function names(list) {
    var head = list.slice(0, 3).join(', ');
    return list.length > 3 ? head + ' 외 ' + (list.length - 3) + '개' : head;
  }

  // 오늘 알릴 것: 식단 계획 날, 오늘·내일까지인 재료, 오늘·내일까지인 남은 음식
  function sikdanAlerts(state, today) {
    var out = [];
    if (!state || !state.settings) return out;
    var s = state.settings;
    var dow = DAY_KEYS[parse(today).getDay()];
    var tomorrow = addDays(today, 1);
    if (s.checkupDay === dow && s.lastCheckup !== checkupTarget(today)) {
      out.push({ id: 'checkup', title: '오늘은 식단 계획하는 날이에요', body: '다음 주 식단과 장보기 목록을 같이 만들어요.', url: './#/checkup' });
    }
    var soon = (state.ingredients || []).filter(function (i) {
      return i.expiresAt && i.expiresAt >= today && i.expiresAt <= tomorrow;
    }).map(function (i) { return i.name; });
    if (soon.length) {
      out.push({ id: 'expiry', title: '기한이 가까운 재료가 있어요', body: names(soon) + '은(는) 내일까지예요.', url: './#/fridge' });
    }
    var left = (state.leftovers || []).filter(function (l) {
      return l.expiresAt && l.expiresAt >= today && l.expiresAt <= tomorrow;
    }).map(function (l) { return l.name; });
    if (left.length) {
      out.push({ id: 'leftover', title: '남은 음식을 먼저 드세요', body: names(left) + '은(는) 내일까지 먹는 게 좋아요.', url: './#/' });
    }
    return out;
  }

  // 안드로이드 앱(로컬 알림)용: 앞으로 며칠 동안 정한 시각에 보낼 알림을 미리 계산한다.
  // 지금 기록 그대로라고 보고 계산하므로, 기록이 바뀌면 다시 계산해 통째로 바꿔 건다.
  // 날마다 id 는 BASE + 날짜 순번*10 + 순서 (최대 날마다 10개)
  var PLAN_BASE = 2000;
  function sikdanAlertPlan(state, now, opts) {
    opts = opts || {};
    var days = opts.days || 7;
    var time = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(opts.time || '09:00')) || [null, '9', '0'];
    var h = Number(time[1]);
    var min = Number(time[2]);
    var nowMs = now instanceof Date ? now.getTime() : Number(now);
    var first = iso(new Date(nowMs));
    var out = [];
    for (var d = 0; d < days; d++) {
      var day = addDays(first, d);
      var at = parse(day);
      at.setHours(h, min, 0, 0);
      if (at.getTime() <= nowMs) continue;
      sikdanAlerts(state, day).slice(0, 10).forEach(function (a, k) {
        out.push({ id: PLAN_BASE + d * 10 + k, title: a.title, body: a.body, url: a.url, kind: a.id, day: day, at: at.getTime() });
      });
    }
    return out;
  }
  // 예전에 걸어 둔 계획 알림을 지울 때 쓰는 id 전부
  function sikdanAlertPlanIds(days) {
    var ids = [];
    for (var d = 0; d < (days || 7); d++) for (var k = 0; k < 10; k++) ids.push(PLAN_BASE + d * 10 + k);
    return ids;
  }

  // ---------- 요리 전 알림 ----------
  // 식단표에 넣은 요리를 끼니 시각보다 lead 분 먼저 알린다. 안 만든 요리만.
  var MEAL_KEYS = ['breakfast', 'lunch', 'dinner'];
  var MEAL_LABEL = { breakfast: '아침', lunch: '점심', dinner: '저녁' };
  var DEFAULT_TIMES = { breakfast: '08:00', lunch: '12:30', dinner: '19:00' };
  var COOK_BASE = 3000;
  function hm(v, fallback) {
    var m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(v || '')) || /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(fallback);
    return [Number(m[1]), Number(m[2])];
  }
  function sikdanCookPlan(state, now, opts) {
    opts = opts || {};
    var days = opts.days || 7;
    var s = (state && state.settings) || {};
    var lead = Math.max(0, Math.min(240, Number(opts.lead != null ? opts.lead : s.cookLead != null ? s.cookLead : 60) || 0));
    var times = Object.assign({}, DEFAULT_TIMES, s.mealTimes || {}, opts.times || {});
    var nowMs = now instanceof Date ? now.getTime() : Number(now);
    var first = iso(new Date(nowMs));
    var out = [];
    for (var d = 0; d < days; d++) {
      var day = addDays(first, d);
      var week = (state.weeks || {})[weekStart(day)];
      if (!week || !week.slots) continue;
      var dayKey = DAY_KEYS[parse(day).getDay()];
      MEAL_KEYS.forEach(function (meal, k) {
        var slot = week.slots[dayKey + '-' + meal];
        if (!slot || !slot.cook) return;
        var todo = (slot.dishes || []).filter(function (x) { return x && x.name && !x.cookedAt && !x.leftover; });
        if (!todo.length) return;
        var t = hm(times[meal], DEFAULT_TIMES[meal]);
        var at = parse(day);
        at.setHours(t[0], t[1], 0, 0);
        var fire = at.getTime() - lead * 60000;
        if (fire <= nowMs) return;
        var list = todo.map(function (x) { return x.name; });
        var mins = todo.map(function (x) { return Number(x.minutes) || 0; });
        var longest = Math.max.apply(null, mins);
        out.push({
          id: COOK_BASE + d * 10 + k,
          kind: 'cook',
          day: day,
          at: fire,
          title: (d === 0 ? '오늘 ' : '') + MEAL_LABEL[meal] + ' 요리할 시간이에요',
          body: names(list) + (lead ? ' · ' + MEAL_LABEL[meal] + ' ' + times[meal] + '까지 ' + lead + '분 남았어요' : '') + (longest ? ' (조리 약 ' + longest + '분)' : ''),
          url: './#/plan',
        });
      });
    }
    return out;
  }
  function sikdanCookPlanIds(days) {
    var ids = [];
    for (var d = 0; d < (days || 7); d++) for (var k = 0; k < 10; k++) ids.push(COOK_BASE + d * 10 + k);
    return ids;
  }

  root.sikdanCookPlan = sikdanCookPlan;
  root.sikdanCookPlanIds = sikdanCookPlanIds;
  root.sikdanMealTimes = DEFAULT_TIMES;
  root.sikdanAlerts = sikdanAlerts;
  root.sikdanAlertPlan = sikdanAlertPlan;
  root.sikdanAlertPlanIds = sikdanAlertPlanIds;
  root.sikdanDayLabel = DAY_LABEL;
})(typeof self !== 'undefined' ? self : globalThis);
