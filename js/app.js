/* 页面逻辑 */
(function () {
  'use strict';

  var D = window.QuizData;
  var T = window.QuizTeams;
  var S = window.QuizScore;
  var QUESTIONS = D.QUESTIONS;
  var TOTAL = QUESTIONS.length;
  var KEYS = ['A', 'B', 'C', 'D'];
  var LOADING_TEXTS = ['正在翻你的灵魂底牌', '正在和十支战队挨个比对', '快了快了，别催'];
  var SCREENS = ['screen-home', 'screen-quiz', 'screen-loading', 'screen-result', 'screen-locked'];
  var CJK = '"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif';
  var SERIF = 'Georgia,"Times New Roman",serif';

  var state = { idx: 0, dir: 1, answers: [], lock: false, result: null, timers: [] };

  /* ---------- 一次性模式 ---------- */
  // once.html 在 body 上标了 data-mode="once"：同一台设备只揭晓一次结果，之后只能答题
  var ONCE = document.body.getAttribute('data-mode') === 'once';
  var ONCE_KEY = 'ivl-soul-quiz-done-v1';

  function hasDone() {
    try { return localStorage.getItem(ONCE_KEY) === '1'; } catch (e) { return false; }
  }
  function markDone() {
    // 无痕模式下 localStorage 可能写不进去，那就只能放弃限制，不影响正常流程
    try { localStorage.setItem(ONCE_KEY, '1'); } catch (e) { /* 忽略 */ }
  }

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function later(fn, ms) { state.timers.push(setTimeout(fn, ms)); }
  function clearTimers() { state.timers.forEach(clearTimeout); state.timers = []; }

  function showScreen(id) {
    SCREENS.forEach(function (s) {
      var el = $(s);
      if (el) el.classList.toggle('is-active', s === id);
    });
    if (id !== 'screen-result') clearTheme();
    window.scrollTo(0, 0);
  }

  function reset() {
    clearTimers();
    state.idx = 0;
    state.dir = 1;
    state.answers = [];
    state.lock = false;
    state.result = null;
  }

  function start() {
    reset();
    showScreen('screen-quiz');
    renderQuestion();
  }

  /* ---------- 答题 ---------- */
  function updateProgress() {
    var done = state.idx + (state.answers[state.idx] !== undefined ? 1 : 0);
    $('progress-fill').style.width = (done / TOTAL * 100) + '%';
    $('q-now').textContent = state.idx + 1;
    $('q-cat').textContent = D.CATS[QUESTIONS[state.idx].cat];
  }

  function renderQuestion() {
    updateProgress();
    var q = QUESTIONS[state.idx];
    var picked = state.answers[state.idx];
    var card = document.createElement('article');
    card.className = 'q-card ' + (state.dir >= 0 ? 'enter-next' : 'enter-prev');
    card.innerHTML =
      '<h2 class="q-text">' + esc(q.q) + '</h2>' +
      '<ul class="opts">' + q.options.map(function (o, i) {
        return '<li><button type="button" class="opt' + (picked === i ? ' is-picked' : '') + '" data-i="' + i + '">' +
          '<span class="opt-key">' + KEYS[i] + '</span><span class="opt-text">' + esc(o.t) + '</span></button></li>';
      }).join('') + '</ul>';
    card.addEventListener('click', function (e) {
      var btn = e.target.closest('.opt');
      if (btn) choose(+btn.dataset.i);
    });
    $('stage').replaceChildren(card);
    void card.offsetWidth;
    requestAnimationFrame(function () { card.classList.add('is-in'); });
  }

  function choose(i) {
    if (state.lock || !$('stage').querySelector('.q-card')) return;
    $('stage').querySelectorAll('.opt').forEach(function (b) {
      b.classList.toggle('is-picked', +b.dataset.i === i);
    });
    state.answers[state.idx] = i;
    updateProgress();
    state.lock = true;
    later(function () {
      state.lock = false;
      if (state.idx + 1 >= TOTAL) { finish(); return; }
      state.idx += 1;
      state.dir = 1;
      renderQuestion();
    }, 280);
  }

  function goPrev() {
    if (state.lock) return;
    if (state.idx === 0) { reset(); showScreen('screen-home'); return; }
    state.idx -= 1;
    state.dir = -1;
    renderQuestion();
  }

  /* ---------- 自动评分 ---------- */
  function finish() {
    var result = S.scoreQuiz(state.answers);
    showScreen('screen-loading');
    $('loading-text').textContent = LOADING_TEXTS[0];
    var step = 0;
    var tick = function () {
      step += 1;
      if (step < LOADING_TEXTS.length) {
        $('loading-text').textContent = LOADING_TEXTS[step];
        later(tick, 600);
      } else {
        // 一次性模式里结果已经用掉了：答完照常走完动画，但不揭晓
        if (ONCE && hasDone()) showLocked();
        else showResult(result);
      }
    };
    later(tick, 600);
  }

  /* ---------- 战队配色 ---------- */
  // 主色和辅助色来自队标，背景、按钮、内框都从这两个颜色推出来：保持色相，只换明度和饱和度
  function rgbOf(hex) {
    var n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgba(hex, a) { return 'rgba(' + rgbOf(hex).join(',') + ',' + a + ')'; }
  function hslOf(hex) {
    var c = rgbOf(hex).map(function (v) { return v / 255; });
    var mx = Math.max(c[0], c[1], c[2]);
    var mn = Math.min(c[0], c[1], c[2]);
    var d = mx - mn;
    var h = 0;
    if (d) {
      if (mx === c[0]) h = ((c[1] - c[2]) / d + 6) % 6;
      else if (mx === c[1]) h = (c[2] - c[0]) / d + 2;
      else h = (c[0] - c[1]) / d + 4;
      h *= 60;
    }
    return [h, d ? d / (1 - Math.abs(mx + mn - 1)) : 0, (mx + mn) / 2];
  }
  // 把一个颜色换成指定的明度，k 是饱和度的倍数
  function shade(hex, l, k) {
    var c = hslOf(hex);
    var a = c[1] * (k === undefined ? 1 : k) * (1 - Math.abs(2 * l - 1));
    var b = a * (1 - Math.abs((c[0] / 60) % 2 - 1));
    var m = l - a / 2;
    var rgb = c[0] < 60 ? [a, b, 0] : c[0] < 120 ? [b, a, 0] : c[0] < 180 ? [0, a, b] : c[0] < 240 ? [0, b, a] : c[0] < 300 ? [b, 0, a] : [a, 0, b];
    return '#' + rgb.map(function (v) { return ('0' + Math.round((v + m) * 255).toString(16)).slice(-2); }).join('');
  }

  // 这几个变量挂在根节点上，结果页里的卡片、按钮、详情和外层容器都从这儿取色
  var THEME_KEYS = ['--accent', '--accent-2', '--accent-3', '--accent-hi', '--accent-rgb', '--accent-2-rgb', '--accent-3-rgb', '--btn-ink', '--line', '--line-strong'];

  function applyTheme(t) {
    var third = t.color3 || t.color2;
    var rgb = function (hex) { return rgbOf(hex).join(', '); };
    var vars = {
      '--accent': t.color,
      '--accent-2': t.color2,
      '--accent-3': third,
      '--accent-hi': shade(t.color, Math.min(hslOf(t.color)[2] + .1, .96)),
      '--accent-rgb': rgb(t.color),
      '--accent-2-rgb': rgb(t.color2),
      '--accent-3-rgb': rgb(third),
      '--btn-ink': shade(t.color, .07, .7),
      '--line': 'rgba(' + rgb(third) + ',.3)',
      '--line-strong': 'rgba(' + rgb(third) + ',.7)'
    };
    THEME_KEYS.forEach(function (k) { document.documentElement.style.setProperty(k, vars[k]); });
    // 页面底色和分享图用同一组颜色
    $('theme-tint').style.background = themeBackground(t);
    $('theme-tint').classList.add('is-on');
  }
  function clearTheme() {
    THEME_KEYS.forEach(function (k) { document.documentElement.style.removeProperty(k); });
    $('theme-tint').classList.remove('is-on');
  }
  // 页面和分享图共用的底色：默认取主色的暗色调；队标自带深色底色的（x电竞的黑底）直接用队标底色
  function themeStops(t) {
    return {
      top: t.bg || shade(t.color, .15, .8),
      bottom: t.bg ? shade(t.bg, .045) : shade(t.color, .07, .8),
      glow: .32,
      glow2: .12
    };
  }
  function themeBackground(t) {
    var s = themeStops(t);
    return 'radial-gradient(900px 560px at 50% -6%, ' + rgba(t.color, s.glow) + ', transparent 62%),' +
      'radial-gradient(760px 560px at 100% 104%, ' + rgba(t.color2, s.glow2) + ', transparent 62%),' +
      'linear-gradient(180deg, ' + s.top + ', ' + s.bottom + ')';
  }

  /* ---------- 结果页 ---------- */
  // 页面卡片上的文案用同一套折行规则，和分享图保持一致
  function balanceLine(el, text) {
    if (!el) return;
    el.textContent = text;
    var ctx = balanceLine.ctx || (balanceLine.ctx = document.createElement('canvas').getContext('2d'));
    if (!ctx) return;
    var cs = getComputedStyle(el);
    ctx.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    var at = bestBreak(function (s) { return ctx.measureText(s).width; }, text, el.clientWidth - 1);
    if (at < 0) return;
    el.textContent = text.slice(0, at);
    el.appendChild(document.createElement('br'));
    el.appendChild(document.createTextNode(text.slice(at)));
  }

  // 一次性模式专用：结果已用完，只给一句交代，不透露任何战队信息
  function showLocked() {
    state.result = null;
    showScreen('screen-locked');
  }

  function showResult(result) {
    state.result = result;
    var t = result.team;
    applyTheme(t);

    $('result-card').innerHTML =
      '<div class="rc-head"><span>灵魂测试结果</span><span class="rc-mark">IVL</span></div>' +
      (result.hidden ? '<span class="rc-hidden">隐藏战队</span>' : '') +
      '<div class="rc-main">' +
        '<p class="rc-label">你的灵魂最适合粉</p>' +
        '<h2 class="rc-name' + (result.hidden ? ' is-glitch' : '') + '">' + esc(t.name) + '</h2>' +
        '<span class="rc-tag">' + esc(t.tag) + '</span>' +
        '<p class="rc-line">' + esc(t.line) + '</p>' +
        '<ul class="rc-traits">' + t.traits.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' +
      '</div>' +
      '<div class="rc-bottom">' +
        '<p class="rc-match"><b>' + result.match + '<span>%</span></b><small>灵魂匹配度</small></p>' +
        '<p class="rc-sub">副灵魂 ' + esc(result.runnerUp.name) + '</p>' +
        '<p class="rc-foot">测测你的灵魂最适合粉哪支IVL战队 &middot; 25题</p>' +
      '</div>';

    $('result-details').innerHTML = [
      ['性格特点', '<p>' + esc(t.personality) + '</p>'],
      ['匹配理由', '<p>' + esc(t.reason) + '</p>'],
      ['隐藏优势', '<p>' + esc(t.strength) + '</p>'],
      ['趣味彩蛋', '<p>' + esc(t.easter) + '</p>'],
      ['你的灵魂底色', '<ul class="chips">' + result.palette.map(function (p) {
        return '<li>' + esc(p.name) + '</li>';
      }).join('') + '</ul>']
    ].map(function (d) {
      return '<section class="detail"><h3>' + d[0] + '</h3>' + d[1] + '</section>';
    }).join('');

    showScreen('screen-result');
    // 结果真正露面的这一刻才消耗掉这一次机会，避免用户没看完就被锁
    if (ONCE) markDone();
    balanceLine(document.querySelector('#result-card .rc-line'), t.line);
  }

  /* ---------- 分享图 ---------- */
  function roundRect(x, px, py, w, h, r) {
    x.beginPath();
    x.moveTo(px + r, py);
    x.arcTo(px + w, py, px + w, py + h, r);
    x.arcTo(px + w, py + h, px, py + h, r);
    x.arcTo(px, py + h, px, py, r);
    x.arcTo(px, py, px + w, py, r);
    x.closePath();
  }

  // 这些标点不能落在行首，断行优先选在它们后面
  var PUNCT = '，。！？；：、';

  // 逐字贪心折行
  function greedyLines(x, text, maxW) {
    var lines = [];
    var line = '';
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      var test = line + ch;
      if (line && x.measureText(test).width > maxW && PUNCT.indexOf(ch) < 0) { lines.push(line); line = ch; }
      else line = test;
    }
    if (line) lines.push(line);
    return lines;
  }

  // 放不下一行时挑折行点：优先在标点后断开，其次离中间最近，避免第二行只剩几个字。没有合适的点返回 -1
  function bestBreak(measure, text, maxW) {
    if (measure(text) <= maxW) return -1;
    var best = -1;
    var bestScore = Infinity;
    for (var i = 1; i < text.length; i++) {
      if (PUNCT.indexOf(text.charAt(i)) >= 0) continue;
      if (measure(text.slice(0, i)) > maxW || measure(text.slice(i)) > maxW) continue;
      var score = (PUNCT.indexOf(text.charAt(i - 1)) >= 0 ? 0 : text.length) + Math.abs(text.length / 2 - i);
      if (score < bestScore) { bestScore = score; best = i; }
    }
    return best;
  }

  function wrap(x, text, maxW) {
    var lines = greedyLines(x, text, maxW);
    if (lines.length !== 2) return lines;
    var at = bestBreak(function (s) { return x.measureText(s).width; }, text, maxW);
    return at < 0 ? lines : [text.slice(0, at), text.slice(at)];
  }

  // 文案最多两行，放不下就逐级缩小字号，避免挤到下面的标签
  function wrapSlogan(x, text, maxW) {
    var size = 46;
    var lines;
    do { x.font = '600 ' + size + 'px ' + CJK; lines = wrap(x, text, maxW); size -= 2; } while (lines.length > 2 && size >= 34);
    return lines;
  }

  function buildShare() {
    var r = state.result;
    if (!r) return '';
    var t = r.team;
    var W = 1080;
    var H = 1440;
    var c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    var x = c.getContext('2d');
    var main = t.color;
    var aux = t.color2;
    var third = t.color3 || t.color2;
    var ink = shade(main, .07, .7);

    // 底色、光晕、内外边框和页面保持同一组颜色
    var stops = themeStops(t);
    var bg = x.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, stops.top);
    bg.addColorStop(1, stops.bottom);
    x.fillStyle = bg;
    x.fillRect(0, 0, W, H);
    var glow = x.createRadialGradient(W / 2, 560, 0, W / 2, 560, 640);
    glow.addColorStop(0, rgba(main, stops.glow));
    glow.addColorStop(1, rgba(main, 0));
    x.fillStyle = glow;
    x.fillRect(0, 0, W, H);
    var glow2 = x.createRadialGradient(W * .88, H * .94, 0, W * .88, H * .94, 680);
    glow2.addColorStop(0, rgba(aux, stops.glow2));
    glow2.addColorStop(1, rgba(aux, 0));
    x.fillStyle = glow2;
    x.fillRect(0, 0, W, H);
    x.strokeStyle = rgba(main, .6);
    x.lineWidth = 2;
    x.strokeRect(48, 48, W - 96, H - 96);
    x.strokeStyle = rgba(third, .24);
    x.strokeRect(62, 62, W - 124, H - 124);

    x.textBaseline = 'middle';
    x.textAlign = 'left';
    x.fillStyle = 'rgba(244,237,224,.55)';
    x.font = '30px ' + CJK;
    x.fillText('灵魂测试结果', 110, 132);
    x.textAlign = 'right';
    x.fillStyle = main;
    x.font = 'italic 54px ' + SERIF;
    x.fillText('IVL', W - 110, 136);

    if (r.hidden) {
      x.font = 'bold 30px ' + CJK;
      var bw = x.measureText('隐藏战队').width + 72;
      x.fillStyle = main;
      roundRect(x, (W - bw) / 2, 214, bw, 64, 32);
      x.fill();
      x.fillStyle = ink;
      x.textAlign = 'center';
      x.fillText('隐藏战队', W / 2, 248);
    }

    x.textAlign = 'center';
    x.fillStyle = 'rgba(244,237,224,.72)';
    x.font = '42px ' + CJK;
    x.fillText('你的灵魂最适合粉', W / 2, 430);
    x.fillStyle = '#f4ede0';
    x.font = 'bold ' + (t.name.length >= 6 ? 140 : 164) + 'px ' + CJK;
    x.shadowColor = main;
    x.shadowBlur = 40;
    x.fillText(t.name, W / 2, 570);
    x.shadowBlur = 0;
    x.fillStyle = aux;
    x.font = '40px ' + CJK;
    x.fillText(t.tag, W / 2, 700);
    x.fillStyle = '#f4ede0';
    wrapSlogan(x, t.line, 820).forEach(function (l, i) { x.fillText(l, W / 2, 800 + i * 68); });

    x.font = '32px ' + CJK;
    var widths = t.traits.map(function (s) { return x.measureText(s).width + 56; });
    var total = widths.reduce(function (a, b) { return a + b; }, 0) + 20 * (widths.length - 1);
    var px = (W - total) / 2;
    x.strokeStyle = rgba(main, .9);
    x.lineWidth = 2;
    t.traits.forEach(function (s, i) {
      roundRect(x, px, 950, widths[i], 60, 30);
      x.stroke();
      x.fillStyle = main;
      x.fillText(s, px + widths[i] / 2, 982);
      px += widths[i] + 20;
    });

    x.fillStyle = main;
    x.font = 'bold 150px ' + SERIF;
    x.fillText(r.match + '%', W / 2, 1170);
    x.fillStyle = 'rgba(244,237,224,.55)';
    x.font = '28px ' + CJK;
    x.fillText('灵魂匹配度', W / 2, 1258);
    x.font = '30px ' + CJK;
    x.fillStyle = 'rgba(244,237,224,.6)';
    x.fillText('副灵魂 ' + r.runnerUp.name, W / 2, 1312);
    x.fillStyle = 'rgba(244,237,224,.45)';
    x.font = '26px ' + CJK;
    x.fillText('测测你的灵魂最适合粉哪支IVL战队 · 25题', W / 2, 1372);

    // 作者水印：压在内框右下角，透明度很低，不抢画面
    x.save();
    x.textAlign = 'right';
    x.textBaseline = 'middle';
    x.fillStyle = 'rgba(244,237,224,.26)';
    x.font = '23px ' + CJK;
    x.fillText('作者 失常king', W - 96, H - 96);
    x.restore();

    return c.toDataURL('image/png');
  }

  function openShare() {
    var url = buildShare();
    if (!url) return;
    $('share-img').src = url;
    $('share-modal').classList.add('is-open');
  }
  function closeShare() { $('share-modal').classList.remove('is-open'); }

  /* ---------- 事件 ---------- */
  $('btn-start').addEventListener('click', start);
  $('btn-restart').addEventListener('click', start);
  // 只有 once.html 才有这个按钮
  var btnLockedAgain = $('btn-locked-again');
  if (btnLockedAgain) btnLockedAgain.addEventListener('click', start);
  $('btn-prev').addEventListener('click', goPrev);
  $('btn-share').addEventListener('click', openShare);
  $('btn-close-modal').addEventListener('click', closeShare);
  $('share-modal').addEventListener('click', function (e) { if (e.target === $('share-modal')) closeShare(); });

  // 窗口尺寸变了卡片宽度会跟着变，文案重新折行
  var resizeTimer = 0;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      if (state.result && $('screen-result').classList.contains('is-active')) balanceLine(document.querySelector('#result-card .rc-line'), state.result.team.line);
    }, 150);
  });

  document.addEventListener('keydown', function (e) {
    if ($('share-modal').classList.contains('is-open')) {
      if (e.key === 'Escape') closeShare();
      return;
    }
    if (!$('screen-quiz').classList.contains('is-active')) return;
    var key = String(e.key).toUpperCase();
    var k = /^[1-4]$/.test(key) ? Number(key) - 1 : KEYS.indexOf(key);
    if (k >= 0 && !e.metaKey && !e.ctrlKey && !e.altKey) choose(k);
    else if (e.key === 'ArrowLeft') goPrev();
  });

  /* 预览入口：index.html#result=战队id 直接看结果页，#share=战队id 看分享图，#q=题号 看某道题 */
  var m = location.hash.match(/^#(result|q|share)=([a-z0-9]+)$/i);
  if (m && (m[1] === 'result' || m[1] === 'share') && T.TEAMS.some(function (t) { return t.id === m[2].toLowerCase(); })) {
    // 一次性模式下这个入口同样受限制，免得用地址直接绕过去
    if (ONCE && hasDone()) {
      showLocked();
    } else {
      showResult(S.scoreQuiz(S.answersFor(m[2].toLowerCase())));
      if (m[1] === 'share') openShare();
    }
  } else if (m && m[1] === 'q') {
    var n = parseInt(m[2], 10);
    if (n >= 1 && n <= TOTAL) {
      reset();
      state.idx = n - 1;
      state.answers = new Array(TOTAL);
      showScreen('screen-quiz');
      renderQuestion();
    }
  }
})();
