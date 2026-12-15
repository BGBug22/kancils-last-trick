import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeForSpeech, SentenceSplitter } from '../src/speech.js';
import { scriptedLine, buildMessages, directorNote } from '../src/persona.js';
import { Game } from '../src/game.js';

test('strips markdown, emoji and stage directions', () => {
  assert.equal(sanitizeForSpeech('**Aduh!** *gasps* Wait 😅 (laughs) [pause] — please.'), 'Aduh! Wait, please.');
  assert.equal(sanitizeForSpeech('# Title\n- one\n- two'), 'Title one two');
  assert.equal(sanitizeForSpeech('It’s “fine”'), "It's fine");
});

test('splits a token stream into sentences', () => {
  const s = new SentenceSplitter();
  const out = [];
  for (const chunk of ['Adu', 'h! My le', 'g. Wait', ', Pak Buaya? I ', 'promise']) out.push(...s.push(chunk));
  out.push(...s.flush());
  assert.deepEqual(out, ['Aduh!', 'My leg.', 'Wait, Pak Buaya?', 'I promise']);
});

const MARKDOWN_OR_EMOJI = /[*_#`>|\[\]]|\p{Extended_Pictographic}/u;

for (const lang of ['en', 'id']) {
  test(`[${lang}] scripted lines for every beat are speakable`, () => {
    const g = new Game({ lang });
    const beats = [g.start(), g.onCallerTurn('hmm'), g.onCallerTurn('hmm'), g.onCallerTurn(lang === 'id' ? 'tidak' : 'no')];
    g.onInterrupt('x');
    beats.push(g.onCallerTurn('hmm'));
    beats.push(g.onCallerTurn(lang === 'id' ? 'tidak' : 'no'));
    beats.push(g.onCallerTurn(lang === 'id' ? 'tidak' : 'no'));
    beats.push(g.onCallerTurn(lang === 'id' ? 'tidak' : 'no'));
    const g2 = new Game({ lang }); g2.start(); g2.onCallerTurn('hmm'); beats.push(g2.onCallerTurn(lang === 'id' ? 'oke' : 'okay'));
    const g3 = new Game({ lang }); g3.start(); beats.push(g3.onTimeout());
    const kinds = new Set(beats.map((b) => b.kind));
    for (const k of ['open', 'pitch', 'press', 'switch', 'fluster', 'last_trick', 'concede', 'escape', 'time_up']) assert.ok(kinds.has(k), `missing beat ${k}`);
    for (const b of beats) {
      const line = scriptedLine(b);
      assert.ok(line.length > 15, b.kind);
      assert.ok(!MARKDOWN_OR_EMOJI.test(line), `${b.kind}: ${line}`);
      assert.equal(sanitizeForSpeech(line), line, `${b.kind} must already be clean`);
      assert.ok(directorNote(b).length > 30);
    }
  });
}

test('prompt language follows the call language and never leaks the note into the system role', () => {
  const en = buildMessages({ beat: new Game({ lang: 'en' }).start() });
  const gid = new Game({ lang: 'id' }); gid.start(); const id = buildMessages({ beat: gid.onCallerTurn('Halo'), callerText: 'Halo "Kancil"' });
  assert.match(en[0].content, /Plain spoken English only/);
  assert.match(id[0].content, /bahasa Indonesia sehari-hari/);
  assert.match(en.at(-1).content, /Private director note/);
  assert.match(id.at(-1).content, /Catatan sutradara/);
  assert.match(id.at(-1).content, /Pak Buaya berkata: "Halo 'Kancil'"/);
  assert.match(id.at(-1).content, /Siasatmu sekarang, "/);
});

test('speech safety nets: capital start, no shouting, digits and symbols become words', () => {
  assert.equal(sanitizeForSpeech('please. please open your jaws.'), 'Please. please open your jaws.');
  assert.equal(sanitizeForSpeech('PAK BUAYA, WAIT!'), 'Pak Buaya, Wait!');
  assert.equal(sanitizeForSpeech('Count to 10, then 21 more.'), 'Count to ten, then twenty one more.');
  assert.equal(sanitizeForSpeech('Hitung sampai 10 ya', 'id'), 'Hitung sampai sepuluh ya');
  assert.equal(sanitizeForSpeech('jahe & garam', 'id'), 'Jahe dan garam');
  assert.equal(sanitizeForSpeech('ginger & salt; 50% sure'), 'Ginger and salt, fifty percent sure');
  assert.equal(sanitizeForSpeech('dengar: ini penting'), 'Dengar, ini penting');
});

test('a model loop is spoken once or twice, never three times; rhythm repeats survive', () => {
  assert.equal(sanitizeForSpeech('I sing, I sing, I sing.'), 'I sing, I sing.');
  assert.equal(sanitizeForSpeech('please, please, please, please'), 'Please, please');
  assert.equal(sanitizeForSpeech('La la la, goodbye!'), 'La la la, goodbye!');
  assert.equal(sanitizeForSpeech('One, two, three, hop, hop, hop!'), 'One, two, three, hop, hop, hop!');
  assert.equal(sanitizeForSpeech('Ampun, ampun.'), 'Ampun, ampun.');
});

test('a comma-chained sentence longer than one breath is split at the middle comma', () => {
  const s = new SentenceSplitter('en');
  const long = 'Pak Buaya, I know you are biting an old tree root, and my real leg is waving over here, and if you let go of that root you will see it clearly.';
  const out = [...s.push(`${long} `), ...s.flush()];
  assert.equal(out.length, 2);
  for (const sentence of out) assert.ok(sentence.split(/\s+/).length <= 20, sentence);
  assert.match(out[1], /^[A-Z]/);
});
