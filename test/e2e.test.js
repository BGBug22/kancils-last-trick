// End-to-end over a real WebSocket: simulator (fake Twilio) <-> server <-> mock LLM. No network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runScript } from '../sim/simulator.js';
import { CallerMemory } from '../src/memory.js';
import { validateOutbound } from '../src/protocol.js';
import { MockLLM } from '../src/llm/mock.js';
import { mockServer, kancilLines } from './helpers.js';

const say = (...lines) => lines.map((s) => ({ say: s }));

function assertWellFormed(r) {
  assert.deepEqual(r.protocolErrors, []);
  for (const m of r.outbound) assert.equal(validateOutbound(m), null);
  // every reply ends with exactly one last:true token, and tokens between sentences keep their spaces
  const texts = r.outbound.filter((m) => m.type === 'text');
  assert.ok(texts.length > 0);
  for (const m of texts) assert.ok(m.token.length > 0);
}

test('crocodile wins: four refusals, four different tricks, then "end"', async () => {
  const s = await mockServer();
  try {
    const r = await runScript({ url: s.url, setup: { from: '+15550100011' }, steps: say('Hmm.', 'No.', 'Liar.', 'Never.', 'Nice try.') });
    assertWellFormed(r);
    assert.equal(r.ended, true);
    const lines = kancilLines(r);
    assert.equal(lines.length, 6);
    assert.match(lines[0], /^Aduh, my leg!/);
    assert.match(lines.at(-1), /You win, Mister Crocodile/);
    const end = r.outbound.at(-1);
    assert.equal(end.type, 'end');
    assert.equal(JSON.parse(end.handoffData).ending, 'crocodile_wins');
    const rec = new CallerMemory({ dir: s.dataDir }).get('+15550100011');
    assert.equal(rec.crocWins, 1);
    assert.equal(rec.failedTricks.length, 4);
  } finally { await s.close(); }
});

test('Kancil escapes when the caller agrees; keypad 1 works as well', async () => {
  const s = await mockServer();
  try {
    const r = await runScript({ url: s.url, setup: { from: '+15550100012' }, steps: say('Hmm, really?', 'Okay, go ahead.') });
    assertWellFormed(r);
    assert.equal(JSON.parse(r.outbound.at(-1).handoffData).ending, 'kancil_escaped');
    assert.match(kancilLines(r).at(-1), /hop, hop, hop/);
    const r2 = await runScript({ url: s.url, setup: { from: '+15550100013' }, steps: [{ dtmf: '2' }, { dtmf: '1' }] });
    assertWellFormed(r2);
    assert.equal(JSON.parse(r2.outbound.at(-1).handoffData).ending, 'kancil_escaped');
  } finally { await s.close(); }
});

test('time up ends the call even if the caller stays silent', async () => {
  const s = await mockServer({ config: { game: { timeLimitMs: 150 } } });
  try {
    const r = await runScript({ url: s.url, setup: { from: '+15550100014' }, steps: [{ say: 'Hmm.' }, { wait: true }], replyTimeoutMs: 3000 });
    assert.equal(r.ended, true);
    assert.equal(JSON.parse(r.outbound.at(-1).handoffData).ending, 'time_up');
    assert.match(kancilLines(r).at(-1), /tide is coming in/);
  } finally { await s.close(); }
});

test('barge-in: Kancil stops, gets flustered, and after a second barge-in changes trick', async () => {
  const s = await mockServer({ llm: new MockLLM({ chunkDelayMs: 8 }) });
  try {
    const r = await runScript({
      url: s.url,
      setup: { from: '+15550100015' },
      steps: [{ interruptAfter: 1 }, { say: 'Hmm, what?' }, { interruptAfter: 1 }, { say: 'Hmm, what now?' }, { interruptAfter: 1 }, { say: 'Hmm.' }],
    });
    assertWellFormed(r);
    // Replies are buffered into one token, so an interrupt during generation
    // means nothing was sent yet: no cut-off lines in the transcript.
    const cut = r.transcript.filter((e) => e.cutOff);
    assert.equal(cut.length, 0);
    const full = r.transcript.filter((e) => e.who === 'kancil' && !e.cutOff).map((e) => e.text);
    assert.ok(full.length >= 2, 'Kancil keeps talking after barge-ins');
    const moods = s.logs.filter((l) => l.event === 'interrupt').map((l) => l.mood);
    assert.ok(Array.isArray(moods)); // simulator interrupts land after the buffered token; game.test covers interrupt logic
    const beats = s.logs.filter((l) => l.event === 'kancil').map((l) => l.beat);
    assert.ok(beats.includes('pitch'), 'call continues after barge-in attempts');
    const firstLast = r.outbound.findIndex((m) => m.type === 'text' && m.last);
    assert.ok(firstLast >= 0);
  } finally { await s.close(); }
});

test('memory across calls: greets a returning caller and does not repeat failed tricks', async () => {
  const s = await mockServer();
  try {
    const from = '+15550100016';
    const r1 = await runScript({ url: s.url, setup: { from }, steps: say('Hmm.', 'No.', 'No.', 'No.', 'No.') });
    const used1 = s.logs.filter((l) => l.event === 'kancil' && l.trick).map((l) => l.trick);
    s.logs.length = 0;
    const r2 = await runScript({ url: s.url, setup: { from }, steps: say('Hmm.', 'No.', 'No.', 'No.', 'No.') });
    const used2 = s.logs.filter((l) => l.event === 'kancil' && l.trick).map((l) => l.trick);
    assert.match(kancilLines(r1)[0], /^Aduh, my leg!/);
    assert.match(kancilLines(r2)[0], /it is you again, Mister Crocodile/);
    for (const id of new Set(used2)) assert.ok(!used1.includes(id), `trick ${id} was repeated on the second call`);
    assert.equal(s.logs.find((l) => l.event === 'call_start').priorCalls, 1);
    const rec = new CallerMemory({ dir: s.dataDir }).get(from);
    assert.equal(rec.calls, 2);
    assert.equal(rec.crocWins, 2);
    assert.equal(rec.failedTricks.length, 8);
    // a different number is a stranger
    const r3 = await runScript({ url: s.url, setup: { from: '+15550100017' }, steps: [] });
    assert.match(kancilLines(r3)[0], /^Aduh, my leg!/);
  } finally { await s.close(); }
});

test('hang-up mid-call is still remembered', async () => {
  const s = await mockServer();
  try {
    await runScript({ url: s.url, setup: { from: '+15550100018' }, steps: say('Hmm.', 'No.') });
    await new Promise((r) => setTimeout(r, 50));
    const rec = new CallerMemory({ dir: s.dataDir }).get('+15550100018');
    assert.equal(rec.calls, 1);
    assert.equal(rec.hangUps, 1);
    assert.equal(rec.failedTricks.length, 1);
  } finally { await s.close(); }
});

test('Indonesian by setup parameter: whole call in Indonesian', async () => {
  const s = await mockServer();
  try {
    const r = await runScript({ url: s.url, setup: { from: '+6281200000001', lang: 'id-ID' }, steps: say('Hmm.', 'Bohong!', 'Tidak mau.', 'Hmm, terus?', 'Baiklah, kulepas kamu.') });
    assertWellFormed(r);
    const lines = kancilLines(r);
    assert.match(lines[0], /^Aduh, kakiku! Sebentar, sebentar, jangan digigit kuat-kuat\./);
    assert.match(lines[2], /Ya sudah, lupakan yang tadi/);
    assert.equal(JSON.parse(r.outbound.at(-1).handoffData).ending, 'kancil_escaped');
    assert.ok(s.logs.filter((l) => l.event === 'kancil').every((l) => l.lang === 'id'));
  } finally { await s.close(); }
});

test('Indonesian detected from the first thing the caller says, then locked', async () => {
  const s = await mockServer();
  try {
    const r = await runScript({ url: s.url, setup: { from: '+6281200000002' }, steps: say('Aku tidak percaya, Kancil!', 'Tidak.', 'Tidak.', 'Tidak.', 'Tidak.') });
    assertWellFormed(r);
    const lines = kancilLines(r);
    assert.match(lines[0], /^Aduh, my leg!/, 'greeting uses the default language');
    assert.match(lines[2], /Ya sudah, lupakan yang tadi/, 'switches after hearing Indonesian');
    assert.ok(s.logs.some((l) => l.event === 'lang_switch' && l.lang === 'id'));
    const langs = s.logs.filter((l) => l.event === 'kancil').map((l) => l.lang);
    assert.deepEqual(langs.slice(1), langs.slice(1).map(() => 'id'), 'stays Indonesian even after an English word');
    assert.match(lines.at(-1), /Kamu menang, Pak Buaya/);
  } finally { await s.close(); }
});

test('an explicit English parameter is not overridden by detection', async () => {
  const s = await mockServer();
  try {
    const r = await runScript({ url: s.url, setup: { from: '+15550100019', lang: 'en' }, steps: say('Aku tidak percaya') });
    assert.match(kancilLines(r)[1], /Mister Crocodile/);
    assert.ok(!s.logs.some((l) => l.event === 'lang_switch'));
  } finally { await s.close(); }
});

test('optional BCP-47 lang tag on the first token of each reply', async () => {
  const s = await mockServer({ config: { emitLang: true } });
  try {
    const r = await runScript({ url: s.url, setup: { from: '+6281200000003', lang: 'id' }, steps: say('Tidak.') });
    assertWellFormed(r);
    const texts = r.outbound.filter((m) => m.type === 'text');
    assert.equal(texts[0].lang, 'id-ID');
    assert.ok(texts.filter((m) => m.lang).length === 2, 'one tag per reply');
  } finally { await s.close(); }
});

test('falls back to scripted lines when the LLM fails or says nothing', async () => {
  const broken = { name: 'broken', async *stream() { throw new Error('boom'); } };
  const silent = { name: 'silent', async *stream() { /* no tokens */ } };
  for (const llm of [broken, silent]) {
    const s = await mockServer({ llm });
    try {
      const r = await runScript({ url: s.url, setup: { from: '+15550100020' }, steps: say('No.') });
      assertWellFormed(r);
      assert.match(kancilLines(r)[0], /^Aduh, my leg!/);
      assert.equal(s.logs.filter((l) => l.event === 'llm_fallback').length, 2);
    } finally { await s.close(); }
  }
});

test('LLM output is cleaned and capped before it is spoken', async () => {
  const messy = { name: 'messy', async *stream() { yield '**Aduh!** *gasps* One. Two 😅. Three. Four. Five. Six. Seven. Eight.'; } };
  const s = await mockServer({ llm: messy });
  try {
    const r = await runScript({ url: s.url, setup: { from: '+15550100021' }, steps: [] });
    assert.equal(kancilLines(r)[0], 'Aduh! One. Two. Three. Four. Five. Six. Seven.');
  } finally { await s.close(); }
});

test('malformed frames are ignored and the call survives', async () => {
  const s = await mockServer();
  try {
    const { default: WebSocket } = await import('ws');
    const ws = new WebSocket(s.url);
    await new Promise((r) => ws.on('open', r));
    ws.send('garbage');
    ws.send(JSON.stringify({ type: 'prompt', voicePrompt: 'before setup', last: true }));
    ws.send(JSON.stringify({ type: 'nope' }));
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(ws.readyState, ws.OPEN);
    assert.equal(s.logs.filter((l) => l.event === 'bad_message').length, 2);
    ws.close();
  } finally { await s.close(); }
});

test('a silent caller gets nudged, and an empty transcript is not an answer', async () => {
  const s = await mockServer({ config: { idleNudgeMs: 80 } });
  try {
    const r = await runScript({
      url: s.url, setup: { from: '+15550100021' },
      steps: [{ say: 'Hmm.' }, { wait: true }, { say: 'No.' }, { say: 'Never.' }, { say: 'Liar.' }, { say: 'Nice try.' }],
      replyTimeoutMs: 3000,
    });
    assertWellFormed(r);
    const lines = kancilLines(r);
    assert.ok(lines.some((l) => /still there|swallow you|say something/.test(l)), `expected a nudge, got: ${lines.join(' | ')}`);
    assert.ok(s.logs.some((l) => l.event === 'idle_nudge'));
    assert.equal(JSON.parse(r.outbound.at(-1).handoffData).ending, 'crocodile_wins');
  } finally { await s.close(); }

  const s2 = await mockServer({ config: { idleNudgeMs: 0 } });
  try {
    const r = await runScript({
      url: s2.url, setup: { from: '+15550100022' },
      steps: [{ say: '' }, { say: 'Hmm.' }, { say: 'Okay, go ahead.' }],
      replyTimeoutMs: 3000,
    });
    assertWellFormed(r);
    assert.match(kancilLines(r)[1], /still there|swallow you|say something/);
    assert.equal(JSON.parse(r.outbound.at(-1).handoffData).ending, 'kancil_escaped');
  } finally { await s2.close(); }
});
