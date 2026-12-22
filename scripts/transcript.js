// Plays one scripted call against the real server and the real LLM, and prints a transcript with timings.
// Usage: node scripts/transcript.js <script.json> [en|id] [from]
// LLM_MODE=mock uses the scripted mock instead of Groq. REPLY_STYLE_EN=free|reaction picks the reply style.
// The words matter here, not the speed, so the model gets more time than in a live call (REACTION_BUDGET_MS).
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer, makeLLM, sessionConfigFromEnv } from '../src/server.js';
import { runScript } from '../sim/simulator.js';

const [scriptPath, lang, from = '+15550100099'] = process.argv.slice(2);
if (!scriptPath) { console.error('usage: transcript.js <script.json> [en|id] [from]'); process.exit(2); }
const steps = JSON.parse(readFileSync(scriptPath, 'utf8'));
const llm = makeLLM();
const logs = [];
const srv = await startServer({
  port: 0,
  llm,
  dataDir: process.env.DATA_DIR ?? mkdtempSync(join(tmpdir(), 'kancil-transcript-')),
  config: { ...sessionConfigFromEnv({ DEFAULT_LANG: 'en', REACTION_BUDGET_MS: '6000', ...process.env }), endDelayMsPerChar: 0 },
  log: (event, data = {}) => logs.push({ event, ...data }),
});
const r = await runScript({ url: `ws://127.0.0.1:${srv.port}/ws`, steps, setup: { from, lang }, replyTimeoutMs: 30000 });
await new Promise((res) => setTimeout(res, 100));
await srv.close();

console.log(`# llm=${llm.name} script=${scriptPath} lang=${lang ?? '(auto)'} date=${new Date().toISOString()}`);
for (const e of r.transcript) console.log(`${e.who.toUpperCase()}: ${e.text}${e.cutOff ? ' --[cut off]' : ''}`);
console.log('\n# per reply (server side)');
for (const l of logs.filter((x) => x.event === 'kancil')) {
  console.log(JSON.stringify({ beat: l.beat, trick: l.trick, mood: l.mood, lang: l.lang, source: l.source, model: l.model, firstTokenMs: l.firstTokenMs, totalMs: l.totalMs }));
}
for (const l of logs.filter((x) => ['llm_gate', 'llm_fallback', 'second_opinion', 'interrupt', 'lang_switch', 'turn_error', 'call_end'].includes(x.event))) console.log(JSON.stringify(l));
console.log(`# ended=${r.ended} protocolErrors=${JSON.stringify(r.protocolErrors)}`);
