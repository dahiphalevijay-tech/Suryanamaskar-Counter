// Every language has every text, with the same {placeholders}: a missing Marathi or Hindi line would
// otherwise show up as English (or as an empty label) only on a tester's phone.
import assert from 'node:assert/strict';
import { STR } from '../web/i18n.js';

const langs = Object.keys(STR);
assert.deepEqual(langs.sort(), ['en', 'hi', 'mr']);
const ph = (s) => (typeof s === 'string' ? (s.match(/\{\w+\}/g) || []).sort().join() : '');
for (const l of ['mr', 'hi']) {
  const missing = Object.keys(STR.en).filter((k) => !(k in STR[l]));
  const extra = Object.keys(STR[l]).filter((k) => !(k in STR.en));
  assert.deepEqual(missing, [], `${l} is missing: ${missing.join(', ')}`);
  assert.deepEqual(extra, [], `${l} has keys English lacks: ${extra.join(', ')}`);
  for (const k of Object.keys(STR.en)) {
    assert.equal(ph(STR[l][k]), ph(STR.en[k]), `${l}.${k} placeholders differ`);
    if (typeof STR.en[k] === 'string') assert.ok(String(STR[l][k]).trim(), `${l}.${k} is empty`);
  }
}
console.log(`ok - ${Object.keys(STR.en).length} texts in en, mr and hi, placeholders match`);
