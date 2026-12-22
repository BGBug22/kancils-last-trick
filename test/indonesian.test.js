// Everything Kancil can say in Indonesian without the LLM must be fit to be spoken aloud:
// one pronoun ("aku"), one way of addressing the caller, short sentences, nothing a voice cannot read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TRICKS, LAST_TRICKS, localize } from '../src/tricks.js';
import { LINES, scriptedLine, directorNote, buildMessages } from '../src/persona.js';
import { harmonizeIndonesian, dropRepeatedAddress, sanitizeForSpeech } from '../src/speech.js';
import { classifyIntent } from '../src/intent.js';
import { Game } from '../src/game.js';

const ALL = [...TRICKS, ...LAST_TRICKS].map((t) => localize(t, 'id'));
const MEMORIES = [
  {},
  { calls: 1, lastEnding: 'crocodile_wins', crocWins: 1 },
  { calls: 2, lastEnding: 'kancil_escaped', kancilEscapes: 2 },
  { calls: 1, lastEnding: 'time_up' },
];

/** Every full turn the scripted fallback can produce. */
function scriptedTurns() {
  const out = [];
  for (const trick of ALL) {
    if (!trick.last) for (const memory of MEMORIES) out.push(['open ' + trick.id, scriptedLine({ kind: 'open', lang: 'id', trick, memory })]);
    for (const kind of ['press', 'fluster', 'switch', 'last_trick', 'escape']) out.push([`${kind} ${trick.id}`, scriptedLine({ kind, lang: 'id', trick })]);
    out.push([`press2 ${trick.id}`, scriptedLine({ kind: 'press', lang: 'id', trick, pressCount: 2 })]);
    out.push([`switch3 ${trick.id}`, scriptedLine({ kind: 'switch', lang: 'id', trick, round: 3 })]);
  }
  for (const kind of ['concede', 'time_up', 'bye']) out.push([kind, scriptedLine({ kind, lang: 'id' })]);
  return out;
}
const sentencesOf = (s) => s.split(/(?<=[.!?])\s+/).filter(Boolean);
const wordsOf = (s) => s.split(/\s+/).filter(Boolean);

test('Indonesian spoken lines: only "aku" for Kancil, only "kamu" / "Pak Buaya" for the caller', () => {
  for (const [name, line] of scriptedTurns()) {
    assert.doesNotMatch(line, /\b(saya|gue|gua|hamba|anda|kau|engkau|bapak|lu|elo)\b/i, `${name}: ${line}`);
    assert.doesNotMatch(line, /\bPak\b(?! Buaya)/, `${name}: "Pak" without "Buaya": ${line}`);
  }
  const all = scriptedTurns().map((t) => t[1]).join(' ');
  assert.match(all, /\b[Aa]ku\b/);
});

test('Indonesian spoken lines: nothing a voice cannot read (markdown, emoji, digits, brackets, quotes)', () => {
  for (const [name, line] of scriptedTurns()) {
    assert.doesNotMatch(line, /[*_#`~|<>[\](){}"“”]/, `${name}: ${line}`);
    assert.doesNotMatch(line, /\p{Extended_Pictographic}/u, `${name}: ${line}`);
    assert.doesNotMatch(line, /\d/, `${name}: digits must be written out: ${line}`);
    assert.doesNotMatch(line, /[;:]|\.\.\.|—|–/, `${name}: ${line}`);
    assert.equal(sanitizeForSpeech(line), line, `${name}: the speech sanitiser would change this line`);
  }
});

test('Indonesian spoken lines: short enough to say in one breath', () => {
  for (const [name, line] of scriptedTurns()) {
    const sentences = sentencesOf(line);
    assert.ok(sentences.length <= 7, `${name}: ${sentences.length} sentences (the session speaks at most 8 per turn)`);
    assert.ok(wordsOf(line).length <= 50, `${name}: ${wordsOf(line).length} words in one turn`);
    for (const s of sentences) assert.ok(wordsOf(s).length <= 16, `${name}: ${wordsOf(s).length} words: ${s}`);
  }
});

test('Indonesian spoken lines: "Pak Buaya" at most once per turn, and every opening names him once', () => {
  for (const [name, line] of scriptedTurns()) {
    const n = (line.match(/Pak Buaya/g) ?? []).length;
    assert.ok(n <= 1, `${name}: "Pak Buaya" ${n} times: ${line}`);
    if (name.startsWith('open ') || name === 'concede' || name === 'time_up') assert.equal(n, 1, `${name}: ${line}`);
  }
});

test('Indonesian spoken lines avoid stiff written words and English', () => {
  for (const [name, line] of scriptedTurns()) {
    assert.doesNotMatch(line, /\b(hanyalah|merupakan|tersebut|adalah|namun|akan tetapi|oleh karena|yakni|ialah|apabila|sehingga)\b/i, `${name}: ${line}`);
    assert.doesNotMatch(line, /\b(the|you|please|okay|sorry|yes|no)\b/i, `${name}: ${line}`);
  }
});

test('every Indonesian trick states its own logic: what Kancil claims, and what the crocodile must do', () => {
  for (const t of ALL) {
    assert.match(t.premise, /^Kamu /, `${t.id}: the premise is written as a direction to Kancil`);
    assert.doesNotMatch(t.premise, /\b(Kancil (bersikeras|berkata|mengaku|menjelaskan|berbisik|menawarkan|menunjukkan|menyerah)|ia|saya)\b/, `${t.id}: third-person narration invites the model to copy it`);
    assert.match(t.ask, /^Dia /, `${t.id}: the ask says what the crocodile does`);
    assert.ok(t.fallPhrases.length >= 4, t.id);
    for (const key of ['pitch', 'press', 'escape']) assert.ok(wordsOf(t[key]).length >= 6, `${t.id}.${key}`);
  }
  const root = ALL.find((t) => t.id === 'tree-root');
  assert.match(root.pitch, /bukan kakiku/);
  assert.match(root.pitch, /akar/);
  assert.match(root.pitch, /[Ll]epas dulu akarnya, baru gigit yang asli/);
  assert.match(root.premise, /jangan sampai terucap/);
  assert.match(root.escape, /memang kakiku/);
});

test('a pitch or a press never gives the trick away; only the escape line does', () => {
  for (const t of ALL) {
    for (const key of ['pitch', 'press']) {
      assert.doesNotMatch(t[key], /\b(tipu|menipu|kutipu|kabur|pura-pura|bayanganmu|sarang tawon)\b/i, `${t.id}.${key}: ${t[key]}`);
    }
  }
});

test('what the caller would naturally answer to each Indonesian pitch is understood', () => {
  const says = {
    'royal-count': 'Oke, kupanggil teman-temanku biar berjajar',
    'tree-root': 'Oh iya ya, mana kaki yang asli?',
    'ginger-salt': 'Yaudah aku ambil jahe dulu, jangan ke mana-mana',
    'kings-gong': 'Mana gongnya? Coba kulihat',
    'poison-berries': 'Waduh, cari penawarnya sana, cepat balik',
    'falling-sky': 'Iya iya, aku tahan batunya',
    'durian-season': 'Boleh deh, bulan depan ya',
    'bigger-crocodile': 'Mana dia? Biar kulawan',
    'last-song': 'Ya sudah, nyanyi satu lagu saja',
    'honest-kancil': 'Hmm, kamu jujur juga. Baiklah, kulepas',
    'count-to-ten': 'Siapa takut. Satu, dua, tiga',
  };
  for (const t of ALL) {
    // Choice B (audit 4): a bare question about the trick is neutral, not compliance.
    const expect = t.id === 'tree-root' ? 'neutral' : 'fall';
    assert.equal(classifyIntent(says[t.id], t, 'id'), expect, `${t.id}: ${says[t.id]}`);
    assert.equal(classifyIntent('Halah, akal-akalanmu saja', t, 'id'), 'resist', t.id);
    assert.equal(classifyIntent('Maksudnya gimana?', t, 'id'), 'neutral', t.id);
  }
});

test('Indonesian prompt: fixes the pronouns, forbids giving the trick away, and carries a spoken example', () => {
  const g = new Game({ lang: 'id' }); g.start(); const beat = g.onCallerTurn('Hmm');
  const messages = buildMessages({ beat });
  const system = messages[0].content;
  assert.match(system, /Sebut dirimu "aku"/);
  assert.match(system, /Jangan pernah "saya"/);
  assert.match(system, /"Pak Buaya", paling banyak sekali/);
  assert.match(system, /Jangan membongkar bahwa itu tipuan/);
  assert.doesNotMatch(system, /\d/, 'numbers in the prompt are written out, so the model does not copy digits');
  const note = directorNote(beat);
  assert.match(note, /Contoh arah kalimat, jangan disalin persis: "/);
  assert.ok(note.includes(beat.trick.pitch));
  for (const kind of ['press', 'fluster', 'switch', 'last_trick', 'escape', 'concede', 'time_up']) {
    const n = directorNote({ kind, lang: 'id', trick: beat.trick, failedTrick: beat.trick, mood: 'nervous' });
    assert.doesNotMatch(n, /undefined|null|\s{2,}/, `${kind}: ${n}`);
    assert.doesNotMatch(n, /\b(saya|Anda)\b/, kind);
  }
});

test('pronoun safety net: a stray "saya" or "Anda" from the model is spoken as "aku" / "kamu"', () => {
  assert.equal(harmonizeIndonesian('Saya akan lepaskan akar itu.'), 'Aku akan lepaskan akar itu.');
  assert.equal(harmonizeIndonesian('Kalau Anda mau, saya tunggu.'), 'Kalau kamu mau, aku tunggu.');
  assert.equal(harmonizeIndonesian('Kau tidak percaya?'), 'Kamu tidak percaya?');
  assert.equal(harmonizeIndonesian('Engkau buaya paling kuat.'), 'Kamu buaya paling kuat.');
  assert.equal(harmonizeIndonesian('Kakaku memang kayu, Pak Buaya, rasanya pahit.'), 'Yang kamu gigit memang kayu, Pak Buaya, rasanya pahit.');
  assert.equal(harmonizeIndonesian('Kakiku memang kayu, rasanya pahit.'), 'Yang kamu gigit memang kayu, rasanya pahit.');
  for (const s of ['Andai aku bisa terbang.', 'Kaum buaya itu kuat.', 'Aku tunggu di sini, Pak Buaya.', 'Pisau itu tajam.', 'Kakiku sakit.']) {
    assert.equal(harmonizeIndonesian(s), s);
  }
});

test('the closing lines for all three endings exist in Indonesian and name what happened', () => {
  assert.match(LINES.id.concede, /Kamu menang/);
  assert.match(LINES.id.concede, /cerdik/);
  assert.match(LINES.id.timeUp, /air pasang/);
  assert.match(LINES.id.timeUp, /[Tt]elepon aku lagi/);
  for (const t of ALL) assert.match(t.escape, /!$/, `${t.id}: the escape line is a shout`);
});

test('address safety net: "Pak Buaya" is spoken once per turn even if the model repeats it', () => {
  const turn = ['Ya sudah, lupakan yang tadi, Pak Buaya.', 'Hihihi, kasihan kamu, Pak Buaya.', 'Pak Buaya, lihat batu itu!', 'Pak Buaya!', 'Kakiku yang asli yang ini.'];
  const state = { seen: false };
  const out = turn.map((s) => dropRepeatedAddress(s, state));
  assert.deepEqual(out, ['Ya sudah, lupakan yang tadi, Pak Buaya.', 'Hihihi, kasihan kamu.', 'Lihat batu itu!', 'Pak Buaya!', 'Kakiku yang asli yang ini.']);
  assert.equal(dropRepeatedAddress('Aduh, Pak Buaya, sebentar.', { seen: false }), 'Aduh, Pak Buaya, sebentar.');
});

test('Indonesian prompt tells the model to speak, not to narrate its feelings', () => {
  const system = buildMessages({ beat: new Game({ lang: 'id' }).start() })[0].content;
  assert.match(system, /Jangan menceritakan perasaan/);
  assert.match(system, /Jangan menyingkat seperti telegram/);
  assert.match(directorNote(new Game({ lang: 'id' }).start()), /"Aduh, kakiku!"/);
});

test('a stammer written with ellipses becomes commas, which every voice can read', () => {
  assert.equal(sanitizeForSpeech('Ya, Pak Buaya, aku… aku… mau… pasrah.'), 'Ya, Pak Buaya, aku, aku, mau, pasrah.');
  assert.equal(sanitizeForSpeech('Tunggu... sebentar...'), 'Tunggu, sebentar.');
});

test('Indonesian second press differs from the first, and brush-offs rotate', () => {
  for (const t of ALL) assert.ok(t.press2 && t.press2 !== t.press, t.id);
  const t = ALL[0];
  assert.notEqual(
    scriptedLine({ kind: 'switch', lang: 'id', trick: t, round: 2 }),
    scriptedLine({ kind: 'switch', lang: 'id', trick: t, round: 3 }),
  );
});
