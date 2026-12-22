// The English persona must hold the same standard as the Indonesian one:
// one address per turn, short speakable sentences, no giving the trick away.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TRICKS, LAST_TRICKS, localize } from '../src/tricks.js';
import { LINES, scriptedLine, directorNote, buildMessages } from '../src/persona.js';
import { sanitizeForSpeech, SentenceSplitter, dropRepeatedAddress } from '../src/speech.js';
import { classifyIntent } from '../src/intent.js';
import { Game } from '../src/game.js';

const ALL = [...TRICKS, ...LAST_TRICKS].map((t) => localize(t, 'en'));
const MEMORIES = [
  {},
  { calls: 1, lastEnding: 'crocodile_wins', crocWins: 1 },
  { calls: 2, lastEnding: 'kancil_escaped', kancilEscapes: 2 },
  { calls: 1, lastEnding: 'time_up' },
];

function scriptedTurns() {
  const out = [];
  for (const trick of ALL) {
    if (!trick.last) for (const memory of MEMORIES) out.push(['open ' + trick.id, scriptedLine({ kind: 'open', lang: 'en', trick, memory })]);
    for (const kind of ['press', 'fluster', 'switch', 'last_trick', 'escape']) out.push([`${kind} ${trick.id}`, scriptedLine({ kind, lang: 'en', trick })]);
    out.push([`press2 ${trick.id}`, scriptedLine({ kind: 'press', lang: 'en', trick, pressCount: 2 })]);
    out.push([`switch3 ${trick.id}`, scriptedLine({ kind: 'switch', lang: 'en', trick, round: 3 })]);
  }
  for (const kind of ['concede', 'time_up', 'bye']) out.push([kind, scriptedLine({ kind, lang: 'en' })]);
  return out;
}
const sentencesOf = (s) => s.split(/(?<=[.!?])\s+/).filter(Boolean);
const wordsOf = (s) => s.split(/\s+/).filter(Boolean);

test('English spoken lines: nothing a voice cannot read, short enough for one breath', () => {
  for (const [name, line] of scriptedTurns()) {
    assert.doesNotMatch(line, /[*_#`~|<>[\](){}\"“”]/, `${name}: ${line}`);
    assert.doesNotMatch(line, /\p{Extended_Pictographic}/u, `${name}: ${line}`);
    assert.doesNotMatch(line, /\d/, `${name}: digits must be written out: ${line}`);
    assert.doesNotMatch(line, /[;:]|\.\.\.|—|–/, `${name}: ${line}`);
    assert.equal(sanitizeForSpeech(line), line, `${name}: the speech sanitiser would change this line`);
    const sentences = sentencesOf(line);
    assert.ok(sentences.length <= 7, `${name}: ${sentences.length} sentences`);
    assert.ok(wordsOf(line).length <= 50, `${name}: ${wordsOf(line).length} words in one turn`);
    for (const s of sentences) assert.ok(wordsOf(s).length <= 16, `${name}: ${wordsOf(s).length} words: ${s}`);
  }
});

test('English spoken lines: "Mister Crocodile" at most once per turn, and every opening names him once', () => {
  for (const [name, line] of scriptedTurns()) {
    const n = (line.match(/Mister Crocodile/g) ?? []).length;
    assert.ok(n <= 1, `${name}: "Mister Crocodile" ${n} times: ${line}`);
    if (name.startsWith('open ') || name === 'concede' || name === 'time_up') assert.equal(n, 1, `${name}: ${line}`);
  }
});

test('an English pitch or press never gives the trick away; only the escape line does', () => {
  for (const t of ALL) {
    for (const key of ['pitch', 'press']) {
      assert.doesNotMatch(t[key], /\b(fooled you|wasp nest|reflection|run away|escape)\b/i, `${t.id}.${key}: ${t[key]}`);
    }
    if (t.id !== 'last-song' && t.id !== 'honest-kancil') {
      assert.doesNotMatch(t.pitch, /\btricks?\b/i, `${t.id}.pitch leaks the mechanism: ${t.pitch}`);
    }
  }
});

test('what the caller would naturally answer to each English pitch is understood', () => {
  const says = {
    'royal-count': 'Okay, I will call the others to line up',
    'tree-root': 'Oh really, which leg is the real one?',
    'ginger-salt': 'Fine, I will fetch the ginger, stay here',
    'kings-gong': 'Where is the gong? Let me look',
    'poison-berries': 'Go find the antidote leaf, hurry back',
    'falling-sky': 'Yes yes, I will hold the rock',
    'durian-season': 'All right, next month then',
    'bigger-crocodile': 'Where is he? I will fight him',
    'last-song': 'Fine, one song only',
    'honest-kancil': 'Hmm, fair enough. I respect that',
    'count-to-ten': 'You are on. One, two, three',
  };
  for (const t of ALL) {
    // Choice B (audit 4): a bare question about the trick is neutral, not compliance.
    const expect = t.id === 'tree-root' ? 'neutral' : 'fall';
    assert.equal(classifyIntent(says[t.id], t, 'en'), expect, `${t.id}: ${says[t.id]}`);
    assert.equal(classifyIntent('Nice try, liar', t, 'en'), 'resist', t.id);
    assert.equal(classifyIntent('What do you mean?', t, 'en'), 'neutral', t.id);
  }
});

test('English prompt: one address, never reveal the trick, spoken example in the note', () => {
  const g = new Game({ lang: 'en' }); g.start(); const beat = g.onCallerTurn('hmm');
  const system = buildMessages({ beat })[0].content;
  assert.match(system, /"Mister Crocodile", at most once/);
  assert.match(system, /Never reveal that it is a trick/);
  assert.match(system, /Never narrate your feelings/);
  assert.doesNotMatch(system, /\d/, 'numbers in the prompt are written out, so the model does not copy digits');
  const note = directorNote(beat);
  assert.match(note, /Example direction for the wording, do not copy it word for word: "/);
  assert.ok(note.includes(beat.trick.pitch));
  for (const kind of ['press', 'fluster', 'switch', 'last_trick', 'escape', 'concede', 'time_up']) {
    const n = directorNote({ kind, lang: 'en', trick: beat.trick, failedTrick: beat.trick, mood: 'nervous' });
    assert.doesNotMatch(n, /undefined|null|\s{2,}/, `${kind}: ${n}`);
  }
});

test('panic is acting, not a broken model: at most one repeated word, sentences complete', () => {
  for (const lang of ['en', 'id']) {
    const beat = new Game({ lang }).start();
    const note = directorNote({ ...beat, mood: 'panicked' });
    if (lang === 'en') {
      assert.match(note, /At most one word in the whole reply may repeat/);
      assert.match(note, /short complete sentences/);
      assert.doesNotMatch(note, /broken sentences/);
    } else {
      assert.match(note, /Paling banyak satu kata/);
      assert.match(note, /kalimat pendek tapi lengkap/);
    }
  }
});

test('a caller who keeps winning or losing is remembered differently', () => {
  const beat = new Game({ lang: 'en' }).start();
  const beaten = directorNote({ ...beat, memory: { calls: 3, crocWins: 2, kancilEscapes: 1, lastEnding: 'crocodile_wins' } });
  assert.match(beaten, /beaten you more than once/);
  const fooled = directorNote({ ...beat, memory: { calls: 3, crocWins: 1, kancilEscapes: 2, lastEnding: 'kancil_escaped' } });
  assert.match(fooled, /fooled him more than once/);
  const idBeat = new Game({ lang: 'id' }).start();
  assert.match(directorNote({ ...idBeat, memory: { calls: 3, crocWins: 2, lastEnding: 'crocodile_wins' } }), /menang lebih dari sekali/);
});

test('the closing lines for all three endings exist in English and name what happened', () => {
  assert.match(LINES.en.concede, /You win/);
  assert.match(LINES.en.concede, /clever/);
  assert.ok(sentencesOf(LINES.en.concede).length <= 4);
  assert.ok(sentencesOf(LINES.id.concede).length <= 4);
  assert.match(LINES.en.timeUp, /tide/);
  assert.match(LINES.en.timeUp, /[Cc]all me again/);
  for (const t of ALL) assert.match(t.escape, /!$/, `${t.id}: the escape line is a shout`);
});

test('every English trick is directed at Kancil, and the second press pushes harder', () => {
  for (const t of ALL) {
    assert.match(t.premise, /^You /, `${t.id}: premise is a direction, not third-person narration`);
    assert.doesNotMatch(t.premise, /\bKancil (insists|explains|whispers|confesses|offers|admits|gives up)\b/, t.id);
    assert.match(t.ask, /^He /, `${t.id}: the ask says what the crocodile does`);
    assert.ok(t.press2 && t.press2 !== t.press, `${t.id}: second press differs from the first`);
  }
  const t = ALL[0];
  assert.notEqual(
    scriptedLine({ kind: 'switch', lang: 'en', trick: t, round: 2 }),
    scriptedLine({ kind: 'switch', lang: 'en', trick: t, round: 3 }),
  );
});


test('English address guard: model writes "Mr. Crocodile" three times, spoken once as "Mister Crocodile"', () => {
  const splitter = new SentenceSplitter('en', { englishAddress: true });
  const state = { seen: false, lang: 'en' };
  const spoken = [...splitter.push('Mr. Crocodile, look at my skinny legs. So thin, Mr. Crocodile! Come back next month, Mr. Crocodile. '), ...splitter.flush()]
    .map((sentence) => dropRepeatedAddress(sentence, state)).join(' ');
  assert.equal(spoken, 'Mister Crocodile, look at my skinny legs. So thin! Come back next month.');
});

test('English address guard: model writes "Pak Buaya" twice, spoken once as "Mister Crocodile"', () => {
  const splitter = new SentenceSplitter('en', { englishAddress: true });
  const state = { seen: false, lang: 'en' };
  const spoken = [...splitter.push('Pak Buaya, look at my skinny legs. So thin, Pak Buaya! '), ...splitter.flush()]
    .map((sentence) => dropRepeatedAddress(sentence, state)).join(' ');
  assert.equal(spoken, 'Mister Crocodile, look at my skinny legs. So thin!');
});
