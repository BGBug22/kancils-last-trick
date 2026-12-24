// Whose turn it is, on the call page: what Twilio tells the server, passed on to the browser that is calling, and what
// the page makes of it. The levels are those of a live call (23 Dec 2026, 14.22 WIB, one Android phone, loudspeaker).
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import { startServer } from '../src/server.js';
import { TurnFeed } from '../src/turns.js';
import { MockLLM } from '../src/llm/mock.js';
import { tmpDir, page } from './helpers.js';

const ME = 'juri_0123456789abcdef';
const OTHER = 'juri_ffffffffffffffff';
const HIM = 0.41, ROOM = 0.34, ECHO = 0.22, QUIET = 0.02, KANCIL = 0.3; // loudness; the page reads HIM as 0.79, ROOM as 0.65

test('his turn is shown as his turn, although the phone hears Kancil\'s echo', async () => {
  const p = await page(); await p.call();
  assert.equal(p.hear(800, QUIET, 0), 'open', 'nobody has said anything yet');
  p.server('talk'); assert.equal(p.hear(4000, 0, KANCIL), 'talk'); assert.equal(p.$('status').textContent, 'Kancil is talking'); assert.ok(p.props['--m'] > 0.5);
  assert.equal(p.hear(500, ECHO, KANCIL), 'talk'); assert.equal(p.props['--c'], 0); assert.equal(p.hear(500, ROOM, KANCIL), 'talk', 'echo is never "You cut him off"');
  p.hear(3000, 0, KANCIL); p.server('done');
  assert.equal(p.hear(500, 0, 0), 'turn'); assert.equal(p.$('status').textContent, 'Your turn, Mister Crocodile');
  assert.equal(p.hear(1100, ECHO, 0), 'turn', 'what is left of the echo is not him'); assert.equal(p.props['--c'], 0);
  assert.equal(p.hear(400, HIM, 0), 'hear'); assert.ok(p.props['--c'] > 0.3);
  assert.equal(p.hear(700, QUIET, 0), 'hear', 'he may go on');
  p.server('hear', 'think'); assert.equal(p.hear(100, QUIET, 0), 'think');
  p.hear(300, QUIET, 0); p.server('talk'); assert.equal(p.hear(300, QUIET, 0), 'talk', 'the voice is on its way');
  assert.equal(p.hear(6500, 0, KANCIL), 'talk');
  p.server('done'); assert.equal(p.hear(600, 0, 0), 'turn');
});

test('a barge-in is shown when Kancil stops, and what comes after it too', async () => {
  const p = await page(); await p.call(); p.hear(800, QUIET, 0); p.server('talk'); p.hear(5000, 0, KANCIL);
  assert.equal(p.hear(400, HIM, KANCIL), 'talk');
  p.server('hear', 'cut', 'think'); // all three come at once: "No." is a whole answer
  assert.equal(p.hear(200, QUIET, KANCIL), 'cut'); assert.equal(p.$('status').textContent, 'You cut him off');
  assert.equal(p.hear(900, HIM, 0), 'cut');
  assert.equal(p.hear(600, HIM, 0), 'hear', 'he goes on: "I will eat you!"');
  p.hear(700, QUIET, 0); p.server('hear', 'think'); assert.equal(p.hear(300, QUIET, 0), 'think');
  p.server('talk'); assert.equal(p.hear(1000, 0, KANCIL), 'talk');
  // Kancil answers at once: no need to look startled any longer.
  p.server('cut', 'think'); p.hear(500, 0, 0); assert.equal(p.root.dataset.s, 'cut'); p.server('talk'); assert.equal(p.hear(300, 0, KANCIL), 'talk');
});

test('Kancil stops for breath, a cough, a noisy room: none of them changes whose turn it is for long', async () => {
  const p = await page(); await p.call(); p.server('talk'); p.hear(3000, 0, KANCIL);
  assert.equal(p.hear(1000, 0, 0), 'talk', 'only Twilio knows that he is done'); p.hear(2000, 0, KANCIL);
  assert.equal(p.hear(1700, 0, 0), 'turn', 'the word "done" got lost');
  assert.equal(p.hear(400, 0.5, 0), 'hear'); assert.equal(p.hear(1700, QUIET, 0), 'turn');
  p.server('think'); assert.equal(p.hear(400, QUIET, 0), 'think'); assert.equal(p.hear(6000, QUIET, 0), 'turn');
  const loud = await page(); await loud.call(); loud.server('talk'); loud.hear(2000, 0, KANCIL); loud.server('done'); loud.hear(9000, 0.24, 0);
  loud.server('talk'); loud.hear(3000, 0, KANCIL); loud.server('done');
  assert.equal(loud.hear(5000, 0.3, 0), 'turn', 'the room was that loud before Kancil spoke'); assert.equal(loud.hear(400, 0.5, 0), 'hear');
});

test('live call of 17.24 WIB: the page hears the rest of his sentence long before speech-to-text, and tells the server', async () => {
  const p = await page(); await p.call(); p.hear(800, QUIET, 0); p.server('talk'); p.hear(6000, 0, KANCIL);
  p.hear(150, HIM, KANCIL); assert.equal(p.told.length, 0, 'over Kancil it might be echo');
  p.server('hear', 'cut', 'think'); p.hear(100, QUIET, KANCIL); p.hear(300, ECHO, 0); assert.equal(p.told.length, 0, 'what is left of the echo');
  p.hear(900, HIM, 0); assert.equal(p.told.length, 3, 'three times in 0.9 seconds'); assert.equal(p.told[0].url, `/uji/kunci/speaking?identity=${ME}`);
  p.hear(3000, QUIET, 0); assert.equal(p.told.length, 3, 'he is quiet now');
  p.server('talk'); p.hear(5000, 0, KANCIL); p.server('done'); p.hear(700, QUIET, 0); assert.equal(p.told.length, 3);
  // The server cannot be reached: the call goes on as before.
  const alone = await page({ deaf: true }); await alone.call(); alone.hear(800, QUIET, 0); alone.server('talk'); alone.hear(3000, 0, KANCIL); alone.server('cut');
  assert.equal(alone.hear(900, HIM, 0), 'cut'); await alone.flush(); assert.ok(alone.told.length); assert.equal(alone.hear(700, HIM, 0), 'hear');
});

test('live call of 01.13 WIB, 24 Dec: the server also learns that he speaks in his own turn, in case Twilio misses it', async () => {
  const p = await page(); await p.call(); p.server('talk'); p.hear(9000, 0, KANCIL); p.server('done'); p.hear(900, 0, 0);
  p.hear(1500, ROOM, 0); p.hear(150, HIM, 0); p.hear(600, 0, 0); assert.equal(p.told.length, 0, 'neither the room nor a knock');
  p.hear(500, HIM, 0); p.hear(3000, ROOM, 0); assert.equal(p.told.length, 1, '"Why?" takes half a second'); p.hear(2000, HIM, 0); assert.equal(p.told.length, 7);
  // The SDK's number takes a breath for a word.
  const old = await page({ ears: false }); await old.call(); old.server('talk'); old.hear(3000, 0, KANCIL); old.server('done'); old.hear(900, 0, 0); old.hear(1500, HIM, 0); assert.equal(old.told.length, 0);
});

test('live call of 17.24 WIB: a scrap of his voice after a barge-in is not Kancil talking again', async () => {
  const p = await page(); await p.call(); p.server('talk'); p.hear(3000, 0, KANCIL); p.server('cut'); p.hear(1100, 0, 0);
  p.server('talk'); p.hear(400, 0, 0); p.server('cut', 'think'); p.hear(150, 0, 0);
  assert.equal(p.hear(200, 0, KANCIL), 'cut'); assert.equal(p.hear(700, 0, 0), 'cut'); assert.equal(p.hear(300, 0, 0), 'think');
  p.server('talk'); assert.equal(p.hear(300, 0, KANCIL), 'talk');
});

test('live call of 18.12 WIB: talked over, he lowers his voice long before Twilio stops him', async () => {
  const p = await page(); await p.call(); p.hear(800, QUIET, 0); p.server('talk'); p.hear(5000, 0, KANCIL); assert.equal(p.voice.volume, 1);
  p.hear(200, HIM, KANCIL); assert.equal(p.voice.volume, 1, 'a click is not a voice'); assert.equal(p.props['--c'], 0);
  p.hear(100, HIM, KANCIL); assert.equal(p.voice.volume, 0.3, 'after 0.3 seconds'); assert.ok(p.props['--c'] > 0.7, 'the crocodile opens his mouth'); assert.ok(p.props['--m'] < 0.3);
  assert.equal(p.told.length, 1); assert.equal(p.root.dataset.s, 'talk'); p.hear(300, HIM, KANCIL); assert.equal(p.voice.volume, 0.1, 'no cough: he all but stops'); assert.equal(p.root.dataset.s, 'cut');
  p.hear(700, QUIET, KANCIL); assert.equal(p.voice.volume, 0.1, 'between "No" and "I will eat you!"'); p.hear(900, HIM, KANCIL); p.hear(1500, QUIET, KANCIL); assert.equal(p.voice.volume, 0.1, 'Twilio may need three seconds');
  p.server('cut', 'think'); p.hear(100, HIM, KANCIL); assert.equal(p.root.dataset.s, 'cut'); p.hear(1300, QUIET, 0); assert.equal(p.root.dataset.s, 'think');
  p.server('talk'); p.hear(50, QUIET, KANCIL); assert.equal(p.voice.volume, 1, 'the answer is as loud as ever from its first sound');
  // A cough: a second later he is as loud as before, and not all at once.
  p.hear(4000, 0, KANCIL); p.hear(400, HIM, KANCIL); assert.equal(p.voice.volume, 0.3); p.hear(1250, QUIET, KANCIL); const half = p.voice.volume; assert.ok(half > 0.3 && half < 1, String(half)); p.hear(400, QUIET, KANCIL); assert.equal(p.voice.volume, 1);
  assert.equal(p.ringing.volume, 1, 'only his voice');
});

test('live call of 22.47 WIB: the browser turns up the room whenever Kancil pauses, and that is no voice', async () => {
  const p = await page(); await p.call(); p.server('talk'); p.hear(3000, 0, KANCIL);
  for (const breath of [50, 100, 150, 200, 300, 450, 700]) for (let i = 0; i < 3; i += 1) {
    p.hear(breath, ROOM, 0); for (let k = 0; k < 7; k += 1) { p.hear(50, ROOM, KANCIL); assert.equal(p.voice.volume, 1); } p.hear(1200, 0, KANCIL); assert.equal(p.voice.volume, 1);
  }
  assert.equal(p.told.length, 0); p.hear(700, HIM, KANCIL); assert.equal(p.voice.volume, 0.1, 'a voice in the same room'); assert.equal(p.told.length, 2);
  // His "No!" is over. The room must not tell the server that he is still talking, or he waits three seconds for an answer.
  p.server('cut', 'think'); p.hear(300, 0, 0); p.hear(900, ROOM, 0); assert.equal(p.told.length, 2); assert.equal(p.hear(200, ROOM, 0), 'think');
  p.server('talk'); p.hear(3000, 0, KANCIL); p.server('done'); assert.equal(p.hear(1500, ROOM, 0), 'turn', 'nobody has said anything');
});

test('what sounds like a voice and has no words in it hushes him once, not again and again', async () => {
  const p = await page(); await p.call(); p.server('talk'); p.hear(2000, 0, KANCIL);
  const hushes = (loud) => { p.hear(400, loud, KANCIL); const v = p.voice.volume; p.hear(5000, 0, KANCIL); assert.equal(p.voice.volume, 1); return v < 1; };
  assert.deepEqual([HIM, HIM, HIM, HIM].map(hushes), [true, false, false, false]); assert.ok(hushes(0.5), 'somebody louder than that');
  assert.deepEqual([0.5, 0.52, 0.9].map(hushes), [false, false, false], 'and that was the last time in this call');
  p.$('putus').click(); await p.flush(); await p.call(); p.server('talk'); p.hear(2000, 0, KANCIL); assert.ok(hushes(HIM), 'the next call starts afresh');
  // Twilio finds words: nothing to learn from.
  const q = await page(); await q.call(); q.server('talk'); q.hear(2000, 0, KANCIL);
  for (let i = 0; i < 4; i += 1) { q.hear(500, HIM, KANCIL); assert.ok(q.voice.volume < 1); q.hear(2000, 0, KANCIL); q.server('cut', 'think'); q.hear(1000, 0, 0); q.server('talk'); q.hear(3000, 0, KANCIL); assert.equal(q.voice.volume, 1); }
  // A loud noise that does not end: he is back after four seconds.
  const r = await page(); await r.call(); r.server('talk'); r.hear(2000, 0, KANCIL); r.hear(4000, HIM, KANCIL); assert.equal(r.voice.volume, 0.1); r.hear(1000, HIM, KANCIL); assert.equal(r.voice.volume, 1); r.hear(9000, HIM, KANCIL); assert.equal(r.voice.volume, 1);
});

test('whenever Kancil starts, something else than a new voice may still be in the microphone', async () => {
  const p = await page(); await p.call(); p.server('talk'); p.hear(3000, 0, KANCIL);
  for (let i = 0; i < 6; i += 1) { p.hear(200, 0, 0); p.hear(400, HIM, KANCIL); assert.equal(p.voice.volume, 1, 'his own echo after a breath'); p.hear(1200, 0, KANCIL); assert.equal(p.voice.volume, 1); }
  // Live call of 22.47 WIB: he answered 0.3 seconds after the caller's last word, and that word was still ringing.
  p.server('done'); p.hear(900, 0, 0); p.hear(1000, HIM, 0); p.server('hear', 'think', 'talk'); const n = p.told.length; p.hear(350, HIM, KANCIL); p.hear(1500, 0, KANCIL); assert.equal(p.voice.volume, 1); assert.equal(p.told.length, n);
  // Somebody who keeps talking is heard, whether Kancil starts to answer or only took a breath.
  p.server('done'); p.hear(900, 0, 0); p.hear(1000, HIM, 0); p.server('hear', 'think', 'talk'); p.hear(700, HIM, KANCIL); assert.equal(p.voice.volume, 0.3);
  p.server('cut', 'think'); p.hear(1500, 0, 0); p.server('talk'); p.hear(3000, 0, KANCIL); assert.equal(p.voice.volume, 1); p.hear(250, HIM, 0); p.hear(100, HIM, KANCIL); assert.equal(p.voice.volume, 0.3);
});

test('live call of 22.13 WIB: a breath and a friend\'s phone are no voice, a word is one at once', async () => {
  const p = await page(); p.sound = () => -110; await p.call(); assert.equal(p.listensTo, 'his microphone');
  const breath = (hz) => (hz > 4000 && hz < 9000 ? -60 : -95); const ring = (hz) => ([900, 1300, 1700].some((x) => Math.abs(x - hz) < 25) ? -36 : -90); const word = (hz) => (hz > 90 && hz < 500 ? -41 : -70);
  p.hear(800, 0, 0); p.server('talk'); p.hear(3000, 0, KANCIL);
  for (const noise of [breath, ring]) { p.sound = noise; p.hear(1500, 0.45, KANCIL); assert.equal(p.voice.volume, 1); assert.equal(p.props['--c'], 0); assert.ok(p.props['--r'] < 0.15); }
  assert.equal(p.told.length, 0); p.sound = word; p.hear(200, 0.2, KANCIL); assert.equal(p.voice.volume, 1); p.hear(100, 0.2, KANCIL); assert.equal(p.voice.volume, 0.3); assert.ok(p.props['--c'] > 0.6);
  p.server('cut', 'think'); p.sound = breath; assert.equal(p.hear(3000, 0.45, 0), 'think', 'a breath is not "Kancil is listening"');
  p.$('putus').click(); await p.flush(); assert.equal(p.ctx.state, 'closed');
});

test('a page without ears, or without word from Twilio, leaves his voice alone', async () => {
  // Browsers may keep the page's ears shut, and the SDK's number takes a breath for a word.
  const p = await page(); await p.call(); p.ctx.state = 'suspended'; p.server('talk'); p.hear(3000, 0, KANCIL); p.hear(3000, HIM, KANCIL); assert.equal(p.voice.volume, 1);
  p.server('done'); p.hear(900, 0, 0); assert.equal(p.hear(700, HIM, 0), 'hear', 'it still shows that he is heard');
  const old = await page({ ears: false }); await old.call(); old.server('talk'); old.hear(3000, 0, KANCIL); old.hear(3000, HIM, KANCIL); assert.equal(old.voice.volume, 1);
  // Nobody would tell this page that it was wrong.
  const bare = await page({ feed: false }); await bare.call(); bare.hear(3000, 0, KANCIL); bare.hear(3000, HIM, KANCIL); assert.equal(bare.voice.volume, 1); bare.hear(3000, 0, 0); assert.equal(bare.hear(700, HIM, 0), 'hear');
});

test('a weak connection is called by its name', async () => {
  const p = await page(); await p.call(); const tip = () => p.$('saran').textContent; const usual = tip(); assert.match(usual, /^Ask him/);
  p.line().emit('warning', 'constant-audio-input-level'); assert.equal(tip(), usual, 'he is only quiet');
  p.line().emit('warning', 'high-jitter'); p.line().emit('warning', 'high-packet-loss'); assert.match(tip(), /connection is weak/); assert.equal(p.root.dataset.line, 'weak');
  p.line().emit('warning-cleared', 'high-jitter'); assert.match(tip(), /connection is weak/); p.line().emit('warning-cleared', 'high-packet-loss'); assert.equal(tip(), usual); assert.equal(p.root.dataset.line, '');
  p.line().emit('reconnecting', new Error('x')); assert.match(tip(), /connection is weak/); p.line().emit('reconnected'); assert.equal(tip(), usual);
  p.line().emit('warning', 'high-rtt'); const old = p.line(); p.$('putus').click(); await p.flush(); assert.equal(tip(), usual, 'nothing is left of it after the call');
  old.emit('warning', 'low-mos'); assert.equal(tip(), usual);
  p.$('lang-id').click(); await p.call(); p.line().emit('warning', 'high-rtt'); assert.match(tip(), /Sambunganmu sedang lemah/);
});

test('after his last line it is nobody\'s turn, and the river shows that the microphone works', async () => {
  const p = await page(); await p.call(); p.server('talk'); p.hear(2000, 0.21, KANCIL); assert.equal(p.props['--r'], 0.2); assert.equal(p.props['--c'], 0);
  p.server('done'); p.hear(600, 0, 0); p.server('think', 'end', 'talk'); p.hear(3000, 0, KANCIL); p.server('done');
  assert.equal(p.hear(900, 0, 0), 'talk'); p.$('putus').click(); await p.flush(); assert.equal(p.props['--r'], 0);
  await p.call(); p.server('talk'); p.hear(2000, 0, KANCIL); p.server('done'); assert.equal(p.hear(600, 0, 0), 'turn', 'a new call has turns again');
});

test('without word from the server the page says only what it can hear', async () => {
  for (const feed of [false, true]) { // no EventSource in this browser; or it is there and stays silent (Indonesian calls)
    const p = await page({ feed }); await p.call();
    assert.equal(p.hear(2000, 0, KANCIL), 'talk'); assert.equal(p.hear(700, HIM, KANCIL), 'talk');
    assert.equal(p.hear(700, QUIET, 0), 'talk', 'he may only be taking a breath'); assert.equal(p.hear(300, QUIET, 0), 'turn');
    assert.equal(p.hear(500, HIM, 0), 'hear'); assert.equal(p.hear(1200, QUIET, 0), 'hear'); assert.equal(p.hear(1000, 0, KANCIL), 'talk');
    p.$('putus').click(); await p.flush(); assert.equal(p.root.dataset.s, 'idle'); assert.equal(p.props['--m'], 0);
  }
  // An Indonesian call has no speaker events, but the words that came in and the interruptions are passed on.
  const p = await page({ search: '?lang=id' }); await p.call(); p.hear(2000, 0, KANCIL); p.hear(1000, 0, 0);
  p.server('think'); assert.equal(p.hear(300, QUIET, 0), 'think'); p.hear(2000, 0, KANCIL); assert.equal(p.hear(1000, 0, 0), 'turn');
});

test('the page listens to its own call, and only as long as it lasts', async () => {
  const p = await page(); assert.equal(p.feeds.length, 0); await p.call();
  assert.equal(p.feeds[0].url, `/uji/kunci/turns?identity=${ME}`); assert.ok(p.feeds[0].open);
  p.server('talk', 'cut'); p.$('putus').click(); await p.flush(); assert.equal(p.feeds[0].open, false);
  await p.call(); assert.equal(p.feeds.length, 2); assert.equal(p.hear(1000, 0, KANCIL), 'talk', 'nothing is left of the call before');
});

/** Reads the words of a feed as they come. */
async function follow(url) {
  const res = await fetch(url); const all = { status: res.status, type: res.headers.get('content-type'), raw: '' };
  if (res.status === 200) (async () => { const text = new TextDecoder(); try { for await (const part of res.body) all.raw += text.decode(part, { stream: true }); } catch { /* closed */ } })();
  return Object.assign(all, { words: () => [...all.raw.matchAll(/^data: (.*)$/gm)].map((m) => m[1]) });
}

test('GET /turns: the course of this browser\'s own call, word by word, and nothing that was said', async () => {
  const s = await startServer({ port: 0, llm: new MockLLM(), dataDir: tmpDir(), log: () => {}, guards: { pageToken: 'halaman-123456', wsToken: 'soket-123456', debugToken: 'rahasia-123456' } });
  const at = (token, identity) => `http://127.0.0.1:${s.port}/uji/${token}/turns?identity=${encodeURIComponent(identity)}`;
  try {
    for (const wrong of ['soket-123456', 'rahasia-123456', 'x']) assert.equal((await follow(at(wrong, ME))).status, 404);
    const speaking = async (token, identity, method = 'POST') => (await fetch(at(token, identity).replace('/turns', '/speaking'), { method })).status;
    for (const wrong of ['soket-123456', 'rahasia-123456', 'x']) assert.equal(await speaking(wrong, ME), 404);
    assert.equal(await speaking('halaman-123456', ME, 'GET'), 404); assert.equal(await speaking('halaman-123456', ME), 204, 'no call yet, no harm');
    for (const nobody of ['', 'client:' + ME, '../callers.json', '__proto__']) assert.equal((await follow(at('halaman-123456', nobody))).status, 204, nobody);
    const mine = await follow(at('halaman-123456', ME)); const other = await follow(at('halaman-123456', OTHER));
    assert.match(mine.type, /^text\/event-stream/);
    const ws = new WebSocket(`ws://127.0.0.1:${s.port}/ws/soket-123456`); await new Promise((r) => { ws.on('open', r); });
    const send = (m) => ws.send(JSON.stringify(m));
    const speaks = (who, value) => send({ type: 'info', name: `${who}Speaking`, value });
    send({ type: 'setup', sessionId: 'VX1', callSid: 'CA1', from: `client:${ME}`, to: '+1', direction: 'inbound', customParameters: { lang: 'en' } });
    speaks('agent', 'on'); speaks('agent', 'off');
    send({ type: 'prompt', voicePrompt: 'You are', last: false }); speaks('client', 'on'); speaks('client', 'off');
    send({ type: 'prompt', voicePrompt: 'You are lying.', lang: 'en-US', last: true });
    speaks('agent', 'on'); send({ type: 'interrupt', utteranceUntilInterrupt: 'I am', durationUntilInterruptMs: 300 });
    for (let i = 0; i < 100 && !mine.words().includes('cut'); i += 1) await new Promise((r) => { setTimeout(r, 10); });
    assert.deepEqual(mine.words(), ['open', 'talk', 'done', 'hear', 'hear', 'think', 'talk', 'cut']);
    assert.match(mine.raw, /^(?:: here\n\n)(?:data: [a-z]{3,5}\n\n)+$/, 'one known word at a time');
    assert.deepEqual(other.words(), []);
    // The page may speak up for its own call only.
    const [session] = s.sessions; let heard = 0; session.pageHearsCaller = () => { heard += 1; };
    await speaking('halaman-123456', OTHER); await speaking('halaman-123456', ''); assert.equal(heard, 0); await speaking('halaman-123456', ME); assert.equal(heard, 1);
    // For the notes: when the page heard him talk over Kancil, once per reply. Nothing to show on the page.
    delete session.pageHearsCaller; const notes = async () => (await (await fetch(`http://127.0.0.1:${s.port}/uji/rahasia-123456/transkrip`)).json()).filter((e) => e.event === 'talks_over');
    const reply = new Promise((r) => { ws.once('message', r); }); send({ type: 'prompt', voicePrompt: 'Why?', lang: 'en-US', last: true }); await reply;
    speaks('agent', 'on'); await new Promise((r) => { setTimeout(r, 40); }); const words = mine.words().length;
    for (let i = 0; i < 3; i += 1) await speaking('halaman-123456', ME);
    const over = await notes(); assert.equal(over.length, 1); assert.deepEqual(Object.keys(over[0]), ['t', 'event', 'afterMs']); assert.ok(over[0].afterMs >= 0 && over[0].afterMs < 2000, String(over[0].afterMs)); assert.equal(mine.words().length, words);
    send({ type: 'dtmf', digit: '1' }); for (let i = 0; i < 100 && !mine.words().includes('end'); i += 1) await new Promise((r) => { setTimeout(r, 10); });
    assert.equal(mine.words().at(-1), 'end'); assert.deepEqual(other.words(), []);
    ws.close();
  } finally { await s.close(); }
});

test('a feed goes with its page, and there are never too many', () => {
  const pretend = () => Object.assign(new EventEmitter(), { sent: '', ended: false, writeHead() {}, write(x) { this.sent += x; }, end() { this.ended = true; this.emit('close'); } });
  const feed = new TurnFeed({ max: 2 });
  const [a, a2, b] = [pretend(), pretend(), pretend()];
  assert.ok(feed.add('a', a)); assert.ok(feed.add('a', a2)); assert.equal(feed.add('b', b), false); assert.equal(b.sent, '');
  feed.tell('a', 'interrupt'); feed.tell('a', 'caller', { text: 'secret' }); feed.tell('b', 'partial'); feed.tell(null, 'partial'); feed.tell('a', 'call_end', { ending: 'hung_up' });
  for (const tab of [a, a2]) assert.equal(tab.sent, ': here\n\ndata: cut\n\ndata: think\n\n');
  a.emit('close'); assert.ok(feed.add('b', b)); feed.tell('a', 'partial'); assert.doesNotMatch(a.sent, /hear\n/); assert.match(a2.sent, /hear\n/);
  feed.close(); assert.ok(a2.ended && b.ended); assert.equal(feed.lines.size, 0);
});
