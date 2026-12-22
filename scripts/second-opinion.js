// Measures the referee (src/referee.js) on corpus/witty.json: answers of a crocodile who jokes with Kancil's
// own words, and answers of one who really gives in. Only answers that the keyword rules read as "he gave in"
// cost a request.
//
// Usage: node scripts/second-opinion.js [pauseMs] [en|id]
//   pauseMs  wait between requests, default 8000 (the free Groq plan allows ten requests and 8000 tokens a minute per model)
import { readFileSync } from 'node:fs';
import { makeLLM } from '../src/server.js';
import { classifyIntent } from '../src/intent.js';
import { isDoubtful, secondOpinion } from '../src/referee.js';
import { TRICKS, LAST_TRICKS, localize } from '../src/tricks.js';

const pauseMs = Number(process.argv[2] ?? 8000);
const lang = process.argv[3] ?? 'en';
const byId = Object.fromEntries([...TRICKS, ...LAST_TRICKS].map((t) => [t.id, localize(t, lang)]));
const rows = JSON.parse(readFileSync(new URL('../corpus/witty.json', import.meta.url), 'utf8')).filter((r) => r.lang === lang);

const llm = makeLLM();
console.log(`# llm=${llm.name} date=${new Date().toISOString()} answers=${rows.length}`);
const n = { jokes: 0, jokesLostBefore: 0, jokesLostAfter: 0, real: 0, realKeptBefore: 0, realKeptAfter: 0, asked: 0, noAnswer: 0 };
const ms = [];
const info = {};
for (const r of rows) {
  const trick = byId[r.trick];
  const before = classifyIntent(r.text, trick, lang) === 'fall';
  let after = before;
  let note = '';
  if (before && isDoubtful(r.text, trick, lang)) {
    if (n.asked) await new Promise((d) => setTimeout(d, pauseMs));
    n.asked += 1;
    const t0 = performance.now();
    const v = await secondOpinion({ llm, trick, text: r.text, lastLine: trick.pitch, budgetMs: 8000, info });
    ms.push(Math.round(performance.now() - t0));
    if (v.meant === null) n.noAnswer += 1;
    after = v.meant !== false;
    note = `[${v.model ?? 'no model'}: ${v.meant === null ? `no answer, ${v.reason}` : v.meant ? 'YES' : 'NO'}, ${ms.at(-1)} ms]`;
  }
  if (r.goesAlong) { n.real += 1; n.realKeptBefore += before; n.realKeptAfter += after; } else { n.jokes += 1; n.jokesLostBefore += before; n.jokesLostAfter += after; }
  if (before || r.goesAlong) console.log(`${after === r.goesAlong ? 'ok   ' : 'WRONG'} set ${r.set} ${r.goesAlong ? 'gives in' : 'jokes   '} ${r.trick.padEnd(16)} ${r.text} ${note}`);
}
ms.sort((a, b) => a - b);
console.log(`\n# jokes that end the game: rules alone ${n.jokesLostBefore}/${n.jokes}, with the referee ${n.jokesLostAfter}/${n.jokes}`);
console.log(`# giving in that counts:   rules alone ${n.realKeptBefore}/${n.real}, with the referee ${n.realKeptAfter}/${n.real}`);
console.log(`# asked ${n.asked}, no usable answer ${n.noAnswer}, median ${ms[Math.floor(ms.length / 2)] ?? '-'} ms, slowest ${ms.at(-1) ?? '-'} ms`);
const q = info.limits;
if (q) console.log(`# Groq account, ${q.model}: ${q.requestsPerDay ?? '?'} requests a day, ${q.requestsLeft ?? '?'} left; ${q.tokensPerMinute ?? '?'} tokens a minute`);
process.exit(0);
