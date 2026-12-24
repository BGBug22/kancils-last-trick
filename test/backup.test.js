// When Twilio loses one of its speech providers. Live call, 24 Dec 2026, 12.44 WIB, an Indonesian one: "Deepgram connection
// attempt timed out after 2s", and the call was closed after eleven seconds. The caller did not know why.
import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { conversationRelayTwiml } from '../src/twiml.js';
import { BACKUP, configFromEnv, startServer } from '../src/server.js';
import { CallSession } from '../src/session.js';
import { CallerMemory } from '../src/memory.js';
import { MockLLM } from '../src/llm/mock.js';
import { LINES } from '../src/persona.js';
import { validateOutbound } from '../src/protocol.js';
import { tmpDir, page } from './helpers.js';

const ME = 'juri_0123456789abcdef';
const twimlOf = async (s, lang) => (await fetch(`http://127.0.0.1:${s.port}/twiml`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ lang, From: `client:${ME}` }) })).text();

test('every call names a backup, in the shape of Twilio\'s docs', async () => {
  assert.doesNotMatch(conversationRelayTwiml({ wsUrl: 'wss://x/ws' }), /Failover/, 'only when asked for');
  const s = await startServer({ port: 0, llm: new MockLLM(), dataDir: tmpDir(), log: () => {} });
  try {
    const en = await twimlOf(s, 'en'); const id = await twimlOf(s, 'id');
    for (const [x, code] of [[en, 'en-US'], [id, 'id-ID']]) {
      assert.equal(x.match(/<Failover>/g).length, 1, 'more than one is an error');
      assert.match(x, new RegExp(`<ConversationRelay [^>]*language="${code}"[^>]*>\\s*<Failover>\\s*<Language code="${code}"[^>]*/>\\s*</Failover>\\s*<Parameter `));
      // A tiny check that every tag is closed in the right order.
      const open = []; for (const [, close, name, self] of x.replace(/<\?xml[^>]*\?>/, '').matchAll(/<(\/?)(\w+)[^>]*?(\/?)>/g)) { if (close) assert.equal(open.pop(), name); else if (!self) open.push(name); }
      assert.deepEqual(open, []);
    }
    assert.match(en, /<Language code="en-US" transcriptionProvider="Google" speechModel="telephony"\/>/);
    assert.match(id, /<Language code="id-ID"\/>/, 'Twilio\'s own choice for Indonesian');
    assert.notEqual(BACKUP.en.transcriptionProvider, 'Deepgram', 'a backup has to be somebody else');
  } finally { await s.close(); }
  assert.equal(configFromEnv({}).speechBackup, true); assert.equal(configFromEnv({ SPEECH_BACKUP: 'off' }).speechBackup, false);
  const off = await startServer({ port: 0, llm: new MockLLM(), dataDir: tmpDir(), log: () => {}, guards: { speechBackup: false } });
  try { for (const lang of ['en', 'id']) assert.doesNotMatch(await twimlOf(off, lang), /Failover/); } finally { await off.close(); }
});

function call({ lang = 'id', memory = new CallerMemory({ dir: tmpDir() }), config = {} } = {}) {
  const sent = []; const logs = []; const clock = { now: 1_000_000 };
  const s = new CallSession({
    send: (m) => { assert.equal(validateOutbound(m), null); sent.push(m); }, llm: new MockLLM(), memory, now: () => clock.now, log: (event, data) => logs.push({ event, ...data }),
    config: { replyStyle: { en: 'reaction', id: 'reaction' }, idleNudgeMs: 0, endDelayMsPerChar: 70, ...config },
  });
  const info = (name, value) => s.handle({ type: 'info', name, value });
  return {
    s, logs, memory, clock, info,
    start: () => s.handle({ type: 'setup', callSid: 'CA1', from: `client:${ME}`, customParameters: { lang } }),
    say: (voicePrompt) => s.handle({ type: 'prompt', voicePrompt, last: true }),
    provider: (transcriptionProvider, rest = {}) => info('configUpdated', { language: [{ code: lang === 'id' ? 'id-ID' : 'en-US', transcriptionProvider, ...rest }] }),
    fails: () => s.handle({ type: 'error', description: 'Deepgram connection attempt timed out after 2s' }),
    texts: () => sent.filter((m) => m.type === 'text').map((m) => m.token),
    last: () => logs.filter((l) => l.event === 'call_end').at(-1),
  };
}

test('the providers of a call are in the notes, whatever Twilio sends', async () => {
  const c = call(); await c.start();
  await c.provider('Deepgram', { speechModel: 'nova-3-general', ttsProvider: 'ElevenLabs', voice: 'x'.repeat(200), secret: 'no' });
  await c.info('configUpdated', { language: [{ code: 'id-ID', ttsProvider: 'google', voice: 'id-ID-Wavenet-A' }] });
  for (const odd of [undefined, null, 'text', { language: 'id-ID' }, { language: [null, 7] }, { language: { transcriptionProvider: 9 } }]) await c.info('configUpdated', odd);
  const seen = c.logs.filter((l) => l.event === 'providers');
  assert.deepEqual(seen[0], { event: 'providers', transcriptionProvider: 'Deepgram', speechModel: 'nova-3-general', ttsProvider: 'ElevenLabs', voice: 'x'.repeat(60) });
  assert.deepEqual(seen[1], { event: 'providers', ttsProvider: 'google', voice: 'id-ID-Wavenet-A', changed: ['ttsProvider', 'voice'] });
  assert.equal(seen.length, 2, 'a message that names nobody is not worth a note: every live call starts with one');
  assert.equal(c.texts().length, 1, 'another voice is no reason to say anything');
});

test('the backup takes over in his turn: Kancil asks for what got lost', async () => {
  for (const lang of ['id', 'en']) {
    const c = call({ lang }); await c.start(); await c.provider('deepgram');
    if (lang === 'en') { await c.info('agentSpeaking', 'on'); c.clock.now += 9000; await c.info('agentSpeaking', 'off'); }
    c.clock.now += 14_000; await c.provider('google', { speechModel: 'telephony' }); await c.s.turn;
    assert.equal(c.texts().length, 2); assert.ok(LINES[lang].pardon.includes(c.texts()[1]), c.texts()[1]);
    assert.deepEqual(c.logs.find((l) => l.event === 'lost_words'), { event: 'lost_words', count: 1, by: 'backup' });
    c.clock.now += 9000; await c.say(lang === 'id' ? 'Halo.' : 'Hello.'); assert.equal(c.logs.filter((l) => l.event === 'kancil').at(-1).beat, 'pitch', 'the story starts as if nothing had happened');
    if (lang === 'en') await c.info('agentSpeaking', 'off');
    c.clock.now += 60_000; await c.provider('Google'); assert.equal(c.texts().length, 3, 'the same provider again, in other letters'); assert.equal(c.logs.at(-1).changed, undefined); c.s.close();
  }
  // The first message already names the backup: Deepgram never answered at all.
  const c = call(); await c.start(); c.clock.now += 14_000; await c.provider('google'); await c.s.turn; assert.ok(LINES.id.pardon.includes(c.texts()[1])); c.s.close();
});

test('the backup takes over while Kancil talks or thinks: he goes on', async () => {
  const c = call(); await c.start(); c.clock.now += 3000; await c.provider('google'); await c.s.turn; assert.equal(c.texts().length, 1); c.s.close();
  const e = call({ lang: 'en' }); await e.start(); await e.info('agentSpeaking', 'on'); e.clock.now += 60_000; await e.provider('google'); await e.s.turn; assert.equal(e.texts().length, 1); e.s.close();
  const none = call(); await none.provider('google'); assert.equal(none.texts().length, 0, 'before the call has begun');
});

test('a call that Twilio lost never happened: Kancil does not say "You hung up on me!"', async () => {
  const c = call(); await c.start(); c.clock.now += 10_300; await c.fails(); c.clock.now += 4; c.s.close();
  assert.equal(c.last().ending, 'line_broke'); assert.equal(c.memory.get(`client:${ME}`).calls, 0);
  const again = call({ memory: c.memory }); await again.start(); assert.ok(again.texts()[0].startsWith(LINES.id.helloNew)); again.s.close();
  assert.equal(again.last().ending, 'hung_up'); assert.equal(c.memory.get(`client:${ME}`).hangUps, 1, 'that one was his doing');
  // The call went on after the error (a few words of Kancil were skipped), and much later he hung up.
  const later = call({ memory: c.memory }); await later.start(); await later.fails(); later.clock.now += 20_000; later.s.close(); assert.equal(later.last().ending, 'hung_up');
  // The story was over when the line went: the result stands.
  const won = call({ memory: c.memory }); await won.start(); await won.say('Halo.'); await won.say('Pergi sana.'); await won.fails(); won.s.close(); assert.equal(won.last().ending, 'kancil_escaped');
  const soon = call({ memory: c.memory, config: { replyStyle: { id: 'free' } } }); await soon.start(); await soon.say('Halo.');
  soon.s.llm = { name: 'slow', async *stream({ signal }) { await new Promise((_, no) => { signal.addEventListener('abort', () => no(signal.reason), { once: true }); }); } };
  soon.say('Pergi sana.'); await soon.fails(); soon.s.close(); assert.equal(soon.last().ending, 'kancil_escaped', 'also when his last words were not even sent');
});

test('over a real socket: the call of 12.44 WIB again, from the first message to the score', async () => {
  const logs = []; const s = await startServer({ port: 0, llm: new MockLLM(), dataDir: tmpDir(), log: (event, data) => logs.push({ event, ...data }), guards: { pageToken: 'halaman-123456', debugToken: 'rahasia-123456' } });
  try {
    const feed = await fetch(`http://127.0.0.1:${s.port}/uji/halaman-123456/turns?identity=${ME}`); let raw = '';
    (async () => { const text = new TextDecoder(); try { for await (const part of feed.body) raw += text.decode(part, { stream: true }); } catch { /* closed */ } })();
    const ws = new WebSocket(`ws://127.0.0.1:${s.port}/ws`); await new Promise((r) => { ws.on('open', r); });
    const spoke = new Promise((r) => { ws.once('message', r); });
    ws.send(JSON.stringify({ type: 'setup', sessionId: 'VX1', callSid: 'CA1', from: `client:${ME}`, to: '', direction: 'inbound', customParameters: { lang: 'id' } })); await spoke;
    ws.send(JSON.stringify({ type: 'error', description: 'Deepgram connection attempt timed out after 2s' })); ws.close();
    for (let i = 0; i < 100 && !logs.some((l) => l.event === 'call_end'); i += 1) await new Promise((r) => { setTimeout(r, 10); });
    assert.equal(logs.find((l) => l.event === 'call_end').ending, 'line_broke');
    assert.equal((await (await fetch(`http://127.0.0.1:${s.port}/uji/halaman-123456/score?identity=${ME}`)).json()).calls, 0);
    assert.deepEqual([...raw.matchAll(/^data: (.*)$/gm)].map((m) => m[1]), ['open'], 'the page is not told that the story ended');
    const notes = await (await fetch(`http://127.0.0.1:${s.port}/uji/rahasia-123456/transkrip`)).json();
    assert.deepEqual(notes.map((e) => e.event), ['call_start', 'kancil', 'twilio_error', 'call_end']);
  } finally { await s.close(); }
});

test('the page says that the line broke, and blames nobody', async () => {
  const none = { calls: 0, last: null, stories: [] }; const hung = { calls: 1, last: { ending: 'hung_up', story: null }, stories: [] };
  const status = (p) => p.$('status').textContent;
  for (const [search, line] of [['', /^The line broke off\. That was not you/], ['?lang=id', /^Sambungannya putus\. Itu bukan salahmu/]]) {
    // As on 24 Dec: Twilio said why, so the server does not count the call.
    const p = await page({ search, scores: [none] }); await p.call(); p.server('open'); p.line().disconnect(); await p.flush();
    assert.match(status(p), line); assert.equal(p.$('panggil').disabled, false);
    // The phone lost its connection: the server can only think that he hung up.
    const q = await page({ search, scores: [none, hung] }); await q.call(); q.server('open', 'talk'); q.line().disconnect(); await q.flush(); assert.match(status(q), line);
    // Nothing can be reached any more.
    const r = await page({ search }); await r.call(); r.server('open', 'talk', 'done'); r.line().disconnect(); await r.flush(); assert.match(status(r), line);
  }
  const p = await page({ scores: [none, hung] }); await p.call(); p.server('open', 'talk'); p.$('putus').click(); await p.flush(); assert.match(status(p), /^You hung up/, 'he pressed the button');
  const won = { calls: 1, last: { ending: 'crocodile_wins', story: null }, stories: [] };
  const w = await page({ scores: [none, won] }); await w.call(); w.server('open', 'talk', 'end', 'talk'); w.line().disconnect(); await w.flush(); assert.match(status(w), /^You won/);
  const lost = await page({ scores: [none, won] }); await lost.call(); lost.server('open', 'talk'); lost.line().disconnect(); await lost.flush(); assert.match(status(lost), /^You won/, 'the word "end" got lost, the score did not');
  const late = await page({ scores: [none] }); await late.call(); late.server('open', 'talk', 'end', 'talk'); late.line().disconnect(); await late.flush(); assert.equal(status(late), 'The call has ended.', 'his story had ended, whatever became of the score');
  // Turned away at the door ("the call limit has been reached"): Kancil was never on the line.
  const full = await page({ scores: [none] }); await full.call(); full.line().disconnect(); await full.flush(); assert.equal(status(full), 'The call has ended.');
  // The next call starts afresh.
  await w.call(); w.line().disconnect(); await w.flush(); assert.equal(status(w), 'The call has ended.');
});
