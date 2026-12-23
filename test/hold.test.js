// He cuts Kancil off with a word or two. That is often only the start of a sentence, so Kancil listens for a moment.
// The first test replays the live call of 23 Dec 2026, 06.58 WIB, with the times from its call notes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CallSession } from '../src/session.js';
import { scriptedLine } from '../src/persona.js';

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

function call({ lang = 'en', config = {}, answer } = {}) {
  const sent = []; const logs = []; const ended = [];
  const llm = { name: 'fake', async *stream(o) { if (answer) { yield* answer(o); return; } yield lang === 'id' ? scriptedLine(o.beat) : 'My knees are very bony.'; } };
  const memory = { get: () => ({ calls: 1, crocWins: 0, kancilEscapes: 0, failedTricks: [], fellFor: [] }), keyFor: () => 'x', recordCall: (_, r) => ended.push(r) };
  const s = new CallSession({ send: (m) => sent.push(m), llm, memory, log: (event, data) => logs.push({ event, ...data }),
    config: Object.fromEntries(Object.entries({ defaultLang: lang, replyStyle: { en: 'reaction', id: 'free' }, idleNudgeMs: 0, endDelayMsPerChar: 0, cutInHoldMs: 40, holdMaxMs: 120, ...config }).filter(([, v]) => v !== undefined)) });
  return {
    s, logs, ended,
    start: () => s.handle({ type: 'setup', from: '+1', customParameters: { lang } }),
    say: (voicePrompt) => s.handle({ type: 'prompt', voicePrompt, last: true }),
    partial: (voicePrompt) => s.handle({ type: 'prompt', voicePrompt, last: false }),
    speaking: (who, on) => s.handle({ type: 'info', name: who === 'kancil' ? 'agentSpeaking' : 'clientSpeaking', value: on ? 'on' : 'off' }),
    cut: (utteranceUntilInterrupt) => s.handle({ type: 'interrupt', utteranceUntilInterrupt }),
    texts: () => sent.filter((m) => m.type === 'text').map((m) => m.token),
    beats: () => logs.filter((l) => l.event === 'kancil').map((l) => l.beat),
    holds: () => logs.filter((l) => l.event === 'hold').map((l) => l.wentOn),
  };
}

/** Up to the moment he cuts into Kancil's third line. */
async function talking(o) {
  const c = call(o);
  await c.start(); await c.speaking('kancil', true); await c.speaking('kancil', false);
  await c.say(o?.lang === 'id' ? 'Halo.' : 'Hello.'); await c.say(o?.lang === 'id' ? 'Kenapa?' : 'Why?');
  await c.speaking('kancil', true); await c.cut(c.texts().at(-1).slice(0, 80));
  return c;
}

test('live call: "No." and "I\'ll eat you more." are one sentence and get one answer', async () => {
  const c = await talking();
  const first = c.say('No.');
  await wait(20); await c.partial("I'll"); await wait(60); await c.partial("I'll eat you");
  assert.equal(c.beats().length, 3, 'he is still speaking: not a word from Kancil');
  await c.say("I'll eat you more."); await first; c.s.close();
  assert.deepEqual(c.beats(), ['open', 'pitch', 'press', 'switch']);
  assert.deepEqual(c.ended[0].failedTricks.length, 1);
  assert.deepEqual(c.holds(), [true]);
  assert.equal(c.logs.filter((l) => l.event === 'partial').length, 1, 'one note per turn, without his words');
});

test('live call of 13.28 WIB, in real time: the rest came 0.7 seconds after the "No."', async () => {
  const c = await talking({ config: { cutInHoldMs: undefined, holdMaxMs: undefined } });
  const first = c.say('No.');
  await wait(696); await c.speaking('caller', true); await c.partial('I will');
  await wait(200); await c.speaking('caller', false); await c.say('I will eat you.'); await first; c.s.close();
  assert.deepEqual(c.beats(), ['open', 'pitch', 'press', 'switch']);
  assert.deepEqual(c.holds(), [true]);
});

test('live call of 14.22 WIB, in real time: this time it came after 0.96 seconds', async () => {
  const c = await talking({ config: { cutInHoldMs: undefined, holdMaxMs: undefined } });
  const first = c.say('No.');
  await wait(957); await c.speaking('caller', true); await c.partial('I');
  await wait(300); await c.speaking('caller', false); await c.say('I will eat you.'); await first; c.s.close();
  assert.deepEqual(c.beats(), ['open', 'pitch', 'press', 'switch']);
  assert.deepEqual(c.holds(), [true]);
});

test('live call of 17.24 WIB, in real time: the page hears him go on, the words come 2.1 seconds after the "No."', async () => {
  const c = await talking({ config: { cutInHoldMs: undefined, holdMaxMs: undefined } });
  c.s.pageHearsCaller(); // before there is anything to wait for: ignored
  const first = c.say('No.');
  await wait(600); c.s.pageHearsCaller(); await wait(300); c.s.pageHearsCaller(); await wait(300); c.s.pageHearsCaller();
  await wait(900); assert.equal(c.beats().length, 3, 'not a sound in between'); await c.say('I will eat you.'); await first; c.s.close();
  assert.deepEqual(c.beats(), ['open', 'pitch', 'press', 'switch']); assert.deepEqual(c.holds(), [true]);
  assert.equal(c.logs.find((l) => l.event === 'hold').page, 3);
});

test('a page that only hears noise cannot keep Kancil quiet', async () => {
  const c = await talking({ config: { cutInHoldMs: 40, pageHoldMs: 60, pageHoldMaxMs: 150 } });
  const t0 = performance.now(); const reply = c.say('No.');
  const noise = setInterval(() => c.s.pageHearsCaller(), 10); await reply; clearInterval(noise); const ms = performance.now() - t0; c.s.close();
  assert.ok(ms > 140 && ms < 230, `${ms} ms`); assert.deepEqual(c.holds(), [false]); assert.equal(c.beats().at(-1), 'switch');
  // Twilio's own word counts for longer, and the page does not shorten it.
  const d = await talking({ config: { cutInHoldMs: 40, holdMaxMs: 200, pageHoldMs: 20, pageHoldMaxMs: 60 } });
  const t1 = performance.now(); const later = d.say('No.'); await d.partial('I'); d.s.pageHearsCaller(); await later; assert.ok(performance.now() - t1 > 185); d.s.close();
});

test('a "No!" that stays a "No!" is answered after a short breath', async () => {
  const c = await talking();
  const t0 = performance.now(); await c.say('No!'); const ms = performance.now() - t0; c.s.close();
  assert.ok(ms >= 35 && ms < 110, `${ms} ms`);
  assert.deepEqual(c.beats(), ['open', 'pitch', 'press', 'switch']);
  assert.deepEqual(c.holds(), [false]);
});

test('no breath when there is nothing to wait for', async () => {
  const quick = async (c, text) => { const t0 = performance.now(); await c.say(text); c.s.close(); return performance.now() - t0; };
  assert.ok(await quick(await talking(), 'No, I will eat you!') < 30, 'a whole sentence');
  const polite = call(); await polite.start(); await polite.speaking('kancil', true); await polite.say('Hello.');
  assert.ok(await quick(polite, 'No.') < 30, 'he let Kancil finish');
  const blind = call(); await blind.start(); await blind.say('Hello.'); await blind.cut('Hello');
  assert.ok(await quick(blind, 'No.') < 30, 'nothing would tell us that he goes on');
});

test('only a sound: a partial that never becomes a sentence does not silence Kancil', async () => {
  const c = await talking();
  const t0 = performance.now(); const p = c.say('No.'); await c.speaking('caller', true); await p;
  assert.ok(performance.now() - t0 < 300); c.s.close();
  assert.equal(c.beats().at(-1), 'switch');
  assert.deepEqual(c.holds(), [true]);
});

test('"I will fight him" "after dinner": what he adds while we listen counts', async () => {
  const c = await talking();
  const p = c.say('Okay.'); await c.partial('but'); await c.say('But first I will eat you.'); await p; c.s.close();
  assert.equal(c.ended[0].fellFor, null);
  assert.equal(c.beats().at(-1), 'switch');
});

test('a key, an empty transcript or hanging up while we listen', async () => {
  const key = await talking(); const p = key.say('No.'); await key.s.handle({ type: 'dtmf', digit: '1' }); await p; key.s.close();
  assert.equal(key.beats().at(-1), 'escape'); assert.equal(key.beats().length, 4);
  const empty = await talking(); const q = empty.say('No.'); await empty.say(' '); await q; empty.s.close();
  assert.deepEqual(empty.beats().at(-1), 'switch'); assert.equal(empty.beats().length, 4);
  const gone = await talking(); const r = gone.say('No.'); gone.s.close(); await r; await wait(60);
  assert.equal(gone.beats().length, 3); assert.equal(gone.ended.length, 1);
});

test('he talks over a new story: the model is not asked, "One moment, please!" is the whole reaction', async () => {
  let asked = 0;
  const c = await talking({ answer: async function* () { asked += 1; yield 'My knees are very bony.'; } });
  await c.say('No.'); const before = asked;
  await c.cut(''); await c.say('I will eat you more and more.'); c.s.close();
  assert.equal(c.beats().at(-1), 'retell'); assert.equal(asked, before);
});

test('Indonesian calls have no such signals and are answered as before', async () => {
  const c = call({ lang: 'id' }); await c.start(); await c.say('Halo.'); await c.cut('Halo');
  const t0 = performance.now(); await c.say('Tidak.'); c.s.close();
  assert.ok(performance.now() - t0 < 30); assert.deepEqual(c.holds(), []);
});
