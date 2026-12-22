// The gate reads every sentence the model wrote before it is spoken.
// The first block is the live English call of 23 Dec 2026, 01.06 WIB, word for word.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gateReply } from '../src/gate.js';
import { TRICKS, LAST_TRICKS, localize } from '../src/tricks.js';
import { LINES, scriptedLine } from '../src/persona.js';
import { SentenceSplitter } from '../src/speech.js';
import { CallSession } from '../src/session.js';

const split = (text, lang = 'en') => {
  const s = new SentenceSplitter(lang, { englishAddress: lang === 'en' });
  return [...s.push(`${text} `), ...s.flush()];
};
const gate = (kind, id, caller, text, lang = 'en') => gateReply(split(text, lang), { kind, lang, trick: { id } }, caller);

test('live call: a reply that stops mid-sentence and announces a trick is replaced', () => {
  const v = gate('switch', 'tree-root', 'No. I will eat you.', 'I know you want me, Mister Crocodile, but I have a trick. Ha! Poor you');
  assert.equal(v.ok, false);
  assert.deepEqual(v.dropped.map((d) => d.reason).slice(0, 2), ['gives_away', 'cut_off']);
});

test('live call: only the sentence that gives the plan away is dropped, the answer to "Why?" stays', () => {
  const v = gate('press', 'royal-count', 'Why?', "Because I need freedom, Mister Crocodile. The King hates a wrong number, so line every crocodile from this bank to the far bank. Count them, then I'll be quick. Will you line them up?");
  assert.equal(v.ok, true);
  assert.match(v.sentences[0], /^The King hates a wrong number/);
});

test('live call: "I win" while begging is dropped, the last wish stays', () => {
  const v = gate('last_trick', 'last-song', 'No.', 'I win, Mister Crocodile, no more tricks. One last wish. Let me sing my farewell song. Open your jaws for one breath, please.');
  assert.equal(v.ok, true);
  assert.doesNotMatch(v.sentences.join(' '), /I win/);
  assert.match(v.sentences.join(' '), /farewell song/);
});

test('live call: handing the caller his own words back is dropped', () => {
  const v = gate('switch', 'ginger-salt', 'Nice try.', 'Nice try, Mister Crocodile. Never mind that. Mouse-deer is bitter without ginger and salt.');
  assert.equal(v.ok, true);
  assert.equal(v.sentences[0], 'Never mind that.');
});

test('live call: the good replies pass untouched', () => {
  for (const [kind, id, caller, text] of [
    ['open', 'royal-count', '', "Aduh, my leg! Please, Mister Crocodile, let me go, I promise I won't bite you back."],
    ['pitch', 'royal-count', 'Hello.', "Hello, Mister Crocodile. The King sent me, he hosts a feast, call friends, line up, and I'll count them."],
    ['concede', 'last-song', 'No.', 'You win, Mister Crocodile. Your jaws are sharp, I admire that. Tell the riverbank animals I was clever, please. Goodbye.'],
  ]) {
    const v = gate(kind, id, caller, text);
    assert.equal(v.ok, true, text); assert.equal(v.dropped.length, 0, JSON.stringify(v.dropped));
  }
});

test('every scripted line in both languages passes its own gate', () => {
  for (const lang of ['en', 'id']) {
    for (const t of [...TRICKS, ...LAST_TRICKS].map((x) => localize(x, lang))) {
      for (const kind of ['open', 'pitch', 'press', 'fluster', 'switch', 'last_trick', 'nudge', 'escape', 'concede', 'time_up']) {
        for (const pressCount of [1, 2]) {
          const line = scriptedLine({ kind, lang, trick: t, pressCount, memory: {} });
          const v = gateReply(split(line, lang), { kind, lang, trick: t }, 'no');
          assert.ok(v.ok && v.dropped.length === 0, `${lang} ${kind} ${t.id}: ${JSON.stringify(v.dropped)} in: ${line}`);
        }
      }
    }
    assert.ok(LINES[lang].concede);
  }
});

test('Kancil may deny a trick, but not announce one', () => {
  assert.equal(gate('press', 'tree-root', 'Is this a trick?', 'This is not a trick, Mister Crocodile. Taste it, that is wood.').dropped.length, 0);
  assert.equal(gate('press', 'tree-root', 'Bohong!', 'Aku tidak menipu, Pak Buaya. Itu benar-benar akar.', 'id').dropped.length, 0);
  assert.equal(gate('press', 'tree-root', 'hmm', 'Let me show you my trick. That is wood, not a leg.').dropped[0].reason, 'gives_away');
  assert.equal(gate('press', 'tree-root', 'hmm', 'Lepaskan aku supaya aku bisa kabur. Itu cuma akar pohon.', 'id').dropped[0].reason, 'gives_away');
});

test('teasing a returning caller about last time is allowed', () => {
  for (const [lang, text] of [
    ['en', 'Wah, Mister Crocodile, back for more? I fooled you last time.'],
    ['en', 'Aduh, you again! I won last time, remember?'],
    ['id', 'Wah, kamu lagi! Terakhir kali aku yang menang, ingat?'],
  ]) assert.equal(gate('open', 'royal-count', '', text, lang).dropped.length, 0, text);
  assert.equal(gate('press', 'last-song', 'No.', 'I win, Mister Crocodile. Just one small song, please?').dropped[0].reason, 'wrong_winner');
});

test('a new trick that never names its subject is replaced, because the caller could not react to it', () => {
  assert.equal(gate('pitch', 'kings-gong', 'Hello.', 'Hello, Mister Crocodile. What a lovely evening it is.').ok, false);
  assert.equal(gate('pitch', 'kings-gong', 'Hello.', 'Hello, Mister Crocodile. There is a golden gong behind you.').ok, true);
});

test('the ending must be the right ending', () => {
  assert.equal(gate('concede', 'last-song', 'No.', 'I win, Mister Crocodile. Goodbye, and thank you.').ok, false);
  assert.equal(gate('escape', 'last-song', 'Okay.', 'La la la, goodbye! You got fooled, Mister Crocodile!').ok, true);
  assert.equal(gate('escape', 'last-song', 'Okay.', 'You win, Mister Crocodile. I give up.').ok, false);
});

test('in a session: the rejected reply is never sent, the scripted line is, and the log says why', async () => {
  const sent = []; const logs = [];
  const answers = ['Aduh, my leg! Please let me go, Mister Crocodile.', 'I have a trick, Mister Crocodile. Ha! Poor Mister Crocodile'];
  const llm = { name: 'fake', async *stream() { yield* answers.shift().match(/.{1,6}/gs); } };
  const memory = { get: () => ({ calls: 0, failedTricks: [] }), keyFor: () => 'x', recordCall() {} };
  const s = new CallSession({ send: (m) => sent.push(m), llm, memory, log: (event, data) => logs.push({ event, ...data }), config: { defaultLang: 'en', idleNudgeMs: 0 } });
  await s.handle({ type: 'setup', from: '+1', customParameters: { lang: 'en' } });
  await s.handle({ type: 'prompt', voicePrompt: 'Hello.', last: true });
  s.close();
  assert.equal(sent.length, 2);
  assert.doesNotMatch(sent[1].token, /I have a trick/);
  assert.match(sent[1].token, /[.!?]$/);
  assert.equal((sent[1].token.match(/Mister Crocodile/g) ?? []).length, 1);
  const g = logs.find((l) => l.event === 'llm_gate');
  assert.equal(g.action, 'scripted');
  assert.equal(logs.find((l) => l.event === 'llm_fallback').reason, 'rejected by gate');
  assert.equal(logs.filter((l) => l.event === 'kancil').at(-1).source, 'script');
});
