/* 无头 Edge 的临时配置目录管理，e2e.js 和 export-results.js 共用
   目录放在工作区根目录下，名字以 .edge-tmp- 开头
   注意：这里的删除会被安全层接管成移到回收站，浏览器刚退出时文件还可能被占用，所以删完必须确认 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const PREFIX = '.edge-tmp-';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function removeSync(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* 还被占用，由调用方重试 */ }
  return !fs.existsSync(dir);
}

// 删除并确认目录确实没了，最多重试 12 次
async function remove(dir) {
  for (let i = 0; i < 12; i++) {
    if (removeSync(dir)) return true;
    await sleep(500);
  }
  return false;
}

// 开跑前清掉上次残留的目录，所以这两个脚本要一个跑完再跑另一个
function sweepStale() {
  const stale = fs.readdirSync(ROOT).filter((n) => n.startsWith(PREFIX));
  const stuck = stale.filter((n) => !removeSync(path.join(ROOT, n)));
  if (stale.length) console.log('清扫上次残留的浏览器临时目录 ' + stale.length + ' 个' + (stuck.length ? '，其中删不掉：' + stuck.join('、') : ''));
}

function create(tag) {
  sweepStale();
  return path.join(ROOT, PREFIX + tag + '-' + Date.now());
}

module.exports = { create: create, remove: remove, sweepStale: sweepStale };
