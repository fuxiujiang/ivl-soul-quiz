/* 开发用校验脚本：node tools/simulate.js */
require('../js/questions.js');
require('../js/teams.js');
require('../js/score.js');

const { QUESTIONS, DIMS } = globalThis.QuizData;
const { TEAMS, HIDDEN_RULE } = globalThis.QuizTeams;
const { scoreQuiz, AVAIL } = globalThis.QuizScore;

let failed = false;
const check = (ok, msg) => { if (!ok) { failed = true; console.log('FAIL ' + msg); } };

// 1. 数据完整性
check(QUESTIONS.length === 25, '题目数应为 25，实际 ' + QUESTIONS.length);
const catCount = [0, 0, 0];
QUESTIONS.forEach((q, i) => {
  check(q.options.length === 4, '第 ' + (i + 1) + ' 题选项数应为 4');
  check(typeof q.q === 'string' && q.q.length > 0, '第 ' + (i + 1) + ' 题缺题干');
  catCount[q.cat] += 1;
  const seen = new Set();
  q.options.forEach((o) => {
    check(typeof o.t === 'string' && o.t.length > 0, '第 ' + (i + 1) + ' 题有空选项');
    check(!seen.has(o.t), '第 ' + (i + 1) + ' 题选项重复：' + o.t);
    seen.add(o.t);
    check(o.w && Object.keys(o.w).length > 0, '第 ' + (i + 1) + ' 题选项无维度：' + o.t);
    Object.keys(o.w).forEach((d) => check(DIMS.includes(d) || d === 'cz', '未知维度 ' + d));
  });
});
check(catCount.join(',') === '10,10,5', '分类应为 10,10,5（看比赛、游戏、生活），实际 ' + catCount.join(','));
check(QUESTIONS.map((q) => q.cat).join('') === '0000000000111111111122222', '出题顺序应为看比赛 10 题后游戏 10 题后生活 5 题');
check(TEAMS.length === 11, '战队数应为 11');
check(new Set(TEAMS.map((t) => t.id)).size === 11, '战队 id 重复');
TEAMS.forEach((t) => {
  ['name', 'tag', 'color', 'color2', 'line', 'personality', 'reason', 'strength', 'easter'].forEach((k) => {
    check(typeof t[k] === 'string' && t[k].length > 0, t.id + ' 缺字段 ' + k);
  });
  check(Array.isArray(t.traits) && t.traits.length === 3, t.id + ' 性格标签应为 3 个');
  if (!t.hidden) {
    const sum = DIMS.reduce((s, d) => s + (t.profile[d] || 0), 0);
    check(Math.abs(sum - 1) < 1e-9, t.id + ' 权重和应为 1，实际 ' + sum);
  }
});

// 2. 随机作答分布
const N = 50000;
const dist = {};
let randPct = [];
const topScores = [];
for (let n = 0; n < N; n++) {
  const ans = QUESTIONS.map(() => Math.floor(Math.random() * 4));
  const r = scoreQuiz(ans);
  dist[r.team.id] = (dist[r.team.id] || 0) + 1;
  randPct.push(r.match); topScores.push(r.ranked[0].score);
}
console.log('--- 随机作答分布（' + N + ' 次）---');
TEAMS.forEach((t) => console.log(t.id.padEnd(5) + (dist[t.id] || 0) / N * 100 + '%'));
randPct.sort((a, b) => a - b); topScores.sort((a, b) => a - b);
const pct = (a, p) => a[Math.floor(a.length * p)].toFixed(3);
console.log('随机最高分 p10 ' + pct(topScores, 0.1) + ' p50 ' + pct(topScores, 0.5) + ' p90 ' + pct(topScores, 0.9) + ' p99 ' + pct(topScores, 0.99));
console.log('随机匹配度 min ' + randPct[0] + ' / 中位 ' + randPct[N >> 1] + ' / max ' + randPct[N - 1]);

// 3. 单维度纯策略：每题都选该维度分最高的选项
console.log('--- 单维度纯策略 ---');
DIMS.forEach((d) => {
  const ans = QUESTIONS.map((q) => {
    let best = 0, bestV = -1;
    q.options.forEach((o, i) => { const v = (o.w && o.w[d]) || 0; if (v > bestV) { bestV = v; best = i; } });
    return best;
  });
  const r = scoreQuiz(ans);
  console.log(d.padEnd(8) + ' -> ' + r.team.id.padEnd(5) + ' 次席 ' + r.runnerUp.id + ' 匹配度 ' + r.match);
});

// 4. 战队定向策略：每题选对该战队最有利的选项，必须命中原战队
console.log('--- 战队定向策略 ---');
TEAMS.filter((t) => !t.hidden).forEach((t) => {
  const ans = QUESTIONS.map((q) => {
    let best = 0, bestV = -Infinity;
    q.options.forEach((o, i) => {
      if (o.flag === 'fan' && false) return;
      const v = Object.keys(o.w || {}).reduce((s, d) => s + o.w[d] / (AVAIL[d] || 1) * (t.profile[d] || 0), 0);
      if (v > bestV) { bestV = v; best = i; }
    });
    return best;
  });
  const r = scoreQuiz(ans);
  check(r.team.id === t.id, '定向 ' + t.id + ' 实际得到 ' + r.team.id);
  console.log(t.id.padEnd(5) + ' -> ' + r.team.id.padEnd(5) + (r.hidden ? '(隐藏) ' : '') + '匹配度 ' + r.match);
});

// 5. 隐藏战队规则
const gateIdx = QUESTIONS.map((q, i) => q.options.some((o) => o.w && o.w.cz) ? i : -1).filter((i) => i >= 0);
console.log('--- 隐藏战队 --- 串子题共 ' + gateIdx.length + ' 道');
check(gateIdx.length >= HIDDEN_RULE.czMin, '串子题数量不足以解锁');
const pick = (q, pred) => { const i = q.options.findIndex(pred); return i < 0 ? 0 : i; };
const fullCz = QUESTIONS.map((q) => pick(q, (o) => o.w && o.w.cz));
check(scoreQuiz(fullCz).hidden === true, '全选串子应解锁隐藏战队');
const cz5 = fullCz.slice();
cz5[gateIdx[0]] = pick(QUESTIONS[gateIdx[0]], (o) => !(o.w && o.w.cz) && o.flag !== 'fan');
const cz5plusFan = cz5.slice();
cz5plusFan[gateIdx[1]] = pick(QUESTIONS[gateIdx[1]], (o) => o.flag === 'fan');
const cz4 = cz5.slice();
cz4[gateIdx[1]] = pick(QUESTIONS[gateIdx[1]], (o) => !(o.w && o.w.cz) && o.flag !== 'fan');
check(scoreQuiz(cz5).hidden === true, '串子 5 题且无好感应解锁');
check(scoreQuiz(cz5plusFan).hidden === false, '串子 5 题但有 1 次好感不应解锁');
check(scoreQuiz(cz4).hidden === false, '串子只有 4 题不应解锁');
console.log('全串子 -> ' + scoreQuiz(fullCz).team.id + '，串子4题 -> ' + scoreQuiz(cz4).team.id + '，串子5题带好感 -> ' + scoreQuiz(cz5plusFan).team.id);

console.log(failed ? '\n存在未通过项' : '\n全部校验通过');
process.exit(failed ? 1 : 0);
