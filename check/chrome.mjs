// 확인용(이 가지에만): 실제 크롬에서 예전 버전 기록이 새 버전에서 열리는지, 불러오기·저장 실패 때 화면이 어떤지 본다. 의존성 없음.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';

const [OLD, NEW] = process.argv.slice(2);
let root = OLD;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/json' };
createServer((q, r) => {
  let p = normalize(new URL(q.url, 'http://x').pathname);
  if (p === '/') p = '/index.html';
  try {
    const b = readFileSync(join(root, p));
    r.writeHead(200, { 'Content-Type': TYPES[extname(p)] || 'text/plain', 'Cache-Control': 'no-store' });
    r.end(b);
  } catch { r.writeHead(404); r.end(); }
}).listen(8123);
const ORIGIN = 'http://localhost:8123';

const chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--remote-debugging-port=9333', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'c-'))}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 60 && !target; i++) {
  await sleep(500);
  try { target = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((t) => t.type === 'page'); } catch { /* 아직 */ }
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => { ws.onopen = r; });
let id = 0;
const waiting = new Map();
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id) { waiting.get(d.id)(d); waiting.delete(d.id); }
};
const cdp = (method, params = {}) => new Promise((res, rej) => {
  const n = ++id;
  waiting.set(n, (d) => (d.error ? rej(new Error(`${method}: ${d.error.message}`)) : res(d.result)));
  ws.send(JSON.stringify({ id: n, method, params }));
});
const run = async (expression) => {
  const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
mkdirSync('shots', { recursive: true });
const shot = async (name) => {
  const { data } = await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
  writeFileSync(`shots/${name}.jpg`, Buffer.from(data, 'base64'));
};
const open = async (hash = '#/home') => { await cdp('Page.navigate', { url: 'about:blank' }); await sleep(300); await cdp('Page.navigate', { url: `${ORIGIN}/${hash}` }); await sleep(1500); };
const saved = () => run(`new Promise((res, rej) => { const o = realOpen.call(indexedDB, 'sikdan', 1); o.onerror = () => rej(o.error); o.onsuccess = () => { const q = o.result.transaction('kv').objectStore('kv').get('state'); q.onsuccess = () => { o.result.close(); res(JSON.stringify(q.result)); }; }; })`).then((t) => (t ? JSON.parse(t) : null));
const memo = async (text) => { await run(`location.hash = '#/memo'`); await sleep(300); await run(`(() => { const t = document.querySelector('#memo-text'); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input')); document.querySelector('#memo-add').click(); })()`); await sleep(900); };
const text = () => run('document.body.innerText');
const log = [];
let bad = 0;
const ok = (name, cond, extra = '') => { log.push(`${cond ? 'OK ' : 'BAD'} ${name} ${extra}`); if (!cond) bad++; };

try {
  await cdp('Page.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
  // sessionStorage.failOpen 이 켜져 있으면 IndexedDB 열기가 크롬이 실패할 때처럼 error 로 끝난다
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.realOpen = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...a) {
      let fail = null; try { fail = sessionStorage.getItem('failOpen'); } catch {}
      if (!fail) return window.realOpen.apply(this, a);
      const req = { error: new DOMException('Internal error opening backing store for indexedDB.open.', 'UnknownError') };
      setTimeout(() => req.onerror && req.onerror({ target: req }), 5);
      return req;
    };` });

  // 1) 예전 버전으로 기록을 만들고, 새 버전으로 바꿔 연다
  await open();
  await memo('예전 메모 김치찌개');
  await run(`location.hash = '#/settings'`); await sleep(400);
  ok('예전 버전', (await text()).includes('v0.8.1'));
  const before = await saved();
  // 예전 버전에서 버그가 실제로 나는지
  await run(`sessionStorage.setItem('failOpen', '1')`);
  await open();
  await run(`sessionStorage.removeItem('failOpen')`);
  await memo('실패한 날 적은 메모');
  const lost = await saved();
  ok('예전 버전: 실제 크롬에서도 원래 메모가 사라짐(버그)', lost.memos.length === 1 && lost.memos[0].title === '실패한 날 적은 메모');
  // 되돌려 놓고 새 버전으로
  await run(`new Promise((res) => { const o = realOpen.call(indexedDB, 'sikdan', 1); o.onsuccess = () => { const t = o.result.transaction('kv', 'readwrite'); t.objectStore('kv').put(${JSON.stringify(before)}, 'state'); t.oncomplete = () => { o.result.close(); res(); }; }; })`);
  root = NEW;
  await open('#/memo');
  ok('새 버전에서 예전 기록이 그대로 열림', (await text()).includes('예전 메모 김치찌개'));
  await run(`location.hash = '#/settings'`); await sleep(400);
  ok('새 버전', (await text()).includes('v0.8.2'));

  // 2) 불러오기 실패
  await run(`sessionStorage.setItem('failOpen', '1')`);
  await open();
  ok('실패 안내', (await text()).includes('기록을 불러오지 못했어요'));
  await shot('1-load-fail');
  await run(`document.querySelector('#load-retry').click()`); await sleep(600);
  ok('다시 시도해도 안 되면 다른 길', (await text()).includes('빈 기록으로 시작'));
  await shot('2-load-fail-again');
  await run(`sessionStorage.removeItem('failOpen')`);
  await run(`document.querySelector('#load-retry').click()`); await sleep(800);
  await memo('다시 열린 뒤 적은 메모');
  let s = await saved();
  ok('다시 시도한 뒤 원래 기록 + 새 메모', s.memos.map((m) => m.title).join('|') === '다시 열린 뒤 적은 메모|예전 메모 김치찌개', JSON.stringify(s.memos.map((m) => m.title)));

  // 3) 저장 공간 모자람(크롬이 실제로 저장을 취소하게)
  const { usage } = await cdp('Storage.getUsageAndQuota', { origin: ORIGIN });
  await cdp('Storage.overrideQuotaForOrigin', { origin: ORIGIN, quotaSize: Math.max(1, Math.floor(usage)) });
  await memo('공간 없을 때 적은 메모 ' + '가'.repeat(400000));
  await run(`window.scrollTo(0, 0)`);
  const t = await text();
  ok('저장 실패 띠', t.includes('고친 내용을 저장하지 못했어요'), t.slice(0, 160).replace(/\n/g, ' / '));
  ok('까닭이 저장 공간', t.includes('저장 공간이 모자라요'));
  s = await saved();
  ok('기기 기록은 직전 그대로', s.memos.length === 2);
  await shot('3-save-fail');
  await run(`location.hash = '#/home'`); await sleep(400);
  await shot('4-save-fail-home');
  await cdp('Storage.overrideQuotaForOrigin', { origin: ORIGIN });
  await run(`document.querySelector('#save-retry').click()`); await sleep(1500);
  s = await saved();
  ok('다시 저장하면 다 들어감', s.memos.length === 3);
  ok('띠가 사라짐', await run(`document.querySelector('#save-banner').hidden && getComputedStyle(document.querySelector('#save-banner')).display === 'none'`));
  await open('#/memo');
  ok('다시 열어도 그대로', (await text()).includes('다시 열린 뒤 적은 메모'));

  // 4) 처음 쓰는 기기
  await cdp('Storage.clearDataForOrigin', { origin: ORIGIN, storageTypes: 'all' });
  await open();
  ok('처음 쓰는 기기는 바로 열림', !(await text()).includes('불러오지 못했어요') && (await text()).includes('이번 주 식단'));
} catch (e) {
  bad++;
  log.push(`BAD ${e.stack}`);
  await shot('error').catch(() => {});
}
writeFileSync('shots/result.txt', `${log.join('\n')}\n`);
console.log(log.join('\n'));
chrome.kill();
process.exit(bad ? 1 : 0);
