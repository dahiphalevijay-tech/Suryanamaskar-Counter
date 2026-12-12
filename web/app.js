import { POSES, POSE_INFO, lerpPose } from './poses.js';
import { RepCounter, TRACKED_STEPS } from './counter.js';
import { STR, SPEECH_LANG, MANTRAS, NAME_MEANINGS } from './i18n.js';
import { drawShareCard, shareCard } from './share.js';
import { pickPerson } from './person.js';
import { ClipPlayer } from './voice.js';
import { FormCoach } from './form.js';
import { poseLine, missedLine, setDoneLine, setNextLine } from './speech.js';

// the share card's picture: the icon's scene, facing the rising sun in prayer pose, with a man or a woman
const sunrisePhoto = new Image();
const setCardPhoto = (v) => { sunrisePhoto.src = v === 'woman' ? './img/share-prayer-woman.jpg' : './img/share-prayer.jpg'; };
const guidePhoto = new Image(); guidePhoto.src = './img/guide.jpg';
import { dayKey, kcalFor, bmi, summarize, kcalSince, mergeProgress, healthyWeight, currentStreakOf, bestStreak, monthDays, nextRath, rathBest, weekSummary } from './stats.js';
import { startPlan, startRath, evaluatePlan, todayPlan, splitSets, suggestPlan } from './plan.js';

// Where feedback emails go. The Send feedback button stays hidden until this is filled in.
const FEEDBACK_EMAIL = '';

const $ = (id) => document.getElementById(id);
// write text only when it changed: the practice loop runs 15 times a second and each write costs a relayout
// "7 of 30" — Marathi and Hindi put the total first: "३० पैकी ७", "30 में से 7"
const ofN = (a, b) => t('aOfB').replace('{a}', a).replace('{b}', b);
const put = (el, text) => { const v = L(text); if (el.textContent !== v) el.textContent = v; };
// Family members on one phone: each person has their own progress, weight, plan and practice choices.
// The first person keeps the plain keys (so nothing moves for existing users); others get "p<id>." in front.
const PER_PERSON = new Set(['days', 'sessions', 'plan', 'draft', 'weight', 'height', 'lastBackup', 'backupSnooze',
  'milestones', 'health', 'target', 'sets', 'setRounds', 'setRest', 'cardPic', 'rathPick']);
// Saved data is never thrown away: a value that cannot be read is copied aside before anything else is
// written in its place, and a full storage is reported instead of failing silently.
const raw = {
  get(k, d) {
    let v = null;
    try { v = localStorage.getItem(k); } catch { return d; }
    if (v === null) return d;
    try { return JSON.parse(v); } catch {
      try { localStorage.setItem(`unreadable.${k}.${Date.now()}`, v); localStorage.removeItem(k); } catch { /* keep as is */ }
      return d;
    }
  },
  set(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); mirrorSoon(); return true; } catch { storageFull(); return false; }
  },
  del(k) { try { localStorage.removeItem(k); mirrorSoon(); } catch { /* storage unavailable */ } },
};
function storageFull() { const el = document.getElementById('storageWarn'); if (el) el.hidden = false; }
// A copy of everything the app keeps is also written by the Android app to its own private file, a few
// seconds after any change, so progress survives if the WebView's data is ever cleared.
let mirrorTimer = 0;
function mirrorSoon() {
  if (!window.AndroidBridge || typeof window.AndroidBridge.backupWrite !== 'function') return;
  clearTimeout(mirrorTimer);
  mirrorTimer = setTimeout(() => {
    try {
      const all = {};
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); all[k] = localStorage.getItem(k); }
      window.AndroidBridge.backupWrite(JSON.stringify({ app: 'suryanamaskar-mirror', v: 1, saved: Date.now(), all }));
    } catch { /* the copy is a safety net only */ }
  }, 3000);
}
// Empty storage at start (data cleared, or a fresh install over a kept copy): bring everything back.
(function restoreMirror() {
  try {
    if (localStorage.length || !window.AndroidBridge || typeof window.AndroidBridge.backupRead !== 'function') return;
    const m = JSON.parse(window.AndroidBridge.backupRead() || 'null');
    if (!m || m.app !== 'suryanamaskar-mirror' || !m.all || typeof m.all !== 'object') return;
    for (const [k, v] of Object.entries(m.all)) if (typeof v === 'string') localStorage.setItem(k, v);
    sessionStorage.setItem('mirrorRestored', '1');
  } catch { /* start fresh */ }
})();
let people = raw.get('people', null);
if (!Array.isArray(people) || !people.length) people = [{ id: 0, name: '' }];
let who = Number(raw.get('person', 0));
if (!people.some((p) => p.id === who)) who = people[0].id;
const keyFor = (k) => (who && PER_PERSON.has(k) ? `p${who}.${k}` : k);
const store = {
  get: (k, d) => raw.get(keyFor(k), d),
  set: (k, v) => raw.set(keyFor(k), v),
  del: (k) => raw.del(keyFor(k)),
};

// ---------- language ----------
let lang = store.get('lang', 'en');
const t = (k) => (STR[lang] && STR[lang][k]) || STR.en[k] || k;
// Numbers are shown in the language's own digits: २४ in Marathi and Hindi, 24 in English.
// Only what is shown changes; the voice, the saved data and the logic keep 0-9.
const DEV = '०१२३४५६७८९';
const devDigits = () => lang === 'mr' || lang === 'hi';
const L = (v) => (devDigits() ? String(v).replace(/[0-9]/g, (d) => DEV[d]) : String(v).replace(/[०-९]/g, (d) => DEV.indexOf(d)));
// every text on screen goes through L: whatever writes it, a watcher puts the right digits in
const SKIP_DIGITS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA']);
function fixDigits(node) {
  if (node.nodeType === 3) {
    const p = node.parentElement;
    if (!p || SKIP_DIGITS.has(p.tagName) || p.closest('.keep-digits')) return;
    const v = node.nodeValue, w = L(v);
    if (w === v) return;
    // an <option> without a value takes its text as the value: keep the 0-9 value before the text changes
    if (p.tagName === 'OPTION' && !p.hasAttribute('value')) p.setAttribute('value', v.replace(/[०-९]/g, (d) => DEV.indexOf(d)));
    node.nodeValue = w;
  } else if (node.nodeType === 1 && !SKIP_DIGITS.has(node.tagName)) {
    for (const c of node.childNodes) fixDigits(c);
  }
}
new MutationObserver((list) => {
  for (const m of list) {
    if (m.type === 'characterData') fixDigits(m.target);
    else m.addedNodes.forEach(fixDigits);
  }
}).observe(document.body, { childList: true, characterData: true, subtree: true });
function applyLang() {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-t]').forEach((el) => { el.textContent = t(el.dataset.t); });
  document.querySelectorAll('[data-t-label]').forEach((el) => el.setAttribute('aria-label', t(el.dataset.tLabel)));
  $('settingsBack').setAttribute('aria-label', t('back')); $('gBack').setAttribute('aria-label', t('back'));
  renderNames();
  $('play').textContent = t(playing ? 'pause' : 'play');
  showPose(Math.round(animPos) % 12);
  markSuggested();
  renderRestOptions();
  fixDigits(document.body);
  renderPeople();
  renderProgress();
  renderProfile();
}

// ---------- progress data ----------
let period = 7;
// A practice belongs to the day it started on, so one that runs past midnight cannot break the streak.
function addToday(n, day = dayKey()) {
  if (!n) return;
  const days = store.get('days', {});
  days[day] = Math.max(0, (days[day] || 0) + n);
  store.set('days', days);
}
// While practising, the rounds so far are kept in a draft after every count, so closing the app
// suddenly (swiped away, battery, crash) does not lose them: the next launch saves the draft.
function saveDraft() {
  if (!sess) return;
  store.set('draft', { day: dayKey(new Date(sess.t)), n: sessionCount, sess: { ...sess } });
}
function recoverDraft() {
  const d = store.get('draft', null);
  if (!d) return;
  store.set('draft', null);
  if (!d.n || !d.sess) return;
  const days = store.get('days', {});
  days[d.day] = Math.max(0, (days[d.day] || 0) + d.n);
  store.set('days', days);
  const kcal = kcalFor(Number(store.get('weight', 0)) || 0, d.sess.ms + (d.sess.rejMs || 0), d.sess.rounds + (d.sess.rej || 0));
  saveSession({ ...d.sess, n: d.n, kcal: Math.round(kcal * 10) / 10 });
}
function saveSession(sess) {
  const all = store.get('sessions', []);
  all.push(sess);
  store.set('sessions', all.slice(-3000));
}
const fmtDur = (ms) => { const sec = Math.round(ms / 1000); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; };
const fmtHour = (h) => new Date(2000, 0, 1, h).toLocaleTimeString(SPEECH_LANG[lang], { hour: 'numeric' });
const fmtDay = (d) => d.toLocaleDateString(SPEECH_LANG[lang], { day: 'numeric', month: 'short' });
const poseName = (step) => { const info = POSE_INFO[step - 1]; return `${step}. ${lang === 'en' ? info.en : info.dev}`; };

function renderProgress() {
  const days = store.get('days', {});
  const sessions = store.get('sessions', []);
  const today = days[dayKey()] || 0;
  drawHomeSun(days, today);
  $('shareDay').hidden = !today;
  renderPersonChip();
  $('sToday').textContent = today;
  $('sTotal').textContent = Object.values(days).reduce((a, b) => a + b, 0);
  $('sStreak').textContent = currentStreak();
  renderPlan(days);
  renderCalendar(days);
  renderMilestones(days, today);
  // calories: sessions saved before the weight was entered are worked out from the weight known now
  const w = Number($('weight').value);
  const withKcal = sessions.map((x) => (x.kcal ? x : { ...x, kcal: kcalFor(w, x.ms, x.rounds) }));
  $('kToday').textContent = Math.round(kcalSince(withKcal, 0));
  $('kWeek').textContent = Math.round(kcalSince(withKcal, 6));
  $('kMonth').textContent = Math.round(kcalSince(withKcal, 29));
  $('kAdd').hidden = !!w;

  const sum = summarize(days, sessions, period);
  const bars = $('bars');
  bars.textContent = '';
  const max = Math.max(1, ...sum.bars.map((v) => v.count));
  sum.bars.forEach((v, i) => {
    const col = document.createElement('div');
    const bar = document.createElement('i');
    bar.style.height = `${(v.count / max) * 80}%`;
    bar.title = String(v.count);
    if (v.date.toDateString() === new Date().toDateString()) col.className = 'today';
    const showLabel = period <= 7 || i % 7 === 1;
    col.append(bar, document.createTextNode(showLabel ? String(v.date.getDate()) : '\u00a0'));
    bars.append(col);
  });

  const box = $('insights');
  box.textContent = '';
  const row = (label, value, cls = '') => {
    const dt = document.createElement('dt'); dt.textContent = label;
    const dd = document.createElement('dd'); dd.textContent = value; if (cls) dd.className = cls;
    box.append(dt, dd);
  };
  const wide = (text) => { const dt = document.createElement('dt'); dt.className = 'wide'; dt.textContent = text; box.append(dt); };
  if (!sum.total) { wide(t('noData')); return; }
  row(t('iTotal'), String(sum.total));
  const diff = sum.total - sum.prev;
  row(t('iVsPrev'), `${diff > 0 ? '+' : ''}${diff}`, diff > 0 ? 'up' : '');
  row(t('iDays'), ofN(sum.practised, period));
  if (sum.best) row(t('iBest'), `${sum.best.count} · ${fmtDay(sum.best.date)}`);
  if (sum.rounds) {
    row(t('iPace'), `${Math.round(sum.paceSec)} ${t('perRound')}`);
    if (sum.usualHour !== null) row(t('iTime'), fmtHour(sum.usualHour));
    row(t('iKcal'), sum.kcal ? `${Math.round(sum.kcal)} ${t('kcal')}` : t('addWeight'));
    row(t('iMissed'), sum.missed ? `${poseName(sum.missed.step)} (${ofN(sum.missed.missed, sum.missed.rounds)} ${t('rounds')})` : t('iNoMiss'));
  } else wide(t('sinceUpdate'));
}

// The gradual daily plan: shown on the home screen, and used as the target for the next practice.
function planToday(days = store.get('days', {})) {
  let plan = store.get('plan', null);
  if (!plan) return null;
  const next = evaluatePlan(plan, days, dayKey());
  if (next !== plan) { plan = next; store.set('plan', plan); }
  const p = todayPlan(plan, days, dayKey());
  // Rath Saptami: the 108 challenge, picked on its card, is today's plan instead
  if (store.get('rathPick', '') === dayKey()) return { ...p, target: 108, rest: false, remaining: Math.max(0, 108 - p.done) };
  return p;
}
// The target is for the whole day, as the sun on the home screen shows: what is left after today's rounds so far.
function targetLeft(days = store.get('days', {})) {
  const goal = Number($('target').value);
  return goal ? Math.max(0, goal - (days[dayKey()] || 0)) : 0;
}
function renderPlan(days = store.get('days', {})) {
  const p = planToday(days);
  $('planLine').hidden = !p;
  $('setPlan').hidden = !!p;
  $('planLine').classList.toggle('done', !!(p && !p.remaining));
  $('targetRow').hidden = !!p;
  const nSets = Number($('sets').value);
  $('setRows').hidden = !nSets;
  // while today's plan or target still has rounds left, it decides how many rounds go in each set
  const left = targetLeft(days);
  $('setRoundsRow').hidden = !!(p && p.remaining) || (!p && left > 0);
  $('setSplit').hidden = !!p || !nSets || !Number($('target').value);
  if (!p && nSets && Number($('target').value)) {
    $('setSplit').textContent = left ? `${t('planLeft').replace('{n}', left)} · ${t('sets')}: ${splitSets(left, nSets).join(' + ')}` : `${t('targetDone')} ✓`;
    $('setSplit').classList.toggle('ok-chip', !left);
  }
  if (!p) return;
  const head = t(p.rest ? 'planRest' : 'planToday').replace('{n}', p.target);
  const parts = p.remaining ? [head, t('planLeft').replace('{n}', p.remaining)] : [`${t('planDone')} ✓`];
  if (p.remaining && nSets) parts.push(`${t('sets')}: ${splitSets(p.remaining, nSets).join(' + ')}`);
  $('planLine').textContent = parts.join(' · ');
}

function renderLastSummary() {
  const last = store.get('sessions', []).slice(-1)[0];
  const el = $('lastSummary');
  if (!last || !last.n) { el.hidden = true; return; }
  const parts = [`${t('lastSession')}: ${last.n}`];
  if (last.rounds) { parts.push(fmtDur(last.ms)); parts.push(`${Math.round(last.ms / 1000 / last.rounds)} ${t('perRound')}`); }
  if (last.kcal) parts.push(`${t('approx')} ${Math.round(last.kcal)} ${t('kcal')}`);
  el.textContent = parts.join(' · ');
  el.hidden = false;
}

function renderProfile() {
  const b = bmi(Number($('weight').value), Number($('height').value));
  $('bmi').textContent = b ? `${t('bmi')}: ${b.toFixed(1)}` : '';
  const hw = healthyWeight($('height').value);
  $('healthy').textContent = hw ? t('healthy').replace('{a}', hw.low).replace('{b}', hw.high) : '';
  markSuggested();
}

// BMI is used only to suggest a gentler starting goal and pace for the daily plan.
const planSuggestion = () => suggestPlan(bmi(Number($('weight').value), Number($('height').value)));
function markSuggested() {
  const sug = planSuggestion();
  document.querySelectorAll('#planGoal option').forEach((o) => {
    if (Number(o.value)) o.textContent = t('planGoalOpt').replace('{n}', o.value) + (sug && sug.goal === Number(o.value) ? ` (${t('suggested')})` : '');
  });
  $('planSuggest').hidden = !sug;
  if (sug) $('planSuggest').textContent = t(sug.need > 2 ? 'planSuggestSlow' : 'planSuggest').replace('{n}', sug.goal);
}

// ---------- the sunrise on the home and "Well done" screens ----------
// The day's count sits in a sun rising over the horizon. Its 12 rays light up as the day's plan or target is
// reached (without one, a ray for each round, up to 12), and the sun climbs a little as they do.
const SVGNS = 'http://www.w3.org/2000/svg';
function drawSunrise(svg, { count, label, lit, streak }) {
  // colours of the 🌅 sunrise: a pink-to-gold sky, a pale sun, white rays and a teal sea with shimmer lines
  const el = (tag, attrs, parent = svg) => { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); parent.append(e); return e; };
  svg.textContent = '';
  const id = svg.id;
  const defs = el('defs', {});
  const grad = (gid, stops, attrs = { x1: 0, y1: 0, x2: 0, y2: 1 }, tag = 'linearGradient') => {
    const g = el(tag, { id: `${id}${gid}`, ...attrs }, defs);
    for (const [o, c, op] of stops) el('stop', { offset: o, 'stop-color': c, ...(op !== undefined ? { 'stop-opacity': op } : {}) }, g);
  };
  grad('Sky', [['0', '#F7A8A0'], ['0.55', '#FFC98A'], ['1', '#FFE29A']]);
  grad('Sea', [['0', '#3FB6B0'], ['1', '#1D8A8C']]);
  grad('Sun', [['0', '#FFF6C9'], ['1', '#FFC94A']], { cx: 0.5, cy: 0.6, r: 0.6 }, 'radialGradient');
  grad('Glow', [['0', '#FFF6D6', 0.85], ['1', '#FFF6D6', 0]], { cx: 0.5, cy: 0.5, r: 0.5 }, 'radialGradient');
  el('rect', { width: 300, height: 200, fill: `url(#${id}Sky)` });
  const horizon = 152;
  const rise = lit / 12;
  const cy = horizon + 10 - 12 * rise;          // the sun climbs a little as the rays light up
  el('circle', { cx: 150, cy, r: 118, fill: `url(#${id}Glow)` });
  for (let i = 0; i < 12; i++) {
    const a = Math.PI * (1 - (i + 0.5) / 12);
    const c = Math.cos(a), sn = Math.sin(a);
    el('line', { class: 'ray', x1: 150 + c * 84, y1: cy - sn * 84, x2: 150 + c * 102, y2: cy - sn * 102,
      stroke: '#FFFFFF', 'stroke-opacity': i < lit ? 1 : 0.35, 'stroke-width': 5, 'stroke-linecap': 'round' });
  }
  el('circle', { cx: 150, cy, r: 72, fill: `url(#${id}Sun)` });
  el('rect', { y: horizon, width: 300, height: 200 - horizon, fill: `url(#${id}Sea)` });
  for (const [w, y] of [[96, horizon + 12], [56, horizon + 25], [24, horizon + 37]]) {
    el('line', { x1: 150 - w / 2, y1: y, x2: 150 + w / 2, y2: y, stroke: '#FFFFFF', 'stroke-opacity': 0.85, 'stroke-width': 4, 'stroke-linecap': 'round' });
  }
  const n = el('text', { x: 150, y: cy - 30, 'text-anchor': 'middle', 'font-size': String(count).length > 3 ? 38 : 48, 'font-weight': 800, fill: '#4A1B0C' });
  n.textContent = count;
  const l = el('text', { x: 150, y: cy - 12, 'text-anchor': 'middle', 'font-size': 13, fill: '#6B3417' });
  l.textContent = label;
  if (streak) {
    const st = el('text', { x: 284, y: 24, 'text-anchor': 'end', 'font-size': 14, 'font-weight': 700, fill: '#6B2E12' });   // dark: white on the pink sky was hard to read
    st.textContent = streak;
  }
  svg.setAttribute('aria-label', `${count} ${label}${streak ? '. ' + streak : ''}`);
}
function drawHomeSun(days, today) {
  const p = planToday(days);
  const goal = p ? p.target : Number($('target').value);
  const lit = goal ? Math.min(12, Math.floor((12 * today) / goal)) : Math.min(12, today);
  const label = goal ? t('ofToday').replace('{n}', goal) : t('today');
  drawSunrise($('sunrise'), { count: today, label, lit, streak: progressLine() });
  renderRath(days, today);
  // the home-screen widget shows the same sun
  try {
    if (window.AndroidBridge && window.AndroidBridge.widgetDigits) window.AndroidBridge.widgetDigits(devDigits());
    if (window.AndroidBridge && window.AndroidBridge.widgetUpdate) window.AndroidBridge.widgetUpdate(dayKey(), today, goal || 0, L(label), L(progressLine()), t('today'));
  } catch (e) { console.error(e); }
}
// Rath Saptami, the day of Surya: a countdown from 70 days before, then the 108 challenge on the day.
function renderRath(days, today) {
  const r = nextRath();
  const card = $('rathCard');
  card.hidden = !r || r.daysTo > 70;
  if (card.hidden) return;
  const best = Math.max(0, ...Object.values(days));
  card.classList.toggle('today', r.daysTo === 0);
  card.querySelector('.rath-sun').dataset.n = L(108);
  if (r.daysTo > 0) {
    $('rathTitle').textContent = r.daysTo === 1 ? t('rathTomorrow') : t('rathSoon').replace('{n}', r.daysTo);
    const plan = store.get('plan', null);
    $('rathSub').textContent = `${best >= 108 ? t('rathReady') : t('rathBest').replace('{n}', best)} · ${t(plan && plan.rath ? 'rathPlanOn' : 'rathPlanTap')}`;
    $('rathFill').style.width = `${Math.min(100, (best / 108) * 100)}%`;
  } else {
    $('rathTitle').textContent = today >= 108 ? t('rathDone') : t('rathToday');
    $('rathSub').textContent = today >= 108 ? t('rathDoneSub') : t('rathTodaySub').replace('{n}', today) + (rathIsTarget() ? '' : ` · ${t('rathSet')}`);
    $('rathFill').style.width = `${Math.min(100, (today / 108) * 100)}%`;
  }
}
// 108 is today's target: the plain target, or (with a daily plan on) the plan for today
const rathIsTarget = () => { const p = planToday(); return p ? p.target === 108 : Number($('target').value) === 108; };
$('rathCard').addEventListener('click', () => {
  const r = nextRath();
  if (!r) return;
  if (r.daysTo > 0) {
    // before the day: the daily plan climbs toward 108, so the body is ready for the challenge
    const plan = store.get('plan', null);
    if (plan && plan.rath) return;
    const sug = planSuggestion();
    store.set('plan', startRath(plan, store.get('days', {}), dayKey(), r.day, sug ? sug.need : 2));
    $('planGoal').value = '108';
    renderProgress(); syncReminder();
    return;
  }
  if (rathIsTarget()) return;
  if (store.get('plan', null)) store.set('rathPick', dayKey());
  else { $('target').value = '108'; $('target').dispatchEvent(new Event('change')); }
  renderProgress(); syncReminder();
});

// ---------- tabs ----------
document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('nav button').forEach((x) => x.classList.toggle('active', x === b));
  document.querySelectorAll('.tab').forEach((s) => s.classList.toggle('active', s.id === `tab-${b.dataset.tab}`));
  if (b.dataset.tab === 'progress') renderProgress();
  if (b.dataset.tab === 'learn') startAnim();
}));

// ---------- learn: animated guide ----------
const anim = $('anim');
const actx = anim.getContext('2d');
let animPos = 0;          // 0..12, fractional part = movement toward the next pose
let playing = true;
let lastFrame = 0;
const MOVE = 0.45;        // share of each step spent moving, the rest is holding the pose

// The figure's colours come from the theme; read once and again only when the theme changes
// (reading styles on every frame forces the browser to recalculate them).
let figColours = null;
function drawFigure(ctx, j, W, H, ground) {
  if (!figColours) {
    const css = getComputedStyle(document.documentElement);
    figColours = { body: css.getPropertyValue('--sun').trim() || '#E8731A', back: css.getPropertyValue('--sun2').trim() || '#F5A623', line: css.getPropertyValue('--line').trim() || '#ddd', teal: '#2BA8A3' };
  }
  const { body, back, line } = figColours;
  const sc = Math.min(W / 110, H / 105);
  const ox = W / 2 + 4 * sc, oy = H - 12 * sc;
  const X = (p) => ox + p[0] * sc, Y = (p) => oy + p[1] * sc;
  ctx.clearRect(0, 0, W, H);
  ctx.strokeStyle = ground || line;
  ctx.lineWidth = ground ? 3 : 2;
  ctx.beginPath(); ctx.moveTo(W * 0.06, oy + 4 * sc); ctx.lineTo(W * 0.94, oy + 4 * sc); ctx.stroke();
  const limb = (pts, w, color) => {
    ctx.strokeStyle = color; ctx.lineWidth = w * sc; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(X(pts[0]), Y(pts[0]));
    for (const p of pts.slice(1)) ctx.lineTo(X(p), Y(p));
    ctx.stroke();
  };
  limb([j.hip, j.knB, j.anB], 5.5, back);
  limb([j.hip, j.sh], 7.5, body);
  limb([j.hip, j.knA, j.anA], 5.5, body);
  limb([j.sh, j.el, j.wr], 4, body);
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.arc(X(j.head), Y(j.head), 6.2 * sc, 0, Math.PI * 2); ctx.fill();
}
function poseAt(pos) {
  const i = Math.floor(pos) % 12, f = pos - Math.floor(pos);
  const prev = POSES[(i + 11) % 12];
  return lerpPose(prev, POSES[i], f / MOVE);
}
function showPose(i) {
  const info = POSE_INFO[i];
  $('stepNo').textContent = i + 1;
  $('poseLocal').textContent = lang === 'en' ? info.en : info.dev;
  $('poseSa').textContent = info.sa;
  $('breath').textContent = t(info.breath);
  $('breath').className = 'br-' + info.breath;   // teal for breathe in, coral for out, plain for hold
}
// The Learn figure is drawn only while the Learn tab is on screen; elsewhere (and during practice)
// the loop stops, so the phone does no hidden drawing work.
let animOn = false, animDrawn = -1, shownStep = -1;
// stopped too while Settings covers the screen: hidden redrawing there made Settings scroll slowly
const learnShown = () => $('tab-learn').classList.contains('active') && !running && $('settings').hidden && $('guided').hidden;
function animLoop(now) {
  if (!learnShown()) { animOn = false; return; }
  // the frame time can be a little earlier than the moment the loop was started: never step backwards
  const dt = Math.max(0, Math.min(100, now - lastFrame)); lastFrame = now;
  if (playing) animPos = (animPos + (dt / 1600) * Number($('speed').value)) % 12;
  if (!(animPos >= 0 && animPos < 12)) animPos = 0;
  try {
    if (animPos !== animDrawn) {          // paused and unchanged: nothing to draw
      animDrawn = animPos;
      drawFigure(actx, poseAt(animPos), anim.width, anim.height, figColours && figColours.teal);
      const step = Math.floor(animPos) % 12;
      if (step !== shownStep) { shownStep = step; showPose(step); }   // the words change only with the step
    }
  } finally {
    requestAnimationFrame(animLoop);      // one bad frame can never stop the figure for good
  }
}
function startAnim() {
  if (animOn || !learnShown()) return;
  animOn = true; animDrawn = -1; shownStep = -1; lastFrame = performance.now();
  requestAnimationFrame(animLoop);
}
// ---------- practise with me: the guide leads, no camera ----------
// The figure and the voice go through the rounds at a steady pace, with the mantra at the start of
// each round (when switched on) and the round number at the end. Nothing is counted: only the camera
// practice adds rounds to progress.
const G = { on: false, paused: false, round: 0, k: 0, phase: '', at: 0, pausedAt: 0, rounds: 6, slow: false, started: 0, raf: 0 };
const wctx = $('gAnim').getContext('2d');
const gTimes = () => ({ move: G.slow ? 1500 : 1000, hold: G.round === 0 ? (G.slow ? 4200 : 3400) : (G.slow ? 3000 : 1900), chant: 3800, count: 1500 });
function gShow(k) {
  const info = POSE_INFO[k];
  $('gStepNo').textContent = k + 1;
  $('gPose').textContent = lang === 'en' ? info.en : `${info.dev} · ${info.sa}`;
  $('gRound').textContent = t('gRoundOf').replace('{n}', Math.min(G.round + 1, G.rounds)).replace('{m}', G.rounds);
  $('gBreath').textContent = t(info.breath);
  $('gBreath').className = 'br-' + info.breath;
}
function gPhase(phase, now) {
  G.phase = phase; G.at = now;
  if (phase === 'start') {             // in prayer pose: the first round names the pose, then the mantra
    G.k = 0; gShow(0);
    if (G.round === 0) say(poseLine(STR, lang, POSE_INFO[0], false), true);
    if ($('mantra').checked && !(mantraFirst12() && G.round >= 12)) {
      const i = G.round % 12;
      say([{ lang: 'sa', text: MANTRAS.dev[i], alt: MANTRAS.en[i] }], G.round !== 0);
    }
  } else if (phase === 'move') {
    gShow(G.k);
    say(poseLine(STR, lang, POSE_INFO[G.k], G.round > 0), true);
  } else if (phase === 'count') {
    say(String(G.round + 1), true);
  }
}
function gLoop(now) {
  if (!G.on) return;
  G.raf = requestAnimationFrame(gLoop);
  if (G.paused) return;
  const T = gTimes(), el = now - G.at;
  let pose = POSES[G.k];
  if (G.phase === 'start') {
    pose = POSES[0];
    const wait = G.round === 0 ? T.hold : 0;
    if (el > wait + ($('mantra').checked && !(mantraFirst12() && G.round >= 12) ? T.chant : 600) && !clips.busy) { G.k = 1; gPhase('move', now); }
  } else if (G.phase === 'move') {
    pose = lerpPose(POSES[G.k - 1], POSES[G.k], Math.min(1, el / T.move));
    if (el >= T.move) gPhase('hold', now);
  } else if (G.phase === 'hold') {
    if (el >= T.hold) {
      if (G.k < 11) { G.k += 1; gPhase('move', now); }
      else gPhase('count', now);
    }
  } else if (G.phase === 'count') {
    pose = POSES[0];
    if (el >= T.count) {
      G.round += 1;
      if (G.round >= G.rounds) { gFinish(); return; }
      gPhase('start', now);
    }
  }
  drawFigure(wctx, pose, $('gAnim').width, $('gAnim').height, '#2BA8A3');
}
function gStart() {
  G.rounds = Number($('gRoundsSel').value) || 6; G.slow = $('gPaceSel').value === 'slow';
  G.on = true; G.paused = false; G.round = 0; G.started = Date.now(); awake(true);
  $('gSetup').hidden = true; $('gRun').hidden = false; $('gDone').hidden = true;
  $('gPause').textContent = t('pause');
  say(t('begin'), true);
  gPhase('start', performance.now() + 1200);   // a moment for "Begin" before the first words
  G.raf = requestAnimationFrame(gLoop);
}
function gEndVoice() { try { clips.stop(); stopPhoneVoice(); } catch { /* nothing playing */ } }
function gFinish() {
  const done = G.round, min = Math.max(1, Math.round((Date.now() - G.started) / 60000));
  G.on = false; cancelAnimationFrame(G.raf); awake(false);
  $('gRun').hidden = true; $('gSetup').hidden = false; $('gDone').hidden = !done;
  $('gDoneTitle').textContent = t('gDoneTitle').replace('{n}', done).replace('{m}', min);
  if (done) say(t('vFinished'), true); else gEndVoice();
  drawFigure(wctx, POSES[0], $('gAnim').width, $('gAnim').height, '#2BA8A3'); gShow(0);
}
function openGuided() {
  $('guided').hidden = false; syncBack();
  $('gSetup').hidden = false; $('gRun').hidden = true; $('gDone').hidden = true;
  G.round = 0; gShow(0);
  drawFigure(wctx, POSES[0], $('gAnim').width, $('gAnim').height, '#2BA8A3');
}
function closeGuided() {
  if (G.on) { G.on = false; cancelAnimationFrame(G.raf); gEndVoice(); awake(false); }
  $('guided').hidden = true; syncBack();
  startAnim();
}
$('guidedOpen').addEventListener('click', openGuided);
$('gBack').addEventListener('click', closeGuided);
$('gStart').addEventListener('click', gStart);
$('gStop').addEventListener('click', () => { gEndVoice(); gFinish(); });
$('gPause').addEventListener('click', () => {
  const now = performance.now();
  G.paused = !G.paused;
  if (G.paused) { G.pausedAt = now; gEndVoice(); } else G.at += now - G.pausedAt;   // the step carries on where it stopped
  $('gPause').textContent = t(G.paused ? 'play' : 'pause');
});
$('play').addEventListener('click', () => { playing = !playing; $('play').textContent = t(playing ? 'pause' : 'play'); });
$('prev').addEventListener('click', () => { playing = false; $('play').textContent = t('play'); animPos = ((Math.floor(animPos) + 11) % 12) + 0.99; });
$('next').addEventListener('click', () => { playing = false; $('play').textContent = t('play'); animPos = ((Math.floor(animPos) + 1) % 12) + 0.99; });

// ---------- practice: camera counter ----------
const cam = $('cam');
const view = $('view');
const vctx = view.getContext('2d');
const counter = new RepCounter();
let landmarker = null;
let stream = null;
let running = false;
// the screen stays on only while practising (or following the guide)
const awake = (on) => { try { if (window.AndroidBridge && window.AndroidBridge.keepAwake) window.AndroidBridge.keepAwake(on); } catch (e) { console.error(e); } };
let sessionCount = 0;
let lastDetect = 0;
let wakeLock = null;
let noticeUntil = 0;
let sess = null;
let mirror = true;
let lastSeenAt = 0, lastLoopAt = 0;
let bodyAt = 0, setupHist = [];   // while setting up: when the whole body was last seen, and the recent setup stages
const coach = new FormCoach();
let tipQueued = '';
let lastActiveAt = 0;
let startedAt = 0;
let lastStep = 0;
let followed = null;        // centre of the person being followed
let followedAt = 0;
let sessionTarget = 0;      // rounds aimed for in this practice (0 = none)
let plog = null, logLastAt = 0;   // practice log (testing), see logStart()
let targetSaid = false;     // "target done" said once, even if the count passes the target
let sets = null;            // { n, per, restMs, restUntil, said10 } when practising in sets
let finishAt = 0, waitSaidAt = 0;
let nearSince = 0;
const NEAR_LIMIT = 180000;
// at least three body points seen clearly: a person is in front of the camera, even if not in full view
const partlySeen = (lm) => !!lm && lm.filter((p) => p.visibility > 0.6).length >= 3;
const guide = $('guide');
const gctx = guide.getContext('2d');
const dots = $('dots');
for (const step of TRACKED_STEPS) { const d = document.createElement('span'); d.dataset.step = step; dots.append(d); }
const LINKS = [[11, 13], [13, 15], [12, 14], [14, 16], [11, 12], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32]];

// The person stands side-on, away from the phone, so the voice is the main way the app talks to them.
// Every sentence has a recorded clip in the chosen teacher's voice (Vijay or Ritu); anything without
// a clip, or the "Phone voice" choice, uses the phone's own text-to-speech, slowed down to sound calm.
// parts: a sentence, or a list of pieces said one after another. A piece may be { lang, text, alt }:
// lang 'sa' is a Sanskrit mantra, and alt is how the phone voice should say it in English.
// flush = say it now, dropping anything still queued; otherwise it waits its turn.
const clips = new ClipPlayer();
clips.load();
function phoneSay(text, langTag, flush) {
  try {
    const B = window.AndroidBridge;
    if (B && B.speakQueued) { B.speakQueued(String(text), langTag, flush); return; }
    if (B && B.speak) { B.speak(String(text), langTag); return; }
    if ('speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance(String(text));
      u.lang = langTag; u.rate = 0.92; u.pitch = 0.95;
      if (flush) speechSynthesis.cancel();
      speechSynthesis.speak(u);
    }
  } catch { /* speech not available */ }
}
function stopPhoneVoice() {
  try {
    const B = window.AndroidBridge;
    if (B && B.speakQueued) B.speakQueued('', SPEECH_LANG[lang], true);
    else if ('speechSynthesis' in window) speechSynthesis.cancel();
  } catch { /* ignore */ }
}
function sayNow(parts, flush = true) {
  const list = (Array.isArray(parts) ? parts : [parts])
    .filter((p) => p !== '' && p != null)
    .map((p) => (typeof p === 'object' ? p : { lang, text: String(p) }));
  if (!list.length) return;
  const who = $('voiceWho').value;
  if (who !== 'phone') {
    const keys = clips.keys(who, list);
    if (keys) {
      if (flush && !(flush === 'soft' && clips.left() <= 0.7)) stopPhoneVoice();
      clips.play(who, keys, flush);
      return;
    }
  }
  if (flush) clips.stop();
  // a mantra on its own with no English spelling (Learn tab) is read by the Hindi voice
  if (list.every((p) => p.lang === 'sa' && !p.alt)) { phoneSay(list.map((p) => p.text).join('. '), 'hi-IN', flush); return; }
  const text = list.map((p) => (p.lang === 'sa' && lang === 'en' ? p.alt : p.text)).join('. ');
  phoneSay(text, SPEECH_LANG[lang], flush);
}
function say(parts, flush = true) {
  logEvent('say', (Array.isArray(parts) ? parts : [parts]).map((p) => (typeof p === 'object' ? p.text : String(p))).join(' / '));
  if ($('voiceMode').value === 'off') return;
  sayNow(parts, flush);
}
const fullVoice = () => $('voiceMode').value === 'full';
const speakName = (dev) => sayNow([{ lang: 'sa', text: dev }], true);

// ---------- the 12 names of Surya (Learn tab) ----------
function renderNames() {
  const list = $('names');
  list.textContent = '';
  const meanings = NAME_MEANINGS[lang] || NAME_MEANINGS.en;
  MANTRAS.dev.forEach((dev, i) => {
    const li = document.createElement('li');
    const num = document.createElement('span'); num.className = 'n'; num.textContent = i + 1;
    const txt = document.createElement('div'); txt.className = 't';
    const b = document.createElement('b'); b.textContent = dev;
    const sm = document.createElement('small'); sm.textContent = `${MANTRAS.en[i]} · ${meanings[i]}`;
    txt.append(b, sm);
    const play = document.createElement('button');
    play.textContent = '▶'; play.setAttribute('aria-label', MANTRAS.en[i]);
    play.addEventListener('click', () => speakName(dev));
    li.append(num, txt, play);
    list.append(li);
  });
}
// First round: "Lunge. Breathe in", to teach the breathing.
// After the first round only the pose names are spoken (the breathing stays on screen).
const quickPace = () => sess && sess.rounds > 0;
// Where the hands are, from the side: 'down' (by the hips), 'chest' (prayer), 'up' (raised), or null if unsure.
function handsLevel(lm) {
  if (!lm) return null;
  const ok = (i) => lm[i] && lm[i].visibility > 0.5;
  const ws = [15, 16].filter(ok), sh = [11, 12].filter(ok), hp = [23, 24].filter(ok);
  if (!ws.length || !sh.length || !hp.length) return null;
  const avg = (ids) => ids.reduce((a, i) => a + lm[i].y, 0) / ids.length;
  const w = Math.min(...ws.map((i) => lm[i].y)), s = avg(sh), h = avg(hp), torso = h - s;
  if (torso <= 0.02) return null;
  if (w < s - 0.1 * torso) return 'up';
  if (w > s + 0.7 * torso) return 'down';
  return 'chest';
}
const spokenPose = (step) => poseLine(STR, lang, POSE_INFO[step - 1], quickPace());
// Speaks the round's name and shows it on screen for a few seconds: "Round 3 · ॐ सूर्याय नमः".
let nameTimer = 0;
// The mantras follow the day's practice: a second session the same day carries on from the next name.
// "First 12" (the default) chants the twelve names once a day; "every round" goes round them again.
const mantraFirst12 = () => $('mantraWhen').value !== 'every';
// The mantra is said in prayer pose: now if the hands are not down, otherwise once they come to the chest.
function chantSoon(n, lm) {
  if (handsLevel(lm) === 'down') voiceState.chantWait = n;
  else { voiceState.chantWait = null; chantName(n); }
}
function chantName(n) {
  const forRound = n;
  n += sess ? sess.dayStart || 0 : 0;
  if (mantraFirst12() && n >= 12) return;
  // remembered, so the same name can be said again if this round is not completed
  voiceState.chantN = forRound; voiceState.chantAt = performance.now(); voiceState.chantMoved = false;
  const i = ((n % 12) + 12) % 12;
  say([{ lang: 'sa', text: MANTRAS.dev[i], alt: MANTRAS.en[i] }], false);
  const box = $('nameBox');
  box.textContent = `${t('roundN').replace('{n}', n + 1 - (sess ? sess.dayStart || 0 : 0))} · ${MANTRAS.dev[i]}`;
  box.hidden = false;
  clearTimeout(nameTimer);
  nameTimer = setTimeout(() => { box.hidden = true; }, 4000);
}
// "Not seen: Cobra and Mountain", "Too quick", "Round stopped part-way" — the reason a round was not counted.
function rejectText(r) {
  if (!r) return t('notCounted');
  if (r.why === 'quick') return t('whyQuick');
  if (r.why === 'stood') return t('whyStood');
  // numbered, since some poses come twice in a round: "Cobra (7)"
  const nameOf = (x) => { const info = POSE_INFO[x - 1]; return `${lang === 'en' ? info.en.replace(', other leg', '') : info.dev} (${x})`; };
  const names = r.missing.map(nameOf);
  if (r.why === 'broken' || !names.length) {
    // the round broke off: name the last pose that was followed
    const seen = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].filter((x) => !r.missing.includes(x));
    return seen.length ? t('whyLost').replace('{pose}', nameOf(Math.max(...seen))) : t('whyBroken');
  }
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} ${t('and')} ${names[names.length - 1]}` : names[0];
  return t('whyMissed').replace('{list}', list);
}
const STAGE_VOICE = { far: 'vFar', near: 'vNear', fwd: 'vFwd', bwd: 'vBwd', stand: 'vStand', turn: 'vTurn', lost: 'vLost' };
const voiceState = { stage: '', stageAt: 0, target: 0, importantAt: 0, calibSeq: 0, beginAt: 0, pend: '', pendAt: 0, chantWait: null, prayerOk: false, chantN: null, chantAt: 0, chantMoved: false };

function showError(msg) { const e = $('error'); e.textContent = msg; e.hidden = !msg; }
// camera refused with "don't ask again": Android won't ask any more, so offer the app's settings page
window.onCameraBlocked = () => { showError(t('camBlocked')); $('appSettingsBtn').hidden = false; };
$('appSettingsBtn').addEventListener('click', () => {
  $('appSettingsBtn').hidden = true; showError('');
  try { window.AndroidBridge.openAppSettings(); } catch { /* not in the app */ }
});
// notifications refused: a reminder could never appear, so the switch goes off and says why
window.onNotifyDenied = () => {
  $('remind').checked = false; store.set('remind', false);
  syncReminder();
  $('remindNote').hidden = false; $('remindNote').textContent = t('notifyDenied');
};

// The "full" pose model keeps hold of a person better in head-down poses; "lite" is faster.
// Start with full and drop to lite if this phone turns out to be too slow for it.
let vision = null;
let visionFiles = null;
let modelKind = '';
let inferMs = 0;
let inferN = 0;
let switching = false;
const SLOW_MS = 85;
const VERY_SLOW_MS = 140;
let smallInput = false;                       // feed the detector a half-size picture (very slow phones)
let onePerson = false;                        // very slow phones look for one person only
const small = document.createElement('canvas');
const sctx = small.getContext('2d');

// ---------- low light ----------
// The picture's brightness is measured twice a second on a tiny copy. In a dim room the picture handed to the
// detector is brightened, which keeps the person found far more often; in a very dark room the person is told.
const DIM = 80, DARK = 30;
const meter = document.createElement('canvas');
meter.width = 32; meter.height = 24;
const mctx = meter.getContext('2d', { willReadFrequently: true });
let light = 128, lightAt = 0, darkSince = 0, darkSaid = false;
function measureLight(now) {
  if (now - lightAt < 500) return;
  lightAt = now;
  try {
    mctx.drawImage(cam, 0, 0, 32, 24);
    const d = mctx.getImageData(0, 0, 32, 24).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    light += (sum / (d.length / 4) - light) * 0.5;
  } catch { /* measuring is optional */ }
  if (light >= DARK) darkSince = 0;
  else if (!darkSince) darkSince = now;
  if (darkSince && now - darkSince > 2500 && !darkSaid) {
    darkSaid = true;
    noticeUntil = now + 5000;
    $('hint').textContent = t('dark');
    say(t('dark'), true);
  }
}
// Phones with little memory or few processor cores start on the light model straight away; so does any
// phone that proved too slow for the full model in an earlier session.
function startingModel() {
  const weak = (navigator.deviceMemory && navigator.deviceMemory <= 2)
    || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4);
  // The lighter model is less exact, so one slow session is not enough to settle on it: the full model is tried
  // again next time, and only a phone that was too slow twice running stays on the lighter one.
  return weak || Number(store.get('slowPhone', 0)) >= 2 ? 'lite' : 'full';
}

async function loadModel(kind = startingModel()) {
  if (landmarker && modelKind === kind) return;
  if (!vision) {
    vision = await import('./vendor/tasks-vision/vision_bundle.js');
    visionFiles = await vision.FilesetResolver.forVisionTasks('./vendor/tasks-vision/wasm');
  }
  const make = (delegate) => vision.PoseLandmarker.createFromOptions(visionFiles, {
    baseOptions: { modelAssetPath: `./vendor/pose_landmarker_${kind}.task`, delegate },
    // look for more than one person, so friends watching can be told apart from the person practising
    runningMode: 'VIDEO', numPoses: kind === 'full' ? 3 : 2,
    // lower than the defaults so the person is not dropped when the face is hidden (forward bend, mountain)
    minPoseDetectionConfidence: 0.3, minPosePresenceConfidence: 0.3, minTrackingConfidence: 0.3,
  });
  let next;
  try { next = await make('GPU'); } catch { next = await make('CPU'); }
  const old = landmarker;
  landmarker = next;
  modelKind = kind;
  onePerson = false;
  inferMs = 0; inferN = 0;
  if (old) { try { old.close(); } catch { /* ignore */ } }
}

async function start() {
  showError('');
  $('start').disabled = true;
  $('start').textContent = t('loading');
  // the camera opens while the model loads (both take a few seconds on a cheap phone)
  const camOpening = openCamera();
  camOpening.catch(() => {});        // handled below; avoids an "unhandled" warning if the model fails first
  try {
    await loadModel();
  } catch (e) {
    camOpening.then((st) => st.getTracks().forEach((tr) => tr.stop()), () => {});
    console.error(e); showError(`${t('modelError')}\n[${e && (e.message || e)}]`); resetStart(); return;
  }
  try {
    stream = await camOpening;
    cam.srcObject = stream;
    await cam.play();
    const facing = stream.getVideoTracks()[0].getSettings().facingMode;
    mirror = facing ? facing === 'user' : (!$('lens').value && $('facing').value === 'user');
    listLenses();
  } catch (e) {
    console.error(e); showError(`${t('camError')}\n[${e && (e.name || '')} ${e && (e.message || e)}]`); resetStart(); return;
  }
  try { if (navigator.wakeLock) wakeLock = await navigator.wakeLock.request('screen'); } catch { /* optional */ }
  counter.o.mode = $('strictness').value;
  counter.reset();
  sessionCount = 0;
  logStart();
  sess = { t: Date.now(), ms: 0, restMs: 0, rejMs: 0, rounds: 0, rej: 0, steps: new Array(12).fill(0), mantra: $('mantra').checked, mantraAll: !mantraFirst12(),
    dayStart: store.get('days', {})[dayKey()] || 0 };
  coach.reset();
  Object.assign(voiceState, { stage: '', stageAt: 0, target: 0, importantAt: 0, calibSeq: 0, pend: '', pendAt: 0, chantWait: null, prayerOk: false, chantN: null, chantAt: 0, chantMoved: false });
  startedAt = lastSeenAt = lastActiveAt = bodyAt = performance.now(); lastLoopAt = 0; nearSince = 0; setupHist = [];
  lastStep = 0;
  followed = null;
  finishAt = 0; waitSaidAt = 0;
  light = 128; lightAt = 0; darkSince = 0; darkSaid = false;
  const nSets = Number($('sets').value);
  const plan = planToday();
  sets = null;
  if (nSets) {
    // sizes of the sets: shared out from what is left of today's plan, otherwise the chosen rounds per set
    const left = plan ? plan.remaining : targetLeft();
    const sizes = left ? splitSets(left, nSets) : new Array(nSets).fill(Number($('setRounds').value) || 5);   // 5 if the stored value is not a choice
    let sum = 0;
    sets = { ends: sizes.map((n) => (sum += n)), restMs: Number($('setRest').value) * 1000, restUntil: 0, said10: false, next: 0 };
  }
  sessionTarget = sets ? sets.ends[sets.ends.length - 1] : plan ? plan.remaining : targetLeft();
  targetSaid = false;
  $('restBox').hidden = true; $('hint').style.visibility = '';
  $('nameBox').hidden = true;
  showSetLabel();
  $('done').hidden = true;
  $('guidePanel').hidden = true;
  $('count').textContent = '0';
  $('idle').hidden = true; $('live').hidden = false;
  running = true; awake(true); syncBack();
  $('gear').hidden = true;            // settings cannot open during practice, so the icon goes away
  requestAnimationFrame(loop);
}
function resetStart() { $('start').disabled = false; $('start').textContent = t('start'); }

// Opens the chosen lens if one was picked, otherwise the front or back camera.
async function openCamera() {
  const size = { width: { ideal: 640 }, height: { ideal: 480 } };
  const lens = $('lens').value;
  if (lens) {
    try { return await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: lens }, ...size }, audio: false }); } catch (e) { console.error(e); }
  }
  return navigator.mediaDevices.getUserMedia({ video: { facingMode: $('facing').value, ...size }, audio: false });
}

// Lists every camera the phone exposes (names only appear once camera permission has been given).
async function listLenses() {
  try {
    const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput' && d.deviceId);
    const sel = $('lens');
    const chosen = store.get('lens', '');
    while (sel.options.length > 1) sel.remove(1);
    cams.forEach((c, i) => {
      const o = document.createElement('option');
      o.value = c.deviceId;
      o.textContent = c.label || `${t('camera')} ${i + 1}`;
      sel.append(o);
    });
    sel.value = cams.some((c) => c.deviceId === chosen) ? chosen : '';
  } catch (e) { console.error(e); }
}

function stop(spoken = false) {
  if (!running) return;
  const endedByPlan = finishAt > 0;
  running = false; awake(false); $('quitAsk').hidden = true; syncBack();
  turnVid.hidden = true; turnVid.pause(); turnSince = 0;
  $('gear').hidden = false;
  awayAt = 0;
  store.set('draft', null);           // saved properly below
  if (stream) { stream.getTracks().forEach((x) => x.stop()); stream = null; }
  if (wakeLock) { try { wakeLock.release(); } catch { /* ignore */ } wakeLock = null; }
  addToday(sessionCount, sess ? dayKey(new Date(sess.t)) : dayKey());
  // a session that stayed on the full model at a good speed clears the slow-phone mark
  if (modelKind === 'full' && inferN > 200) store.set('slowPhone', 0);
  let saved = null;
  if (sess && (sessionCount > 0 || sess.rej > 0)) {
    // calories follow the effort: rounds that were not counted still burned energy
    const kcal = kcalFor(Number($('weight').value), sess.ms + sess.rejMs, sess.rounds + sess.rej);
    saved = { ...sess, totalMs: Date.now() - sess.t, n: sessionCount, kcal: Math.round(kcal * 10) / 10, tip: $('formTips').checked ? coach.mostCommon() : null };
    saveSession(saved);
    toHealth(saved);
    const ms = newMilestones();
    if (ms.length) saved.milestone = ms[ms.length - 1];   // the biggest one reached today is celebrated
  }
  sess = null;
  // the last count has just been heard when the plan finishes the practice: only "Practice complete"
  // follows, after it; when the person walks away, the total is said with it
  if (spoken && sessionCount > 0) {
    if (endedByPlan) say(t('vFinished'), false);
    else say([t('vFinished'), String(sessionCount)], true);
  }
  renderLastSummary();
  syncReminder();
  $('live').hidden = true;
  resetStart();
  renderProgress();
  if (saved && saved.n > 0) showDone(saved); else $('idle').hidden = false;
}

// ---------- after practice: summary and sharing ----------
let doneSession = null;
function sessionStats(sn) {
  const out = [];
  if (sn.rounds) {
    out.push({ label: t('practiceTime'), value: fmtDur(sn.ms) });
    if (sn.restMs > 1000) out.push({ label: t('rest'), value: fmtDur(sn.restMs) });
    // start to finish, with rests and getting ready: the same time Google Fit shows
    if (sn.totalMs > sn.ms + 30000) out.push({ label: t('totalTime'), value: fmtDur(sn.totalMs) });
    out.push({ label: t('pace'), value: `${Math.round(sn.ms / 1000 / sn.rounds)} ${t('perRound')}` });
  }
  if (sn.kcal) out.push({ label: t('iKcal'), value: `${Math.round(sn.kcal)} ${t('kcal')}` });
  return out;
}
// Practice days in the current streak; one rest day a week does not break it (see stats.js).
function currentStreak() { return currentStreakOf(store.get('days', {})).n; }
// The short line for the home sun and the share card: the streak from 3 days on, otherwise the days
// practised this month, which one missed day barely changes.
function progressLine() {
  const days = store.get('days', {}), streak = currentStreakOf(days).n, month = monthDays(days);
  if (streak >= 3) return t('streakDays').replace('{n}', streak);
  if (month >= 2) return t('monthDays').replace('{n}', month);
  return '';
}
function showDone(sn) {
  doneSession = sn;
  drawSunrise($('doneSun'), { count: sn.n, label: t('iTotal'), lit: 12, streak: progressLine() });
  const box = $('doneStats');
  box.textContent = '';
  const rows = sessionStats(sn);
  rows.push({ label: t('streakLabel'), value: String(currentStreak()) });
  if (sn.rounds) {
    let worst = null;
    for (const step of TRACKED_STEPS) {
      const missed = sn.rounds - sn.steps[step - 1];
      if (step !== 1 && step !== 12 && missed > 0 && (!worst || missed > worst.missed)) worst = { step, missed };
    }
    rows.push({ label: t('iMissed'), value: worst ? `${poseName(worst.step)} (${worst.missed})` : t('iNoMiss') });
  }
  const start = sn.dayStart || 0;
  const chanted = sn.mantraAll ? sn.n : Math.max(0, Math.min(sn.n, 12 - start));
  if (sn.mantra && chanted > 0) {
    const a = (start % 12) + 1, b = ((start + chanted - 1) % 12) + 1;
    rows.push({ label: t('namesDone'), value: chanted >= 12 ? t('allNames') : t('namesRange').replace('{a}', a).replace('{b}', b) });
  }
  for (const m of (sn.missedRounds || []).slice(0, 6)) rows.push({ label: t('roundN').replace('{n}', m.round), value: m.why, cls: 'missed' });
  if (sn.tip) rows.push({ label: t('tipNext'), value: t(`ft_${sn.tip}`) });
  for (const r of rows) {
    const dt = document.createElement('dt'); dt.textContent = r.label;
    const dd = document.createElement('dd'); dd.textContent = r.value;
    if (r.cls) { dt.className = r.cls; dd.className = r.cls; }
    box.append(dt, dd);
  }
  $('doneMilestone').hidden = !sn.milestone;
  if (sn.milestone) $('doneMilestone').textContent = `🎉 ${milestoneText(sn.milestone)}`;
  $('idle').hidden = true;
  $('shareLog').hidden = !(plog && plog.frames.length);
  $('done').hidden = false;
}
function buildShareCard(sn) {
  const card = $('shareCard');
  const stats = [];
  if (sn.rounds) {
    stats.push({ label: t('practiceTime'), value: fmtDur(sn.ms) });
    stats.push({ label: t('paceLabel'), value: `${Math.round(sn.ms / 1000 / sn.rounds)} ${t('secShort')}` });
  }
  if (sn.kcal) stats.push({ label: t('iKcal'), value: `${Math.round(sn.kcal)} kcal` });
  const streak = currentStreak();
  drawShareCard(card, {
    app: t('appName'), count: L(sn.n), label: t('iTotal'),
    date: L(new Date(sn.t).toLocaleDateString(SPEECH_LANG[lang], { day: 'numeric', month: 'long', year: 'numeric' })),
    stats: stats.map((x) => ({ label: x.label, value: L(x.value) })), streakText: L(sn.milestone ? milestoneText(sn.milestone) : progressLine()),
  }, sunrisePhoto);
  return card;
}
// The whole day's practice on one card, from the home screen: all of today's sessions added up.
function buildDayCard() {
  const today = store.get('days', {})[dayKey()] || 0;
  const mine = store.get('sessions', []).filter((x) => dayKey(new Date(x.t)) === dayKey());
  const ms = mine.reduce((a, x) => a + (x.ms || 0), 0);
  const kcal = mine.reduce((a, x) => a + (x.kcal || 0), 0);
  const stats = [];
  if (ms) stats.push({ label: t('practiceTime'), value: fmtDur(ms) });
  if (kcal) stats.push({ label: t('iKcal'), value: `${Math.round(kcal)} kcal` });
  const reached = store.get('milestones', []).filter((m) => m.startsWith('day'));
  const streak = currentStreak();
  drawShareCard($('shareCard'), {
    app: t('appName'), count: L(today), label: t('iTotal'),
    date: L(new Date().toLocaleDateString(SPEECH_LANG[lang], { day: 'numeric', month: 'long', year: 'numeric' })),
    stats: stats.map((x) => ({ label: x.label, value: L(x.value) })), streakText: L(today >= 108 && reached.length ? milestoneText('day108') : progressLine()),
  }, sunrisePhoto);
  return { card: $('shareCard'), today };
}
$('shareDay').addEventListener('click', () => {
  const { card, today } = buildDayCard();
  if (today) shareCard(card, t('shareText').replace('{n}', today));
});

// ---------- Progress: month of suns, streak card, milestones shelf ----------
// Each practised day is a sun, its size by the rounds done that day (up to 12, 13–107, 108 or more).
let calMonth = 0;    // 0 = this month, -1 = last month, …
function renderCalendar(days) {
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() + calMonth, 1);
  const inMonth = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  $('calTitle').textContent = first.toLocaleDateString(SPEECH_LANG[lang], { month: 'long', year: 'numeric' });
  const box = $('calDays');
  box.textContent = '';
  // weekday letters, Monday first
  for (let i = 0; i < 7; i++) {
    const w = document.createElement('span'); w.className = 'wd';
    w.textContent = new Date(2024, 0, 1 + i).toLocaleDateString(SPEECH_LANG[lang], { weekday: 'narrow' });
    box.append(w);
  }
  for (let i = 0; i < (first.getDay() + 6) % 7; i++) box.append(document.createElement('span'));
  let practised = 0, upTo = inMonth;
  for (let d = 1; d <= inMonth; d++) {
    const date = new Date(first.getFullYear(), first.getMonth(), d);
    const n = days[dayKey(date)] || 0;
    const future = date > now;
    if (calMonth === 0 && future && upTo === inMonth) upTo = d - 1;
    if (n > 0) practised += 1;
    const cell = document.createElement('div');
    cell.className = `d${future ? ' future' : ''}${dayKey(date) === dayKey() ? ' today' : ''}`;
    const sun = document.createElement('i');
    sun.className = n >= 108 ? 's3' : n > 12 ? 's2' : n > 0 ? 's1' : 's0';
    cell.title = String(n);
    cell.append(sun, document.createTextNode(String(d)));
    box.append(cell);
  }
  $('calSub').textContent = ofN(practised, upTo) + ' ' + t('daysWord');
  $('calNext').disabled = calMonth >= 0;
}
$('calPrev').addEventListener('click', () => { calMonth -= 1; renderCalendar(store.get('days', {})); });
$('calNext').addEventListener('click', () => { if (calMonth < 0) { calMonth += 1; renderCalendar(store.get('days', {})); } });

// The streak card, every milestone (reached ones lit), and the one nearest to come with its progress.
function renderMilestones(days, today) {
  const streak = currentStreak(), total = Object.values(days).reduce((a, b) => a + b, 0);
  const reached = store.get('milestones', []);
  const box = $('badges');
  box.textContent = '';
  for (const [id] of MILESTONES) {
    const n = Number(id.replace(/\D/g, ''));
    const b = document.createElement('div');
    b.className = `badge${reached.includes(id) ? '' : ' locked'}`;
    const disc = document.createElement('b'); disc.textContent = n.toLocaleString('en-IN');
    b.append(disc, document.createTextNode(milestoneLabel(id)));
    box.append(b);
  }
  // the nearest milestone to come, in days at the recent pace
  const recent = Object.entries(days).filter(([k]) => k >= dayKey(new Date(Date.now() - 13 * 864e5)));
  const pace = Math.max(1, recent.reduce((a, [, v]) => a + v, 0) / 14);
  let next = null;
  for (const [id] of MILESTONES) {
    if (reached.includes(id) || id.startsWith('day') || id.startsWith('rath')) continue;
    const n = Number(id.replace(/\D/g, ''));
    const have = id.startsWith('streak') ? streak : total;
    const daysTo = id.startsWith('streak') ? n - streak : Math.ceil((n - total) / pace);
    if (!next || daysTo < next.daysTo) next = { id, n, have, daysTo };
  }
  $('nextMs').hidden = !next;
  if (next) {
    $('nextName').textContent = `${t('nextMs')}: ${milestoneLabel(next.id)}`;
    $('nextNums').textContent = `${next.have.toLocaleString('en-IN')} / ${next.n.toLocaleString('en-IN')}`;
    $('nextFill').style.width = `${Math.min(100, (next.have / next.n) * 100)}%`;
    $('nextHow').textContent = next.id.startsWith('streak')
      ? moreDays(next.daysTo)
      : t('msAboutDays').replace('{n}', next.daysTo).replace('{p}', Math.round(pace));
  }
  // streak card
  // streak card: the streak from 3 days on, otherwise the days this month; the best streak stays on show
  const sInfo = currentStreakOf(days), month = monthDays(days), best = bestStreak(days);
  $('streakCard').hidden = streak < 3 && month < 2;
  $('streakBig').textContent = streak >= 3 ? t('streakDays').replace('{n}', streak) : t('monthDays').replace('{n}', month);
  $('streakLine').textContent = streak < 3 ? t(today ? 'streakGood' : best >= 3 ? 'streakNew' : 'streakKeep')
    : !today ? t(sInfo.restYesterday ? 'streakRested' : 'streakKeep')
    : next && next.id.startsWith('streak') ? moreDays(next.daysTo) + ` · ${milestoneLabel(next.id)}` : t('streakGood');
  $('streakBest').hidden = !(best >= 3 && best > streak);
  $('streakBest').textContent = t('streakBest').replace('{n}', best);
}
const moreDays = (n) => (n === 1 ? t('msMoreDay') : t('msMoreDays').replace('{n}', n));
const milestoneLabel = (id) => {
  const n = Number(id.replace(/\D/g, '')).toLocaleString('en-IN');
  if (id.startsWith('rath')) return t('msLblRath');
  return t(id.startsWith('streak') ? 'msLblStreak' : id.startsWith('day') ? 'msLblDay' : 'msLblTotal').replace('{n}', n);
};

// ---------- milestones ----------
// Reached once per person and celebrated on the done screen and the share card. When the list is
// first made (an update, or a restored file), what was already reached is noted without a celebration.
const MILESTONES = [
  ['total108', (m) => m.total >= 108], ['streak7', (m) => m.streak >= 7], ['streak21', (m) => m.streak >= 21],
  ['day108', (m) => m.today >= 108], ['total1008', (m) => m.total >= 1008], ['streak108', (m) => m.streak >= 108],
  ['total10008', (m) => m.total >= 10008], ['rath108', (m) => m.rath >= 108],
];
const MILESTONE_IDS = new Set(MILESTONES.map(([id]) => id));
function milestoneText(id) {
  const n = Number(id.replace(/\D/g, ''));
  if (id.startsWith('day')) return t('msDay').replace('{n}', n);
  if (id.startsWith('rath')) return t('msRath');
  return t(id.startsWith('streak') ? 'msStreak' : 'msTotal').replace('{n}', n.toLocaleString('en-IN'));
}
function newMilestones() {
  const days = store.get('days', {});
  const m = { today: days[dayKey()] || 0, total: Object.values(days).reduce((a, b) => a + b, 0), streak: currentStreak(), rath: rathBest(days) };
  const had = store.get('milestones', null);
  const now = MILESTONES.filter(([, ok]) => ok(m)).map(([id]) => id);
  store.set('milestones', [...new Set([...(had || []), ...now])]);
  return had ? now.filter((id) => !had.includes(id)) : [];
}
$('shareBtn').addEventListener('click', () => {
  if (!doneSession) return;
  shareCard(buildShareCard(doneSession), t('shareText').replace('{n}', doneSession.n));
});
$('doneClose').addEventListener('click', () => { $('done').hidden = true; $('idle').hidden = false; });

const setsDone = () => Math.min(sets.ends.length - 1, sets.ends.filter((e) => e <= sessionCount).length);
function showSetLabel() {
  $('setLabel').hidden = !sets;
  if (sets) $('setLabel').textContent = t('setOf').replace('{k}', setsDone() + 1).replace('{n}', sets.ends.length);
}
// Rest between sets: the camera stays on, nothing is counted, and the practice does not finish by itself.
// Breathing in the rest. "Calm": in 3 s, out 4 s, to bring the breath down after a set.
// A new breath only starts if it ends before the ten-second call; until then, and after, the person just sits.
const BREATH = { calm: [['in', 3000], ['out', 4000]] };
// "Bhastrika": rounds of 15 quick bellows breaths, about one a second, following the circle and a soft
// tick, with normal breathing between rounds. At most two rounds, and only those that end before the call.
const BH_BREATHS = 15, BH_BEAT = 1000, BH_ROUND = BH_BREATHS * BH_BEAT, BH_GAP = 10000;
let tickCtx = null;
function tick() {
  try {
    tickCtx ||= new AudioContext();
    if (tickCtx.state === 'suspended') tickCtx.resume();
    const o = tickCtx.createOscillator(), g = tickCtx.createGain(), t0 = tickCtx.currentTime;
    o.frequency.value = 880; g.gain.setValueAtTime(0.12, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.08);
    o.connect(g).connect(tickCtx.destination); o.start(t0); o.stop(t0 + 0.09);
  } catch { /* no sound: the circle still shows the beat */ }
}
function bhastrikaFrame(now) {
  if (now < sets.breathFrom) return;
  const at = now - sets.breathFrom, r = Math.floor(at / (BH_ROUND + BH_GAP)), inRound = at - r * (BH_ROUND + BH_GAP);
  const fits = r < 2 && sets.breathFrom + r * (BH_ROUND + BH_GAP) + BH_ROUND <= sets.restUntil - 11000;
  if (fits && inRound < BH_ROUND) {
    const beat = Math.floor(inRound / BH_BEAT), x = (inRound % BH_BEAT) / BH_BEAT;
    $('restCircle').style.transform = `scale(${(0.62 + 0.38 * Math.sin(Math.PI * x)).toFixed(3)})`;
    const key = `bh${r}:${beat}`;
    if (key !== sets.phase) {
      if (beat === 0) say(t('bhBegin'), true);
      $('restBreath').textContent = `${t('bhastrika')} · ${beat + 1}/${BH_BREATHS}`;
      sets.phase = key; tick();
    }
    return;
  }
  $('restCircle').style.transform = 'scale(0.62)';
  // between rounds and after the last one: breathe normally (said once after each round)
  const key = `bhn${r}`;
  if (key !== sets.phase) {
    const afterRound = sets.phase.startsWith('bh') && !sets.phase.startsWith('bhn');
    if (afterRound) say(t('bhNormal'), true);
    sets.phase = key;
    $('restBreath').textContent = t(afterRound || r > 0 ? 'bhNormal' : 'restSit');
  }
}
function breatheFrame(now) {
  if (sets.style === 'bhastrika') { bhastrikaFrame(now); return; }
  const plan = BREATH[sets.style];
  if (!plan || now < sets.breathFrom) return;
  const cycle = plan.reduce((a, p) => a + p[1], 0);
  const n = Math.floor((now - sets.breathFrom) / cycle);
  const cycleStart = sets.breathFrom + n * cycle;
  if (sets.restUntil - cycleStart < cycle + 11000) {
    // no room for another full breath: settle and wait for the call
    $('restCircle').style.transform = 'scale(0.62)';
    if (sets.phase !== 'end') { sets.phase = 'end'; $('restBreath').textContent = t('restSit'); }
    return;
  }
  let at = now - cycleStart, phase = plan[0][0], into = 0, len = plan[0][1];
  for (const [name, ms] of plan) { if (at < ms) { phase = name; into = at; len = ms; break; } at -= ms; }
  const x = into / len, ease = x * x * (3 - 2 * x);
  const size = phase === 'in' ? ease : phase === 'hold' ? 1 : 1 - ease;
  $('restCircle').style.transform = `scale(${(0.62 + 0.38 * size).toFixed(3)})`;
  const key = `${n}:${phase}`;
  if (key !== sets.phase) {
    sets.phase = key;
    $('restBreath').textContent = t(phase);
    say(t(phase), true);
  }
}
function restFrame(now, W, H) {
  vctx.save();
  if (mirror) { vctx.translate(W, 0); vctx.scale(-1, 1); }
  vctx.drawImage(cam, 0, 0, W, H);
  vctx.restore();
  if (sets.style !== 'free' && sets.breathFrom === Infinity) watchSeated(now);
  restTick(now);
}
// During a rest with breathing chosen, the camera looks about three times a second whether the person
// is sitting. Breathing guidance starts after 2 s seated, if at least 15 s of rest are left; until then
// (or if they never sit) the rest just counts down.
function watchSeated(now) {
  if (now - sets.lookAt < 330 || !landmarker) return;
  sets.lookAt = now;
  let lm = null;
  try { const res = landmarker.detectForVideo(cam, now); lm = res.landmarks && res.landmarks[0]; } catch { return; }
  logFrame(now, lm, { stage: isSeated(lm) ? 'seated' : 'rest', step: 0 }, cam.videoWidth / Math.max(1, cam.videoHeight), true);
  if (!isSeated(lm)) { sets.seatedSince = 0; return; }
  if (!sets.seatedSince) sets.seatedSince = now;
  if (now - sets.seatedSince >= 2000 && now >= sets.sitFrom && sets.restUntil - now >= 15000) sets.breathFrom = now;
}
// Sitting, seen from the side: the hips have come down to knee level (cross-legged or kneeling), the
// feet are not far below the hips, and the back is upright.
function isSeated(lm) {
  if (!lm) return false;
  const ok = (i) => lm[i] && lm[i].visibility > 0.5;
  const avg = (ids) => { const v = ids.filter(ok); return v.length ? v.reduce((a, i) => a + lm[i].y, 0) / v.length : null; };
  const sh = avg([11, 12]), hip = avg([23, 24]), knee = avg([25, 26]), ankle = avg([27, 28]);
  if (sh === null || hip === null || knee === null) return false;
  const torso = hip - sh;
  if (torso < 0.05) return false;                       // lying down or bent over
  if (knee - hip > 0.45 * torso) return false;           // knees well below the hips: standing
  if (ankle !== null && ankle - hip > 0.6 * torso) return false;
  return true;
}
// The rest timer and its voice. Runs from the camera loop, and from a plain timer when the app is
// in the background, so the rest keeps going and the voice still calls the next set.
function restTick(now) {
  lastSeenAt = lastActiveAt = now;
  const left = sets.restUntil - now;
  if (left > 0) {
    $('restTime').textContent = Math.ceil(left / 1000);
    breatheFrame(now);
    if (!sets.said10 && left <= 10500 && sets.restMs > 15000) { sets.said10 = true; say(t('rest10'), true); }
    return;
  }
  if (sess) sess.restMs += Math.max(0, now - sets.restStart);
  sets.restUntil = 0; sets.said10 = false; sets.phase = '';
  if (tickCtx && tickCtx.state === 'running') tickCtx.suspend().catch(() => {});   // let the audio output sleep again
  $('restBox').hidden = true; $('hint').style.visibility = '';
  counter.recalibrate();                  // "Begin" is spoken once the person is standing still again
  Object.assign(voiceState, { stage: 'stand', stageAt: now, target: 0 });
  say(setNextLine(STR, lang, setsDone() + 1), true);
  showSetLabel();
}
$('restBox').addEventListener('click', () => { if (sets && sets.restUntil) sets.restUntil = performance.now(); });

// Standing facing the phone: after a few seconds a short video shows how to turn side-on, over the
// camera picture. The camera keeps watching, and the video goes away once the person has turned.
const turnVid = $('turnVid');
// the woman or the man turns, as chosen for this person in Profile (the same choice as the share card)
function setTurnVideo() {
  const src = $('cardPic').value === 'woman' ? './video/turn-sideways-woman.mp4' : './video/turn-sideways.mp4';
  if (turnVid.getAttribute('src') !== src) { turnVidOk = false; turnVid.setAttribute('src', src); turnVid.load(); }
}
// Whether the video file is there: known once it has loaded. A phone unloads a hidden, paused video, so
// after the first showing readyState drops back; that must not stop the second showing (log of 12 Dec).
let turnSince = 0, notTurnSince = 0, turnVidOk = turnVid.readyState >= 2;
turnVid.addEventListener('loadeddata', () => { turnVidOk = true; });
turnVid.addEventListener('error', () => { turnVidOk = false; });
function turnVideo(facing, now) {
  if (facing) { notTurnSince = 0; if (!turnSince) turnSince = now; } else { turnSince = 0; if (!notTurnSince) notTurnSince = now; }
  const ready = turnVidOk || (turnVid.readyState >= 2 && !turnVid.error);
  const show = ready && (turnVid.hidden ? facing && now - turnSince > 2500 : !(notTurnSince && now - notTurnSince > 1000));
  if (show && turnVid.hidden) {
    turnVid.hidden = false;
    if (turnVid.readyState < 2) turnVid.load(); else turnVid.currentTime = 0;
    turnVid.play().catch((e) => logEvent('turnVideoError', String(e)));
    logEvent('turnVideo', 1);
  }
  else if (!show && !turnVid.hidden) { turnVid.hidden = true; turnVid.pause(); }
}
function setCount(n) {
  sessionCount = Math.max(0, n);
  counter.count = sessionCount;
  $('count').textContent = sessionCount;
  saveDraft();
}

function loop(now) {
  if (!running) return;
  requestAnimationFrame(loop);
  if (awayAt || resuming) return;     // paused while the app is in the background
  const gap = lastLoopAt ? now - lastLoopAt : 0;
  if (gap > 3000 && !(sets && sets.restUntil)) {
    // frames stopped for a while (the phone held the app, or a slow first frame): that time does
    // not count as "away"; a long stop without a pause signal is treated like a pause
    lastSeenAt += gap; lastActiveAt += gap;
    if (gap > 10000) {
      graceUntil = now + 30000;
      counter.recalibrate();
      Object.assign(voiceState, { stage: 'stand', stageAt: now, target: 0 });
    }
  }
  lastLoopAt = now;
  if (cam.readyState < 2 || now - lastDetect < 66) return;
  lastDetect = now;
  const W = cam.videoWidth, H = cam.videoHeight;
  if (!W || !H) return;
  if (view.width !== W) { view.width = W; view.height = H; }
  if (finishAt && now > finishAt && !clips.busy) { stop(true); return; }
  if (sets && sets.restUntil) { restFrame(now, W, H); return; }
  let lm = null;
  try {
    const t0 = performance.now();
    measureLight(now);
    let input = cam;
    const gain = light < DIM ? Math.min(3, 110 / Math.max(light, 15)) : 1;
    if (smallInput || gain > 1) {
      const w = smallInput ? W >> 1 : W, h = smallInput ? H >> 1 : H;
      if (small.width !== w || small.height !== h) { small.width = w; small.height = h; }
      sctx.filter = gain > 1 ? `brightness(${gain.toFixed(2)})` : 'none';
      sctx.drawImage(cam, 0, 0, w, h);
      input = small;
    }
    const res = landmarker.detectForVideo(input, now);
    // before counting starts: the person standing in full view; after: stay with that person
    const pick = pickPerson(res.landmarks, followed, now, counter.calibrated);
    lm = pick.lm;
    followed = pick.centre;
    if (lm) followedAt = now;
    // out of view for a while: look for them afresh, but keep remembering where the others are
    else if (followed && Number.isFinite(followed.x) && now - followedAt > (counter.calibrated ? 8000 : 3000)) followed = { others: followed.others || [] };
    const dt = performance.now() - t0;
    inferN += 1;
    if (inferN > 5) inferMs += (dt - inferMs) / Math.min(inferN - 5, 30);
    if (modelKind === 'full' && inferN > 45 && inferMs > SLOW_MS && !switching) {
      switching = true;
      store.set('slowPhone', Number(store.get('slowPhone', 0)) + 1);
      loadModel('lite').catch((e) => console.error(e)).finally(() => { switching = false; });
    }
    if (modelKind === 'lite' && inferN > 30 && inferMs > VERY_SLOW_MS) {
      // first look for one person only, then shrink the picture
      if (!onePerson) { onePerson = true; landmarker.setOptions({ numPoses: 1 }).catch((e) => console.error(e)); inferN = 6; }
      else if (!smallInput) { smallInput = true; inferN = 6; }
    }
  } catch (e) { console.error(e); }
  const out = counter.update(lm || null, now, W / H);
  logFrame(now, lm, out, W / H);
  turnVideo(out.stage === 'turn', now);
  if (out.calibrated && lm && sess && $('formTips').checked) coach.frame(lm, out.step, W / H, counter.H);

  vctx.save();
  if (mirror) { vctx.translate(W, 0); vctx.scale(-1, 1); }
  vctx.drawImage(cam, 0, 0, W, H);
  if (lm) {
    vctx.strokeStyle = '#F5A623'; vctx.lineWidth = Math.max(3, W / 160); vctx.lineCap = 'round';
    for (const [a, b] of LINKS) {
      if (lm[a].visibility < 0.5 || lm[b].visibility < 0.5) continue;
      vctx.beginPath(); vctx.moveTo(lm[a].x * W, lm[a].y * H); vctx.lineTo(lm[b].x * W, lm[b].y * H); vctx.stroke();
    }
  }
  vctx.restore();
  if (!out.calibrated) {
    // a dashed frame showing where the whole body should fit before counting starts
    vctx.save();
    vctx.strokeStyle = 'rgba(255,255,255,.85)'; vctx.lineWidth = Math.max(2, W / 240); vctx.setLineDash([W / 40, W / 40]);
    vctx.strokeRect(W * 0.08, H * 0.05, W * 0.84, H * 0.8);
    vctx.restore();
  }

  // step guide below the picture: the figure and name of the next step; the dots show the steps recognised
  if (out.calibrated && out.visible && out.stage !== 'turn' && !finishAt) {
    const target = out.next;
    const info = POSE_INFO[target - 1];
    const name = lang === 'en' ? info.en : info.dev;
    const phase = (now % 1700) / 1700;
    drawFigure(gctx, lerpPose(POSES[out.step - 1], POSES[target - 1], phase / 0.55), guide.width, guide.height);
    if ($('guidePanel').hidden) $('guidePanel').hidden = false;
    put($('guideStep'), `${target} / 12`);
    put($('guideName'), name);
    put($('guideBreath'), t(info.breath));
    const dir = (mirror ? -1 : 1) * (out.facing || 1);
    const flip = dir < 0 ? 'scaleX(-1)' : '';
    if (guide.style.transform !== flip) guide.style.transform = flip;
    if (now > noticeUntil) put($('hint'), `${target}. ${name} · ${t(info.breath)}`);
    [...dots.children].forEach((d) => { const n = Number(d.dataset.step); const c = out.seen[n] ? 'on' : (n === target ? 'next' : ''); if (d.className !== c) d.className = c; });
  } else {
    if (!$('guidePanel').hidden) $('guidePanel').hidden = true;
    // only setup messages are shown here; while the person is walking to or from the phone the last one stays
    const setup = ['far', 'near', 'fwd', 'bwd', 'stand', 'calibrating', 'turn', 'lost'].includes(out.stage);
    $('view').parentElement.classList.toggle('seen', out.stage === 'calibrating');
    if (setup && (now > noticeUntil || out.stage === 'turn')) put($('hint'), t(out.stage));
    else if (!out.calibrated && now > noticeUntil) put($('hint'), t('stand'));
    if (out.stage === 'turn') [...dots.children].forEach((d) => { d.className = ''; });
  }
  if (out.rejected) {
    if (sess) { sess.rej += 1; sess.rejMs += out.rejectMs || 0; }
    const why = rejectText(out.reject);
    logEvent('missed', { why: out.reject, text: why });
    if (sess) (sess.missedRounds ||= []).push({ round: sess.rounds + sess.rej, why });
    noticeUntil = now + 4000;
    $('hint').textContent = `${t('notCountedShort')}: ${why}`;
    // stood up part-way: say so, and where to start again
    say(t(out.reject && out.reject.why === 'stood' ? 'vRoundMissed' : 'vNotCounted'), true); voiceState.importantAt = now; voiceState.afterImportant = true;
    if (navigator.vibrate) navigator.vibrate([40, 60, 40]);
  }

  // ----- voice guidance -----
  // "Begin" waits until the person stands side-on: measuring can finish while they are turning to face
  // the phone (the side-on/facing judgement needs a moment), and "Begin" followed at once by "Stand
  // sideways" confuses (log of 12 Dec). So it is said 0.7 s after measuring, once they are not facing.
  if (out.calibSeq !== voiceState.calibSeq && out.calibrated && !voiceState.beginAt) voiceState.beginAt = now;
  if (voiceState.beginAt && (!out.calibrated || out.calibSeq === voiceState.calibSeq)) voiceState.beginAt = 0;
  if (voiceState.beginAt && now - voiceState.beginAt >= 700 && out.stage !== 'turn' && out.visible) {
    voiceState.beginAt = 0;
    voiceState.calibSeq = out.calibSeq;
    // a fresh start (also each new set): the round begins again in prayer pose
    voiceState.stage = 'ok'; voiceState.target = 0; voiceState.prayerOk = false;
    say(t('begin'), true); voiceState.importantAt = now; voiceState.afterImportant = true;
    if ($('mantra').checked) chantSoon(sessionCount, lm);
  }
  // pose lines and the rest only once "Begin" has been said for this measuring
  const tracking = out.calibrated && out.visible && out.stage !== 'turn' && !voiceState.beginAt && out.calibSeq === voiceState.calibSeq;
  if (!tracking) {
    // walked off or turned away after the mantra: that round was not done, the name is said again
    if ((out.stage === 'lost' || out.stage === 'turn') && voiceState.chantN === sessionCount && now - voiceState.chantAt > 3000) voiceState.chantMoved = true;
    let stage = out.stage;
    // Setting up (before counting starts): a hand or leg in view is not the whole body, so "I cannot see
    // your whole body" is said 3 s after the body was last seen in full, and every 15 s after that.
    const setup = !out.calibrated;
    if (setup && STAGE_VOICE[stage]) {
      setupHist.push([now, stage]);
      while (setupHist.length && now - setupHist[0][0] > 3000) setupHist.shift();
      // the readings keep switching (lost, stand, far…) so none lasts long enough to be said: after 6 s of
      // silence the one seen most in the last 3 s is said
      if (now - Math.max(voiceState.stageAt, startedAt) >= 6000 && now - voiceState.pendAt < 1500) {
        const n = {}; for (const [, st] of setupHist) n[st] = (n[st] || 0) + 1;
        const most = Object.keys(n).sort((a, b) => n[b] - n[a])[0];
        if (most) { stage = most; voiceState.pend = most; voiceState.pendAt = now - 1500; }
      }
    }
    const key = STAGE_VOICE[stage];
    const every = stage === 'lost' ? (setup ? 15000 : 20000) : 8000;
    const settled = stage !== 'lost' || (setup ? now - bodyAt > 3000 : now - lastSeenAt > 4000);
    // a setup line is spoken only when its stage has lasted 1.5 s, and a different line no sooner than
    // 4 s after the last one, so someone standing at the edge of a limit doesn't hear two lines flip back and forth
    if (stage !== voiceState.pend) { voiceState.pend = stage; voiceState.pendAt = now; }
    const stable = now - voiceState.pendAt >= 1500;
    const changed = voiceState.stage !== stage && now - voiceState.stageAt >= 4000;
    if (key && settled && stable && (changed || now - voiceState.stageAt > every)) {
      voiceState.stage = stage; voiceState.stageAt = now; voiceState.target = 0;
      say(t(key), true);
    }
  } else {
    voiceState.stage = 'ok';
    // A round begins in prayer pose: someone standing with hands down (after a rest, or at the start)
    // first hears "Prayer pose"; "Raised arms" follows once the hands come to the chest or go up.
    let cue = out.next;
    if (cue === 2 && !voiceState.prayerOk) {
      if (handsLevel(lm) === 'down') cue = 1; else voiceState.prayerOk = true;
    }
    // The mantra belongs to the round it was said for: if that round was not completed (missed, stood up,
    // walked off), the same name is said again when the person starts again in prayer pose. Not on the
    // frame a round is counted: the round is back at step 1 there too, and the count says the next name.
    if (voiceState.chantN === sessionCount && out.step >= 3) voiceState.chantMoved = true;
    if (voiceState.chantMoved && out.step === 1 && !out.counted && voiceState.chantN === sessionCount && voiceState.chantWait === null && $('mantra').checked) {
      voiceState.chantMoved = false; voiceState.chantWait = sessionCount; voiceState.prayerOk = false;
    }
    // the mantra waits for prayer pose too; it comes before "Raised arms"
    if (voiceState.chantWait !== null && handsLevel(lm) !== 'down') {
      chantName(voiceState.chantWait); voiceState.chantWait = null;
      voiceState.importantAt = now; voiceState.afterImportant = true;
    }
    // "Raised arms" is not named before the mantra has been said
    if (cue === 2 && voiceState.chantWait !== null) cue = 1;
    if (out.next !== 2) voiceState.prayerOk = false;
    const cueKey = cue === 1 && out.next === 2 ? -1 : cue;
    // the same line twice within 4 s (the step can flicker at a round's start) is said once
    const cueText = spokenPose(cue);
    const repeat = cueText === voiceState.cueText && now - voiceState.cueAt < 4000;
    if (fullVoice() && !finishAt && cueKey !== voiceState.target && !out.counted && repeat) voiceState.target = cueKey;
    if (fullVoice() && !finishAt && cueKey !== voiceState.target && !out.counted) {
      voiceState.target = cueKey; voiceState.cueText = cueText; voiceState.cueAt = now;
      // let a count, "Begin" or mantra that was just spoken finish before naming the next pose;
      // after that, each new pose name replaces the previous one so the voice never falls behind
      const wait = voiceState.afterImportant && now - voiceState.importantAt < 4000;
      voiceState.afterImportant = false;
      say(spokenPose(cue), wait ? false : 'soft');   // soft: a nearly finished word is not cut off
    }
  }

  // ----- hands-free finish -----
  if (out.visible) lastSeenAt = bodyAt = now;
  if (out.step !== lastStep || out.counted) { lastStep = out.step; lastActiveAt = now; }
  // Someone close to the phone (only a leg or a hand in view, e.g. turning the volume up) is still
  // here: the session does not end while any part of a body is seen, for up to 3 minutes at a time.
  if (!out.visible && partlySeen(lm)) {
    if (!nearSince) nearSince = now;
    if (now - nearSince < NEAR_LIMIT) { lastSeenAt = Math.max(lastSeenAt, now); lastActiveAt = Math.max(lastActiveAt, now); }
  } else nearSince = 0;
  // While a set or the day's target is still unfinished, the app is patient: catching breath before a
  // set, drinking water. A gentle reminder after 45 s of standing and then every minute; the practice ends
  // only after 3 minutes of standing still or a minute out of view. Once all is done, it ends quickly.
  const waiting = sessionTarget > 0 && sessionCount < sessionTarget;
  if (waiting && out.visible && now - lastActiveAt > 45000 && now - Math.max(waitSaidAt, lastActiveAt + 45000 - 60000) >= 60000 && !finishAt) {
    waitSaidAt = now; say(t('vReady'), true);
  }
  if ($('autoFinish').checked && sessionCount > 0 && now > graceUntil && (now - lastSeenAt > (waiting ? 60000 : 10000) || now - lastActiveAt > (waiting ? 180000 : 45000))) { stop(true); return; }
  // started but never practised (phone left on, person walked off): close after a minute with
  // nobody in view, or three minutes with no pose, so the camera does not run on
  if ($('autoFinish').checked && sessionCount === 0 && now > graceUntil && (now - lastSeenAt > 60000 || now - lastActiveAt > 180000)) { stop(false); return; }
  if (sessionCount === 0 && now - Math.max(lastSeenAt, startedAt) > 300000) { stop(false); return; }
  if ($('optNumbers').checked) {
    const f = out.feat;
    $('tuneBox').hidden = false;
    $('tuneBox').textContent = `${modelKind}${smallInput ? ' small' : ''} ${inferMs.toFixed(0)}ms\nstep ${out.step} ${out.front ? 'front' : 'side'}\nh ${f.h.toFixed(2)}  k ${f.k.toFixed(2)}\nraise ${f.raise.toFixed(2)}\nfeet ${f.sep.toFixed(2)}\nreach ${f.reach.toFixed(2)}`;
  } else $('tuneBox').hidden = true;

  if (out.counted) logEvent('count', sessionCount + 1);
  if (out.counted) {
    if (sess && out.round) {
      sess.ms += out.round.ms;
      sess.rounds += 1;
      for (let i = 1; i <= 12; i++) if (out.round.seen[i]) sess.steps[i - 1] += 1;
    }
    sessionCount = out.count;
    $('count').textContent = sessionCount;
    saveDraft();
    say(String(sessionCount), true);
    const tip = coach.endRound();
    if (tip && $('formTips').checked) { tipQueued = tip; } voiceState.importantAt = now; voiceState.afterImportant = true; voiceState.target = 0;
    if (fullVoice() && out.round) {
      const missed = TRACKED_STEPS.find((step) => !out.round.seen[step]);
      if (missed) say(missedLine(STR, lang, POSE_INFO[missed - 1]), false);
    }
    if (navigator.vibrate) navigator.vibrate(60);
    // a set ends when the count reaches OR passes its end (a manual +1 can step over the exact number)
    if (sets && sets.next < sets.ends.length && sessionCount >= sets.ends[sets.next]) {
      while (sets.next < sets.ends.length - 1 && sessionCount >= sets.ends[sets.next + 1]) sets.next += 1;
      const k = sets.next + 1;
      sets.next = k;
      if (k >= sets.ends.length) {
        // last set: no next step is announced; the count is heard, then the practice finishes
        finishAt = now + 1800;
        noticeUntil = now + 4000; $('hint').textContent = t('done');
        $('guidePanel').hidden = true;
      }
      else {
        sets.restUntil = now + sets.restMs; sets.restStart = now; sets.phase = '';
        $('restNext').textContent = t('restNext').replace('{k}', k + 1).replace('{n}', sets.ends.length)
          .replace('{r}', sets.ends[k] - sets.ends[k - 1]);
        say(setDoneLine(STR, lang, k, sets.restMs / 1000), false);
        // pranayama: first the "sit down" instruction, then breathing begins once that has been said
        sets.style = sets.restMs >= 45000 ? $('restStyle').value : 'free';
        if (sets.style !== 'free') say(t('sitPranayam'), false);
        // breathing starts once the person has sat for 2 s (and the "sit" line has been said)
        sets.breathFrom = Infinity; sets.sitFrom = now + 6000; sets.seatedSince = 0; sets.lookAt = 0;
        $('restCircle').parentElement.style.visibility = sets.style === 'free' ? 'hidden' : '';
        $('restBreath').textContent = t(sets.style === 'free' ? 'restFree' : 'restSit');
        $('restTime').textContent = sets.restMs / 1000;
        $('restBox').hidden = false; $('guidePanel').hidden = true; $('hint').style.visibility = 'hidden';
      }
    } else if (sessionTarget && sessionCount >= sessionTarget && !targetSaid) { targetSaid = true; noticeUntil = now + 4000; $('hint').textContent = t('done'); say(t('done'), false); }
    else if ($('mantra').checked) chantSoon(sessionCount, lm);
    // a form tip comes after the count and the mantra, at most one a round
    if (tipQueued) { say(t(`ft_${tipQueued}`), false); tipQueued = ''; }
  }
}

$('start').addEventListener('click', start);
$('stop').addEventListener('click', () => stop(false));
$('plus').addEventListener('click', () => setCount(sessionCount + 1));
$('minus').addEventListener('click', () => setCount(sessionCount - 1));
// Leaving the app (home button, a call) pauses practice instead of ending it: the camera is let go,
// a rest keeps counting down with its voice, and coming back carries on. Away for over five
// minutes ends the session as usual.
let awayAt = 0, resuming = false, graceUntil = 0;
const AWAY_LIMIT = 300000;   // away up to 5 minutes = paused; longer ends the session
setInterval(() => { if (running && awayAt && sets && sets.restUntil) restTick(performance.now()); }, 500);
async function comeBack() {
  const now = performance.now();
  const away = now - awayAt;
  awayAt = 0;
  if (away > AWAY_LIMIT) { stop(false); return; }
  resuming = true;
  // time to get back on the mat before "walked away" can finish the practice
  lastSeenAt = lastActiveAt = bodyAt = now; graceUntil = now + 30000;
  // the app can be paused again while the camera reopens: then this stream must not stay on
  const stillHere = () => running && !awayAt;
  try {
    const st = await openCamera();
    if (!stillHere()) { st.getTracks().forEach((tr) => tr.stop()); resuming = false; return; }
    stream = st;
    cam.srcObject = stream;
    await cam.play();
  } catch (e) { console.error(e); resuming = false; if (stillHere()) stop(false); return; }
  if (!stillHere()) { resuming = false; return; }       // goAway() already released the camera
  try { if (navigator.wakeLock) wakeLock = await navigator.wakeLock.request('screen'); } catch { /* optional */ }
  lastSeenAt = lastActiveAt = performance.now();
  resuming = false;
  if (!(sets && sets.restUntil)) {
    // a round broken by the pause starts again from standing still
    counter.recalibrate();
    Object.assign(voiceState, { stage: 'stand', stageAt: lastSeenAt, target: 0 });
  }
}
function goAway() {
  if (!running || awayAt) return;
  awayAt = performance.now();
  saveDraft();
  if (stream) { stream.getTracks().forEach((x) => x.stop()); stream = null; }
  if (wakeLock) { try { wakeLock.release(); } catch { /* ignore */ } wakeLock = null; }
}
function returnHere() { if (running && awayAt) comeBack(); }
// The Android app calls these when it goes to the background and comes back; the page's own
// visibility events do not always fire inside the app.
window.appPaused = goAway;
window.appResumed = returnHere;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) goAway(); else returnHere();
  if (!document.hidden) refreshScreens();
});

// Keeps "today", the streak and the insights current when the app is reopened or the date changes,
// without the user having to switch tabs or restart the app.
let shownDay = dayKey();
function refreshScreens() {
  renderBackupCard();
  shownDay = dayKey();
  if (running) return;
  renderProgress();
  renderLastSummary();
}
window.addEventListener('focus', refreshScreens);
window.addEventListener('pageshow', refreshScreens);
setInterval(() => { if (dayKey() !== shownDay) refreshScreens(); }, 30000);

// ---------- settings ----------
$('lang').value = lang;
$('lang').addEventListener('change', () => { lang = $('lang').value; store.set('lang', lang); applyLang(); syncReminder(); });
const CHECKS = [['optNumbers', false], ['mantra', false], ['autoFinish', true], ['formTips', true], ['practiceLog', false], ['weekly', true]];
// Rest between sets: quick choices (60 s recommended) plus "Your own…", any time from 10 s to 10 minutes.
// A chosen own time is kept as an extra choice in the list.
const REST_FIXED = ['30', '60', '90', '120'];
function restOption(v) {
  const sel = $('setRest');
  [...sel.options].filter((o) => o.dataset.own).forEach((o) => o.remove());
  if (v && !REST_FIXED.includes(String(v)) && v !== 'own') {
    const o = new Option('', String(v)); o.dataset.own = '1';
    sel.insertBefore(o, sel.querySelector('option[value="own"]'));
  }
  renderRestOptions();
}
function renderRestOptions() {
  for (const o of $('setRest').options) {
    if (o.value === 'own') o.textContent = t('restOwnPick');
    else o.textContent = `${o.value} ${t('secShort')}${o.value === '60' ? ` (${t('recommended')})` : ''}`;
  }
}
// breathing guidance in the rest needs 45 s or more: say so instead of leaving it out silently
function showRestShort() {
  const short = Number($('setRest').value) < 45 && $('restStyle').value !== 'free' && !!Number($('sets').value);
  $('restShort').hidden = !short;
}
restOption(store.get('setRest', '60'));
let restBefore = $('setRest').value;
$('setRest').addEventListener('focus', () => { restBefore = $('setRest').value; });
$('setRest').addEventListener('change', () => {
  if ($('setRest').value === 'own') {
    $('restOwnRow').hidden = false;
    $('restOwn').value = REST_FIXED.includes(restBefore) ? '' : restBefore;
    $('setRest').value = restBefore;     // stays on the old time until a new one is given
    $('restOwn').focus();
    return;
  }
  restBefore = $('setRest').value;
  $('restOwnRow').hidden = true;
  showRestShort();
});
$('restOwnOk').addEventListener('click', () => {
  const v = Math.round(Number($('restOwn').value) / 5) * 5;
  if (!(v >= 10 && v <= 600)) { $('restOwn').focus(); return; }
  restOption(v);
  $('setRest').value = String(v); restBefore = String(v);
  store.set('setRest', String(v));
  $('restOwnRow').hidden = true;
  showRestShort();
});
$('restStyle').addEventListener('change', showRestShort);
$('sets').addEventListener('change', showRestShort);
const SELECTS = ['facing', 'target', 'strictness', 'weight', 'height', 'theme', 'voiceMode', 'voiceWho', 'restStyle', 'mantraWhen', 'sets', 'setRounds', 'setRest', 'cardPic'];
for (const [id, def] of CHECKS) {
  $(id).checked = store.get(id, def);
  $(id).addEventListener('change', () => store.set(id, $(id).checked));
}
// the old slow choices ("in · hold · out", "in · out") are now the shorter calm breathing
if (['guided', 'gentle'].includes(store.get('restStyle', ''))) store.set('restStyle', 'calm');
for (const id of SELECTS) {
  $(id).value = store.get(id, $(id).value);
  $(id).addEventListener('change', () => store.set(id, $(id).value));
}
$('lens').addEventListener('change', () => store.set('lens', $('lens').value));
setCardPhoto($('cardPic').value); setTurnVideo();
$('cardPic').addEventListener('change', () => { setCardPhoto($('cardPic').value); setTurnVideo(); });
showRestShort();
const showMantraWhen = () => { $('mantraWhenRow').hidden = !$('mantra').checked; };
$('mantra').addEventListener('change', showMantraWhen); showMantraWhen();
$('voiceWho').addEventListener('change', () => sayNow(t('begin'), true));
if (!$('voiceWho').value) { $('voiceWho').value = 'ritu'; store.set('voiceWho', 'ritu'); }  // the male voice was removed
$('sets').addEventListener('change', () => renderPlan());
$('target').addEventListener('change', renderProgress);
$('weight').addEventListener('change', renderProgress);
$('kAdd').addEventListener('click', () => openSettings('weight'));

$('kInfo').addEventListener('click', () => { $('kNote').hidden = !$('kNote').hidden; });

// ---------- practice log (for testing) ----------
// When switched on, the practice keeps the body points the app follows (no picture, no video), ten
// times a second, with what was counted, missed and spoken. Shared as a file from the done screen,
// it lets the session be replayed as a stick figure to check the counting. It is kept only until the
// next practice and never leaves the phone unless shared.
const LOG_POINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];
const LOG_MAX_FRAMES = 18000;            // 30 minutes
function logStart() {
  plog = $('practiceLog').checked
    ? { app: 'suryanamaskar-log', v: 1, started: new Date().toISOString(), lang, points: LOG_POINTS, settings: allSettings(), aspect: 0, frames: [], events: [] }
    : null;
  logLastAt = 0;
}
function logEvent(ev, data) { if (plog && running) plog.events.push([Math.round(performance.now()), ev, data]); }
function logFrame(now, lm, out, aspect) {
  if (!plog || now - logLastAt < 95 || plog.frames.length >= LOG_MAX_FRAMES) return;
  logLastAt = now;
  plog.aspect = Math.round(aspect * 1000) / 1000;
  const f = [Math.round(now), out.stage, out.step, sessionCount];
  for (const i of LOG_POINTS) {
    const p = lm && lm[i];
    f.push(p ? Math.round(p.x * 1000) : -1, p ? Math.round(p.y * 1000) : -1, p ? Math.round((p.visibility ?? 0) * 10) : 0);
  }
  plog.frames.push(f);
}
$('shareLog').addEventListener('click', () => {
  if (!plog || !plog.frames.length) return;
  const d = new Date();
  const name = `suryanamaskar-log-${dayKey()}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}.json`;
  const text = JSON.stringify(plog);
  try {
    if (window.AndroidBridge && window.AndroidBridge.saveFile) { window.AndroidBridge.saveFile(name, text); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch (e) { console.error(e); }
});

// ---------- Health Connect ----------
// Optional, per person (so one person's practice does not land in another's Google Fit): each finished
// practice is written to Health Connect on the phone. The app asks only to write, never to read.
const hcBridge = () => (window.AndroidBridge && typeof window.AndroidBridge.healthStatus === 'function' ? window.AndroidBridge : null);
function initHealth() {
  const b = hcBridge();
  let st = 'none';
  try { st = b ? b.healthStatus() : 'none'; } catch { st = 'none'; }
  $('healthBox').hidden = st === 'none';
  $('hcSave').checked = st === 'available' && store.get('health', false);
  // a permission added in a later version (total calories) may still be missing: say so under the switch
  if ($('hcSave').checked && b && typeof b.healthMissing === 'function') { try { b.healthMissing(); } catch { /* optional */ } }
}
window.onHealthMissing = (n) => {
  if (!(n > 0) || !$('hcSave').checked) return;
  healthWaiting = true;
  $('healthHelp').hidden = false;
  $('healthHelp').querySelector('p').textContent = t('healthMissing');
  $('healthInfo').textContent = '';
};
function toHealth(sn) {
  const b = hcBridge();
  if (!b || !store.get('health', false) || !sn.n) return;
  const end = Date.now(), start = Math.min(sn.t, end - (sn.ms || 0));
  // total = exercise calories + resting calories for the same time (about 1 kcal per kg an hour)
  const total = (sn.kcal || 0) + (Number($('weight').value) || 0) * (end - start) / 3.6e6;
  try { b.healthSave(start, end, sn.kcal || 0, Math.round(total * 10) / 10, `${t('appName')} · ${sn.n}`); } catch { /* Health Connect is optional */ }
}
// granted: allowed or not; info: what happened, shown small when it failed so a screenshot tells why
let healthWaiting = false;
window.onHealth = (granted, info) => {
  store.set('health', !!granted);
  $('hcSave').checked = !!granted;
  if (granted) { healthWaiting = false; $('healthHelp').hidden = true; return; }
  if (info) { healthWaiting = true; $('healthHelp').hidden = false; $('healthInfo').textContent = info; }
};
$('healthOpen').addEventListener('click', () => { const b = hcBridge(); if (b && b.healthOpen) b.healthOpen(); });
// back from Health Connect's settings: if the person allowed it there, tick the box
window.addEventListener('focus', () => { const b = hcBridge(); if (healthWaiting && b && b.healthCheck) b.healthCheck(); });
$('hcSave').addEventListener('change', () => {
  const b = hcBridge();
  if (!$('hcSave').checked) { store.set('health', false); return; }
  $('hcSave').checked = false;           // ticked once Health Connect says yes
  if (b) b.healthAsk();
});
initHealth();

// ---------- family members ----------
const MAX_PEOPLE = 4;
function personName(id) { const p = people.find((x) => x.id === id); return (p && p.name) || t('me'); }
function renderPeople() {
  const sel = $('person');
  sel.textContent = '';
  for (const p of people) sel.append(new Option(personName(p.id), String(p.id)));
  sel.value = String(who);
  $('addPersonRow').hidden = people.length >= MAX_PEOPLE;
  $('removePerson').hidden = people.length < 2;
  $('newPerson').placeholder = t('personName');
  $('renamePerson').value = people.find((x) => x.id === who).name || '';
  $('renamePerson').placeholder = t('me');
}
function renderPersonChip() {
  $('personChip').hidden = people.length < 2;
  $('personChip').textContent = `👤 ${personName(who)}`;
}
// Switching person reloads the app, so every screen and setting is read again for that person.
function switchPerson(id, askWeight = false) {
  if (running) return;
  raw.set('person', id);
  if (askWeight) raw.set('askWeight', true);
  location.reload();
}
$('person').addEventListener('change', () => switchPerson(Number($('person').value)));
$('personChip').addEventListener('click', () => openSettings('person'));
$('addPerson').addEventListener('click', () => {
  const name = $('newPerson').value.trim().slice(0, 20);
  if (!name || people.length >= MAX_PEOPLE) { $('newPerson').focus(); return; }
  const id = Math.max(...people.map((p) => p.id)) + 1;
  people.push({ id, name });
  raw.set('people', people);
  switchPerson(id, true);
});
$('renamePerson').addEventListener('change', () => {
  people.find((x) => x.id === who).name = $('renamePerson').value.trim().slice(0, 20);
  raw.set('people', people);
  renderPeople(); renderPersonChip();
});
// Removing a person (tap twice) deletes only their own progress and choices.
let removeArmed = 0;
$('removePerson').addEventListener('click', () => {
  if (people.length < 2) return;
  if (!removeArmed || Date.now() - removeArmed > 5000) {
    removeArmed = Date.now();
    $('removePerson').textContent = t('removeConfirm').replace('{name}', personName(who));
    setTimeout(() => { if (Date.now() - removeArmed >= 5000) { removeArmed = 0; $('removePerson').textContent = t('removePerson'); } }, 5100);
    return;
  }
  for (const k of PER_PERSON) store.del(k);
  people = people.filter((p) => p.id !== who);
  raw.set('people', people);
  switchPerson(people[0].id);
});

// ---------- settings page (gear icon) ----------
// The phone's back button closes it instead of leaving the app.
function setBackWanted(on) { try { if (window.AndroidBridge && window.AndroidBridge.setBackWanted) window.AndroidBridge.setBackWanted(on); } catch { /* not in the app */ } }
function openSettings(focusId) {
  if (running) return;
  $('settings').hidden = false;
  document.body.classList.add('in-settings');   // the page behind is not drawn while Settings covers it
  $('settings').scrollTop = 0;
  syncBack();
  // the sections start folded; a shortcut to one setting opens its section
  document.querySelectorAll('#settings details.group').forEach((d) => { d.open = !!focusId && d.contains($(focusId)); });
  if (focusId) setTimeout(() => { $(focusId).scrollIntoView({ block: 'center' }); if (focusId === 'weight') $(focusId).focus(); }, 50);
}
function closeSettings() {
  $('settings').hidden = true;
  document.body.classList.remove('in-settings');
  syncBack();
  startAnim();
  disarmClear();
  renderProgress(); renderLastSummary();
}
// The phone's back button: asks before finishing a practice; in the welcome guide goes one page back
// (on the first page it returns to Settings when the guide was opened from there; on the very first
// launch it leaves the app as usual); closes the guided practice and Settings.
function syncBack() {
  const intro = !$('intro').hidden && (introPage > 0 || introFromSettings);
  setBackWanted(running || !$('quitAsk').hidden || intro || !$('guided').hidden || !$('settings').hidden);
}
function askQuit() { $('quitAsk').hidden = false; syncBack(); }
function closeQuit() { $('quitAsk').hidden = true; syncBack(); }
$('quitNo').addEventListener('click', closeQuit);
$('quitYes').addEventListener('click', () => { $('quitAsk').hidden = true; stop(false); syncBack(); });
window.onBack = () => {
  if (!$('quitAsk').hidden) { closeQuit(); return true; }
  if (running) { askQuit(); return true; }
  if (!$('intro').hidden) { if (introPage > 0) showIntro(introPage - 1); else closeIntro(); return true; }
  if (!$('guided').hidden) { closeGuided(); return true; }
  if (!$('settings').hidden) { closeSettings(); return true; }
  return false;
};
$('gear').addEventListener('click', () => openSettings());
$('settingsBack').addEventListener('click', closeSettings);
$('planLine').addEventListener('click', () => openSettings('planRow'));
$('setPlan').addEventListener('click', () => openSettings('planRow'));

// ---------- clear all progress (tap twice) ----------
let clearArmed = 0;
function disarmClear() { clearArmed = 0; $('clearBtn').classList.remove('armed'); $('clearBtn').textContent = t('clearBtn'); }
$('clearBtn').addEventListener('click', () => {
  if (!clearArmed || Date.now() - clearArmed > 5000) {
    clearArmed = Date.now();
    $('clearBtn').classList.add('armed');
    $('clearBtn').textContent = t('clearConfirm');
    setTimeout(() => { if (clearArmed && Date.now() - clearArmed >= 5000) disarmClear(); }, 5100);
    return;
  }
  for (const k of ['days', 'sessions', 'plan', 'milestones']) store.del(k);
  $('planGoal').value = '0';
  disarmClear();
  renderProgress(); renderLastSummary(); syncReminder();
  fileMsg(t('cleared'));
});

// ---------- gradual daily plan ----------
$('planGoal').value = String((store.get('plan', null) || {}).goal || 0);
$('planGoal').addEventListener('change', () => {
  const goal = Number($('planGoal').value);
  const sug = planSuggestion();
  store.set('plan', goal ? startPlan(goal, store.get('days', {}), dayKey(), sug ? sug.need : 2) : null);
  syncReminder();
  renderProgress();
});

// ---------- save and restore progress (a file the user keeps; nothing is sent anywhere) ----------
let msgTimer = 0;
function fileMsg(text) {
  $('fileMsg').textContent = text; $('fileMsg').hidden = false;
  clearTimeout(msgTimer); msgTimer = setTimeout(() => { $('fileMsg').hidden = true; }, 6000);
}
window.onFileSaved = (ok) => { fileMsg(t(ok ? 'saved' : 'saveFail')); if (ok) { store.set('lastBackup', Date.now()); renderBackupCard(); } };
// Once a month (after a few sessions) the home screen suggests saving a copy of the progress,
// since uninstalling the app or losing the phone would lose it.
function renderBackupCard() {
  const n = store.get('sessions', []).length;
  const due = Date.now() - store.get('lastBackup', 0) > 30 * 864e5 && Date.now() > store.get('backupSnooze', 0);
  $('backupCard').hidden = !(n >= 5 && due);
}
$('backupNow').addEventListener('click', () => $('saveBtn').click());
$('backupLater').addEventListener('click', () => { store.set('backupSnooze', Date.now() + 14 * 864e5); renderBackupCard(); });
// Every choice in Settings and on the practice screen goes into the progress file, so a new phone
// is set up the same way after restoring.
const OTHER_SETTINGS = ['remindTime'];   // the camera lens is left out: it belongs to one phone
function allSettings() {
  const out = { lang, remind: $('remind').checked };
  for (const [id] of CHECKS) out[id] = $(id).checked;
  for (const id of [...SELECTS, ...OTHER_SETTINGS]) out[id] = $(id).value;
  return out;
}
// Only values the app itself offers are taken from a file; anything else is ignored.
function applySettings(set) {
  if (STR[set.lang] && set.lang !== lang) { $('lang').value = set.lang; $('lang').dispatchEvent(new Event('change')); }
  for (const [id] of CHECKS) {
    if (typeof set[id] === 'boolean' && $(id).checked !== set[id]) { $(id).checked = set[id]; $(id).dispatchEvent(new Event('change')); }
  }
  if (/^\d+$/.test(set.setRest || '') && Number(set.setRest) >= 10 && Number(set.setRest) <= 600) restOption(set.setRest);
  for (const id of [...SELECTS, ...OTHER_SETTINGS]) {
    const el = $(id), v = set[id];
    if (typeof v !== 'string' || el.value === v || id === 'weight' || id === 'height') continue;
    const ok = el.tagName === 'SELECT' ? [...el.options].some((o) => o.value === v) : (id === 'remindTime' && /^\d{2}:\d{2}$/.test(v));
    if (ok) { el.value = v; store.set(id, v); el.dispatchEvent(new Event('change')); }
  }
  if (typeof set.remind === 'boolean' && !$('remindRow').hidden && $('remind').checked !== set.remind) {
    $('remind').checked = set.remind; $('remind').dispatchEvent(new Event('change'));
  }
}
$('saveBtn').addEventListener('click', () => {
  const data = {
    app: 'suryanamaskar', v: 2, saved: new Date().toISOString(), person: personName(who),
    days: store.get('days', {}), sessions: store.get('sessions', []), plan: store.get('plan', null),
    milestones: store.get('milestones', []), settings: allSettings(),
  };
  const tag = who ? `-${personName(who).replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 20)}` : '';
  const name = `suryanamaskar-progress${tag}-${dayKey()}.json`;
  const text = JSON.stringify(data);
  try {
    if (window.AndroidBridge && window.AndroidBridge.saveFile) { window.AndroidBridge.saveFile(name, text); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    window.onFileSaved(true);
  } catch (e) { console.error(e); fileMsg(t('saveFail')); }
});
$('restoreBtn').addEventListener('click', () => { $('restoreFile').value = ''; $('restoreFile').click(); });
$('restoreFile').addEventListener('change', async () => {
  const file = $('restoreFile').files[0];
  $('restoreFile').value = '';
  if (!file) return;
  let data = null;
  if (file.size <= 5e6) { try { data = JSON.parse(await file.text()); } catch { /* not a progress file */ } }
  // a file saved for another family member is only mixed in after a second tap
  const from = data && typeof data.person === 'string' ? data.person : '';
  // an unnamed person is saved as "Me" in the app's language at the time: any language's word counts as the same
  const same = from === personName(who) || (!people.find((x) => x.id === who).name && Object.values(STR).some((L) => L.me === from));
  if (from && !same && pendingRestore !== data) {
    pendingRestore = data;
    fileMsg(t('restoreOther').replace('{from}', from).replace('{to}', personName(who)));
    $('restoreAnyway').hidden = false;
    return;
  }
  restoreData(data);
});
let pendingRestore = null;
$('restoreAnyway').addEventListener('click', () => {
  $('restoreAnyway').hidden = true;
  const data = pendingRestore; pendingRestore = null;
  if (data) restoreData(data);
});
function restoreData(data) {
  $('restoreAnyway').hidden = true;
  const merged = mergeProgress({ days: store.get('days', {}), sessions: store.get('sessions', []) }, data);
  if (!merged) { fileMsg(t('badFile')); return; }
  store.set('days', merged.days);
  store.set('sessions', merged.sessions);
  const set = (data.settings && typeof data.settings === 'object') ? data.settings : {};
  for (const [id, lo, hi] of [['weight', 20, 250], ['height', 90, 230]]) {
    const v = Number(set[id]);
    if (!$(id).value && v >= lo && v <= hi) { $(id).value = v; store.set(id, String(v)); }
  }
  applySettings(set);
  if (Array.isArray(data.milestones)) store.set('milestones', [...new Set([...store.get('milestones', []), ...data.milestones.filter((m) => MILESTONE_IDS.has(m))])]);
  const p = data.plan;
  if (!store.get('plan', null) && p && [12, 24, 54, 108].includes(p.goal) && Number.isFinite(p.target) && p.target >= 3 && p.target <= p.goal
    && /^\d{4}-\d{2}-\d{2}$/.test(p.since) && /^\d{4}-\d{2}-\d{2}$/.test(p.lastEval)) {
    store.set('plan', { goal: p.goal, target: Math.floor(p.target), since: p.since, lastEval: p.lastEval, need: p.need === 3 ? 3 : 2 });
    $('planGoal').value = String(p.goal);
  }
  newMilestones();
  renderProgress(); renderProfile(); renderLastSummary(); syncReminder();
  fileMsg(t('restored').replace('{n}', Object.values(merged.days).filter((n) => n > 0).length));
}

// ---------- feedback by email ----------
$('feedbackBtn').hidden = !FEEDBACK_EMAIL;
$('feedbackBtn').addEventListener('click', () => {
  let info = navigator.userAgent;
  try { if (window.AndroidBridge && window.AndroidBridge.appInfo) info = window.AndroidBridge.appInfo(); } catch { /* not in the app */ }
  location.href = `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent('Suryanamaskar app feedback')}&body=${encodeURIComponent(`\n\n\n---\n${info}`)}`;
});
$('weight').addEventListener('input', renderProfile);
$('height').addEventListener('input', renderProfile);

// appearance: follow the phone, or force light / dark
function applyTheme() {
  figColours = null; animDrawn = -1;
  const v = $('theme').value;
  if (v === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', v);
  const dark = v === 'dark' || (v === 'system' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  try { if (window.AndroidBridge && window.AndroidBridge.setDark) window.AndroidBridge.setDark(dark); } catch { /* not in the app */ }
}
$('theme').addEventListener('change', applyTheme);
if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

document.querySelectorAll('#period button').forEach((b) => b.addEventListener('click', () => {
  period = Number(b.dataset.p);
  document.querySelectorAll('#period button').forEach((x) => x.classList.toggle('active', x === b));
  renderProgress();
}));

$('strictness').addEventListener('change', () => { counter.o.mode = $('strictness').value; });

// ---------- daily reminder (only inside the Android app) ----------
const canRemind = () => !!(window.AndroidBridge && window.AndroidBridge.setReminder);
function lastPractisedDay() {
  const days = store.get('days', {});
  return Object.keys(days).filter((k) => days[k] > 0).sort().pop() || '';
}
// Without a plan the reminder is skipped on a day already practised. With a plan it is skipped only once
// today's plan is finished; a day with some rounds done gets "N rounds left in today's plan".
let weeklyAsk = false;   // the notification permission is asked when the weekly summary is switched on
function syncReminder() {
  if (!canRemind()) return;
  $('remindTimeRow').hidden = !$('remind').checked;
  const p = planToday();
  $('remindNote').hidden = !$('remind').checked;
  $('remindNote').textContent = t(p ? 'remNotePlan' : 'remNote');
  const [hh, mm] = ($('remindTime').value || '06:00').split(':').map(Number);
  const allDays = store.get('days', {});
  const streak = currentStreak(), month = monthDays(allDays), ever = Object.values(allDays).some((v) => v > 0);
  const text = streak >= 3 ? t('remStreak').replace('{n}', streak)
    : month >= 2 ? t('remMonth').replace('{n}', month)
    : ever ? t('remBack') : t('remText');
  let doneDay = lastPractisedDay(), partDay = '', partText = '';
  if (p) {
    doneDay = p.remaining ? '' : dayKey();
    if (p.remaining && p.done) { partDay = dayKey(); partText = t('remPlanLeft').replace('{n}', p.remaining); }
  }
  try {
    // Rath Saptami: the reminder that morning names the 108 challenge
    const r = nextRath();
    if (window.AndroidBridge.setSpecialDay) window.AndroidBridge.setSpecialDay(r ? r.day : '', L(t('remRath')));
    // Sunday evening: the week in one line
    const w = weekSummary(allDays);
    const wText = (w.days >= 6 ? t('weekGreat') : t('weekSum')).replace('{d}', w.days).replace('{n}', w.rounds);
    if (window.AndroidBridge.setWeekly) window.AndroidBridge.setWeekly($('weekly').checked, t('weekTitle'), w.days ? L(wText) : '', w.end, L(t('weekNone')), weeklyAsk);
    weeklyAsk = false;
  } catch (e) { console.error(e); }
  try {
    if (window.AndroidBridge.setReminder2) window.AndroidBridge.setReminder2($('remind').checked, hh || 0, mm || 0, t('appName'), L(text), doneDay, partDay, L(partText));
    else window.AndroidBridge.setReminder($('remind').checked, hh || 0, mm || 0, t('appName'), L(text), doneDay);
  } catch (e) { console.error(e); }
}
if (canRemind()) {
  $('remindRow').hidden = false; $('weeklyRow').hidden = false;
  $('remind').checked = store.get('remind', false);
  $('remindTime').value = store.get('remindTime', '06:00');
  $('remind').addEventListener('change', () => { store.set('remind', $('remind').checked); syncReminder(); });
  $('weekly').addEventListener('change', () => { weeklyAsk = true; syncReminder(); });
  $('remindTime').addEventListener('change', () => { store.set('remindTime', $('remindTime').value); syncReminder(); });
}

// ---------- first-run guide ----------
const introArt = $('introArt');
const ictx = introArt.getContext('2d');
const introVid = $('introVid');
let introVidGuard = 0;
function lockIntroNext(on) { const b = $('introNext'); b.disabled = on; b.style.setProperty('--p', '0%'); }
function introVidDone() {
  clearTimeout(introVidGuard);
  if (introPage !== 1) return;
  lockIntroNext(false);
  if (!introVid.hidden && !introVid.error) { introVid.loop = true; introVid.play().catch(() => {}); }
}
introVid.addEventListener('timeupdate', () => {
  if ($('introNext').disabled && introVid.duration) $('introNext').style.setProperty('--p', `${Math.min(100, (introVid.currentTime / introVid.duration) * 100).toFixed(1)}%`);
});
introVid.addEventListener('ended', introVidDone);
introVid.addEventListener('error', introVidDone);
let introPage = 0;
const INTRO = [['g1t', 'g1'], ['g2t', 'g2'], ['g3t', 'g3'], ['g4t', 'g4'], ['g5t', 'g5']];
function drawIntro(page) {
  const W = introArt.width, H = introArt.height;
  const css = getComputedStyle(document.documentElement);
  const sun = css.getPropertyValue('--sun').trim(), sun2 = css.getPropertyValue('--sun2').trim();
  const ink = css.getPropertyValue('--muted').trim(), line = css.getPropertyValue('--line').trim();
  ictx.clearRect(0, 0, W, H);
  const ground = H - 70;
  const figure = (pose, cx, scale) => {
    const X = (p) => cx + p[0] * scale, Y = (p) => ground + p[1] * scale;
    const limb = (pts, w, color) => { ictx.strokeStyle = color; ictx.lineWidth = w * scale; ictx.lineCap = 'round'; ictx.lineJoin = 'round';
      ictx.beginPath(); ictx.moveTo(X(pts[0]), Y(pts[0])); pts.slice(1).forEach((p) => ictx.lineTo(X(p), Y(p))); ictx.stroke(); };
    limb([pose.hip, pose.knB, pose.anB], 5.5, sun2); limb([pose.hip, pose.sh], 7.5, sun);
    limb([pose.hip, pose.knA, pose.anA], 5.5, sun); limb([pose.sh, pose.el, pose.wr], 4, sun);
    ictx.fillStyle = sun; ictx.beginPath(); ictx.arc(X(pose.head), Y(pose.head), 6.2 * scale, 0, Math.PI * 2); ictx.fill();
  };
  ictx.strokeStyle = line; ictx.lineWidth = 3; ictx.beginPath(); ictx.moveTo(30, ground + 12); ictx.lineTo(W - 30, ground + 12); ictx.stroke();
  const phone = (x) => { ictx.fillStyle = ink; ictx.beginPath(); ictx.roundRect(x, ground - 96, 46, 96, 9); ictx.fill();
    ictx.fillStyle = sun2; ictx.beginPath(); ictx.arc(x + 23, ground - 80, 5, 0, Math.PI * 2); ictx.fill(); };
  if (page === 0) {
    ictx.clearRect(0, 0, W, H);
    if (guidePhoto.complete && guidePhoto.naturalWidth) {
      ictx.save();
      ictx.beginPath(); ictx.roundRect((W - H) / 2, 0, H, H, 28); ictx.clip();
      ictx.drawImage(guidePhoto, (W - H) / 2, 0, H, H);
      ictx.restore();
    } else {
      ictx.fillStyle = sun2; ictx.beginPath(); ictx.arc(W / 2, ground - 150, 120, 0, Math.PI * 2); ictx.fill();
      figure(POSES[1], W / 2 + 10, 4);
    }
  } else if (page === 1) {
    phone(60);
    ictx.strokeStyle = ink; ictx.lineWidth = 3; ictx.setLineDash([12, 10]);
    ictx.beginPath(); ictx.moveTo(125, ground + 40); ictx.lineTo(W - 150, ground + 40); ictx.stroke(); ictx.setLineDash([]);
    ictx.fillStyle = ink; ictx.font = '600 30px system-ui, sans-serif'; ictx.textAlign = 'center'; ictx.fillText(L('2 – 3 m'), (125 + W - 150) / 2, ground + 34 - 10);
    figure(POSES[0], W - 130, 4);
  } else if (page === 2) {
    phone(60);
    ictx.strokeStyle = sun2; ictx.lineWidth = 5; ictx.lineCap = 'round';
    for (const r of [34, 58, 82]) { ictx.beginPath(); ictx.arc(106, ground - 60, r, -0.6, 0.6); ictx.stroke(); }
    figure(POSES[7], W - 190, 3.6);
  } else {
    ictx.strokeStyle = sun; ictx.lineWidth = 16; ictx.lineCap = 'round';
    ictx.beginPath(); ictx.arc(W / 2, ground - 170, 52, Math.PI, 0); ictx.stroke();
    ictx.beginPath(); ictx.moveTo(W / 2 - 52, ground - 170); ictx.lineTo(W / 2 - 52, ground - 130); ictx.moveTo(W / 2 + 52, ground - 170); ictx.lineTo(W / 2 + 52, ground - 130); ictx.stroke();
    ictx.fillStyle = sun; ictx.beginPath(); ictx.roundRect(W / 2 - 84, ground - 136, 168, 124, 20); ictx.fill();
    ictx.fillStyle = sun2; ictx.beginPath(); ictx.arc(W / 2, ground - 84, 15, 0, Math.PI * 2); ictx.fill();
  }
}
function showIntro(page) {
  introPage = page;
  $('introTitle').textContent = t(INTRO[page][0]);
  $('introText').textContent = t(INTRO[page][1]);
  $('introLangRow').hidden = page !== 0;
  $('introProfile').hidden = page !== 4;
  // page 2 (Place the phone) cannot be skipped: the turn-sideways clip (the woman version, for every new
  // user) plays once in the card with Next locked until it ends, then loops
  const vidPage = page === 1 && !introVid.error;
  const imgPage = page === 2 && $('introImg').naturalWidth > 0; // 'Just begin': the woman's photo
  $('introImg').hidden = !imgPage;
  introArt.hidden = page === 4 || vidPage || imgPage;
  introVid.hidden = !vidPage;
  clearTimeout(introVidGuard);
  if (vidPage) {
    lockIntroNext(true);
    introVid.loop = false; introVid.currentTime = 0;
    introVid.play().catch((e) => { logEvent('introVideoError', String(e)); introVidDone(); introVid.hidden = true; introArt.hidden = false; drawIntro(1); });
    introVidGuard = setTimeout(introVidDone, 15000); // never keep someone stuck if the clip stalls
  } else { introVid.pause(); lockIntroNext(false); }
  $('introPrev').hidden = page === 0;
  syncBack();
  $('introText').style.flex = page === 4 ? 'none' : '';
  $('introNext').textContent = t(page === INTRO.length - 1 ? 'getStarted' : 'next');
  const dotsEl = $('introDots');
  dotsEl.textContent = '';
  INTRO.forEach((_, i) => { const d = document.createElement('span'); if (i === page) d.className = 'on'; dotsEl.append(d); });
  if (page !== 4) drawIntro(page);
}
let introFromSettings = false;
function openIntro(fromSettings = false) {
  introFromSettings = fromSettings === true;
  $('introLang').value = lang;
  $('introWeight').value = $('weight').value; $('introHeight').value = $('height').value;
  $('intro').hidden = false; showIntro(0);
}
guidePhoto.addEventListener('load', () => { if (!$('intro').hidden && introPage === 0) drawIntro(0); });
for (const [from, to] of [['introWeight', 'weight'], ['introHeight', 'height']]) {
  $(from).addEventListener('input', () => { $(to).value = $(from).value; store.set(to, $(to).value); renderProfile(); });
}
function closeIntro() { introVid.pause(); clearTimeout(introVidGuard); lockIntroNext(false); $('intro').hidden = true; store.set('introSeen', true); syncBack(); if (!store.get('healthSeen', false)) openHealth(); }

// ---------- health and safety notice ----------
function openHealth() { $('health').hidden = false; $('health').scrollTop = 0; }
$('healthOk').addEventListener('click', () => { $('health').hidden = true; store.set('healthSeen', true); });
$('healthBtn').addEventListener('click', openHealth);
$('introNext').addEventListener('click', () => (introPage === INTRO.length - 1 ? closeIntro() : showIntro(introPage + 1)));
$('introPrev').addEventListener('click', () => { if (introPage > 0) showIntro(introPage - 1); });
$('introLang').addEventListener('change', () => { lang = $('introLang').value; $('lang').value = lang; store.set('lang', lang); applyLang(); showIntro(introPage); });
$('howTo').addEventListener('click', () => openIntro(true));

recoverDraft();
newMilestones();
if (sessionStorage.getItem('mirrorRestored')) { sessionStorage.removeItem('mirrorRestored'); $('mirrorMsg').hidden = false; }
$('mirrorMsg').addEventListener('click', () => { $('mirrorMsg').hidden = true; });
renderBackupCard();
applyTheme();
applyLang();
syncReminder();
if (raw.get('askWeight', false)) { raw.set('askWeight', false); openSettings('weight'); }
else if (!store.get('introSeen', false)) openIntro();
else if (!store.get('healthSeen', false)) openHealth();
renderLastSummary();
startAnim();
