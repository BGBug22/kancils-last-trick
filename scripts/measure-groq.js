// Measures real Groq latency with the real Kancil prompt. Prints one JSON line per call.
// Usage: node scripts/measure-groq.js <model> [runs] [extraBodyJson] [en|id]
import { GroqLLM, RateLimitError } from '../src/llm/groq.js';
import { Game } from '../src/game.js';
import { buildMessages } from '../src/persona.js';

const [model, runsArg = '1', extra = '{}', lang = 'en'] = process.argv.slice(2);
if (!model) { console.error('usage: measure-groq.js <model> [runs] [extraBodyJson]'); process.exit(2); }
const llm = new GroqLLM({ model, extraBody: JSON.parse(extra), firstTokenTimeoutMs: 15000 });
const beat = new Game({ lang }).start();
const messages = buildMessages({ beat });

for (let i = 0; i < Number(runsArg); i += 1) {
  let text = '';
  try {
    for await (const d of llm.stream({ messages })) text += d;
    const t = llm.lastTiming;
    console.log(JSON.stringify({ model, lang, run: i + 1, firstTokenMs: t.firstTokenMs && Math.round(t.firstTokenMs), totalMs: Math.round(t.totalMs), chars: text.length, text }));
  } catch (e) {
    console.log(JSON.stringify({ model, run: i + 1, error: String(e.message).slice(0, 300) }));
    if (e instanceof RateLimitError) process.exit(3);
  }
  await new Promise((r) => setTimeout(r, 1500));
}
