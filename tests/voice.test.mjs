import assert from 'node:assert';
// a fake Audio: lines last 1.7 s; the test moves the clock
let clock = 0; const played = [];
globalThis.Audio = class { constructor(u) { this.src = u; this.start = clock; this.duration = 1.7; played.push(u.split('/').pop()); }
  get currentTime() { return clock - this.start; } play() { return Promise.resolve(); } pause() { this.paused = true; } };
const { ClipPlayer } = await import('../web/voice.js');
const p = new ClipPlayer('a');
p.play('v', ['eight'], 'soft');
clock = 1.3; p.play('v', ['cobra'], 'soft');      // 0.4 s left of "Eight-point salute": let it finish
assert.equal(p.audio.src, 'a/v/eight.ogg', 'the nearly finished word is not cut');
assert.deepEqual(p.queue.map((q) => q.url), ['a/v/cobra.ogg']);
p.play('v', ['mountain'], 'soft');                 // a newer pose name replaces the waiting one
assert.deepEqual(p.queue.map((q) => q.url), ['a/v/mountain.ogg']);
p.audio.onended(); assert.equal(p.audio.src, 'a/v/mountain.ogg');
clock = 1.5; p.play('v', ['plank'], 'soft');      // mountain has 1.5 s left: cut, the person is ahead
assert.equal(p.audio.src, 'a/v/plank.ogg');
p.play('v', ['mantra'], false); clock = 3.0; p.play('v', ['raised'], 'soft');   // a queued mantra is kept
assert.deepEqual(p.queue.map((q) => q.url), ['a/v/mantra.ogg', 'a/v/raised.ogg']);
console.log('voice tests passed');
