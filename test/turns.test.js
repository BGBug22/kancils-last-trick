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
const HIM = 0.37, ECHO = 0.22, QUIET = 0.02, KANCIL = 0.3; // loudness

test('his turn is shown as his turn, although the phone hears Kancil\'s echo', async () => {
  const p = await page(); await p.call();
  assert.equal(p.hear(800, QUIET, 0), 'open', 'nobody has said anything yet');
  p.server('talk'); assert.equal(p.hear(4000, 0, KANCIL), 'talk'); assert.equal(p.$('status').textContent, 'Kancil is talking'); assert.ok(p.props['--m'] > 0.5);
  assert.equal(p.hear(500, ECHO, KANCIL), 'talk'); assert.equal(p.props['--c'], 0); assert.equal(p.hear(500, 0.39, KANCIL), 'talk', 'echo is never "You cut him off"');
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

test('a barge-in is shown when Twilio has stopped him, and what comes after it too', async () => {
  const p = await page(); await p.call(); p.hear(800, QUIET, 0); p.server('talk'); p.hear(5000, 0, KANCIL);
  assert.equal(p.hear(600, HIM, KANCIL), 'talk');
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
  p.server('talk'); p.hear(5000, 0, KANCIL); p.server('done'); p.hear(700, QUIET, 0); p.hear(1500, HIM, 0); assert.equal(p.told.length, 3, 'an ordinary answer needs no such help');
  // The server cannot be reached: the call goes on as before.
  const alone = await page({ deaf: true }); await alone.call(); alone.hear(800, QUIET, 0); alone.server('talk'); alone.hear(3000, 0, KANCIL); alone.server('cut');
  assert.equal(alone.hear(900, HIM, 0), 'cut'); await alone.flush(); assert.ok(alone.told.length); assert.equal(alone.hear(700, HIM, 0), 'hear');
});

test('live call of 17.24 WIB: a scrap of his voice after a barge-in is not Kancil talking again', async () => {
  const p = await page(); await p.call(); p.server('talk'); p.hear(3000, 0, KANCIL); p.server('cut'); p.hear(1100, 0, 0);
  p.server('talk'); p.hear(400, 0, 0); p.server('cut', 'think'); p.hear(150, 0, 0);
  assert.equal(p.hear(200, 0, KANCIL), 'cut'); assert.equal(p.hear(700, 0, 0), 'cut'); assert.equal(p.hear(300, 0, 0), 'think');
  p.server('talk'); assert.equal(p.hear(300, 0, KANCIL), 'talk');
});

test('live call of 18.12 WIB: talked over, he lowers his voice long before Twilio stops him', async () => {
  const p = await page(); await p.call(); p.hear(800, QUIET, 0); p.server('talk'); p.hear(5000, 0, KANCIL); assert.equal(p.voice.volume, 1);
  p.hear(150, HIM, KANCIL); assert.equal(p.voice.volume, 1, 'a click is not a voice'); assert.equal(p.props['--c'], 0);
  p.hear(150, HIM, KANCIL); assert.equal(p.voice.volume, 0.2, 'after 0.3 seconds'); assert.ok(p.props['--c'] > 0.3, 'the crocodile opens his mouth'); assert.ok(p.props['--m'] < 0.2);
  assert.equal(p.told.length, 1); assert.equal(p.root.dataset.s, 'talk', 'only Twilio knows whether that was a barge-in');
  p.hear(700, QUIET, KANCIL); assert.equal(p.voice.volume, 0.2, 'between "No" and "I will eat you!"'); p.hear(900, HIM, KANCIL);
  p.server('cut', 'think'); p.hear(100, HIM, KANCIL); assert.equal(p.root.dataset.s, 'cut'); p.hear(1500, QUIET, 0);
  assert.equal(p.voice.volume, 1); p.server('talk'); p.hear(300, QUIET, KANCIL); assert.equal(p.voice.volume, 1, 'the answer is as loud as ever');
  // Nobody stops him: a second later he is as loud as before, and not all at once.
  p.hear(4000, 0, KANCIL); p.hear(400, HIM, KANCIL); p.hear(1300, QUIET, KANCIL); const half = p.voice.volume; assert.ok(half > 0.2 && half < 1, String(half)); p.hear(400, QUIET, KANCIL); assert.equal(p.voice.volume, 1);
  assert.equal(p.ringing.volume, 1, 'only his voice');
});

test('live call of 19.15 WIB: both talk, the readings of the microphone jump about, and he is heard all the same', async () => {
  const p = await page(); await p.call(); p.hear(800, QUIET, 0); p.server('talk'); p.hear(5000, 0, KANCIL);
  p.hear(400, (i) => [0.48, 0.44, 0.09, 0.46][i % 4], KANCIL); assert.equal(p.voice.volume, 0.2); assert.ok(p.props['--c'] > 0.3); assert.equal(p.told.length, 1);
});

test('whenever Kancil goes on after a breath his echo slips through: that is not the caller', async () => {
  const p = await page(); await p.call(); p.server('talk'); p.hear(3000, 0, KANCIL);
  for (let i = 0; i < 6; i += 1) { p.hear(200, 0, 0); p.hear(400, 0.4, KANCIL); assert.equal(p.voice.volume, 1); p.hear(1200, 0, KANCIL); assert.equal(p.voice.volume, 1); }
  // Half a second of his voice gets lost on the way, and in that silence the phone turns up the noise of the room.
  p.hear(600, 0.2, 0); p.hear(300, 0.2, KANCIL); p.hear(1000, 0, KANCIL); assert.equal(p.voice.volume, 1); assert.equal(p.told.length, 0);
  // Somebody who keeps talking through such a breath is still talking.
  p.hear(500, HIM, KANCIL); p.hear(250, HIM, 0); p.hear(300, HIM, KANCIL); assert.equal(p.voice.volume, 0.2);
});

test('live call of 22.13 WIB: a breath and a friend\'s phone are no voice, a word is one at once', async () => {
  const p = await page({ ears: true }); p.sound = () => -110; await p.call(); assert.equal(p.listensTo, 'his microphone');
  const breath = (hz) => (hz > 4000 && hz < 9000 ? -60 : -95); const ring = (hz) => ([900, 1300, 1700].some((x) => Math.abs(x - hz) < 25) ? -36 : -90); const word = (hz) => (hz > 90 && hz < 500 ? -41 : -70);
  p.hear(800, 0, 0); p.server('talk'); p.hear(3000, 0, KANCIL);
  for (const noise of [breath, ring]) { p.sound = noise; p.hear(1500, 0.45, KANCIL); assert.equal(p.voice.volume, 1); assert.equal(p.props['--c'], 0); assert.ok(p.props['--r'] < 0.15); }
  assert.equal(p.told.length, 0); p.sound = word; p.hear(100, 0.2, KANCIL); assert.equal(p.voice.volume, 1); p.hear(100, 0.2, KANCIL); assert.equal(p.voice.volume, 0.2); assert.ok(p.props['--c'] > 0.6);
  // He began in the pause between two of Kancil's sentences: that cannot be Kancil's echo.
  p.server('cut', 'think'); p.sound = () => -110; p.hear(1500, 0, 0); p.server('talk'); p.hear(3000, 0, KANCIL); assert.equal(p.voice.volume, 1);
  p.sound = word; p.hear(200, 0.2, 0); p.hear(150, 0.2, KANCIL); assert.equal(p.voice.volume, 0.2);
  p.server('cut', 'think'); p.sound = breath; assert.equal(p.hear(3000, 0.45, 0), 'think', 'a breath is not "Kancil is listening"');
  // Browsers may keep the page's ears shut. Then the SDK's number has to do.
  p.ctx.state = 'suspended'; p.server('talk'); p.hear(3000, 0, KANCIL); p.hear(400, HIM, KANCIL); assert.equal(p.voice.volume, 0.2);
  p.$('putus').click(); await p.flush(); assert.equal(p.ctx.state, 'closed');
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

test('his own echo does not make him whisper', async () => {
  const p = await page(); await p.call(); p.server('talk');
  p.hear(500, 0.4, KANCIL); assert.equal(p.voice.volume, 1, 'the phone needs half a second to find the echo'); p.hear(3000, 0.25, KANCIL); assert.equal(p.voice.volume, 1);
  p.server('done'); p.hear(600, 0, 0); p.hear(900, HIM, 0); p.server('hear', 'think'); p.hear(900, 0.2, 0); p.server('talk');
  p.hear(450, 0.4, KANCIL); assert.equal(p.voice.volume, 1, 'what is left in the microphone when he answers'); p.hear(2000, 0, KANCIL);
  // A phone that cannot tell the two apart: three times he falls for it, then never again, unless Twilio hears somebody too.
  const whispers = () => { p.hear(400, HIM, KANCIL); const v = p.voice.volume; p.hear(2000, 0, KANCIL); return v < 1; };
  assert.deepEqual([1, 2, 3, 4, 5].map(whispers), [true, true, true, false, false]);
  p.server('cut'); p.hear(1500, 0, 0); p.server('talk'); p.hear(2000, 0, KANCIL); assert.ok(whispers());
  const room = await page(); await room.call(); room.server('talk'); room.hear(2000, 0, KANCIL); room.server('done'); room.hear(9000, 0.24, 0);
  room.server('think', 'talk'); room.hear(4000, 0.33, KANCIL); assert.equal(room.voice.volume, 1, 'a loud room'); room.hear(300, 0.5, KANCIL); assert.equal(room.voice.volume, 0.2, 'a voice in a loud room');
  // Without any word from the server he can be heard and talked over all the same.
  const bare = await page({ feed: false }); await bare.call(); bare.hear(3000, 0, KANCIL); bare.hear(400, HIM, KANCIL); assert.equal(bare.voice.volume, 0.2); bare.hear(3000, 0, 0); assert.equal(bare.voice.volume, 1);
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
    assert.deepEqual(mine.words(), ['talk', 'done', 'hear', 'hear', 'think', 'talk', 'cut']);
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
