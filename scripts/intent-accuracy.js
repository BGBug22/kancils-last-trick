// Accuracy of the caller-intent classifier on labelled corpora. No network, no LLM.
// Usage: node scripts/intent-accuracy.js [--misses]
//
// "before" = the old keyword classifier with the old trick phrases (frozen copies in corpus/).
// "after"  = src/intent.js with src/tricks.js.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CORPUS_ID, CORPUS_EN } from '../corpus/intent-corpus.js';
import { classifyIntent as current } from '../src/intent.js';
import { classifyIntent as baseline } from '../corpus/intent-baseline.js';
import * as tricksNow from '../src/tricks.js';
import * as tricksOld from '../corpus/tricks-baseline.js';

const index = (m) => new Map([...m.TRICKS, ...m.LAST_TRICKS].map((t) => [t.id, t]));
const NOW = index(tricksNow);
const OLD = index(tricksOld);

/**
 * @param {Array<{text:string, lang:'en'|'id', trick:string, expect:string}>} rows
 * @param {Function} classify
 * @returns {{total:number, right:number, wrongDecision:number, misses:Array}}
 *   wrongDecision = misses where the classifier said fall or resist (these wrongly end or advance the story);
 *   a miss that came out neutral only costs the caller one extra turn.
 */
export function score(rows, classify) {
  const old = classify === baseline;
  const misses = [];
  let wrongDecision = 0;
  for (const r of rows) {
    const t = (old ? OLD : NOW).get(r.trick);
    const got = classify(r.text, (old ? tricksOld : tricksNow).localize(t, r.lang), r.lang);
    if (got !== r.expect) {
      misses.push({ ...r, got });
      if (got !== 'neutral') wrongDecision += 1;
    }
  }
  return { total: rows.length, right: rows.length - misses.length, wrongDecision, misses };
}

/** Corpora written by workers who never saw the classifier: corpus/intent-heldout*.json */
export function loadHeldOut() {
  const dir = fileURLToPath(new URL('../corpus/', import.meta.url));
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /^intent-heldout.*\.json$/.test(f)).sort()
    .map((f) => ({ name: f.replace(/\.json$/, ''), rows: JSON.parse(readFileSync(dir + f, 'utf8')) }));
}

const devRows = (corpus, lang) => corpus.map(([text, trick, expect]) => ({ text, lang, trick, expect }));

if (import.meta.url === `file://${process.argv[1]}`) {
  const sets = [{ name: 'dev', rows: [...devRows(CORPUS_ID, 'id'), ...devRows(CORPUS_EN, 'en')] }, ...loadHeldOut()];
  const pct = (s) => `${s.right}/${s.total} = ${(100 * s.right / s.total).toFixed(1)}% (wrong fall/resist: ${s.wrongDecision})`;
  for (const { name, rows } of sets) {
    for (const lang of ['id', 'en']) {
      const part = rows.filter((r) => r.lang === lang);
      const b = score(part, baseline);
      const c = score(part, current);
      console.log(`${(name + ' ' + lang).padEnd(20)} before ${pct(b)}  |  after ${pct(c)}`);
      if (process.argv.includes('--misses')) for (const m of c.misses) console.log(`   MISS [${m.trick}] "${m.text}" expected ${m.expect}, got ${m.got}`);
    }
  }
}
