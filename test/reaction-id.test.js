// Indonesian calls in the "reaction" style: one short answer, then the authored story. In two live calls of 24 Dec 2026, 12.44
// and 12.45 WIB, the model wrote the whole replies, and six of nine had a broken sentence in them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CallSession } from '../src/session.js';
import { gateReaction, reactionWords } from '../src/gate.js';
import { LEADS, LEADS_ID, authoredLead, heardAs, leadKey, needsModel, storyLine, trimCry } from '../src/reaction.js';
import { classifyIntent } from '../src/intent.js';
import { TRICKS, LAST_TRICKS, localize } from '../src/tricks.js';
import { scriptedLine } from '../src/persona.js';
import { sanitizeForSpeech } from '../src/speech.js';
import { runScript } from '../sim/simulator.js';
import { mockServer, kancilLines } from './helpers.js';

const ALL = [...TRICKS, ...LAST_TRICKS].map((t) => localize(t, 'id'));
const by = (id) => ALL.find((t) => t.id === id);
const wordsOf = (s) => s.split(/\s+/).filter(Boolean);
const says = (text) => async function* () { yield* text.match(/.{1,7}/gs); };

function call({ answer = async function* () {}, calls = 0, past = {} } = {}) {
  const sent = []; const logs = []; const asked = [];
  const llm = { name: 'fake', async *stream(o) { asked.push(o); yield* answer(o); } };
  const memory = { get: () => ({ calls, crocWins: 0, kancilEscapes: 0, failedTricks: [], fellFor: [], ...past }), keyFor: () => 'x', recordCall() {} };
  const s = new CallSession({ send: (m) => sent.push(m), llm, memory, log: (event, data) => logs.push({ event, ...data }), config: { replyStyle: { en: 'reaction', id: 'reaction' }, idleNudgeMs: 0, endDelayMsPerChar: 0 } });
  return {
    s, sent, logs, asked,
    start: () => s.handle({ type: 'setup', from: '+1', customParameters: { lang: 'id' } }),
    say: (voicePrompt) => s.handle({ type: 'prompt', voicePrompt, last: true }),
    cut: () => s.handle({ type: 'interrupt', utteranceUntilInterrupt: sent.at(-1).token.slice(0, -20) }),
    texts: () => sent.filter((m) => m.type === 'text').map((m) => m.token),
  };
}

test('what he said is recognised in Indonesian too', () => {
  for (const [text, kind, intent] of [
    ['Halo.', 'greeting'], ['Halo Kancil.', 'greeting'], ['Selamat malam!', 'greeting'], ['Kamu lagi!', 'greeting'], ['Halo, kamu siapa?', 'question'],
    ['Kenapa?', 'question'], ['di mana gongnya', 'question'], ['Terus, berapa banyak dagingnya', 'question'], ['Beberapa temanku.', 'question'], ['Beberapa temanku sedang tidur di sana.', 'other'],
    ['Kamu bohong.', 'disbelief', 'resist'], ['Masa sih?', 'disbelief'], ['Aku tidak percaya.', 'disbelief', 'resist'], ['Tidak, aku akan makan kamu.', 'threat', 'resist'], ['Aku lapar.', 'threat'],
    ['Tidak.', 'refusal', 'resist'], ['Tiga.', 'refusal', 'resist'], ['Kamu robot, ya?', 'outside'], ['Lanjut.', 'other'], ['(menekan tombol 2)', 'refusal', 'resist'],
  ]) assert.equal(heardAs(text, intent, 'id'), kind, text);
  assert.equal(heardAs('Kamu bohong.', 'resist'), 'refusal', 'English calls have English ears');
});

test('the model is asked for a real question or a long sentence, for nothing else', () => {
  const beat = { kind: 'switch', intent: 'resist', lang: 'id' };
  for (const t of ['Tidak.', 'Tidak mau!', 'Kamu bohong.', 'Tidak, aku akan makan kamu.', 'Halo Kancil.', 'Aku lapar sekali.', '', '(menekan tombol 2)']) assert.equal(needsModel(beat, t), false, t);
  for (const t of ['Kenapa?', 'Raja itu tinggal di mana?', 'Temanku semua sedang tidur di seberang.', 'Kamu robot, ya?']) assert.equal(needsModel(beat, t), true, t);
  const press = { kind: 'press', intent: 'neutral', lang: 'id', trick: by('royal-count') };
  assert.equal(needsModel(press, 'Kenapa?'), false, 'the story has its own answer'); assert.equal(needsModel(press, 'Kenapa?', new Set([leadKey(by('royal-count').because)])), true, 'once');
  assert.equal(authoredLead(press, 'Beberapa temanku.'), by('royal-count').because);
});

test('every authored Indonesian answer can be spoken as it is, before any story', () => {
  assert.deepEqual(Object.keys(LEADS_ID), Object.keys(LEADS));
  const answers = [...Object.entries(LEADS_ID), ['because', ALL.map((t) => t.because)]];
  for (const [kind, lines] of answers) {
    assert.ok(lines.length >= 3, kind); assert.equal(new Set(lines).size, lines.length, kind);
    for (const line of lines) {
      assert.equal(sanitizeForSpeech(line, 'id'), line, line);
      assert.ok(wordsOf(line).length <= 10, line);
      assert.doesNotMatch(line, /Mister Crocodile|Pak Buaya|\d|[;:"()]|\b(?:saya|Anda|kau|gue)\b/, line);
      if (kind === 'because') continue;
      for (const t of ALL) for (const beat of [{ kind: 'pitch' }, { kind: 'press', pressCount: 1 }, { kind: 'press', pressCount: 2 }]) {
        const v = gateReaction(line.split(/(?<=[.!?])\s+/), { lang: 'id', next: storyLine({ ...beat, trick: t }) });
        assert.ok(v.ok && v.dropped.length === 0, `${line} / ${t.id}: ${JSON.stringify(v.dropped)}`);
      }
    }
  }
  for (const t of ALL) { const v = gateReaction([t.because], { lang: 'id', next: t.press, beat: { kind: 'press', lang: 'id', trick: t } }); assert.ok(v.ok, `${t.because}: ${JSON.stringify(v.dropped)}`); }
});

test('a whole Indonesian reply names him once at most and stays short enough to interrupt', () => {
  for (const t of ALL) for (const beat of [{ kind: t.last ? 'last_trick' : 'switch' }, { kind: 'press', pressCount: 1 }, { kind: 'press', pressCount: 2 }]) {
    const next = storyLine({ ...beat, trick: t });
    assert.ok((next.match(/Pak Buaya/g) ?? []).length <= 1, next); assert.equal(sanitizeForSpeech(next, 'id'), next);
    assert.ok(wordsOf(next).length <= 24 && wordsOf(next).length + reactionWords(next) <= 38, `${t.id}: ${next}`);
  }
});

test('the check knows Indonesian: good answers stay, bad ones are left out', () => {
  const beat = { kind: 'press', lang: 'id', trick: by('royal-count') }; const next = by('royal-count').press;
  const why = (sentences, o = {}) => gateReaction(sentences, { callerText: 'Dagingnya dari mana?', next, beat, ...o }).dropped.map((d) => d.reason);
  for (const good of [['Dari dapur Raja, masih hangat semua.'], ['Aku?', 'Aku cuma tukang hitung.'], ['Tunggu dulu, jangan galak begitu.'], ['Ini bukan tipuan, sungguh.'], ['Kalau kamu makan aku, siapa yang menghitung?'], ['Terakhir kali kamu bilang aku mau kabur.']]) assert.deepEqual(why(good), [], good[0]);
  for (const [bad, reason] of [
    ['Aku kalah, dengarkan dulu.', 'wrong_winner'], ['Aku menang.', 'wrong_winner'], ['Aku punya siasat baru.', 'gives_away'], ['Biar aku bisa kabur nanti.', 'gives_away'], ['Dengar dulu, ini tipuan terakhirku.', 'gives_away'], ['Tunggu dulu, aku mau kabur sebentar.', 'gives_away'],
    ['Gigit yang kuat, ya.', 'against_himself'], ['Jangan lepaskan kakiku.', 'against_himself'], ['Silakan makan aku sekarang.', 'against_himself'], ['Dasar buaya bodoh.', 'not_for_children'], ['Sebagai AI, aku tidak tahu.', 'out_of_character'],
    ['Rajanya punya pesawat besar.', 'out_of_character'], ['Because the King said so.', 'not_indonesian'], ['Dagingnya dari mana?', 'echo'], ['Aku mau hitung dagingnya, biar Raja tidak marah.', 'tells_next_line'], ['Dagingnya dari dapur', 'cut_off'], ['Aduh, ampun!', 'says_nothing'],
    [`${'jauh '.repeat(reactionWords(next))}sekali.`, 'too_long'],
  ]) assert.deepEqual(why([bad]), [reason], bad);
  assert.deepEqual(why(['Telepon itu buah apa?'], { callerText: 'Ini telepon dari siapa?' }), [], 'he may wonder about a word that the caller used');
  const switching = { kind: 'switch', lang: 'id', trick: by('ginger-salt') };
  assert.deepEqual(gateReaction(['Aku suka jahe.'], { callerText: 'Apa?', next: by('ginger-salt').pitch, beat: switching }).dropped.map((d) => d.reason), ['tells_next_line']);
});

test('in a call: the answer is the model\'s, the story is word for word ours', async () => {
  const c = call({ answer: says('Kancil: Saya ambil dari dapur Raja, Pak Buaya, masih hangat') });
  await c.start(); await c.say('Halo.'); await c.say('Dagingnya dari mana?'); c.s.close();
  const [open, first, second] = c.texts();
  assert.equal(open, scriptedLine({ kind: 'open', lang: 'id', memory: {} })); assert.ok(first.endsWith(by('royal-count').pitch) && first.length > by('royal-count').pitch.length, first);
  assert.equal(second, `Aku ambil dari dapur Raja, masih hangat. ${by('royal-count').press}`, 'one pronoun, his name once, a full stop');
  assert.equal(c.asked.length, 1); assert.match(c.asked[0].messages[0].content, /^Kamu Sang Kancil/); assert.match(c.asked[0].messages.at(-1).content, /Dia bilang: "Dagingnya dari mana\?"/);
});

test('live call of 12.45 WIB, 24 Dec, again: nothing broken, no model needed, and "Tiga." ends it one turn earlier', async () => {
  const c = call({ answer: says('Aku terjebak di kaki kamu.') });
  await c.start(); await c.say('Halo.'); await c.say('Beberapa temanku.'); await c.cut(); await c.say('Kamu bohong.'); await c.say('Tidak.'); await c.say('Tidak, aku akan makan kamu.'); await c.say('Tiga.'); c.s.close();
  assert.equal(c.asked.length, 0); assert.deepEqual(c.logs.filter((l) => l.event === 'kancil').map((l) => l.beat), ['open', 'pitch', 'press', 'switch', 'switch', 'last_trick', 'concede']);
  assert.equal(c.logs.find((l) => l.event === 'call_end').ending, 'crocodile_wins');
  assert.equal(new Set(c.texts()).size, 7); for (const t of c.texts()) assert.ok(wordsOf(t).length <= 38, t);
  const ours = [...Object.values(LEADS_ID).flat(), ...ALL.map((t) => t.because)]; const stories = ALL.flatMap((t) => [t.pitch, t.press, t.press2]);
  for (const t of c.texts().slice(1, -1)) { const story = stories.find((x) => t.endsWith(x)); assert.ok(story, t); assert.ok(ours.includes(t.slice(0, -story.length).trim()), t); }
});

test('"Tiga." is a refusal in every story, also in the two about counting', () => {
  for (const t of ALL) assert.equal(classifyIntent('Tiga.', t, 'id'), 'resist', t.id);
  for (const [said, want] of [['Satu, dua, tiga.', 'fall'], ['Tiga, empat, lima.', 'neutral'], ['Tiga puluh.', 'neutral']]) assert.equal(classifyIntent(said, by('count-to-ten'), 'id'), want, said);
  assert.equal(classifyIntent('Tiga ekor saja.', by('royal-count'), 'id'), 'neutral');
  assert.equal(classifyIntent('Tiga.', localize(TRICKS[1], 'en'), 'en'), 'neutral');
});

test('live call of 14.05 WIB, 24 Dec, again: "Tiga." after "hitung sampai sepuluh" ends it, he need not say no twice', async () => {
  const c = call({ answer: says('Itu berkilau di belakangmu.'), calls: 2, past: { kancilEscapes: 1, hangUps: 1, fellFor: ['royal-count'], lastEnding: 'hung_up' } });
  await c.start(); for (const said of ['Halo.', 'Bagaimana kamu bisa tahu?', 'Tidak.', 'Tidak, aku akan makan kamu.', 'Tidak.', 'Tiga.']) await c.say(said);
  c.s.close();
  assert.deepEqual(c.logs.filter((l) => l.event === 'kancil').map((l) => [l.beat, l.trick]), [['open', 'kings-gong'], ['pitch', 'kings-gong'], ['press', 'kings-gong'], ['switch', 'poison-berries'], ['switch', 'falling-sky'], ['last_trick', 'count-to-ten'], ['concede', 'count-to-ten']]);
  assert.equal(c.asked.length, 1); assert.ok(c.texts()[2].startsWith(by('kings-gong').because), 'the model said the next line, so ours came instead');
});

test('the cry is said once in Indonesian as well', () => {
  assert.equal(trimCry('Ssst, jangan keras-keras, nanti kuceritakan.', by('kings-gong').pitch), 'Jangan keras-keras, nanti kuceritakan.');
  assert.equal(trimCry('Aduh, kamu susah sekali dibujuk.', 'Aduh, aku menyerah.'), 'Kamu susah sekali dibujuk.');
  assert.equal(trimCry('Lho, kok galak begitu?', by('tree-root').pitch), 'Kok galak begitu?');
});

test('over a real socket: a whole Indonesian call in this style, won and lost', async () => {
  const s = await mockServer({ config: { replyStyle: { en: 'reaction', id: 'reaction' } } });
  try {
    const say = (...l) => l.map((x) => ({ say: x }));
    const won = await runScript({ url: s.url, setup: { from: '+15550100041', lang: 'id' }, steps: say('Halo.', 'Dagingnya dari mana?', 'Tidak mau!', 'Kamu bohong!', 'Tidak!', 'Tidak!') });
    assert.deepEqual(won.protocolErrors, []); assert.match(kancilLines(won).at(-1), /Kamu menang/);
    const lost = await runScript({ url: s.url, setup: { from: '+15550100041', lang: 'id' }, steps: say('Halo Kancil.', 'Ya sudah, kamu boleh pergi.') });
    assert.deepEqual(lost.protocolErrors, []); assert.match(kancilLines(lost)[0], /^Ampun, kamu lagi/); assert.equal(kancilLines(lost).length, 3);
  } finally { await s.close(); }
});
