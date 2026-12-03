import assert from 'node:assert/strict';
// People of different sizes and builds: short and tall adults, long- and short-legged, children of
// about 4 ft and 3.5 ft (bigger head, shorter legs), near and far from the phone, steady and shaky tracking.
import { POSES, lerpPose } from '../web/poses.js';
import { RepCounter } from '../web/counter.js';
let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const FPS = 15, DT = 1000 / FPS;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], add = (a, b) => [a[0] + b[0], a[1] + b[1]], mul = (a, k) => [a[0] * k, a[1] * k];
// rebuild a pose with other bone lengths, same angles: legs, torso, head, arms as multiples of the adult figure
function reshape(j, b) {
  const o = {}; o.anA = j.anA;
  o.knA = add(o.anA, mul(sub(j.knA, j.anA), b.leg));
  o.hip = add(o.knA, mul(sub(j.hip, j.knA), b.leg));
  o.knB = add(o.hip, mul(sub(j.knB, j.hip), b.leg));
  o.anB = add(o.knB, mul(sub(j.anB, j.knB), b.leg));
  o.sh = add(o.hip, mul(sub(j.sh, j.hip), b.torso));
  o.head = add(o.sh, mul(sub(j.head, j.sh), b.head));
  o.el = add(o.sh, mul(sub(j.el, j.sh), b.arm));
  o.wr = add(o.el, mul(sub(j.wr, j.el), b.arm));
  const low = Math.max(...Object.values(o).map((p) => p[1]));     // whatever touches the floor sits on it
  for (const k in o) o[k] = [o[k][0], o[k][1] - low];
  return o;
}
// s: size in the picture (1 = the standard adult figure); x placed at 0.35 so there is room behind
function lm(j, s, noise, aspect) {
  const pt = (p) => ({ x: 0.4 + (p[0] * s / 110) / aspect + (rnd() - 0.5) * noise, y: 0.9 + p[1] * s / 110 + (rnd() - 0.5) * noise, z: 0, visibility: 0.95 });
  const L = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0 }));
  L[0] = pt(j.head); L[11] = L[12] = pt(j.sh); L[13] = L[14] = pt(j.el); L[15] = L[16] = pt(j.wr);
  L[23] = L[24] = pt(j.hip); L[25] = pt(j.knA); L[26] = pt(j.knB);
  L[27] = L[29] = L[31] = pt(j.anA); L[28] = L[30] = L[32] = pt(j.anB);
  return L;
}
function run(body, s, mode, noise = 0.01, rounds = 6, move = 500, hold = 350) {
  const c = new RepCounter({ mode }); const aspect = 16 / 9;
  const P = POSES.map((p) => reshape(p, body));
  let t = 0, last, advice = new Set();
  const feed = (j) => { last = c.update(lm(j, s, noise, aspect), t, aspect); if (last.stage && !last.calibrated) advice.add(last.stage); t += DT; };
  for (let e = 0; e < 3000; e += DT) feed(P[0]);
  for (let r = 0; r < rounds; r++) for (let i = 0; i < 12; i++) {
    const a = P[(i + 11) % 12], b = P[i];
    for (let e = 0; e < move; e += DT) feed(lerpPose(a, b, e / move));
    for (let e = 0; e < hold; e += DT) feed(b);
  }
  for (let e = 0; e < 1500; e += DT) feed(P[0]);
  return { count: last.count, advice: [...advice].filter((x) => x !== 'calibrating' && x !== 'stand').join(',') };
}

const types = {
  adult: { leg: 1, torso: 1, head: 1, arm: 1 },
  longLegs: { leg: 1.1, torso: 0.95, head: 0.95, arm: 1.05 },
  shortLegs: { leg: 0.9, torso: 1.05, head: 1, arm: 0.95 },
  child4ft: { leg: 0.85, torso: 1.0, head: 1.35, arm: 0.9 },
  child35ft: { leg: 0.78, torso: 1.0, head: 1.5, arm: 0.85 },
};
// size in the picture: 1 = a 6 ft adult at about 3 m; 0.67 = a 4 ft child at the same spot
const sizes = [1, 0.83, 0.67];
let n = 0;
for (const mode of ['easy', 'standard', 'strict']) for (const [name, b] of Object.entries(types)) for (const s of sizes) for (const noise of [0.01, 0.025]) {
  const r = run(b, s, mode, noise);
  assert.equal(r.count, 6, `${mode} ${name} size ${s} noise ${noise}: counted ${r.count} of 6`); n++;
}
// too small in the picture: told to come closer, nothing counted
const far = run(types.child4ft, 0.4, 'standard');
assert.equal(far.count, 0); assert.ok(far.advice.includes('far'), 'a person too far away is asked to come closer');
console.log(`body size tests passed (${n} runs)`);
