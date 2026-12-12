import assert from 'node:assert';
import { startPlan, startRath, evaluatePlan, todayPlan, splitSets, suggestPlan } from '../web/plan.js';
import { mergeProgress, kcalSince, healthyWeight } from '../web/stats.js';

function test(name, fn) { fn(); console.log('ok  ' + name); }
const day = (n) => `2026-12-${String(n).padStart(2, '0')}`;

test('a new plan starts at 3 with no history, or at the recent average', () => {
  assert.equal(startPlan(24, {}, day(1)).target, 3);
  assert.equal(startPlan(24, { [day(1)]: 6, [day(2)]: 8, [day(3)]: 10 }, day(4)).target, 8);
  assert.equal(startPlan(12, { [day(1)]: 40 }, day(2)).target, 12);
});

test('after a break of more than a week the plan starts at half the old level', () => {
  const old = { [day(1)]: 24, [day(2)]: 24, [day(3)]: 24 };
  assert.equal(startPlan(54, old, day(10)).target, 24);   // last practice 7 days ago: as before
  assert.equal(startPlan(54, old, day(11)).target, 12);   // 8 days ago: half
  assert.equal(startPlan(54, { [day(1)]: 4 }, day(20)).target, 3);   // never below 3
});

test('the target rises only after it was met on two days, and at most once a day', () => {
  let p = startPlan(24, {}, day(1));
  const days = { [day(1)]: 3 };
  p = evaluatePlan(p, days, day(2)); assert.equal(p.target, 3);
  days[day(2)] = 4;
  p = evaluatePlan(p, days, day(3)); assert.equal(p.target, 4);
  assert.equal(evaluatePlan(p, days, day(3)).target, 4);
  days[day(3)] = 4;
  p = evaluatePlan(p, days, day(4)); assert.equal(p.target, 4);
  days[day(4)] = 2;                       // target missed: no rise
  p = evaluatePlan(p, days, day(5)); assert.equal(p.target, 4);
  days[day(5)] = 5;
  p = evaluatePlan(p, days, day(6)); assert.equal(p.target, 5);
});

test('a steady person reaches the goal and stops there', () => {
  let p = startPlan(12, {}, day(1));
  const days = {};
  for (let d = 1; d <= 28; d++) { p = evaluatePlan(p, days, day(d)); days[day(d)] = p.target; }
  assert.equal(p.target, 12);
});

test('the target eases back after three days without practice', () => {
  let p = { goal: 24, target: 14, since: day(1), lastEval: day(1) };
  p = evaluatePlan(p, { [day(1)]: 14 }, day(5));
  assert.equal(p.target, 12);
  assert.equal(evaluatePlan({ goal: 24, target: 3, since: day(1), lastEval: day(1) }, {}, day(9)).target, 3);
});

test('a lighter day is suggested after six days in a row', () => {
  const days = {};
  for (let d = 1; d <= 6; d++) days[day(d)] = 10;
  const p = { goal: 24, target: 10, since: day(6), lastEval: day(7) };
  assert.deepEqual(todayPlan(p, days, day(7)), { target: 5, rest: true, done: 0, remaining: 5, goal: 24 });
  delete days[day(3)];
  assert.equal(todayPlan(p, days, day(7)).rest, false);
  days[day(7)] = 4;
  assert.equal(todayPlan(p, days, day(7)).remaining, 6);
});

test('restoring progress keeps everything from both sides', () => {
  const cur = { days: { [day(1)]: 5, [day(2)]: 9 }, sessions: [{ t: 10, n: 5 }, { t: 20, n: 9 }] };
  const inc = { app: 'suryanamaskar', days: { [day(1)]: 8, [day(3)]: 4, bad: 3, [day(4)]: 'x' }, sessions: [{ t: 20, n: 9 }, { t: 5, n: 8 }, { junk: 1 }] };
  const m = mergeProgress(cur, inc);
  assert.deepEqual(m.days, { [day(1)]: 8, [day(2)]: 9, [day(3)]: 4 });
  assert.deepEqual(m.sessions.map((s) => s.t), [5, 10, 20]);
  assert.equal(mergeProgress(cur, { days: {} }), null);
  assert.equal(mergeProgress(cur, null), null);
});

test('calories since a day', () => {
  const now = new Date(2026, 11, 10, 9);
  const at = (back) => new Date(2026, 11, 10 - back, 6).getTime();
  const s = [{ t: at(0), kcal: 10 }, { t: at(3), kcal: 20 }, { t: at(10), kcal: 40 }, { t: at(1) }];
  assert.equal(kcalSince(s, 0, now), 10);
  assert.equal(kcalSince(s, 6, now), 30);
  assert.equal(kcalSince(s, 29, now), 70);
});
test('the plan is split evenly into sets', () => {
  assert.deepEqual(splitSets(12, 2), [6, 6]);
  assert.deepEqual(splitSets(12, 5), [3, 3, 2, 2, 2]);
  assert.deepEqual(splitSets(2, 4), [1, 1]);
  assert.deepEqual(splitSets(7, 1), [7]);
});
test('a gentler plan needs three good days before it rises', () => {
  let p = startPlan(24, {}, day(1), 3);
  const days = { [day(1)]: 3, [day(2)]: 3 };
  p = evaluatePlan(p, days, day(3)); assert.equal(p.target, 3);
  days[day(3)] = 3;
  p = evaluatePlan(p, days, day(4)); assert.equal(p.target, 4);
  assert.equal(evaluatePlan(startPlan(24, {}, day(1)), days, day(3)).target, 4);   // the usual pace: two days
});
test('BMI only suggests a gentler start', () => {
  assert.equal(suggestPlan(0), null);
  assert.deepEqual(suggestPlan(22), { goal: 24, need: 2 });
  assert.deepEqual(suggestPlan(27), { goal: 24, need: 3 });
  assert.deepEqual(suggestPlan(32), { goal: 12, need: 3 });
});
test('healthy weight range for a height', () => {
  assert.deepEqual(healthyWeight(178), { low: 59, high: 79 });
  assert.equal(healthyWeight(0), null);
});
test('Rath Saptami: a straight line to 108 a week before, an easier week, 108 on the day', () => {
  const k = (s) => s;   // full keys
  const days = {};
  // practising every day exactly the plan: the line is followed
  let p = startRath({ goal: 24, target: 24, since: '2026-12-10', lastEval: '2026-12-12', need: 2 }, days, '2026-12-12', '2027-02-13');
  assert.equal(p.goal, 108); assert.equal(p.rath.from, 24); assert.equal(p.rath.prevGoal, 24);
  const seen = {};
  for (let d = new Date(2026, 11, 12); ; d.setDate(d.getDate() + 1)) {
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    p = evaluatePlan(p, days, key);
    if (!p || !p.rath) { seen.after = p; break; }
    const tp = todayPlan(p, days, key);
    seen[key] = tp.target; if (tp.rest) seen['rest' + key] = true;
    days[key] = tp.target;
  }
  assert.equal(seen['2026-12-12'], 24, 'starts at today\'s level');
  assert.equal(seen['2027-02-06'], 108, '108 one week before (a rehearsal)');
  assert.equal(seen['2027-02-10'], 54, 'the last week is easier');
  assert.equal(seen['2027-02-13'], 108, '108 on the day');
  const ramp = Object.entries(seen).filter(([d]) => /^\d/.test(d) && d <= '2027-02-06' && !seen['rest' + d]).map(([, v]) => v);
  for (let i = 1; i < ramp.length; i++) assert.ok(ramp[i] - ramp[i - 1] <= 12, 'no big jump between days');
  assert.equal(seen.after.goal, 24, 'afterwards: back to the plan from before'); assert.ok(!seen.after.rath);
  assert.equal(seen.after.target, 24);
});
test('Rath ramp waits after a break: at most 12 above the best day of the last week', () => {
  const p = startRath(null, { '2026-12-11': 20 }, '2026-12-12', '2027-02-13');
  assert.equal(p.rath.prevGoal, 0);
  // a month later with only 30 done in the last week: the line says ~70, the cap says 42
  assert.equal(todayPlan(p, { '2027-01-10': 30 }, '2027-01-12').target, 42);
  // nothing done for a week: the starting level, not the line
  assert.equal(todayPlan(p, {}, '2027-01-12').target, 20);
  // with no plan before, the plan ends after the day
  assert.equal(evaluatePlan({ ...p, lastEval: '2027-02-13' }, {}, '2027-02-14'), null);
});
console.log('all plan tests passed');

// restored files keep only clean session fields
{
  const { mergeProgress } = await import('../web/stats.js');
  const m = mergeProgress({ days: {}, sessions: [] }, { app: 'suryanamaskar', days: { '2026-11-01': 5, '__proto__': 9, 'x': 3 },
    sessions: [{ t: 1, n: 5, ms: 'abc', steps: [1, 2], evil: '<img>', mantra: 'yes' }, { t: 'bad', n: 1 }] });
  if (m.sessions.length !== 1 || m.sessions[0].ms !== 0 || 'evil' in m.sessions[0] || 'steps' in m.sessions[0] || m.sessions[0].mantra !== false) throw new Error('restore not cleaned');
  if (Object.keys(m.days).join() !== '2026-11-01') throw new Error('bad day keys kept');
  console.log('restore cleaning ok');
}
