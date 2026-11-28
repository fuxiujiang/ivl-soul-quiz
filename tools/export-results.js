/* 开发用导出脚本：node tools/export-results.js
   用无头 Edge 逐支战队打开结果页，导出分享图和手机端完整结果页截图
   输出目录：工作区下的 IVL结果图 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
require('../js/questions.js');
require('../js/teams.js');

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9334;
const PAGE = require('url').pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const OUT = path.join(__dirname, '..', '..', 'IVL结果图');
const profiles = require('./edge-profile');
// 浏览器临时配置放在工作区内，跑完即删
const PROFILE = profiles.create('export');
// 按用户发来的队标顺序编号
const ORDER = ['act', 'tes', 'zq', 'wbg', 'dou5', 'gg', 'gr', 'mrc', 'wlf', 'asc', 'xg'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let proc = null;
let ws = null;

const pngSize = (file) => {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), bytes: b.length };
};

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  proc = spawn(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars', '--window-size=390,844',
    `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*', `--user-data-dir=${PROFILE}`, 'about:blank'], { stdio: 'ignore' });
  let list = null;
  for (let i = 0; i < 60 && !list; i++) {
    try { list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); } catch (e) { await sleep(250); }
  }
  if (!list) throw new Error('浏览器调试端口未就绪');
  ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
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
  const waitFor = async (expr, timeout) => {
    const t0 = Date.now();
    while (Date.now() - t0 < (timeout || 15000)) { if (await ev(expr)) return true; await sleep(150); }
    return false;
  };
  // 按 2 倍像素密度模拟 390 宽的手机视口
  const setViewport = (h) => send('Emulation.setDeviceMetricsOverride', { width: 390, height: h, deviceScaleFactor: 2, mobile: true });
  const open = async (hash) => {
    await send('Page.navigate', { url: 'about:blank' });
    await sleep(150);
    await send('Page.navigate', { url: PAGE + '#' + hash });
    await waitFor("document.readyState === 'complete' && typeof QuizScore === 'object'");
  };
  const pageHeight = () => ev('Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)');

  await send('Runtime.enable');
  await send('Log.enable');
  await setViewport(844);

  const rows = [];
  for (let i = 0; i < ORDER.length; i++) {
    const id = ORDER[i];
    const team = globalThis.QuizTeams.TEAMS.find((t) => t.id === id);
    if (!team) throw new Error('未知战队 ' + id);
    const base = String(i + 1).padStart(2, '0') + '-' + team.name;

    // 分享图（页面里「生成分享图」按钮产出的同一张 1080×1440 图片）
    await open('share=' + id);
    if (!(await waitFor("document.getElementById('share-modal').classList.contains('is-open') && document.getElementById('share-img').src.indexOf('data:image/png;base64,') === 0"))) {
      throw new Error(team.name + ' 分享图未生成');
    }
    const poster = path.join(OUT, base + '-分享图.png');
    fs.writeFileSync(poster, Buffer.from(await ev("document.getElementById('share-img').src.slice(22)"), 'base64'));

    // 完整结果页（含性格特点、匹配理由、隐藏优势、趣味彩蛋、灵魂底色）
    await open('result=' + id);
    await waitFor("document.getElementById('screen-result').classList.contains('is-active') && !!document.querySelector('#result-card .rc-name')");
    await sleep(3000); // 等入场动画全部结束
    const shown = await ev("document.querySelector('#result-card .rc-name').textContent");
    if (shown !== team.name) throw new Error(team.name + ' 结果页显示成了 ' + shown);
    let h = await pageHeight();
    for (let k = 0; k < 3; k++) {
      await setViewport(h); // 把视口拉到整页高度，一次性截全
      await sleep(400);
      const h2 = await pageHeight();
      if (h2 === h) break;
      h = h2;
    }
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    const full = path.join(OUT, base + '-完整结果页.png');
    fs.writeFileSync(full, Buffer.from(shot.result.data, 'base64'));
    await setViewport(844);

    rows.push([base, pngSize(poster), pngSize(full)]);
    console.log('已导出 ' + base);
  }

  if (errors.length) throw new Error('页面报错：' + errors.join(' | '));
  console.log('\n文件                      分享图尺寸        完整页尺寸      大小合计');
  rows.forEach(([base, a, b]) => console.log(base.padEnd(22) + (a.w + 'x' + a.h).padEnd(16) + (b.w + 'x' + b.h).padEnd(15) + ((a.bytes + b.bytes) / 1024).toFixed(0) + ' KB'));
  const bad = rows.filter(([, a, b]) => a.w !== 1080 || a.h !== 1440 || b.w !== 780);
  if (bad.length) throw new Error('尺寸异常：' + bad.map((r) => r[0]).join(', '));
  console.log('\n导出完成，共 ' + rows.length * 2 + ' 张图片');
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

main().then(async () => { await shutdown(); process.exit(0); }, async (e) => { console.error(e); await shutdown(); process.exit(1); });
