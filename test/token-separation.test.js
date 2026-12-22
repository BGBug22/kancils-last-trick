// Audit #5: PAGE_TOKEN (judge link), WS_TOKEN (Twilio only) and
// DEBUG_TOKEN (owner only) are three separate keys. Holding the page link
// must not open the WebSocket or read every caller's transcript.
import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startServer, configFromEnv } from '../src/server.js';
import { MockLLM } from '../src/llm/mock.js';
import { twilioSignature } from '../src/security.js';
import { tmpDir } from './helpers.js';

const PAGE = 'test-page-token';
const WS = 'test-ws-token';
const DEBUG = 'test-debug-token';
const AUTH = 'test-auth-token';

async function srv(extra = {}) {
  const logs = [];
  const s = await startServer({
    port: 0, host: '127.0.0.1', llm: new MockLLM(), dataDir: tmpDir(),
    config: { endDelayMsPerChar: 0 },
    guards: {
      pageToken: PAGE, wsToken: WS, debugToken: DEBUG, authToken: AUTH,
      publicBaseUrl: 'https://example.com',
      accountSid: 'ACtest', apiKeySid: 'SKtest', apiKeySecret: 'secret-not-real',
      twimlAppSid: 'APtest', ...extra,
    },
    log: (event, data) => logs.push({ event, ...data }),
  });
  return { ...s, logs, base: `http://127.0.0.1:${s.port}` };
}

const wsAttempt = (url) => new Promise((resolve) => {
  const ws = new WebSocket(url);
  const done = (r) => { if (!r.open) { try { ws.terminate(); } catch { /* closed */ } } resolve(r); };
  ws.once('open', () => done({ open: true, ws }));
  ws.once('error', (e) => done({ open: false, error: String(e.message) }));
  setTimeout(() => done({ open: false, error: 'timeout' }), 3000).unref?.();
});

test('tokens: PAGE opens page+voice-token only; WS opens socket only; DEBUG opens transcript only', async () => {
  const s = await srv();
  try {
    const page = await fetch(`${s.base}/uji/${PAGE}`);
    assert.equal(page.status, 200);
    assert.ok(!(await page.text()).includes(WS), 'WS_TOKEN must not appear in the page');
    const tok = await fetch(`${s.base}/uji/${PAGE}/voice-token`);
    assert.equal(tok.status, 200);
    assert.ok(!(await tok.text()).includes(WS), 'WS_TOKEN must not appear in voice-token reply');

    assert.equal((await fetch(`${s.base}/uji/${WS}`)).status, 404, 'WS_TOKEN rejected at page');
    assert.equal((await fetch(`${s.base}/uji/${WS}/voice-token`)).status, 404);
    assert.equal((await fetch(`${s.base}/uji/${PAGE}/transkrip`)).status, 404, 'PAGE_TOKEN rejected at transcript');
    assert.equal((await fetch(`${s.base}/uji/${WS}/transkrip`)).status, 404, 'WS_TOKEN rejected at transcript');
    assert.equal((await fetch(`${s.base}/uji/${DEBUG}/transkrip`)).status, 200, 'DEBUG_TOKEN opens transcript');
    assert.equal((await fetch(`${s.base}/uji/${DEBUG}`)).status, 404, 'DEBUG_TOKEN is not a page key');

    const bad = await wsAttempt(`ws://127.0.0.1:${s.port}/ws/${PAGE}`);
    assert.equal(bad.open, false, 'PAGE_TOKEN rejected at WebSocket');
    const badDebug = await wsAttempt(`ws://127.0.0.1:${s.port}/ws/${DEBUG}`);
    assert.equal(badDebug.open, false, 'DEBUG_TOKEN rejected at WebSocket');
    const good = await wsAttempt(`ws://127.0.0.1:${s.port}/ws/${WS}`);
    assert.equal(good.open, true, 'WS_TOKEN opens the socket');
    good.ws.close();

    // Normal flow: signed /twiml still hands Twilio the WS url.
    const body = new URLSearchParams({ CallSid: 'CA1', From: 'client:juri_0123456789abcdef', lang: 'en' });
    const sig = twilioSignature(AUTH, 'https://example.com/twiml', Object.fromEntries(body));
    const res = await fetch(`${s.base}/twiml`, { method: 'POST', body, headers: { 'X-Twilio-Signature': sig } });
    assert.equal(res.status, 200);
    assert.match(await res.text(), new RegExp(`wss://example\\.com/ws/${WS}`));

    assert.ok(!JSON.stringify(s.logs).includes(WS), 'WS_TOKEN must not appear in logs');
  } finally { await s.close(); }
});

test('tokens: without DEBUG_TOKEN the transcript address is dead (404)', async () => {
  const s = await srv({ debugToken: '' });
  try {
    for (const t of [PAGE, WS, DEBUG, 'anything']) {
      assert.equal((await fetch(`${s.base}/uji/${t}/transkrip`)).status, 404, t);
    }
  } finally { await s.close(); }
});

test('tokens: REQUIRE_GUARDS refuses empty PAGE_TOKEN or any two equal keys', async () => {
  const base = { requireGuards: true, pageToken: PAGE, wsToken: WS, debugToken: DEBUG, authToken: AUTH };
  for (const guards of [
    { ...base, pageToken: '' },
    { ...base, pageToken: WS },
    { ...base, pageToken: DEBUG },
    { ...base, wsToken: DEBUG },
  ]) {
    let started = null;
    await assert.rejects(
      startServer({ port: 0, host: '127.0.0.1', llm: new MockLLM(), dataDir: tmpDir(), guards, log: () => {} })
        .then((s) => { started = s; }),
      /REQUIRE_GUARDS/,
    ).finally(async () => { await started?.close(); });
  }
});

test('tokens: caller speech is not in the server log by default; LOG_TRANSCRIPTS=1 turns it on', async () => {
  const secret = 'ucapan-rahasia-penelepon-xyz';
  for (const [extra, shouldLog] of [[{}, false], [{ logTranscripts: true }, true]]) {
    const s = await srv(extra);
    try {
      const c = await wsAttempt(`ws://127.0.0.1:${s.port}/ws/${WS}`);
      assert.equal(c.open, true);
      c.ws.send(JSON.stringify({ type: 'setup', callSid: 'CA-log', from: 'client:juri_0123456789abcdef', customParameters: { lang: 'en' } }));
      await new Promise((r) => setTimeout(r, 100));
      c.ws.send(JSON.stringify({ type: 'prompt', voicePrompt: secret, last: true }));
      await new Promise((r) => setTimeout(r, 300));
      c.ws.close();
      const logged = JSON.stringify(s.logs).includes(secret);
      assert.equal(logged, shouldLog, `logTranscripts=${Boolean(extra.logTranscripts)}`);
      // The DEBUG transcript ring still holds it for the owner either way.
      const tr = await (await fetch(`${s.base}/uji/${DEBUG}/transkrip`)).text();
      assert.ok(tr.includes(secret), 'debug transcript keeps the call for the owner');
    } finally { await s.close(); }
  }
});

test('tokens: configFromEnv reads the three keys and LOG_TRANSCRIPTS', () => {
  const c = configFromEnv({ PAGE_TOKEN: 'p', WS_TOKEN: 'w', DEBUG_TOKEN: 'd', LOG_TRANSCRIPTS: '1' });
  assert.equal(c.pageToken, 'p');
  assert.equal(c.wsToken, 'w');
  assert.equal(c.debugToken, 'd');
  assert.equal(c.logTranscripts, true);
  assert.equal(configFromEnv({}).logTranscripts, false);
});
