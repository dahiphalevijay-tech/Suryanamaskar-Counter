// Recorded voice clips. Every sentence the app speaks was made once with Sarvam Bulbul
// (tools/make_voices.py) and is stored inside the app, so practice stays fully offline.
// A clip is found by a short hash of its language and text; anything without a clip
// falls back to the phone's own voice.

export const VOICE_IDS = { ritu: 'ritu_hi_sales' };

// FNV-1a over the UTF-8 bytes of "lang|text", as 8 hex digits (same in tools/make_voices.py).
export function clipKey(lang, text) {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(`${lang}|${text}`)) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export class ClipPlayer {
  constructor(base = 'audio') {
    this.base = base;
    this.have = {};          // voice -> Set of clip keys
    this.queue = [];
    this.audio = null;
    this.busy = false;
  }

  async load() {
    try {
      const r = await fetch(`${this.base}/manifest.json`);
      const m = await r.json();
      for (const [voice, keys] of Object.entries(m)) this.have[voice] = new Set(keys);
    } catch { /* no clips in this build: the phone voice is used */ }
  }

  // parts: [{ lang, text }]. Returns the clip keys, or null if any part has no clip.
  keys(voice, parts) {
    const set = this.have[voice];
    if (!set) return null;
    const out = [];
    for (const p of parts) {
      const k = clipKey(p.lang, String(p.text));
      if (!set.has(k)) return null;
      out.push(k);
    }
    return out;
  }

  // flush = stop what is playing and say this now; otherwise it waits its turn.
  // flush 'soft' (a pose name during practice): if the line playing is nearly finished, it is let
  // finish and this comes straight after, replacing any pose name still waiting; cutting a word
  // with under 0.7 s left sounded like a murmur ("Eight-point sa-" cut by "Cobra pose").
  play(voice, keys, flush = true) {
    const soft = flush === 'soft';
    const items = keys.map((k) => ({ url: `${this.base}/${voice}/${k}.ogg`, soft }));
    if (soft && this.audio && this.left() <= 0.7) {
      this.queue = this.queue.filter((q) => !q.soft).concat(items);
    } else if (flush) { this.stop(); this.queue = items; } else this.queue.push(...items);
    if (!this.busy) this.next();
  }

  // seconds left of the line playing (unknown length: treated as long)
  left() {
    const a = this.audio;
    if (!a || !(a.duration > 0)) return Infinity;
    return Math.max(0, a.duration - a.currentTime);
  }

  next() {
    const item = this.queue.shift();
    const url = item && item.url;
    if (!url) { this.busy = false; return; }
    this.busy = true;
    const a = new Audio(url);
    this.audio = a;
    const done = () => { if (this.audio === a) this.next(); };
    a.onended = done;
    a.onerror = done;
    a.play().catch(done);
  }

  stop() {
    this.queue = [];
    if (this.audio) { const a = this.audio; this.audio = null; a.onended = a.onerror = null; try { a.pause(); } catch { /* ignore */ } }
    this.busy = false;
  }
}
