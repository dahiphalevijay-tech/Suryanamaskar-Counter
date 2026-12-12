// The gradual daily plan: a target that climbs slowly toward the person's goal, eases back after a break,
// and suggests a lighter day after six days in a row. Pure functions; "days" is { 'YYYY-MM-DD': count }.

export const GOALS = [12, 24, 54, 108];
const MIN = 3;

function shift(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  const x = new Date(y, m - 1, d + n);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}
const stepFor = (target) => (target < 12 ? 1 : target < 24 ? 2 : 3);

// Begins a plan from what the person has actually been doing lately (or from 3 a day with no history).
// `need` = on how many days the target must be met before it rises (2, or 3 for a gentler pace).
// After a long break (last practice more than 7 days ago) it starts at half of that, to climb back up.
export function startPlan(goal, days, today, need = 2) {
  const keys = Object.keys(days).filter((k) => k <= today && days[k] > 0).sort();
  const recent = keys.slice(-3).map((k) => days[k]);
  let avg = recent.length ? Math.round(recent.reduce((a, b) => a + b, 0) / recent.length) : MIN;
  if (keys.length && keys[keys.length - 1] < shift(today, -7)) avg = Math.ceil(avg / 2);
  return { goal, target: Math.max(MIN, Math.min(goal, avg)), since: today, lastEval: today, need };
}

const between = (a, b) => {   // days from key a to key b
  const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((new Date(y2, m2 - 1, d2) - new Date(y1, m1 - 1, d1)) / 864e5);
};

// Getting ready for Rath Saptami (set from its card): a straight line from today's level up to 108 one
// week before the day, then an easier week (54 a day) so the body is fresh, then 108 on the day itself.
// The line never asks for more than 12 above the best day of the last week, so a break does not end in a jump.
export function startRath(state, days, today, rathDay, need = 2) {
  const base = state || startPlan(108, days, today, need);
  return { ...base, goal: 108, rath: { day: rathDay, from: base.target, start: today, prevGoal: state ? state.goal : 0 } };
}
function rathTarget(r, days, today) {
  if (today === r.day) return { target: 108, phase: 'day' };
  const ready = shift(r.day, -7), span = between(r.start, ready);
  if (span <= 0) return { target: r.from, phase: 'ramp' };            // set too late for a climb: stay level
  if (today > ready) return { target: 54, phase: 'easy' };
  const line = Math.round(r.from + ((108 - r.from) * Math.min(span, between(r.start, today))) / span);
  let best = 0;
  for (let n = 1; n <= 7; n += 1) best = Math.max(best, days[shift(today, -n)] || 0);
  return { target: Math.max(r.from, Math.min(line, best ? best + 12 : r.from)), phase: 'ramp' };
}

// Called when the app is opened: moves the target at most once per day.
export function evaluatePlan(state, days, today) {
  if (!state || state.lastEval === today) return state;
  if (state.rath) {
    // the day after Rath Saptami: back to the plan from before (or none)
    if (today <= state.rath.day) return { ...state, lastEval: today };
    if (!state.rath.prevGoal) return null;
    const { rath, ...rest } = state;
    return { ...rest, goal: rath.prevGoal, target: Math.min(rath.prevGoal, rath.from), since: today, lastEval: today };
  }
  const next = { ...state, lastEval: today };
  let met = 0;
  for (let k = state.since; k < today; k = shift(k, 1)) if ((days[k] || 0) >= state.target) met += 1;
  const idle = [1, 2, 3].every((n) => !(days[shift(today, -n)] > 0)) && state.since <= shift(today, -3);
  if (idle) { next.target = Math.max(MIN, state.target - stepFor(state.target)); next.since = today; }
  else if (met >= (state.need || 2) && state.target < state.goal) { next.target = Math.min(state.goal, state.target + stepFor(state.target)); next.since = today; }
  return next;
}

// What to show for today.
export function todayPlan(state, days, today) {
  if (!state) return null;
  let run = 0;
  for (let k = shift(today, -1); days[k] > 0; k = shift(k, -1)) run += 1;
  const done = days[today] || 0;
  if (state.rath && today <= state.rath.day) {
    const r = rathTarget(state.rath, days, today);
    const rest = r.phase === 'ramp' && run >= 6 && run % 7 === 6;     // the weekly lighter day stays
    const target = rest ? Math.ceil(r.target / 2) : r.target;
    return { target, rest, done, remaining: Math.max(0, target - done), goal: 108, rath: r.phase };
  }
  const rest = run >= 6 && run % 7 === 6;
  const target = rest ? Math.ceil(state.target / 2) : state.target;
  return { target, rest, done, remaining: Math.max(0, target - done), goal: state.goal };
}

// Splits a number of rounds into n sets as evenly as possible, e.g. 12 into 5 sets = 3, 3, 2, 2, 2.
export function splitSets(total, n) {
  const k = Math.max(1, Math.min(n, total));
  const base = Math.floor(total / k), extra = total % k;
  return Array.from({ length: k }, (_, i) => base + (i < extra ? 1 : 0));
}

// A starting suggestion from BMI, used only to propose a gentler goal and pace, never as a weight-loss promise.
// A heavier body puts more load on wrists, knees and back in every round, so it is suggested a smaller goal
// that rises more slowly. Returns null without a BMI.
export function suggestPlan(bmiValue) {
  if (!bmiValue) return null;
  if (bmiValue >= 30) return { goal: 12, need: 3 };
  if (bmiValue >= 25) return { goal: 24, need: 3 };
  return { goal: 24, need: 2 };
}
