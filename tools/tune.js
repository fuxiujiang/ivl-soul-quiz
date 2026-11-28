/* 开发用调参脚本：node tools/tune.js
   目标：随机作答时十支战队命中率接近均匀，单维度纯策略和战队定向策略都能命中各自战队 */
require('../js/questions.js');
require('../js/teams.js');

const { QUESTIONS, DIMS } = globalThis.QuizData;
const { TEAMS } = globalThis.QuizTeams;

const teams = TEAMS.filter((t) => !t.hidden);
const ids = teams.map((t) => t.id);
const K = DIMS.length;

// avail
const avail = {};
DIMS.forEach((d) => { avail[d] = 0; });
QUESTIONS.forEach((q) => {
  const best = {};
  q.options.forEach((o) => Object.keys(o.w || {}).forEach((d) => {
    if (!DIMS.includes(d)) return;
    best[d] = Math.max(best[d] || 0, o.w[d]);
  }));
  Object.keys(best).forEach((d) => { avail[d] += best[d]; });
});

// 每个选项的命中率向量
const OPTV = QUESTIONS.map((q) => q.options.map((o) => {
  const v = new Float64Array(K);
  Object.keys(o.w || {}).forEach((d) => { const i = DIMS.indexOf(d); if (i >= 0) v[i] = o.w[d] / avail[d]; });
  return v;
}));

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const R = 4000;
const rnd = mulberry32(20261128);
const pool = new Uint8Array(R * QUESTIONS.length);
for (let i = 0; i < pool.length; i++) pool[i] = Math.floor(rnd() * 4);

function pickBest(qi, weight) {
  let best = 0, bestV = -Infinity;
  OPTV[qi].forEach((v, i) => {
    let s = 0;
    for (let k = 0; k < K; k++) s += v[k] * weight[k];
    if (s > bestV) { bestV = s; best = i; }
  });
  return best;
}

const PURE_EXPECT = { amb: 'wlf', team: 'mrc', king: 'act', pot: 'tes', old: 'zq', fan: 'wbg', steady: 'dou5', persist: 'gr', joy: 'gg', youth: 'asc' };

function evaluate(W) {
  // W: array of Float64Array(K) per team, already normalised
  const counts = new Array(ids.length).fill(0);
  const n = QUESTIONS.length;
  for (let r = 0; r < R; r++) {
    const rate = new Float64Array(K);
    for (let qi = 0; qi < n; qi++) {
      const v = OPTV[qi][pool[r * n + qi]];
      for (let k = 0; k < K; k++) rate[k] += v[k];
    }
    let bi = 0, bs = -1;
    for (let t = 0; t < W.length; t++) {
      let s = 0;
      for (let k = 0; k < K; k++) s += rate[k] * W[t][k];
      if (s > bs + 1e-12) { bs = s; bi = t; }
    }
    counts[bi]++;
  }
  let loss = 0;
  for (let t = 0; t < ids.length; t++) { const d = counts[t] / R - 0.1; loss += 400 * d * d; }

  const topOf = (ans) => {
    const rate = new Float64Array(K);
    ans.forEach((oi, qi) => { const v = OPTV[qi][oi]; for (let k = 0; k < K; k++) rate[k] += v[k]; });
    let bi = 0, bs = -1;
    W.forEach((w, t) => { let s = 0; for (let k = 0; k < K; k++) s += rate[k] * w[k]; if (s > bs) { bs = s; bi = t; } });
    return ids[bi];
  };
  DIMS.forEach((d) => {
    const w = new Float64Array(K); w[DIMS.indexOf(d)] = 1;
    const ans = QUESTIONS.map((q, qi) => pickBest(qi, w));
    if (topOf(ans) !== PURE_EXPECT[d]) loss += 2;
  });
  const notes = [];
  teams.forEach((t, ti) => {
    const ans = QUESTIONS.map((q, qi) => pickBest(qi, W[ti]));
    const got = topOf(ans);
    if (got !== t.id) { loss += 2; notes.push(t.id + '->' + got); }
  });
  return { loss, shares: counts.map((c) => c / R), notes };
}

function normalise(w) {
  const s = w.reduce((a, b) => a + Math.max(0, b), 0);
  return Float64Array.from(w, (x) => Math.max(0, x) / s);
}

const W0 = teams.map((t) => normalise(DIMS.map((d) => t.profile[d] || 0)));
// 每支战队只允许使用初始设计里的维度，保证权重语义不跑偏
const SUPPORT = teams.map((t) => DIMS.map((d) => !!t.profile[d]));
const LAMBDA = 0.6;
let W = W0.map((w) => Float64Array.from(w));
let cur = evaluate(W);
const regOf = (Ws) => Ws.reduce((s, w, t) => s + w.reduce((s2, x, k) => s2 + (x - W0[t][k]) ** 2, 0), 0);
let curTotal = cur.loss + LAMBDA * regOf(W);
console.log('初始 loss ' + curTotal.toFixed(4) + ' ' + cur.shares.map((s) => (s * 100).toFixed(1)).join(' ') + ' ' + cur.notes.join(','));

for (const step of [0.1, 0.05, 0.02, 0.01]) {
  let improved = true;
  while (improved) {
    improved = false;
    for (let t = 0; t < W.length; t++) {
      for (let a = 0; a < K; a++) {
        if (W[t][a] <= 0 || !SUPPORT[t][a]) continue;
        for (let b = 0; b < K; b++) {
          if (a === b || !SUPPORT[t][b]) continue;
          const cand = W.map((w) => Float64Array.from(w));
          cand[t][a] -= step; cand[t][b] += step;
          cand[t] = normalise(cand[t]);
          const r = evaluate(cand);
          const total = r.loss + LAMBDA * regOf(cand);
          if (total < curTotal - 1e-9) { cur = r; curTotal = total; W = cand; improved = true; }
        }
      }
    }
    console.log('step ' + step + ' loss ' + curTotal.toFixed(4) + ' ' + cur.shares.map((s) => (s * 100).toFixed(1)).join(' ') + ' ' + cur.notes.join(','));
  }
}

console.log('\n--- 最终权重 ---');
teams.forEach((t, i) => {
  console.log(t.id + ': ' + DIMS.map((d, k) => (W[i][k] >= 0.005 ? d + ' ' + W[i][k].toFixed(2) : null)).filter(Boolean).join(', '));
});
