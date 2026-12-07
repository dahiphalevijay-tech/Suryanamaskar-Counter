// End-to-end practice test, run on every build: the real app in Chrome, with a fake camera and a
// scripted "person" in place of the pose model. Start → 2 sets of 3 rounds → rest → finish →
// progress saved → save to a file → restore. Fails the build on any wrong count or page error.
// Usage: node tests/e2e/practice.mjs <path to web/> [chrome path]
import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';

const root = path.resolve(process.argv[2] || 'web');
const chrome = process.argv[3] || process.env.CHROME_PATH || '/usr/bin/google-chrome';
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png' };
const srv = http.createServer((q, r) => {
  const f = path.join(root, q.url.split('?')[0] === '/' ? 'index.html' : decodeURIComponent(q.url.split('?')[0]));
  if (!f.startsWith(root)) { r.writeHead(403); r.end(); return; }
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream' }); r.end(d); } });
}).listen(0);
const port = srv.address().port;

// the pose model is replaced by a scripted person: 2 s standing in prayer pose, then one step every 0.5 s;
// it stands still through each rest
const stub = `
import { POSES, lerpPose, toLandmarks } from '/poses.js';
export const FilesetResolver = { forVisionTasks: async () => ({}) };
export const PoseLandmarker = { createFromOptions: async () => ({ close() {}, detectForVideo(v, now) {
  // like a real person: stands still in prayer pose during the rest and for 2.5 s after it, then starts a fresh round
  const resting = !document.getElementById('restBox').hidden;
  if (resting) window.__restEnd = now;
  if (resting || (window.__restEnd && now - window.__restEnd < 2500)) { window.__t0 = now - 2000; }
  const t0 = (window.__t0 ??= now); const el = now - t0;
  const fix = (lm) => lm.map((p) => ({ ...p, x: 0.5 + (p.x - 0.5) * 2 * (v.videoHeight || v.height) / (v.videoWidth || v.width) }));
  if (el < 2000) return { landmarks: [fix(toLandmarks(POSES[0], 0.01))] };
  const pos = (el - 2000) / 500, i = Math.floor(pos) % 12, f = pos - Math.floor(pos);
  return { landmarks: [fix(toLandmarks(lerpPose(POSES[(i + 11) % 12], POSES[i], f / 0.5), 0.01))] };
} }) };`;

const browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
let failed = false;
try {
  const p = await browser.newPage();
  await p.setViewport({ width: 390, height: 800 });
  const errs = []; globalThis.__errs = errs;
  p.on('pageerror', (e) => errs.push(String(e)));
  await p.setRequestInterception(true);
  p.on('request', (q) => (q.url().endsWith('vision_bundle.js') ? q.respond({ contentType: 'text/javascript', body: stub }) : q.continue()));
  await p.evaluateOnNewDocument(() => {
    window.__calls = [];
    window.Audio = class { constructor(u) { this.src = u; } play() { setTimeout(() => this.onended && this.onended(), 20); return Promise.resolve(); } pause() {} };
    const rec = (name) => (...a) => window.__calls.push([name, ...a]);
    window.AndroidBridge = { backupWrite: rec('mirror'), backupRead: () => window.__mirror || '', setReminder2: rec('remind'), setBackWanted: rec('back'), speakQueued: rec('speak'), shareImage: rec('share'), saveFile: rec('save'), setDark: () => {} };
  });
  const base = `http://localhost:${port}/`;
  await p.goto(base);
  // first run: the intro, then the health and safety notice must appear
  await p.evaluate(() => { localStorage.clear(); localStorage.setItem('introSeen', 'true'); localStorage.setItem('sets', '"2"'); localStorage.setItem('setRounds', '"3"'); localStorage.setItem('setRest', '"10"'); localStorage.setItem('practiceLog', 'true'); localStorage.setItem('mantra', 'true'); });
  await p.reload();
  await p.waitForFunction(() => !document.getElementById('health').hidden, { timeout: 5000 });
  await p.click('#healthOk');
  assert.equal(await p.evaluate(() => document.getElementById('setRest').value), '10', 'own rest time is kept');

  // every tab shows what it should: the Learn figure is drawn, the Progress tab opens
  await p.evaluate(() => document.querySelector('nav button[data-tab="learn"]').click());
  await new Promise((r) => setTimeout(r, 500));
  const ink = await p.evaluate(() => { const c = document.getElementById('anim'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; });
  assert.ok(ink > 1000, 'Learn figure is drawn');
  await p.evaluate(() => document.querySelector('nav button[data-tab="progress"]').click());
  await p.evaluate(() => document.querySelector('nav button[data-tab="practice"]').click());

  await p.click('#start');
  await p.waitForFunction(() => document.getElementById('count').textContent === '3', { timeout: 90000 });
  await p.waitForFunction(() => !document.getElementById('restBox').hidden, { timeout: 5000 });
  await p.waitForFunction(() => document.getElementById('count').textContent === '6', { timeout: 90000 });
  await p.waitForFunction(() => !document.getElementById('done').hidden, { timeout: 15000 });
  const stored = await p.evaluate(() => ({ days: JSON.parse(localStorage.getItem('days')), sessions: JSON.parse(localStorage.getItem('sessions')) }));
  assert.equal(Object.values(stored.days).reduce((a, b) => a + b, 0), 6, 'six rounds saved for today');
  assert.equal(stored.sessions.length, 1);
  assert.ok(stored.sessions[0].totalMs > stored.sessions[0].ms, 'total time includes the rest');

  // the practice log: shared from the done screen, with frames and the counted rounds
  assert.equal(await p.evaluate(() => document.getElementById('shareLog').hidden), false, 'log button shown');
  await p.click('#shareLog');
  const logCall = await p.evaluate(() => window.__calls.find((c) => c[0] === 'save'));
  const log = JSON.parse(logCall[2]);
  assert.ok(log.frames.length > 100, 'log has frames');
  assert.equal(log.events.filter((e) => e[1] === 'count').length, 6, 'log has 6 counts');
  assert.ok(log.events.some((e) => e[1] === 'say'), 'log has spoken lines');
  // each round's mantra once: six different names, none said twice (no round was missed)
  const mantras = log.events.filter((e) => e[1] === 'say' && /ॐ/.test(JSON.stringify(e[2]))).map((e) => JSON.stringify(e[2]));
  assert.ok(mantras.length >= 6, 'mantras said'); assert.equal(new Set(mantras).size, mantras.length, `a mantra was said twice: ${mantras.join(' ')}`);
  await p.evaluate(() => { window.__calls = window.__calls.filter((c) => c[0] !== 'save'); });

  // save to a file, wipe, restore it
  await p.evaluate(() => { document.getElementById('doneClose').click(); document.getElementById('saveBtn').click(); });
  const saved = await p.evaluate(() => window.__calls.find((c) => c[0] === 'save'));
  assert.ok(saved, 'save file asked for');
  const file = JSON.parse(saved[2]);
  assert.equal(file.settings.setRest, '10');
  const tmp = path.join(os.tmpdir(), `sn-progress-${Date.now()}.json`);
  fs.writeFileSync(tmp, saved[2]);
  await p.evaluate(() => { localStorage.setItem('days', '{}'); localStorage.setItem('sessions', '[]'); });
  const input = await p.$('#restoreFile');
  await input.uploadFile(tmp);
  await p.waitForFunction(() => Object.keys(JSON.parse(localStorage.getItem('days') || '{}')).length === 1, { timeout: 5000 });
  assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('sessions')).length), 1, 'session restored');

  // the Android safety copy: written a few seconds after changes, and brought back into empty storage
  await p.waitForFunction(() => window.__calls.some((c) => c[0] === 'mirror'), { timeout: 8000 });
  const mirror = await p.evaluate(() => window.__calls.filter((c) => c[0] === 'mirror').pop()[1]);
  const p2 = await browser.newPage();
  p2.on('pageerror', (e) => errs.push(String(e)));
  await p2.evaluateOnNewDocument((m) => {
    window.__mirror = m; window.__calls = [];
    window.AndroidBridge = { backupRead: () => window.__mirror, backupWrite: () => {}, setDark: () => {}, setBackWanted: () => {} };
  }, mirror);
  await p2.goto(base);
  await p2.evaluate(() => { localStorage.clear(); });
  await p2.reload();
  await p2.waitForFunction(() => !document.getElementById('mirrorMsg').hidden, { timeout: 5000 });
  assert.equal(await p2.evaluate(() => JSON.parse(localStorage.getItem('sessions')).length), 1, 'progress back from the safety copy');

  assert.deepEqual(errs, [], 'no page errors');
  console.log('ok - practice: 2 sets of 3 with rest, finish, save, restore, safety copy; no page errors');
} catch (e) {
  failed = true;
  console.error('FAIL', e && e.message ? e.message : e); if (globalThis.__errs) console.error('page errors:', globalThis.__errs.slice(0, 3));
} finally {
  await browser.close(); srv.close();
}
process.exit(failed ? 1 : 0);
