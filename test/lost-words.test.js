// He spoke, Twilio noticed, and no words came: he talked over Kancil's last word, or mumbled. Kancil asks him to say it
// again. The first test replays the live call of 23 Dec 2026, 14.23 WIB, where both of them waited in silence instead.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CallSession } from '../src/session.js';
import { Game } from '../src/game.js';
import { scriptedLine, buildMessages } from '../src/persona.js';

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

function call({ lang = 'en', config = {}, llm } = {}) {
  const sent = []; const logs = [];
  const memory = { get: () => ({ calls: 1, crocWins: 0, kancilEscapes: 0, failedTricks: [], fellFor: [] }), keyFor: () => 'x', recordCall: () => {} };
  const s = new CallSession({ send: (m) => sent.push(m), memory, log: (event, data) => logs.push({ event, ...data }),
    llm: llm ?? { name: 'fake', async *stream(o) { yield lang === 'id' ? scriptedLine(o.beat) : 'My knees are very bony.'; } },
    config: { defaultLang: lang, replyStyle: { en: 'reaction', id: 'free' }, idleNudgeMs: 0, endDelayMsPerChar: 0, cutInHoldMs: 30, holdMaxMs: 5000, lostWordsMs: 25, unheardMs: 60, ...config } });
  const speaking = (who, on) => s.handle({ type: 'info', name: who === 'kancil' ? 'agentSpeaking' : 'clientSpeaking', value: on ? 'on' : 'off' });
  const c = {
    s, logs, speaking,
    start: () => s.handle({ type: 'setup', from: '+1', customParameters: { lang } }),
    kancil: async () => { await speaking('kancil', true); await speaking('kancil', false); },
    noise: async () => { await speaking('caller', true); await speaking('caller', false); },
    say: async (voicePrompt) => { await speaking('caller', true); await speaking('caller', false); await s.handle({ type: 'prompt', voicePrompt, last: true }); },
    cut: (utteranceUntilInterrupt) => s.handle({ type: 'interrupt', utteranceUntilInterrupt }),
    texts: () => sent.filter((m) => m.type === 'text').map((m) => m.token),
    beats: () => logs.filter((l) => l.event === 'kancil').map((l) => l.beat),
    count: (event) => logs.filter((l) => l.event === event).length,
  };
  return c;
}

test('live call: a "No." that got lost is asked for again, and the story waits for it', async () => {
  const c = call();
  await c.start(); await c.kancil(); await c.say('Hello.'); await c.kancil(); await c.say('No.'); await c.kancil();
  const before = c.s.game.trick.id;
  await c.noise(); await wait(60);
  assert.deepEqual(c.beats(), ['open', 'pitch', 'switch', 'pardon']);
  assert.equal(c.texts().at(-1), 'Pardon? You are talking with your mouth full, Mister Crocodile. Say that again?');
  assert.equal(c.s.game.trick.id, before); assert.equal(c.s.game.round, 2); assert.equal(c.count('lost_words'), 1);
  await c.kancil(); await c.say('No.'); c.s.close();
  assert.deepEqual(c.beats().slice(-2), ['pardon', 'switch']);
});

test('words that do come are never asked for', async () => {
  const c = call(); await c.start(); await c.kancil(); await c.say('Hello.'); await c.kancil();
  await c.noise(); await c.s.handle({ type: 'prompt', voicePrompt: 'Wh', last: false }); await wait(60); // he is still speaking
  await c.say('Why?'); await wait(60); c.s.close();
  assert.deepEqual(c.beats(), ['open', 'pitch', 'press']); assert.equal(c.count('lost_words'), 0);
});

test('he does not ask while he is talking or about to, nor for ever, nor after the end', async () => {
  const c = call(); await c.start(); await c.speaking('kancil', true); await c.noise(); await wait(60);
  assert.equal(c.count('lost_words'), 0, 'a noise under his own voice'); await c.speaking('kancil', false);
  const reply = c.say('Hello.'); await c.noise(); await reply; await wait(60);
  assert.equal(c.count('lost_words'), 0, 'his answer has been sent and will be heard in a moment'); await c.kancil();
  for (let i = 0; i < 6; i += 1) { await c.noise(); await wait(40); await c.kancil(); }
  const asked = c.texts().filter((t) => /Pardon|What was that|My ears/.test(t)); assert.equal(asked.length, 3); assert.equal(new Set(asked).size, 3);
  await c.s.handle({ type: 'dtmf', digit: '1' }); assert.ok(c.s.game.ended); const n = c.texts().length;
  await c.noise(); await wait(40); assert.equal(c.texts().length, n); await c.noise(); c.s.close(); await wait(40); assert.equal(c.texts().length, n);
  const off = call({ config: { lostWordsMs: 0 } }); await off.start(); await off.kancil(); await off.noise(); await wait(40); assert.equal(off.count('lost_words'), 0); off.s.close();
});

test('live call of 01.13 WIB, 24 Dec: the page heard a word in his turn, Twilio reported nothing, and Kancil asks', async () => {
  const c = call(); const page = () => c.s.pageHearsCaller(); const pardons = () => c.beats().filter((b) => b === 'pardon').length;
  await c.start(); await c.speaking('kancil', true); page(); await wait(90); assert.equal(pardons(), 0, 'Kancil is talking'); await c.speaking('kancil', false);
  await c.say('Hello.'); page(); await wait(90); assert.equal(pardons(), 0, 'the end of his "Hello." reached us after his words'); await c.kancil();
  const story = c.s.game.trick.id; page(); await wait(40); page(); await wait(40); assert.equal(pardons(), 0, 'he is still speaking'); await wait(60);
  assert.equal(c.beats().at(-1), 'pardon'); assert.equal(c.s.game.trick.id, story); assert.deepEqual(c.logs.filter((l) => l.event === 'lost_words').map((l) => l.by), ['page']); await c.kancil();
  // Words that do come are never asked for, however long the sentence is and whatever Twilio reports first.
  page(); await wait(40); await c.s.handle({ type: 'prompt', voicePrompt: 'Wh', last: false }); page(); await wait(90); await c.say('Why?'); await wait(90); await c.kancil();
  page(); await wait(40); await c.speaking('caller', true); page(); await wait(90); await c.speaking('caller', false); await c.s.handle({ type: 'prompt', voicePrompt: 'You are lying.', last: true }); await wait(90); await c.kancil();
  page(); await wait(40); await c.say('No.'); await wait(90); assert.equal(pardons(), 1); await c.kancil();
  // Twilio noticed him and lost the words: that question comes sooner, and only once.
  page(); await c.noise(); page(); await wait(45); assert.equal(pardons(), 2); await wait(90); assert.equal(pardons(), 2); await c.kancil();
  for (let i = 0; i < 4; i += 1) { page(); await wait(80); await c.kancil(); } assert.equal(pardons(), 3, 'not for ever');
  page(); c.s.close(); const n = c.texts().length; await wait(90); assert.equal(c.texts().length, n);
  // An Indonesian call does not tell us whose turn it is.
  const id = call({ lang: 'id' }); await id.start(); id.s.pageHearsCaller(); await wait(90); assert.equal(id.count('lost_words'), 0); id.s.close();
  const off = call({ config: { unheardMs: 0 } }); await off.start(); await off.kancil(); off.s.pageHearsCaller(); await wait(90); assert.equal(off.count('lost_words'), 0); off.s.close();
});

test('a slow answer from the model is not talked over with "Pardon?"', async () => {
  let go; const llm = { name: 'slow', async *stream() { await new Promise((r) => { go = r; }); yield 'My knees are very bony.'; } };
  const c = call({ llm }); await c.start(); await c.kancil(); await c.say('Hello.'); await c.kancil();
  const reply = c.say('I like small salty animals with long legs.'); await wait(5); await c.noise(); await wait(60);
  assert.equal(c.count('lost_words'), 0); go(); await reply; c.s.close(); assert.equal(c.texts().length, 3);
});

test('cut off without a word: he asks at once, and tells the story he could not finish', async () => {
  const c = call(); await c.start(); await c.kancil(); await c.say('Hello.'); await c.speaking('kancil', true);
  await c.noise(); await c.cut(c.texts().at(-1).slice(0, 30)); await c.speaking('kancil', false); await wait(60);
  assert.equal(c.beats().at(-1), 'pardon'); await c.speaking('kancil', true);
  // He answers before the question is over. That is no barge-in: it costs Kancil nothing, and needs no waiting.
  const { confidence } = c.s.game; await c.cut('Pardon? You are'); assert.equal(c.s.game.confidence, confidence);
  const t0 = performance.now(); await c.say('No.'); assert.ok(performance.now() - t0 < 20); c.s.close();
  assert.equal(c.beats().at(-1), 'retell'); assert.equal(c.count('hold'), 0);
});

test('"No" and then a mumble: he answers the "No" and does not wait for more', async () => {
  const c = call({ config: { cutInHoldMs: 40 } }); await c.start(); await c.kancil(); await c.say('Hello.'); await c.speaking('kancil', true);
  await c.cut(c.texts().at(-1)); const t0 = performance.now(); const reply = c.say('No.'); await wait(5); await c.noise(); await reply; const ms = performance.now() - t0; c.s.close();
  assert.ok(ms < 90, `${ms} ms, not the five seconds he gives someone who goes on`); assert.equal(c.beats().at(-1), 'switch');
});

test('Indonesian calls have no such events, but the lines are there, and the model is told what happened', () => {
  for (const lang of ['en', 'id']) {
    const g = new Game({ memory: { calls: 0, crocWins: 0, kancilEscapes: 0, failedTricks: [], fellFor: [] }, now: () => 0, lang });
    assert.equal(g.onLostWords(), null, 'not before the call'); g.start(); const lines = [1, 2, 3].map(() => scriptedLine(g.onLostWords()));
    assert.equal(new Set(lines).size, 3); for (const l of lines) assert.ok(/\?/.test(l) && l.split(' ').length <= 14, l);
    const direction = JSON.stringify(buildMessages({ beat: g.onLostWords(), callerText: '(...)' }));
    assert.match(direction, lang === 'id' ? /mengulang/ : /say it again/); assert.doesNotMatch(direction, /The scene is over|Adegan sudah selesai/);
  }
});
