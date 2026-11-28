/* 开发用取色脚本：node tools/logo-colors.js <图标目录>
   用无头 Edge 把每张队标读进画布做像素聚类，列出主要色块及占比，供定战队配色用
   图标顺序按战队名单：ACT、Te溯、FPX.ZQ、WBG、DOU5、GG、GR、MRC、成都狼队、ASC、x电竞 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const profiles = require('./edge-profile');

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9336;
const DIR = process.argv[2];
if (!DIR) { console.error('用法：node tools/logo-colors.js <图标目录>'); process.exit(1); }
const FILES = [
  ['ACT', 'b26dd581e4db74374367761599987fdb.jpg'],
  ['Te溯', 'f30cbb5abc0bdb56ee8f0f31235be1fa.jpg'],
  ['FPX.ZQ', 'bbee0a213e970ad66f8e3d98cc54d019.jpg'],
  ['WBG', '367d44a0315873784c187c3e2588e19a.jpg'],
  ['DOU5', '55998a0d42919b56164f418b0aafb713.jpg'],
  ['GG', '140e5a52a858f2c195a8aa7c5d6c3a63.jpg'],
  ['GR', '6aee5adf09ddbe13b4cf4661cc5e9d64.jpg'],
  ['MRC', '7a6f3a6e70e455878f1eb779f64b68d0.jpg'],
  ['成都狼队', 'dcf1f15a985d5e5acf76701033bc4e38.jpg'],
  ['ASC', 'fcb009361cf6c04033f495fdcf0196aa.jpg'],
  ['x电竞', '7aa79f2e30841bd001ca56a882c5109d.jpg']
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PROFILE = profiles.create('colors');
const hex = (c) => '#' + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();

let proc = null;
let ws = null;

async function main() {
  const list = FILES.map(([team, file]) => ({ team, b64: fs.readFileSync(path.join(DIR, file)).toString('base64') }));
  proc = spawn(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', '--window-size=600,600',
    `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*', `--user-data-dir=${PROFILE}`, 'about:blank'], { stdio: 'ignore' });
  let targets = null;
  for (let i = 0; i < 60 && !targets; i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); } catch (e) { await sleep(250); }
  }
  if (!targets) throw new Error('浏览器调试端口未就绪');
  ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
  const send = (method, params) => new Promise((r) => { const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method, params: params || {} })); });

  const page = (list) => new Promise(async (done, fail) => {
    try {
      const out = [];
      const S = 170;
      let seed = 20261128;
      const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
      const dist = (p, c) => (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
      for (const item of list) {
        const img = new Image();
        await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = 'data:image/jpeg;base64,' + item.b64; });
        const w = S, h = Math.max(1, Math.round(S * img.naturalHeight / img.naturalWidth));
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const x = c.getContext('2d', { willReadFrequently: true });
        x.drawImage(img, 0, 0, w, h);
        const d = x.getImageData(0, 0, w, h).data;
        const pts = [];
        for (let i = 0; i < d.length; i += 4) pts.push([d[i], d[i + 1], d[i + 2]]);
        const K = 8;
        let best = null;
        for (let restart = 0; restart < 8; restart++) {
          let cent = Array.from({ length: K }, () => pts[Math.floor(rnd() * pts.length)].slice());
          const assign = () => {
            const sum = Array.from({ length: K }, () => [0, 0, 0, 0]);
            let sse = 0;
            for (const p of pts) {
              let bi = 0, bd = Infinity;
              for (let k = 0; k < K; k++) { const dd = dist(p, cent[k]); if (dd < bd) { bd = dd; bi = k; } }
              sse += bd; sum[bi][0] += p[0]; sum[bi][1] += p[1]; sum[bi][2] += p[2]; sum[bi][3]++;
            }
            return { sum, sse };
          };
          for (let it = 0; it < 30; it++) {
            const { sum } = assign();
            let changed = false;
            for (let k = 0; k < K; k++) {
              if (!sum[k][3]) continue;
              const nc = [sum[k][0] / sum[k][3], sum[k][1] / sum[k][3], sum[k][2] / sum[k][3]];
              if (nc.some((v, i) => Math.abs(v - cent[k][i]) > 0.3)) changed = true;
              cent[k] = nc;
            }
            if (!changed) break;
          }
          const { sum, sse } = assign();
          if (!best || sse < best.sse) best = { sse, clusters: cent.map((cc, k) => ({ r: cc[0], g: cc[1], b: cc[2], share: sum[k][3] / pts.length })) };
        }
        out.push({ w: img.naturalWidth, h: img.naturalHeight, clusters: best.clusters.filter((q) => q.share > 0.004).sort((a, b) => b.share - a.share) });
      }
      done(out);
    } catch (e) { fail(e); }
  });
  const r = await send('Runtime.evaluate', { expression: '(' + page.toString() + ')(' + JSON.stringify(list) + ')', awaitPromise: true, returnByValue: true });
  if (r.result.exceptionDetails) throw new Error('页面脚本异常 ' + JSON.stringify(r.result.exceptionDetails).slice(0, 400));
  const res = r.result.result.value;

  res.forEach((item, i) => {
    console.log('\n' + (i + 1) + '. ' + FILES[i][0] + '  ' + item.w + 'x' + item.h);
    for (const c of item.clusters) {
      const mx = Math.max(c.r, c.g, c.b), mn = Math.min(c.r, c.g, c.b);
      const luma = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
      console.log('   ' + hex(c) + '  占比 ' + (c.share * 100).toFixed(1).padStart(5) + '%  色度 ' + Math.round(mx - mn).toString().padStart(3) + '  亮度 ' + Math.round(luma));
    }
  });
}

async function shutdown() {
  if (ws) { try { ws.close(); } catch (e) { /* 忽略 */ } }
  if (proc) {
    proc.kill();
    await new Promise((r) => { const t = setTimeout(r, 3000); proc.once('exit', () => { clearTimeout(t); r(); }); });
  }
  console.log('\n' + ((await profiles.remove(PROFILE)) ? '临时浏览器配置目录已清理' : '临时浏览器配置目录未能清理：' + PROFILE));
}

main().then(async () => { await shutdown(); process.exit(0); }, async (e) => { console.error(e); await shutdown(); process.exit(1); });
