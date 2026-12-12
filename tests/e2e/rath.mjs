// Rath Saptami card: tapping it makes 108 today's target, also when a daily plan is on (the plan
// goes back to normal the next day). Usage: node tests/e2e/rath.mjs <path to web/> [chrome path]
import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';

const root = path.resolve(process.argv[2] || 'web');
const chrome = process.argv[3] || process.env.CHROME_PATH || '/usr/bin/google-chrome';
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  const f = path.join(root, q.url.split('?')[0] === '/' ? 'index.html' : decodeURIComponent(q.url.split('?')[0]));
  if (!f.startsWith(root)) { r.writeHead(403); r.end(); return; }
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream' }); r.end(d); } });
}).listen(0);
const base = `http://localhost:${srv.address().port}/`;
const browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox'] });
async function open(now, ls) {
  const ctx = await browser.createBrowserContext();
  const p = await ctx.newPage();
  p.errs = []; p.on('pageerror', (e) => p.errs.push(String(e)));
  await p.evaluateOnNewDocument((now, ls) => {
    const RD = Date, off = new RD(now).getTime() - RD.now();
    window.Date = class extends RD { constructor(...a) { if (a.length) super(...a); else super(RD.now() + off); } static now() { return RD.now() + off; } };
    if (!localStorage.getItem('__init')) {
      localStorage.setItem('__init', '1'); localStorage.setItem('introSeen', 'true'); localStorage.setItem('healthSeen', 'true');
      for (const [k, v] of Object.entries(ls)) localStorage.setItem(k, JSON.stringify(v));
    }
  }, now, ls);
  await p.goto(base);
  await p.waitForFunction(() => !document.getElementById('rathCard').hidden, { timeout: 5000 });
  return p;
}
const plan = { goal: 24, target: 12, since: '2027-02-10', lastEval: '2027-02-13', need: 2 };
const sun = (p) => p.evaluate(() => document.getElementById('sunrise').getAttribute('aria-label'));
let failed = false;
try {
  const p = await open('2027-02-13T07:00:00+05:30', { plan, days: { '2027-02-12': 12 } });
  assert.match(await sun(p), /^0 of 12 /);
  await p.click('#rathCard');
  assert.match(await sun(p), /^0 of 108 /, 'with a plan: 108 becomes today\'s target');
  assert.match(await p.evaluate(() => document.getElementById('planLine').innerText), /108/);
  await p.reload(); await p.waitForFunction(() => !document.getElementById('rathCard').hidden);
  assert.match(await sun(p), /^0 of 108 /, 'kept after reopening');
  const q = await open('2027-02-13T07:00:00+05:30', { days: {} });
  await q.click('#rathCard');
  assert.equal(await q.evaluate(() => document.getElementById('target').value), '108', 'without a plan: the target is set');
  assert.deepEqual([...p.errs, ...q.errs], []);
  console.log('ok - Rath Saptami: 108 becomes today\'s target, with or without a daily plan');
} catch (e) { failed = true; console.error('FAIL', e && e.message ? e.message : e); }
finally { await browser.close(); srv.close(); }
process.exit(failed ? 1 : 0);
