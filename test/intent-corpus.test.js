// Labelled-corpus tests for the caller-intent classifier.
// corpus/intent-corpus.js   development corpus (written alongside the rules)
// corpus/intent-heldout*.json  corpora written by workers who never saw the classifier
// corpus/intent-baseline.js frozen copy of the old keyword classifier, to prove the new one is not worse
import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyIntent, analyzeIntent, detectLang } from '../src/intent.js';
import { classifyIntent as baseline } from '../corpus/intent-baseline.js';
import { CORPUS_ID, CORPUS_EN } from '../corpus/intent-corpus.js';
import { score, loadHeldOut } from '../scripts/intent-accuracy.js';
import { TRICKS, LAST_TRICKS, localize } from '../src/tricks.js';

const trick = (id, lang) => localize([...TRICKS, ...LAST_TRICKS].find((t) => t.id === id), lang);
const rowsOf = (corpus, lang) => corpus.map(([text, key, expect]) => ({ text, lang, trick: key, expect }));

test('corpus is big enough and covers negation and slang', () => {
  assert.ok(CORPUS_ID.length >= 60, `Indonesian corpus has ${CORPUS_ID.length}`);
  assert.ok(CORPUS_EN.length >= 40, `English corpus has ${CORPUS_EN.length}`);
  const idText = CORPUS_ID.map((r) => r[0].toLowerCase()).join(' | ');
  for (const w of ['jangan', 'tidak', 'nggak', 'gak', 'ogah', 'emoh', 'yaudah', 'boleh deh', 'oke deh']) assert.ok(idText.includes(w), `corpus lacks "${w}"`);
  const enText = CORPUS_EN.map((r) => r[0].toLowerCase()).join(' | ');
  for (const w of ["don't", "won't", 'no way', 'fine']) assert.ok(enText.includes(w), `corpus lacks "${w}"`);
  for (const rows of [CORPUS_ID, CORPUS_EN]) for (const label of ['fall', 'resist', 'neutral']) assert.ok(rows.filter((r) => r[2] === label).length >= 10);
});

for (const [lang, corpus] of [['id', CORPUS_ID], ['en', CORPUS_EN]]) {
  test(`development corpus (${lang}): at least 95% right, never a wrong ending, better than the old classifier`, () => {
    const rows = rowsOf(corpus, lang);
    const now = score(rows, classifyIntent);
    const old = score(rows, baseline);
    assert.ok(now.right / now.total >= 0.95, `${now.right}/${now.total}`);
    assert.equal(now.wrongDecision, 0, 'no fall<->resist confusion and no wrongly ended game on the development corpus');
    assert.ok(now.right > old.right, `new ${now.right} vs old ${old.right}`);
  });
}

test('held-out corpora: clearly better than the old classifier, with fewer wrong endings', () => {
  const sets = loadHeldOut();
  assert.ok(sets.length >= 1, 'at least one held-out corpus present');
  for (const { name, rows } of sets) {
    for (const lang of ['id', 'en']) {
      const part = rows.filter((r) => r.lang === lang);
      const now = score(part, classifyIntent);
      const old = score(part, baseline);
      assert.ok(now.right / now.total >= 0.75, `${name} ${lang}: ${now.right}/${now.total}`);
      assert.ok(now.right > old.right, `${name} ${lang}: new ${now.right} vs old ${old.right}`);
      assert.ok(now.wrongDecision < old.wrongDecision, `${name} ${lang}: wrong decisions ${now.wrongDecision} vs ${old.wrongDecision}`);
    }
  }
});

test('negation flips the meaning (Indonesian)', () => {
  const t = trick('royal-count', 'id');
  for (const s of ['Jangan harap kulepas', 'Aku tidak percaya', 'Nggak mau', 'gak bakal aku lepasin', 'Ogah', 'Emoh ah', 'tidak akan pernah kulepaskan kamu', 'aku nggak akan ketipu lagi']) {
    assert.equal(classifyIntent(s, t, 'id'), 'resist', s);
  }
  for (const s of ['Yaudah, kulepas', 'Boleh deh', 'Oke deh', 'Iya iya, pergi sana', 'Nggak apa-apa, pergilah', 'Baiklah aku percaya']) {
    assert.equal(classifyIntent(s, t, 'id'), 'fall', s);
  }
});

test('negation flips the meaning (English)', () => {
  const t = trick('royal-count', 'en');
  for (const s of ["I'm not letting you go", "I don't believe you", 'No way', "I won't fall for that", 'Yeah, right.', 'Nope', "You're not going anywhere"]) {
    assert.equal(classifyIntent(s, t, 'en'), 'resist', s);
  }
  for (const s of ['Fine, go', "Alright, I'll let you go", 'Sure, why not', 'Okay okay, you can go', 'That makes sense']) {
    assert.equal(classifyIntent(s, t, 'en'), 'fall', s);
  }
});

test('curly apostrophes, stretched vowels and missing punctuation do not change the result', () => {
  const t = trick('royal-count', 'en');
  assert.equal(classifyIntent('I don’t believe you', t, 'en'), 'resist');
  assert.equal(classifyIntent('i dont believe you', t, 'en'), 'resist');
  assert.equal(classifyIntent('nooo', t, 'en'), 'resist');
  const i = trick('royal-count', 'id');
  assert.equal(classifyIntent('nggaaak mauuu', i, 'id'), 'resist');
  assert.equal(classifyIntent('okeee deh', i, 'id'), 'fall');
  assert.equal(classifyIntent('engga mau', i, 'id'), 'resist');
});

test('unclear speech never ends the story', () => {
  const cases = [
    ['Kenapa harus kulepas?', 'id'], ['Kalau kamu bohong, kumakan kamu', 'id'], ['Hmm, mungkin iya', 'id'], ['Oke, terus?', 'id'],
    ['Aku nggak tahu', 'id'], ['Kamu nggak bohong kan?', 'id'], ['Entahlah', 'id'], ['Halo? Suaranya putus-putus', 'id'],
    ['Why should I let you go?', 'en'], ['If you are lying I will eat you', 'en'], ['Maybe', 'en'], ['Okay, and then what?', 'en'],
    ["I don't know", 'en'], ['Are you sure?', 'en'], ['Go on', 'en'], ['Sorry, what did you say?', 'en'],
  ];
  for (const [s, lang] of cases) assert.equal(classifyIntent(s, trick('royal-count', lang), lang), 'neutral', s);
});

test('analyzeIntent explains itself and is deterministic', () => {
  const t = trick('royal-count', 'id');
  const a = analyzeIntent('Jangan harap kulepas', t, 'id');
  assert.equal(a.intent, 'resist');
  assert.ok(a.events.length >= 1);
  for (let i = 0; i < 5; i += 1) assert.deepEqual(analyzeIntent('Jangan harap kulepas', t, 'id'), a);
});

test('classifier is fast enough to run on every caller turn', () => {
  const rows = [...rowsOf(CORPUS_ID, 'id'), ...rowsOf(CORPUS_EN, 'en')].map((r) => [r.text, trick(r.trick, r.lang), r.lang]);
  for (const [s, t, l] of rows) classifyIntent(s, t, l);
  const t0 = process.hrtime.bigint();
  for (let k = 0; k < 20; k += 1) for (const [s, t, l] of rows) classifyIntent(s, t, l);
  const perCallMs = Number(process.hrtime.bigint() - t0) / 1e6 / (20 * rows.length);
  assert.ok(perCallMs < 2, `average ${perCallMs.toFixed(3)} ms per utterance`);
});

test('language guess understands everyday Indonesian', () => {
  for (const s of ['ogah ah', 'yaudah lepasin aja', 'gue ga mau', 'emoh', 'pergi sana', 'terus gimana']) assert.equal(detectLang(s), 'id', s);
  for (const s of ['no way', 'fine, go', "I don't believe you", 'okay let me see']) assert.equal(detectLang(s), 'en', s);
});
