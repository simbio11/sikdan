// player.html 안에서 도는 코드. 유튜브 플레이어 하나를 띄우고, 식단 앱(부모 화면)이 보내는
// '여기로 가기(seek)'·'멈춤(pause)'을 받아 영상을 끊지 않고 그 시각으로 옮긴다.
// 재생 중에는 지금 시각을 1초마다 부모에게 알려 준다(지금 단계 표시용).
// 이 페이지는 공개 사이트(simbio11.github.io/sikdan)에 있어서, 안드로이드 앱 안에서도 유튜브가 주소를 받아 준다.
(function () {
  'use strict';
  var q = new URLSearchParams(location.search);
  var id = q.get('v') || '';
  var start = Math.max(0, Math.floor(Number(q.get('t')) || 0));
  var autoplay = q.get('a') === '0' ? 0 : 1;
  var box = document.getElementById('p');
  var parentWin = window.parent !== window ? window.parent : null;
  var player = null;
  var timer = null;
  var fellBack = false;

  function post(msg) {
    if (!parentWin) return;
    msg.sikdan = 'player-frame';
    // 보내는 것은 재생 시각·상태뿐이라 받는 쪽 주소를 따로 묶지 않는다
    parentWin.postMessage(msg, '*');
  }

  function say(text) {
    box.innerHTML = '';
    var d = document.createElement('div');
    d.className = 'msg';
    d.textContent = text;
    box.appendChild(d);
  }

  if (!/^[\w-]{6,20}$/.test(id)) {
    say('영상 주소가 맞지 않아요.');
    post({ type: 'error', code: 'id' });
    return;
  }

  // 유튜브 제어 코드를 못 불러오면 그냥 영상만 띄운다(이때는 단계 이동 때 앱이 새로 불러온다)
  function plain() {
    if (fellBack || player) return;
    fellBack = true;
    box.innerHTML = '';
    var f = document.createElement('iframe');
    f.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(id) + '?playsinline=1&rel=0&autoplay=' + autoplay + (start ? '&start=' + start : '');
    f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    f.allowFullscreen = true;
    f.title = '요리 영상';
    box.appendChild(f);
    post({ type: 'error', code: 'api' });
  }

  function tick() {
    clearInterval(timer);
    timer = setInterval(function () {
      try {
        post({ type: 'time', t: player.getCurrentTime() });
      } catch (e) {
        clearInterval(timer);
      }
    }, 1000);
  }

  window.onYouTubeIframeAPIReady = function () {
    if (fellBack) return;
    player = new window.YT.Player('p', {
      videoId: id,
      host: 'https://www.youtube-nocookie.com',
      playerVars: { start: start, autoplay: autoplay, playsinline: 1, rel: 0, modestbranding: 1 },
      events: {
        onReady: function () {
          post({ type: 'ready' });
        },
        onStateChange: function (e) {
          if (e.data === 1) tick();
          else clearInterval(timer);
          post({ type: 'state', state: e.data });
        },
        onError: function (e) {
          post({ type: 'error', code: e.data });
        },
      },
    });
  };

  window.addEventListener('message', function (e) {
    if (e.source !== parentWin || !player) return;
    var d = e.data;
    if (!d || d.sikdan !== 'player') return;
    try {
      if (d.type === 'seek' && typeof d.t === 'number' && isFinite(d.t) && d.t >= 0) {
        player.seekTo(d.t, true);
        player.playVideo();
      } else if (d.type === 'pause') {
        player.pauseVideo();
      } else if (d.type === 'play') {
        player.playVideo();
      }
    } catch (err) {
      // 플레이어가 아직 준비 중이면 무시
    }
  });

  var s = document.createElement('script');
  s.src = 'https://www.youtube.com/iframe_api';
  s.onerror = plain;
  document.head.appendChild(s);
  // 오래 안 열리면 그냥 영상만
  setTimeout(function () {
    if (!player) plain();
  }, 10000);
})();
