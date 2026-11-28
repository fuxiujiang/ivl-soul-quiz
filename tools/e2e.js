/* 开发用端到端测试：node tools/e2e.js
   驱动本机 Edge 无头模式真实点击，核对页面流程与评分结果 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
require('../js/questions.js');
require('../js/teams.js');
require('../js/score.js');
const S = globalThis.QuizScore;

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9333;
const URL = require('url').pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const profiles = require('./edge-profile');
// 浏览器临时配置放在工作区内，跑完即删
const PROFILE = profiles.create('e2e');
const SHOTS = path.join(__dirname, '..', '..', 'shots');
let proc = null;
let ws = null;

let failed = false;
const check = (ok, msg, detail) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg + (ok || detail === undefined ? '' : '  实际值: ' + JSON.stringify(detail))); if (!ok) failed = true; };

async function main() {
  proc = spawn(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars', '--window-size=390,844',
    `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*', `--user-data-dir=${PROFILE}`, 'about:blank'], { stdio: 'ignore' });
  let list = null;
  for (let i = 0; i < 60 && !list; i++) {
    try { list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); } catch (e) { await sleep(250); }
  }
  if (!list) throw new Error('浏览器调试端口未就绪');
  const target = list.find((t) => t.type === 'page');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  const pending = new Map();
  const errors = [];
  let seq = 0;
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') errors.push(JSON.stringify(m.params.exceptionDetails).slice(0, 300));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text);
  };
  const send = (method, params) => new Promise((r) => { const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method, params: params || {} })); });
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result.exceptionDetails) throw new Error('页面脚本异常 ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300));
    return r.result.result.value;
  };
  const active = () => ev("['home','quiz','loading','result'].filter(s => document.getElementById('screen-' + s).classList.contains('is-active')).join()");
  const clickOpt = async (i) => { await ev(`document.querySelector('#stage .opt[data-i="${i}"]').click()`); await sleep(380); };
  const play = async (answers) => {
    await ev("document.getElementById('btn-start').click()"); await sleep(120);
    for (let i = 0; i < answers.length; i++) {
      if (i === 10 || i === 20) catTrail.push(await ev("document.getElementById('q-cat').textContent"));
      await clickOpt(answers[i]);
    }
    // 仅当 shots 目录存在时顺手截一张过渡页
    if (captureLoading && fs.existsSync(SHOTS)) {
      await sleep(600);
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(SHOTS, 'loading.png'), Buffer.from(shot.result.data, 'base64'));
      captureLoading = false;
      await sleep(1700);
    }
    await sleep(2300);
  };

  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.navigate', { url: URL });
  await sleep(900);

  // 首页
  check(await active() === 'home', '打开后停在首页');
  check(await ev("document.querySelectorAll('.home-tags li').length") === 3, '首页标签为 3 个');
  check(await ev("typeof QuizScore === 'object' && typeof QuizScore.scoreQuiz === 'function'"), '四个脚本全部加载成功');
  check(await ev("!document.getElementById('theme-tint').classList.contains('is-on') && document.documentElement.style.getPropertyValue('--accent') === ''"), '首页保持默认配色');

  // 开始答题
  await ev("document.getElementById('btn-start').click()"); await sleep(120);
  check(await active() === 'quiz', '点击开始进入答题页');
  check(await ev("document.getElementById('q-now').textContent") === '1' && await ev("document.getElementById('progress-fill').style.width") === '0%', '第 1 题，进度条为 0', [await ev("document.getElementById('q-now').textContent"), await ev("document.getElementById('progress-fill').style.width")]);
  check(await ev("document.querySelectorAll('#stage .opt').length") === 4, '每题 4 个选项');
  check(await ev("document.getElementById('q-cat').textContent") === '看比赛日常', '第 1 题分类为看比赛日常');
  check(globalThis.QuizData.QUESTIONS.every((q) => q.q.indexOf('最后一个了') === -1), '题库无「最后一个了」这类和位置绑定的旧题干');

  // 第一题返回首页
  await ev("document.getElementById('btn-prev').click()"); await sleep(120);
  check(await active() === 'home', '第 1 题点返回回到首页');

  // 键盘作答 + 上一题
  await ev("document.getElementById('btn-start').click()"); await sleep(120);
  await ev("document.dispatchEvent(new KeyboardEvent('keydown', { key: '2' }))"); await sleep(400);
  check(await ev("document.getElementById('q-now').textContent") === '2', '键盘按 2 后进入第 2 题');
  await ev("document.getElementById('btn-prev').click()"); await sleep(120);
  check(await ev("document.getElementById('q-now').textContent") === '1' && await ev("document.querySelectorAll('#stage .opt.is-picked').length") === 1 && await ev("document.querySelector('#stage .opt.is-picked').dataset.i") === '1', '返回后第 1 题保留已选 B');
  check(await ev("document.getElementById('progress-fill').style.width") === '4%', '已答 1 题时进度条为 4%');

  let captureLoading = true;
  const catTrail = [];
  // 完整作答（ACT 定向答案）
  const act = S.answersFor('act');
  await play(act);
  check(catTrail.join(',') === '游戏日常,生活习惯', '第 11 题进入游戏日常，第 21 题进入生活习惯', catTrail);
  check(await active() === 'result', '答完 25 题后自动进入结果页');
  const exp = S.scoreQuiz(act);
  check(await ev("document.querySelector('#result-card .rc-name').textContent") === exp.team.name, '结果战队与评分引擎一致：' + exp.team.name);
  check(await ev("document.querySelector('#result-card .rc-match b').firstChild.textContent") === String(exp.match), '匹配度与评分引擎一致：' + exp.match + '%');
  check(await ev("document.querySelector('#result-card .rc-sub').textContent") === '副灵魂 ' + exp.runnerUp.name, '副灵魂正确：' + exp.runnerUp.name);
  check(await ev("document.querySelectorAll('#result-details .detail').length") === 5, '结果页有 5 个详细区块');
  check(await ev("[...document.querySelectorAll('#result-details .detail h3')].map(h => h.textContent).join(',')") === '性格特点,匹配理由,隐藏优势,趣味彩蛋,你的灵魂底色', '详细区块标题齐全');

  // 分享图
  await ev("document.getElementById('btn-share').click()"); await sleep(300);
  check(await ev("document.getElementById('share-modal').classList.contains('is-open')") && (await ev("document.getElementById('share-img').src.slice(0, 21)")) === 'data:image/png;base64', '生成分享图并弹出预览', [await ev("document.getElementById('share-modal').className"), await ev("document.getElementById('share-img').src.length"), await ev("typeof state"), errors.join('|')]);
  await ev("document.getElementById('btn-close-modal').click()"); await sleep(100);
  check(!(await ev("document.getElementById('share-modal').classList.contains('is-open')")), '关闭分享图弹层');

  // 重新测试
  await ev("document.getElementById('btn-restart').click()"); await sleep(120);
  check(await active() === 'quiz' && await ev("document.getElementById('q-now').textContent") === '1' && await ev("document.getElementById('progress-fill').style.width") === '0%', '重新测试回到第 1 题且进度清零', [await active(), await ev("document.getElementById('q-now').textContent"), await ev("document.getElementById('progress-fill').style.width")]);

  // 十支战队逐一完整作答
  const teams = globalThis.QuizTeams.TEAMS;
  for (const t of teams) {
    await play(S.answersFor(t.id));
    const name = await ev("document.querySelector('#result-card .rc-name').textContent");
    const hasBadge = await ev("!!document.querySelector('#result-card .rc-hidden')");
    check(name === t.name && hasBadge === !!t.hidden, '完整作答命中 ' + t.name + (t.hidden ? '（隐藏标识正常）' : ''));
    // 卡片上的专属文案：单行，或两行时末行不短于首行的一半（没有孤零零的尾巴）。换行标签自身宽度为 0，不计入
    const shape = await ev("(() => { const el = document.querySelector('#result-card .rc-line'); const r = document.createRange(); r.selectNodeContents(el); const rects = [...r.getClientRects()].filter(q => q.width > 1); return rects.length + ':' + (rects.length > 1 ? (rects[rects.length - 1].width / rects[0].width).toFixed(2) : '1.00'); })()").catch(() => 'n/a');
    const [lineCount, ratio] = shape.split(':').map(Number);
    check(lineCount === 1 || (lineCount === 2 && ratio >= 0.5), t.name + ' 文案折行无孤行', shape);
    // 带逗号的长文案在逗号后断行，和分享图一致
    if (t.line.length > 16 && t.line.indexOf('，') >= 0) {
      check(await ev("(document.querySelector('#result-card .rc-line').innerHTML.split('<br>')[0] || '').slice(-1)") === '，', t.name + ' 文案在逗号后断行');
    }
    // 配色和队标一致：卡片边框和标签用主色与辅助色，内框和描边按钮用第三色，整页底色跟着换
    const rgbStr = (hex) => { const n = parseInt(hex.slice(1), 16); return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`; };
    const css = (sel, prop, pseudo) => ev(`getComputedStyle(document.querySelector('${sel}')${pseudo ? ", '" + pseudo + "'" : ''}).getPropertyValue('${prop}').trim()`);
    const third = t.color3 || t.color2;
    // 等整页底色的淡入走完再取值
    for (let w = 0; w < 20 && (await ev("getComputedStyle(document.getElementById('theme-tint')).opacity")) !== '1'; w++) await sleep(150);
    const got = {
      边框: await css('#result-card', 'border-top-color'),
      标签: await css('#result-card .rc-tag', 'color'),
      内框: await css('#result-card', 'border-top-color', '::after'),
      按钮: await css('#btn-share', 'border-top-color'),
      底色: await ev("document.getElementById('theme-tint').classList.contains('is-on') && getComputedStyle(document.getElementById('theme-tint')).opacity")
    };
    const want = { 边框: rgbStr(t.color), 标签: rgbStr(t.color2), 内框: rgbStr(third), 按钮: `rgba(${parseInt(third.slice(1, 3), 16)}, ${parseInt(third.slice(3, 5), 16)}, ${parseInt(third.slice(5, 7), 16)}, 0.7)`, 底色: '1' };
    const wrong = Object.keys(want).filter((k) => got[k] !== want[k]).map((k) => k + ' 应为 ' + want[k] + ' 实为 ' + got[k]);
    check(wrong.length === 0, t.name + ' 结果页配色取自队标', wrong.join('；'));

    // 分享图里的主色和辅助色要真的画上去（取实色像素，容差 2）
    await ev("document.getElementById('btn-share').click()"); await sleep(300);
    const counted = await ev(`new Promise((done) => { const img = new Image(); img.onload = () => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; const near = (i, hex) => [1, 3, 5].every((k, j) => Math.abs(d[i + j] - parseInt(hex.slice(k, k + 2), 16)) <= 2); let a = 0, b = 0; for (let i = 0; i < d.length; i += 4) { if (near(i, ${JSON.stringify(t.color)})) a++; if (near(i, ${JSON.stringify(t.color2)})) b++; } done(a + ':' + b + ':' + c.width + 'x' + c.height); }; img.src = document.getElementById('share-img').src; })`);
    const [nMain, nAux, posterSize] = counted.split(':');
    check(posterSize === '1080x1440' && Number(nMain) >= 500 && Number(nAux) >= 150, t.name + ' 分享图用到队标主色和辅助色', '主色像素 ' + nMain + '，辅助色像素 ' + nAux + '，尺寸 ' + posterSize);
    await ev("document.getElementById('btn-close-modal').click()"); await sleep(100);
  }

  // 离开结果页后恢复默认配色
  await ev("document.getElementById('btn-restart').click()"); await sleep(120);
  check(await ev("document.documentElement.style.getPropertyValue('--accent') === '' && !document.getElementById('theme-tint').classList.contains('is-on')"), '离开结果页后恢复默认配色', [await ev("document.documentElement.style.getPropertyValue('--accent')"), await ev("document.getElementById('theme-tint').className")]);

  // 隐藏战队反向验证：串子 5 题但有 1 次好感，不应解锁
  const xg = S.answersFor('xg');
  const gateIdx = globalThis.QuizData.QUESTIONS.map((q, i) => q.options.some((o) => o.w && o.w.cz) ? i : -1).filter((i) => i >= 0);
  const leak = xg.slice();
  const fanQ = globalThis.QuizData.QUESTIONS.findIndex((q, i) => i === gateIdx[1] && q.options.some((o) => o.flag === 'fan'));
  leak[fanQ] = globalThis.QuizData.QUESTIONS[fanQ].options.findIndex((o) => o.flag === 'fan');
  await play(leak);
  check((await ev("document.querySelector('#result-card .rc-name').textContent")) !== 'x电竞' && !(await ev("!!document.querySelector('#result-card .rc-hidden')")), '串子但有 1 次好感时不解锁隐藏战队，得到 ' + await ev("document.querySelector('#result-card .rc-name').textContent"));

  await ev("document.getElementById('btn-restart').click()"); await sleep(100);
  await ev("document.getElementById('btn-prev').click()"); await sleep(100);
  check(await active() === 'home', '最后返回首页');

  check(errors.length === 0, errors.length ? '页面报错：' + errors.join(' | ') : '全程无脚本报错');
  console.log(failed ? '\n存在未通过项' : '\n端到端测试全部通过');
  await shutdown();
  process.exit(failed ? 1 : 0);
}

async function shutdown() {
  if (ws) { try { ws.close(); } catch (e) { /* 忽略 */ } }
  if (proc) {
    proc.kill();
    await new Promise((r) => {
      const t = setTimeout(r, 3000);
      proc.once('exit', () => { clearTimeout(t); r(); });
    });
  }
  console.log((await profiles.remove(PROFILE)) ? '临时浏览器配置目录已清理' : '临时浏览器配置目录未能清理，下次运行时会再尝试清扫：' + PROFILE);
}

main().catch(async (e) => { console.error(e); await shutdown(); process.exit(1); });
