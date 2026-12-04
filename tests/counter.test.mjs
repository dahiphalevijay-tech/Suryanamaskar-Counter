import assert from 'node:assert';
import { POSES, lerpPose, toLandmarks } from '../web/poses.js';
import { RepCounter } from '../web/counter.js';

let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const FPS = 15, DT = 1000 / FPS;

// Plays a list of [pose, moveMs, holdMs] through the counter and returns the final count.
function run(counter, script, t0 = 0, noise = 0.012) {
  let t = t0, prev = script[0][0], last;
  for (const [pose, moveMs, holdMs] of script) {
    for (let e = 0; e < moveMs; e += DT, t += DT) last = counter.update(toLandmarks(lerpPose(prev, pose, e / moveMs), noise, rnd), t, 2);
    for (let e = 0; e < holdMs; e += DT, t += DT) last = counter.update(toLandmarks(pose, noise, rnd), t, 2);
    prev = pose;
  }
  return { t, last };
}
const stand = [[POSES[0], 0, 2000]];
const round = (move, hold) => POSES.map((p) => [p, move, hold]);
const reps = (n, move, hold) => Array.from({ length: n }, () => round(move, hold)).flat();

function test(name, fn) { fn(); console.log('ok  ' + name); }

test('calibrates when standing still', () => {
  const c = new RepCounter();
  const { last } = run(c, stand);
  assert.equal(last.calibrated, true);
  assert.equal(last.count, 0);
});

test('counts 5 normal-speed suryanamaskars', () => {
  const c = new RepCounter();
  const { last } = run(c, [...stand, ...reps(5, 600, 400)]);
  assert.equal(last.count, 5);
});

test('counts 12 fast suryanamaskars', () => {
  const c = new RepCounter();
  const { last } = run(c, [...stand, ...reps(12, 350, 150)]);
  assert.equal(last.count, 12);
});

test('counts 3 very slow suryanamaskars', () => {
  const c = new RepCounter();
  const { last } = run(c, [...stand, ...reps(3, 1500, 2500)]);
  assert.equal(last.count, 3);
});

test('does not count forward bends', () => {
  const c = new RepCounter();
  const s = [...stand];
  for (let i = 0; i < 6; i++) s.push([POSES[1], 500, 300], [POSES[2], 600, 500], [POSES[0], 600, 400]);
  assert.equal(run(c, s).last.count, 0);
});

test('does not count squats', () => {
  const c = new RepCounter();
  const up = POSES[0];
  const squat = { ...up, head: [4, -50], sh: [3, -40], el: [14, -38], wr: [24, -40], hip: [-10, -14], knA: [8, -16], knB: [8, -16] };
  const s = [...stand];
  for (let i = 0; i < 8; i++) s.push([squat, 500, 300], [up, 500, 300]);
  assert.equal(run(c, s).last.count, 0);
});

test('does not count a half round that stops at the floor', () => {
  const c = new RepCounter();
  const s = [...stand, ...POSES.slice(0, 7).map((p) => [p, 600, 400]), [POSES[6], 0, 4000]];
  assert.equal(run(c, s).last.count, 0);
});

test('keeps counting after the person is briefly not detected', () => {
  const c = new RepCounter();
  let { t } = run(c, [...stand, ...reps(2, 600, 400)]);
  for (let i = 0; i < 20; i++, t += DT) c.update(null, t);
  const { last } = run(c, reps(2, 600, 400), t);
  assert.equal(last.count, 4);
});

test('asks the person to step back when too close or too small', () => {
  const c = new RepCounter({ minBody: 0.9 });
  assert.equal(run(c, stand).last.stage, 'far');
});

for (const mode of ['easy', 'standard', 'strict']) {
  test(`[${mode}] counts 5 complete suryanamaskars`, () => {
    const c = new RepCounter({ mode });
    assert.equal(run(c, [...stand, ...reps(5, 600, 400)]).last.count, 5);
  });
  test(`[${mode}] does not count squats or forward bends`, () => {
    const c = new RepCounter({ mode });
    const up = POSES[0];
    const squat = { ...up, head: [4, -50], sh: [3, -40], el: [14, -38], wr: [24, -40], hip: [-10, -14], knA: [8, -16], knB: [8, -16] };
    const s = [...stand];
    for (let i = 0; i < 5; i++) s.push([squat, 500, 300], [up, 500, 300], [POSES[1], 400, 300], [POSES[2], 600, 500], [up, 600, 400]);
    assert.equal(run(c, s).last.count, 0);
  });
}

test('follows the steps in order', () => {
  const c = new RepCounter({ mode: 'strict' });
  let { t } = run(c, stand);
  const order = [];
  for (const p of POSES.slice(1)) {
    const r = run(c, [[p, 600, 400]], t); t = r.t;
    order.push(r.last.counted || r.last.step === 1 ? 12 : r.last.step);
  }
  assert.deepEqual(order.slice(0, 10), [2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.equal(c.count, 1);
});

// a lazy round: no raised arms, no eight-point, no mountain, second lunge skipped
const lazy = [0, 2, 3, 4, 6, 9, 11].map((i) => [POSES[i], 600, 500]);
test('a round with steps missing: easy counts it, standard and strict do not', () => {
  const counts = {};
  for (const mode of ['easy', 'standard', 'strict']) {
    const c = new RepCounter({ mode });
    counts[mode] = run(c, [...stand, ...lazy, ...lazy, [POSES[0], 0, 1500]]).last.count;
  }
  assert.deepEqual(counts, { easy: 2, standard: 0, strict: 0 });
});

// skips only the eight-point step
const nearly = [0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11].map((i) => [POSES[i], 600, 400]);
test('a round missing one step: standard counts it, strict does not', () => {
  const counts = {};
  for (const mode of ['standard', 'strict']) {
    const c = new RepCounter({ mode });
    counts[mode] = run(c, [...stand, ...nearly, ...nearly, [POSES[0], 0, 1500]]).last.count;
  }
  assert.deepEqual(counts, { standard: 2, strict: 0 });
});
test('ignores impossible measurements when someone walks up to the camera', () => {
  for (const mode of ['easy', 'standard']) {
    const c = new RepCounter({ mode });
    let { t } = run(c, stand);
    // a close-up: shoulders and hips near the bottom of the picture, then near the top, then standing again
    const blob = (y) => toLandmarks(POSES[0]).map((p) => ({ ...p, y: y + (p.y - 0.5) * 0.1 }));
    for (const y of [0.95, 0.9, 0.1, 0.92, 0.15]) for (let i = 0; i < 12; i++, t += DT) c.update(blob(y), t, 2);
    assert.equal(run(c, stand, t).last.count, 0, mode);
  }
});
test('recalibrates when the person calibrated close to the phone and then stepped back', () => {
  const c = new RepCounter({ placeMs: 0 });   // placement advice off: this checks recalibration only
  const near = (lm) => lm.map((p) => ({ ...p, x: 0.5 + (p.x - 0.5) * 1.4, y: 0.97 + (p.y - 0.88) * 1.4 }));
  let t = 0;
  for (let i = 0; i < 30; i++, t += DT) c.update(near(toLandmarks(POSES[0], 0.01, rnd)), t, 2);
  assert.equal(c.calibrated, true);
  const bigH = c.H;
  // walks back: a few in-between frames, then stands at the normal spot
  for (let i = 0; i < 12; i++, t += DT) {
    const f = 1.4 - 0.4 * (i / 12);
    c.update(toLandmarks(POSES[0], 0.01, rnd).map((p) => ({ ...p, x: 0.5 + (p.x - 0.5) * f, y: 0.88 + 0.09 * (f - 1) / 0.4 + (p.y - 0.88) * f })), t, 2);
  }
  const r = run(c, [...stand, ...reps(3, 600, 400)], t);
  assert.ok(c.H < bigH * 0.8, 'calibration should have been redone at the new distance');
  assert.equal(r.last.count, 3);
});

test('does not calibrate on someone walking past', () => {
  const c = new RepCounter();
  let t = 0;
  for (let i = 0; i < 45; i++, t += DT) {
    c.update(toLandmarks(POSES[0], 0.01, rnd).map((p) => ({ ...p, x: p.x - 0.3 + i * 0.012 })), t, 2);
  }
  assert.equal(c.calibrated, false);
});

test('a person who starts facing the phone and turns side-on is treated as side view', () => {
  const c = new RepCounter({ mode: 'strict' });
  const facing = (lm) => lm.map((p, i) => (i === 11 ? { ...p, x: p.x - 0.03 } : i === 12 ? { ...p, x: p.x + 0.03 } : p));
  let t = 0;
  for (let i = 0; i < 30; i++, t += DT) c.update(facing(toLandmarks(POSES[0], 0.005, rnd)), t, 2);
  assert.equal(c.front, true);
  const r = run(c, [[POSES[0], 0, 1500], ...reps(2, 600, 400)], t);
  assert.equal(c.front, false);
  assert.equal(r.last.count, 2);
});
test('skipping raised arms on the way up: standard counts the round, strict does not', () => {
  const noEleven = POSES.filter((_, i) => i !== 10).map((p) => [p, 600, 400]);
  const counts = {};
  for (const mode of ['standard', 'strict']) {
    const c = new RepCounter({ mode });
    counts[mode] = run(c, [...stand, ...noEleven, ...noEleven, ...noEleven, [POSES[0], 0, 1500]]).last.count;
  }
  assert.deepEqual(counts, { standard: 3, strict: 0 });
});

test('a shallow lunge and a plank with raised hips are both recognised', () => {
  const c = new RepCounter({ mode: 'strict' });
  const highLunge = { ...POSES[3], hip: [0, -28], sh: [15, -27], head: [20, -36] };
  const pikedPlank = { ...POSES[4], hip: [-4, -28], sh: [20, -23] };
  const round = POSES.map((p, i) => [i === 3 ? highLunge : i === 4 ? pikedPlank : p, 600, 500]);
  assert.equal(run(c, [...stand, ...round, ...round]).last.count, 2);
});

test('a foot misplaced by the detector during cobra is not taken for the second lunge', () => {
  for (const mode of ['standard', 'strict']) {
    const c = new RepCounter({ mode });
    let glitch = false, sawEarlyNine = false;
    // wraps the counter: while "glitch" is on, one ankle is reported far from the other, as the lighter model does
    const wrapped = { update: (lm, t, a) => {
      if (glitch) lm[27] = { ...lm[27], x: lm[27].x + 0.2 };
      const r = c.update(lm, t, a);
      if (glitch && r.step === 9) sawEarlyNine = true;
      return r;
    } };
    let { t } = run(wrapped, [...stand, ...POSES.slice(0, 7).map((p) => [p, 500, 400])]);
    glitch = true;
    ({ t } = run(wrapped, [[POSES[6], 0, 800]], t));
    glitch = false;
    const { last } = run(wrapped, [[POSES[6], 0, 200], ...POSES.slice(7).map((p) => [p, 500, 400]), [POSES[0], 500, 400]], t);
    assert.equal(sawEarlyNine, false, mode);
    assert.equal(last.count, 1, mode);
  }
});

test('a lunge believed too early is taken back when the mountain pose appears', () => {
  const c = new RepCounter({ mode: 'strict' });
  let { t } = run(c, [...stand, ...POSES.slice(0, 7).map((p) => [p, 500, 400])]);
  ({ t } = run(c, [[POSES[8], 400, 500]], t));                  // cobra straight to a lunge: step 9, mountain skipped
  assert.equal(c.step, 9);
  let r = run(c, [[POSES[7], 500, 600]], t); t = r.t;           // then the mountain pose after all
  assert.equal(c.step, 8);
  r = run(c, [...POSES.slice(8).map((p) => [p, 500, 400]), [POSES[0], 500, 400]], t);
  assert.equal(r.last.count, 1);
});

test('someone sitting still is never taken for a person standing ready', () => {
  const c = new RepCounter();
  const lm = toLandmarks(POSES[0]).map((p) => ({ ...p }));
  for (const i of [23, 24]) lm[i].y = 0.62;
  for (const i of [25, 26]) { lm[i].y = 0.63; lm[i].x += 0.13; }
  for (const i of [27, 28, 29, 30, 31, 32]) { lm[i].y = 0.86; lm[i].x += 0.14; }
  const top = lm[11].y - 0.38;
  for (let i = 0; i <= 22; i++) lm[i].y -= top;
  let last;
  for (let t = 0; t < 4000; t += DT) last = c.update(lm.map((p) => ({ ...p })), t, 2);
  assert.equal(last.calibrated, false);
});

test('works at 3 frames per second (a slow phone)', () => {
  const c = new RepCounter();
  let t = 0, prev = POSES[0], last;
  const slow = 1000 / 3;
  for (const [pose, moveMs, holdMs] of [...stand, ...reps(3, 800, 1000)]) {
    for (let e = 0; e < moveMs + holdMs; e += slow, t += slow) last = c.update(toLandmarks(e < moveMs ? lerpPose(prev, pose, e / moveMs) : pose, 0.01, rnd), t, 2);
    prev = pose;
  }
  assert.equal(last.count, 3);
});

test('a person facing the camera is asked to turn and nothing is counted', () => {
  for (const mode of ['easy', 'standard', 'strict']) {
    const c = new RepCounter({ mode });
    const facing = (lm) => lm.map((p, i) => (i === 11 ? { ...p, x: p.x - 0.06 } : i === 12 ? { ...p, x: p.x + 0.06 } : p));
    let t = 0, last, prev = POSES[0];
    for (const [pose, moveMs, holdMs] of [...stand, ...reps(3, 600, 400)]) {
      for (let e = 0; e < moveMs + holdMs; e += DT, t += DT) {
        last = c.update(facing(toLandmarks(e < moveMs ? lerpPose(prev, pose, e / moveMs) : pose, 0.01, rnd)), t, 2);
      }
      prev = pose;
    }
    assert.equal(last.count, 0, mode);
    assert.equal(last.stage, 'turn', mode);
  }
});

test('says why a round was not counted: which poses were not seen', () => {
  const c = new RepCounter();
  const rejects = [];
  const orig = c.update.bind(c);
  c.update = (...a) => { const o = orig(...a); if (o.rejected) rejects.push(o.reject); return o; };
  // round 2 skips the floor poses 5 to 8 (plank, ashtanga, cobra, mountain)
  const skip = POSES.filter((_, i) => i < 4 || i > 7).map((p) => [p, 600, 400]);
  run(c, [...stand, ...round(600, 400), ...skip, ...round(600, 400)]);
  console.log('    ', JSON.stringify(rejects));
  assert.ok(rejects.length >= 1);
  assert.ok(rejects[0].why === 'missed' || rejects[0].why === 'stood');   // stood up from the lunge
  if (rejects[0].why === 'missed') assert.ok([6, 7, 8].every((x) => rejects[0].missing.includes(x)));
});

test('placement advice before counting: closer, away, a step forward, then counting starts anyway', () => {
  const stage = (map, n = 20) => { const c = new RepCounter(); let o, t = 0; for (let i = 0; i < n; i++, t += DT) o = c.update(map(toLandmarks(POSES[0])), t, 16 / 9); return { o, c }; };
  const near = (lm) => lm.map((p) => ({ ...p, y: 0.97 + (p.y - 0.88) * 1.4 }));
  assert.equal(stage(near).o.stage, 'near');
  // facing right (nose ahead of the shoulders) at the far left of the picture: no room behind for the legs
  const left = (lm) => lm.map((p) => ({ ...p, x: p.x - 0.42 }));
  const facing = stage(left).o;
  console.log('    facing-left-edge stage:', facing.stage);
  assert.ok(['fwd', 'bwd'].includes(facing.stage));
  // the advice stops after placeMs, so a person who cannot move is still counted
  const { c } = stage(near, Math.ceil(14000 / DT));
  assert.equal(c.calibrated, true);
});

test('repeating poses part-way: the round goes back with the person and still counts', () => {
  for (const mode of ['standard', 'strict']) {
    const c = new RepCounter({ mode });
    // down to mountain pose, back to cobra and plank, then on to the end
    const seq = [1, 2, 3, 4, 5, 6, 7, 6, 5, 6, 7, 8, 9, 10, 11, 0].map((i) => [POSES[i], 700, 500]);
    const r = run(c, [...stand, ...seq, [POSES[0], 0, 1500]]);
    assert.equal(r.last.count, 1, mode);
  }
});

test('standing up part-way through: missed, said as such, and the next round counts', () => {
  for (const mode of ['standard', 'strict']) {
    const c = new RepCounter({ mode });
    const rejects = [];
    const orig = c.update.bind(c);
    c.update = (...a) => { const o = orig(...a); if (o.rejected) rejects.push(o.reject); return o; };
    // down to cobra, then up through a forward bend to raised arms and prayer
    const left = [1, 2, 3, 4, 5, 6, 2, 1, 0].map((i) => [POSES[i], 700, 500]);
    const r = run(c, [...stand, ...left, [POSES[0], 0, 2000], ...round(600, 400), [POSES[0], 0, 1500]]);
    assert.equal(r.last.count, 1, mode);
    assert.equal(rejects.length, 1, mode);
    assert.equal(rejects[0].why, 'stood', mode);
  }
});
console.log('all counter tests passed');
