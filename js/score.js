/* 评分引擎。纯函数，浏览器和 Node 都能加载 */
(function (root) {
  'use strict';

  var D = root.QuizData;
  var T = root.QuizTeams;

  // 匹配度换算。得分在 low 和 high 之间线性映射到 base 到 base+span
  var MATCH = { base: 86, span: 13, low: 0.30, high: 0.70 };

  // 每个维度在整张卷子里最多能拿多少分（每题只能选一项）
  function computeAvailability() {
    var avail = {};
    D.QUESTIONS.forEach(function (q) {
      var best = {};
      q.options.forEach(function (o) {
        Object.keys(o.w || {}).forEach(function (d) {
          if (D.DIMS.indexOf(d) === -1) return;
          best[d] = Math.max(best[d] || 0, o.w[d]);
        });
      });
      Object.keys(best).forEach(function (d) { avail[d] = (avail[d] || 0) + best[d]; });
    });
    return avail;
  }

  var AVAIL = computeAvailability();

  function clamp01(x) { return Math.max(0, Math.min(1, x)); }

  function matchPercent(score) {
    return MATCH.base + Math.round(MATCH.span * clamp01((score - MATCH.low) / (MATCH.high - MATCH.low)));
  }

  function teamById(id) {
    for (var i = 0; i < T.TEAMS.length; i++) if (T.TEAMS[i].id === id) return T.TEAMS[i];
    return null;
  }

  // answers 是长度 25 的数组，每项是选项下标 0 到 3
  function scoreQuiz(answers) {
    var dims = {};
    var cz = 0;
    var fanFlag = 0;

    D.QUESTIONS.forEach(function (q, qi) {
      var opt = q.options[answers ? answers[qi] : undefined];
      if (!opt) return;
      Object.keys(opt.w || {}).forEach(function (d) { dims[d] = (dims[d] || 0) + opt.w[d]; });
      if (opt.w && opt.w.cz) cz += opt.w.cz;
      if (opt.flag === 'fan') fanFlag += 1;
    });

    // 维度得分换算成命中率，这样每个战队之间才可比
    var rate = {};
    D.DIMS.forEach(function (d) { rate[d] = AVAIL[d] ? (dims[d] || 0) / AVAIL[d] : 0; });

    var ranked = T.TEAMS.filter(function (t) { return !t.hidden; }).map(function (t) {
      var s = 0;
      D.DIMS.forEach(function (d) { s += (rate[d] || 0) * (t.profile[d] || 0); });
      return { id: t.id, score: s };
    });
    ranked.sort(function (a, b) { return b.score - a.score || (a.id < b.id ? -1 : 1); });

    var hidden = cz >= T.HIDDEN_RULE.czMin && fanFlag <= T.HIDDEN_RULE.fanMax;
    var best = ranked[0];
    var palette = D.DIMS.map(function (d) {
      return { key: d, name: D.DIM_NAMES[d], rate: rate[d] };
    }).sort(function (a, b) { return b.rate - a.rate || (a.key < b.key ? -1 : 1); });

    return {
      team: hidden ? teamById('xg') : teamById(best.id),
      runnerUp: teamById(hidden ? ranked[0].id : ranked[1].id),
      hidden: hidden,
      ranked: ranked,
      match: matchPercent(best.score),
      palette: palette.slice(0, 3),
      cz: cz,
      fanFlag: fanFlag,
      dims: dims,
      rate: rate
    };
  }

  // 给某支战队生成一套最有代表性的答案，用于结果页预览
  function answersFor(teamId) {
    var t = teamById(teamId);
    var profile = (t && t.profile) || {};
    return D.QUESTIONS.map(function (q) {
      var best = 0;
      var bestV = -Infinity;
      q.options.forEach(function (o, i) {
        var v = 0;
        if (t && t.hidden) {
          v = (o.w && o.w.cz ? 1 : 0) + (o.flag === 'fan' ? -5 : 0);
        } else {
          Object.keys(o.w || {}).forEach(function (d) {
            if (!D.DIMS.includes(d)) return;
            v += o.w[d] / (AVAIL[d] || 1) * (profile[d] || 0);
          });
        }
        if (v > bestV) { bestV = v; best = i; }
      });
      return best;
    });
  }

  root.QuizScore = { scoreQuiz: scoreQuiz, computeAvailability: computeAvailability, AVAIL: AVAIL, matchPercent: matchPercent, answersFor: answersFor };
})(typeof window !== 'undefined' ? window : globalThis);
