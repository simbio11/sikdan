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
  // 점검일 당일에 점검하는 주는 다음 주(kitchen.checkupTarget 과 같은 규칙)
  function checkupTarget(today) {
    return addDays(weekStart(today), 7);
  }
  function names(list) {
    var head = list.slice(0, 3).join(', ');
    return list.length > 3 ? head + ' 외 ' + (list.length - 3) + '개' : head;
  }

  // 오늘 알릴 것: 점검일, 오늘·내일까지인 재료, 오늘·내일까지인 남은 음식
  function sikdanAlerts(state, today) {
    var out = [];
    if (!state || !state.settings) return out;
    var s = state.settings;
    var dow = DAY_KEYS[parse(today).getDay()];
    var tomorrow = addDays(today, 1);
    if (s.checkupDay === dow && s.lastCheckup !== checkupTarget(today)) {
      out.push({ id: 'checkup', title: '오늘은 주간 점검일이에요', body: '다음 주 식단과 장보기 목록을 같이 만들어요.', url: './#/checkup' });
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

  root.sikdanAlerts = sikdanAlerts;
  root.sikdanDayLabel = DAY_LABEL;
})(typeof self !== 'undefined' ? self : globalThis);
