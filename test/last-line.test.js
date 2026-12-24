// The line that ends the story is heard to its end, whoever talks over it. Live call, 24 Dec 2026, 15.11 WIB: Kancil had
// given up, Twilio heard "Nah," in some sound and stopped him at 70% of his last line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CallSession } from '../src/session.js';
import { scriptedLine } from '../src/persona.js';
import { validateOutbound } from '../src/protocol.js';
import { page } from './helpers.js';

const HIM = 0.41, QUIET = 0.02, KANCIL = 0.3; // as in turns.test.js

async function played({ lang, style = 'reaction', says, config = {} }) {
  const sent = [];
  const llm = { name: 'fake', async *stream(o) { yield scriptedLine(o.beat); } };
  const memory = { get: () => ({ calls: 1, crocWins: 0, kancilEscapes: 0, failedTricks: [], fellFor: [] }), keyFor: () => 'x', recordCall() {} };
  const s = new CallSession({ send: (m) => sent.push(m), llm, memory, log() {}, config: { replyStyle: { en: style, id: style }, idleNudgeMs: 0, endDelayMsPerChar: 0, ...config } });
  await s.handle({ type: 'setup', from: '+1', customParameters: { lang } });
  for (const voicePrompt of says) await s.handle({ type: 'prompt', voicePrompt, last: true });
  return { s, sent, texts: () => sent.filter((m) => m.type === 'text') };
}

test('whoever wins, in both languages and styles: nobody can cut off the last line, and everybody the others', async () => {
  const no = { en: ['Hello.', 'No.', 'No.', 'No.', 'No.'], id: ['Halo.', 'Tidak.', 'Tidak.', 'Tidak.', 'Tidak.'] };
  const go = { en: ['Hello.', 'Okay. You can go.'], id: ['Halo.', 'Ya sudah, pergilah.'] };
  for (const lang of ['en', 'id']) for (const style of ['reaction', 'free']) for (const [ending, says] of [['crocodile_wins', no[lang]], ['kancil_escaped', go[lang]]]) {
    const { s, sent, texts } = await played({ lang, style, says });
    assert.equal(s.game.ending, ending, `${lang} ${style}`);
    assert.equal(texts().at(-1).interruptible, false);
    for (const m of texts().slice(0, -1)) assert.ok(!('interruptible' in m), `the call's own setting ("any") counts: ${m.token}`);
    for (const m of sent) assert.equal(validateOutbound(m), null);
    const { length } = sent;
    await s.handle({ type: 'interrupt', utteranceUntilInterrupt: texts().at(-1).token.slice(0, 60) }); await s.handle({ type: 'prompt', voicePrompt: 'Nah,', last: true });
    assert.equal(sent.length, length, 'the story is over'); s.close();
  }
});

test('the same when the three minutes are up, and with a language on every line', async () => {
  const late = await played({ lang: 'en', says: ['Hello.', 'No.'], config: { game: { timeLimitMs: 0 }, emitLang: true } });
  assert.equal(late.s.game.ending, 'time_up'); assert.deepEqual([late.texts().at(-1).interruptible, late.texts().at(-1).lang], [false, 'en-US']); late.s.close();
});

test('on the page: he does not lower his voice for anyone while he says goodbye, and the picture stays with him', async () => {
  const p = await page(); await p.call(); p.server('talk'); p.hear(3000, 0, KANCIL); p.server('done'); p.hear(400, HIM, 0);
  p.server('hear', 'think', 'end'); p.hear(300, QUIET, 0); p.server('talk'); assert.equal(p.hear(1500, 0, KANCIL), 'talk');
  const told = p.told.length;
  assert.equal(p.hear(1500, HIM, KANCIL), 'talk'); assert.equal(p.voice.volume, 1); assert.equal(p.told.length, told, 'nothing to tell the server any more');
  p.server('cut', 'hear', 'think'); assert.equal(p.hear(500, HIM, KANCIL), 'talk', 'what Twilio makes of it no longer matters'); p.server('done'); assert.equal(p.hear(900, QUIET, 0), 'talk');
  // An Indonesian call, where Twilio does not say when he talks: "No!" over his last story, and his goodbye is not whispered.
  const q = await page(); await q.call(); q.server('think'); q.hear(3000, 0, KANCIL); q.hear(700, HIM, KANCIL); assert.equal(q.voice.volume, 0.1);
  q.server('cut', 'think', 'end'); q.hear(500, QUIET, KANCIL); assert.equal(q.voice.volume, 1); assert.equal(q.hear(1500, HIM, KANCIL), 'talk'); assert.equal(q.voice.volume, 1);
  // The next call is a new story.
  q.line().disconnect(); await q.flush(); await q.call(); q.server('talk'); q.hear(5000, 0, KANCIL); q.hear(700, HIM, KANCIL); assert.equal(q.voice.volume, 0.1);
});
