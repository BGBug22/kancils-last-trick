// Audit #3: concurrent calls and clear spoken refusals. Loopback only,
// mock LLM, no Twilio/Groq spend.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { CallLimiter, twilioSignature } from '../src/security.js';
import { startServer, configFromEnv } from '../src/server.js';
import { MockLLM } from '../src/llm/mock.js';

const AUTH = 'test-auth-token-not-real';
const WS_TOKEN = 'test-ws-token-not-real';

async function guardedServer(extraGuards = {}) {
  const logs = [];
  const srv = await startServer({
    port: 0, host: '127.0.0.1', llm: new MockLLM({ chunkDelayMs: 1 }),
    dataDir: mkdtempSync(join(tmpdir(), 'kancil-conc-')),
    config: { endDelayMsPerChar: 0 },
    guards: {
      wsToken: WS_TOKEN, authToken: AUTH, publicBaseUrl: 'https://example.com',
      accountSid: 'ACtest', apiKeySid: 'SKtest', apiKeySecret: 'secret-not-real',
      twimlAppSid: 'APtest', ...extraGuards,
    },
    log: (event, data) => logs.push({ event, ...data }),
  });
  const post = async (path, fields) => {
    const body = new URLSearchParams(fields);
    const signature = twilioSignature(AUTH, `https://example.com${path}`, Object.fromEntries(body));
    const res = await fetch(`http://127.0.0.1:${srv.port}${path}`, {
      method: 'POST', body, headers: { 'X-Twilio-Signature': signature },
    });
    return { status: res.status, xml: await res.text() };
  };
  return { ...srv, logs, post };
}

function wsClient(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/${WS_TOKEN}`);
    const messages = [];
    const waiters = [];
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      messages.push(msg);
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (waiters[i].pred(messages)) { waiters[i].resolve(messages); waiters.splice(i, 1); }
      }
    });
    ws.once('error', reject);
    ws.once('open', () => resolve({
      ws,
      messages,
      texts: () => messages.filter((m) => m.type === 'text').map((m) => m.token).join(''),
      waitFor(pred, ms = 4000) {
        if (pred(messages)) return Promise.resolve(messages);
        return new Promise((res, rej) => {
          const w = { pred, resolve: res };
          waiters.push(w);
          setTimeout(() => rej(new Error(`timeout waiting; got ${JSON.stringify(messages)}`)), ms).unref?.();
        });
      },
      send: (obj) => ws.send(JSON.stringify(obj)),
      close: () => ws.close(),
    }));
  });
}

const setup = (from, lang) => ({
  type: 'setup', callSid: `CA-${from}`, from, customParameters: { lang },
});
const prompt = (voicePrompt) => ({ type: 'prompt', voicePrompt, last: true });
const replies = (c) => c.messages.filter((m) => m.type === 'text' && m.last).length;

test('concurrent: env defaults are 3 concurrent and 25 per day', () => {
  assert.equal(configFromEnv({}).maxConcurrent, 3);
  assert.equal(configFromEnv({ MAX_CONCURRENT_CALLS: '5' }).maxConcurrent, 5);
  assert.equal(configFromEnv({}).maxGlobalPerDay, 25);
  assert.equal(configFromEnv({ MAX_CALLS_PER_DAY: '9' }).maxGlobalPerDay, 9);
  assert.equal(new CallLimiter({}).maxConcurrent, 3);
  assert.equal(new CallLimiter({}).maxGlobalPerDay, 25);
});

test('concurrent: daily cap rejects, then recovers after 24 hours', () => {
  let t = 1_000_000;
  const lim = new CallLimiter({
    maxPerCallerPerHour: 100, maxGlobalPerHour: 100, maxGlobalPerDay: 2, now: () => t,
  });
  assert.ok(lim.checkHourly('a').ok);
  assert.ok(lim.checkHourly('b').ok);
  assert.deepEqual(lim.checkHourly('c'), { ok: false, reason: 'daily_limit' });
  assert.deepEqual(lim.peek('c'), { ok: false, reason: 'daily_limit' });
  t += 24 * 3_600_000 + 1;
  assert.ok(lim.checkHourly('c').ok, 'daily window is rolling 24h');
});

test('concurrent: peek checks every limit without consuming quota', () => {
  const lim = new CallLimiter({ maxConcurrent: 1, maxPerCallerPerHour: 1, maxGlobalPerHour: 5, maxGlobalPerDay: 5 });
  assert.ok(lim.peek('a').ok);
  assert.ok(lim.peek('a').ok);
  assert.equal(lim.globalStarts.length, 0);
  assert.equal(lim.dailyStarts.length, 0);
  assert.ok(lim.checkHourly('a').ok);
  assert.equal(lim.globalStarts.length, 1);
  assert.equal(lim.dailyStarts.length, 1);
  assert.deepEqual(lim.peek('a'), { ok: false, reason: 'hourly_limit' });
  const slot = lim.tryAcquire();
  assert.ok(slot.ok);
  assert.deepEqual(lim.peek('b'), { ok: false, reason: 'concurrent_limit' });
  slot.release();
});

test('concurrent: 3 calls run together unmixed, 4th hears busy in chosen language, slot frees', async () => {
  const srv = await guardedServer(); // production defaults: 3 concurrent
  const clients = [];
  try {
    const specs = [
      { from: 'client:juri_aaaaaaaaaaaaaaaa', lang: 'en', say: 'No.' },
      { from: 'client:juri_bbbbbbbbbbbbbbbb', lang: 'id', say: 'Tidak mau.' },
      { from: 'client:juri_cccccccccccccccc', lang: 'en', say: 'Never.' },
    ];
    for (const s of specs) {
      const c = await wsClient(srv.port);
      clients.push(c);
      c.send(setup(s.from, s.lang));
    }
    for (const c of clients) await c.waitFor(() => replies(c) >= 1);
    assert.equal(srv.sessions.size, 3);
    assert.match(clients[0].texts(), /my leg/);
    assert.match(clients[1].texts(), /kakiku/);
    assert.match(clients[2].texts(), /my leg/);
    assert.doesNotMatch(clients[1].texts(), /my leg/);

    specs.forEach((s, i) => clients[i].send(prompt(s.say)));
    for (const c of clients) await c.waitFor(() => replies(c) >= 2);
    assert.doesNotMatch(clients[0].texts(), /kakiku|Ya sudah/);
    assert.doesNotMatch(clients[2].texts(), /kakiku|Ya sudah/);

    // 4th caller: spoken busy message in the chosen language, no relay.
    const busyEn = await srv.post('/twiml', { CallSid: 'CA4', From: 'client:juri_dddddddddddddddd', lang: 'en' });
    assert.match(busyEn.xml, /<Say language="en-US">[^<]*busy[^<]*few minutes/i);
    assert.match(busyEn.xml, /<Hangup\/>/);
    assert.doesNotMatch(busyEn.xml, /ConversationRelay/);
    const busyId = await srv.post('/twiml/lang', { CallSid: 'CA5', From: '+15550000005', Digits: '2' });
    assert.match(busyId.xml, /<Say language="id-ID">[^<]*sibuk[^<]*beberapa menit/i);
    assert.doesNotMatch(busyId.xml, /ConversationRelay/);

    // WebSocket guard still refuses a simultaneous 4th connection.
    await assert.rejects(wsClient(srv.port), /429/);

    // One call ends: its place can be used again.
    clients[0].close();
    await new Promise((r) => setTimeout(r, 200));
    const again = await srv.post('/twiml', { CallSid: 'CA6', From: 'client:juri_dddddddddddddddd', lang: 'en' });
    assert.match(again.xml, /ConversationRelay/);
    const c4 = await wsClient(srv.port);
    clients.push(c4);
    c4.send(setup('client:juri_dddddddddddddddd', 'en'));
    await c4.waitFor(() => replies(c4) >= 1);
  } finally {
    for (const c of clients) { try { c.ws.terminate(); } catch { /* closed */ } }
    await srv.close();
  }
});

test('concurrent: twiml peek then WebSocket setup consumes quota once, quota refusal is distinct', async () => {
  const srv = await guardedServer({ maxPerCallerPerHour: 1 });
  let client;
  try {
    const from = 'client:juri_eeeeeeeeeeeeeeee';
    const first = await srv.post('/twiml', { CallSid: 'CA1', From: from, lang: 'en' });
    assert.match(first.xml, /ConversationRelay/);
    assert.equal(srv.limiter.globalStarts.length, 0, 'peek must not consume');
    assert.equal(srv.limiter.dailyStarts.length, 0, 'peek must not consume daily quota');

    client = await wsClient(srv.port);
    client.send(setup(from, 'en'));
    await client.waitFor(() => replies(client) >= 1);
    assert.equal(srv.limiter.globalStarts.length, 1, 'setup records exactly one start');
    assert.equal(srv.limiter.dailyStarts.length, 1);
    client.close();
    await new Promise((r) => setTimeout(r, 200));

    const quotaEn = await srv.post('/twiml', { CallSid: 'CA2', From: from, lang: 'en' });
    assert.match(quotaEn.xml, /<Say language="en-US">[^<]*(limit|quota)[^<]*/i);
    assert.doesNotMatch(quotaEn.xml, /busy/i);
    assert.doesNotMatch(quotaEn.xml, /ConversationRelay/);
    const quotaId = await srv.post('/twiml', { CallSid: 'CA3', From: from, lang: 'id' });
    assert.match(quotaId.xml, /<Say language="id-ID">[^<]*jatah[^<]*/i);
    assert.doesNotMatch(quotaId.xml, /sibuk/i);
  } finally {
    try { client?.ws.terminate(); } catch { /* closed */ }
    await srv.close();
  }
});
