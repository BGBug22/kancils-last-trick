// "Call again and he remembers you": not only that you called, but how it ended.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TRICKS, LAST_TRICKS, localize } from '../src/tricks.js';
import { LINES, concedeLine, directorNote, openLine, scriptedLine } from '../src/persona.js';
import { gateReply } from '../src/gate.js';
import { sanitizeForSpeech } from '../src/speech.js';
import { classifyIntent } from '../src/intent.js';
import { CallerMemory } from '../src/memory.js';
import { runScript } from '../sim/simulator.js';
import { mockServer, kancilLines, tmpDir } from './helpers.js';

const IDS = [...TRICKS, ...LAST_TRICKS].map((t) => t.id);
const LAST_IDS = LAST_TRICKS.map((t) => t.id);
const NAME = { en: 'Mister Crocodile', id: 'Pak Buaya' };
const say = (...l) => l.map((x) => ({ say: x }));

/** Every way a call can have ended before. */
const MEMORIES = [
  ...IDS.map((lastTrick) => ({ calls: 1, kancilEscapes: 1, lastEnding: 'kancil_escaped', lastTrick })),
  ...LAST_IDS.map((lastTrick) => ({ calls: 1, crocWins: 1, lastEnding: 'crocodile_wins', lastTrick })),
  { calls: 1, lastEnding: 'time_up', lastTrick: 'royal-count' }, { calls: 1, lastEnding: 'hung_up', lastTrick: 'royal-count' },
  { calls: 1, lastEnding: 'kancil_escaped' }, { calls: 1, lastEnding: 'crocodile_wins' }, { calls: 1 }, {},
  ...[2, 3, 4].map((n) => ({ calls: n, hangUps: n, lastEnding: 'hung_up' })),
];

test('every opening can be spoken, names the caller once, and says that his leg is caught', () => {
  for (const lang of ['en', 'id']) {
    const lines = MEMORIES.map((memory) => openLine({ kind: 'open', lang, memory }));
    for (const line of lines) {
      assert.equal(sanitizeForSpeech(line, lang), line, line);
      assert.equal((line.match(new RegExp(NAME[lang], 'g')) ?? []).length, 1, line);
      assert.match(line, lang === 'en' ? /my leg/ : /kakiku/, line);
      assert.match(line, lang === 'en' ? /do not eat me/ : /[Jj]angan dimakan/, line);
      const sentences = line.split(/(?<=[.!?])\s+/);
      for (const s of sentences) assert.ok(s.split(/\s+/).length <= 16, s);
      assert.ok(line.split(/\s+/).length <= 32, line);
      const v = gateReply(sentences, { kind: 'open', lang, trick: { id: 'royal-count' } });
      assert.ok(v.ok && !v.dropped.length, `${line} ${JSON.stringify(v.dropped)}`);
    }
    assert.equal(new Set(lines.slice(0, IDS.length + LAST_IDS.length + 2)).size, IDS.length + LAST_IDS.length + 2, 'each ending has an opening of its own');
  }
});

test('records written before this change still work', () => {
  assert.match(openLine({ lang: 'en', memory: { calls: 2, lastEnding: 'crocodile_wins' } }), /^Ampun, it is you again, Mister Crocodile\. The sharp one\./);
  assert.match(openLine({ lang: 'en', memory: { calls: 2, lastEnding: 'kancil_escaped', lastTrick: 'a-trick-that-no-longer-exists' } }), /^Wah, Mister Crocodile, back for more\?/);
  assert.match(openLine({ lang: 'id', memory: { calls: 2, lastEnding: 'crocodile_wins' } }), /^Ampun, kamu lagi\./);
});

test('the model is told what happened last time as well, in both languages', () => {
  const trick = localize(TRICKS[1], 'en');
  assert.match(directorNote({ kind: 'open', lang: 'en', trick, mood: 'smug', memory: { calls: 1, lastEnding: 'kancil_escaped', lastTrick: 'ginger-salt' } }), /Did you ever find that ginger\?/);
  assert.match(directorNote({ kind: 'open', lang: 'id', trick: localize(TRICKS[1], 'id'), mood: 'smug', memory: { calls: 1, lastEnding: 'kancil_escaped', lastTrick: 'ginger-salt' } }), /Jahenya sudah ketemu belum\?/);
  assert.doesNotMatch(directorNote({ kind: 'open', lang: 'en', trick, mood: 'smug', memory: { calls: 0 } }), /last time/);
});

test('losing to the same caller again gets a new goodbye that still says who won', () => {
  for (const [lang, name] of [['en', /Mister Crocodile/g], ['id', /Pak Buaya/g]]) {
    const lines = [0, 1, 2].map((crocWins) => concedeLine({ lang, memory: { crocWins } }));
    assert.equal(new Set(lines).size, 3);
    for (const line of lines) {
      assert.equal(sanitizeForSpeech(line, lang), line);
      assert.equal((line.match(name) ?? []).length, 1, line);
      assert.ok(gateReply(line.split(/(?<=[.!?])\s+/), { kind: 'concede', lang }).ok, line);
    }
    assert.equal(concedeLine({ lang, memory: {} }), LINES[lang].concede);
    assert.equal(scriptedLine({ kind: 'concede', lang, memory: { crocWins: 3 } }), LINES[lang].concede);
  }
});

test('the story on the table is remembered with the ending, not the phone number', () => {
  const m = new CallerMemory({ dir: tmpDir() });
  assert.equal(m.get('+15550100051').lastTrick, null);
  m.recordCall('+15550100051', { ending: 'kancil_escaped', failedTricks: [], fellFor: 'kings-gong', lastTrick: 'kings-gong' });
  assert.equal(m.get('+15550100051').lastTrick, 'kings-gong');
  m.recordCall('+15550100051', { ending: 'hung_up', failedTricks: [] });
  assert.equal(m.get('+15550100051').lastTrick, null);
});

test('four calls in a row: he teases about the count, then about the hang-up, then about the next one', async () => {
  const s = await mockServer({ config: { replyStyle: { en: 'reaction', id: 'free' } } });
  try {
    const setup = { from: '+15550100052', lang: 'en' };
    const wait = () => new Promise((r) => setTimeout(r, 40));
    const one = await runScript({ url: s.url, setup, steps: say('Hello.', 'Fine, I will call my friends and we line up.') });
    assert.equal(JSON.parse(one.outbound.at(-1).handoffData).ending, 'kancil_escaped');
    await wait();
    const two = await runScript({ url: s.url, setup, steps: say('Hello.') });
    assert.match(kancilLines(two)[0], /^You again, Mister Crocodile! Are your friends still standing in that line\?/);
    await wait();
    const three = await runScript({ url: s.url, setup, steps: [] });
    assert.match(kancilLines(three)[0], /^You hung up on me, Mister Crocodile!/);
    await wait();
    const four = await runScript({ url: s.url, setup, steps: [] });
    assert.match(kancilLines(four)[0], /^You hung up on me again, Mister Crocodile!/);
    assert.notEqual(kancilLines(four)[0].split('! ').at(-1), kancilLines(three)[0].split('! ').at(-1));
  } finally { await s.close(); }
});

test('asking Kancil why he does not do it himself is a question, not a refusal', () => {
  const by = (id, lang) => localize([...TRICKS, ...LAST_TRICKS].find((t) => t.id === id), lang);
  for (const [id, lang, text, want] of [
    ['falling-sky', 'en', "Why can't you hold it yourself?", 'neutral'],
    ['ginger-salt', 'en', "Why don't you fetch it?", 'neutral'],
    ['royal-count', 'en', "Can't you count them alone?", 'neutral'],
    ['falling-sky', 'id', 'Kenapa tidak kamu tahan batunya sendiri?', 'neutral'],
    ['ginger-salt', 'id', 'Kenapa kamu tidak ambil jahe sendiri?', 'neutral'],
    ['ginger-salt', 'id', 'Aku tidak akan ambil jahe.', 'resist'],
    ['falling-sky', 'en', 'I will not hold it.', 'resist'],
    ['royal-count', 'en', "Don't you dare count us!", 'resist'],
    ['royal-count', 'en', "Why don't you shut up?", 'resist'],
  ]) assert.equal(classifyIntent(text, by(id, lang), lang), want, text);
});
