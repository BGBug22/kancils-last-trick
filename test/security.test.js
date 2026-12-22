// Stage 2 step A guards + step C local pieces, tested without any network
// beyond loopback and without spending a cent of Twilio balance.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import WebSocket from 'ws';
import { twilioSignature, validateTwilioSignature, tokenMatches, CallLimiter } from '../src/security.js';
import { conversationRelayTwiml, refusalTwiml } from '../src/twiml.js';
import { mintVoiceToken } from '../src/voice-token.js';
import { startServer } from '../src/server.js';
import { MockLLM } from '../src/llm/mock.js';

const AUTH = 'test-auth-token-not-real';
const WS_TOKEN = 'test-ws-token-not-real';
const PAGE_TOKEN = 'test-page-token-not-real';

test('signature: matches Twilio algorithm (HMAC-SHA1, url + sorted params, base64)', () => {
  const url = 'https://example.com/twiml';
  const params = { CallSid: 'CA123', From: 'client:bagus-uji', To: '' };
  // Independent reimplementation straight from the documented algorithm.
  const expected = createHmac('sha1', AUTH)
    .update(url + 'CallSidCA123' + 'Fromclient:bagus-uji' + 'To', 'utf8')
    .digest('base64');
  assert.equal(twilioSignature(AUTH, url, params), expected);
  assert.ok(validateTwilioSignature({ authToken: AUTH, url, params, signature: expected }));
});

test('signature: forged, missing, tampered or wrong-token requests are rejected', () => {
  const url = 'https://example.com/twiml';
  const params = { CallSid: 'CA123' };
  const good = twilioSignature(AUTH, url, params);
  assert.equal(validateTwilioSignature({ authToken: AUTH, url, params, signature: 'forged' }), false);
  assert.equal(validateTwilioSignature({ authToken: AUTH, url, params, signature: undefined }), false);
  assert.equal(validateTwilioSignature({ authToken: AUTH, url, params: { CallSid: 'CA999' }, signature: good }), false);
  assert.equal(validateTwilioSignature({ authToken: 'other-token', url, params, signature: good }), false);
  assert.equal(validateTwilioSignature({ authToken: '', url, params, signature: good }), false);
});

test('path token: exact match only, empty configured token allows nothing', () => {
  assert.ok(tokenMatches(WS_TOKEN, WS_TOKEN));
  assert.equal(tokenMatches(WS_TOKEN, 'wrong'), false);
  assert.equal(tokenMatches(WS_TOKEN, ''), false);
  assert.equal(tokenMatches('', ''), false);
});

test('limiter: one concurrent call, hourly cap per caller, kill switch', () => {
  let t = 1_000_000;
  const lim = new CallLimiter({ maxConcurrent: 1, maxPerCallerPerHour: 2, now: () => t });
  const a = lim.tryAcquire();
  assert.ok(a.ok);
  assert.deepEqual(lim.tryAcquire(), { ok: false, reason: 'concurrent_limit' });
  a.release();
  assert.ok(lim.checkHourly('caller-a').ok);
  assert.ok(lim.checkHourly('caller-a').ok);
  assert.deepEqual(lim.checkHourly('caller-a'), { ok: false, reason: 'hourly_limit' });
  assert.ok(lim.checkHourly('caller-b').ok, 'hourly cap is per caller, not global');
  t += 3_600_001; // rolling hour passes
  assert.ok(lim.checkHourly('caller-a').ok);
  lim.setKillSwitch(true);
  assert.deepEqual(lim.tryAcquire(), { ok: false, reason: 'kill_switch' });
  assert.deepEqual(lim.checkHourly('caller-a'), { ok: false, reason: 'kill_switch' });
});

test('TwiML: ConversationRelay id-ID with escaped url and custom parameter', () => {
  const xml = conversationRelayTwiml({
    wsUrl: 'wss://example.com/ws/secret',
    lang: 'id-ID',
    customParameters: { lang: 'id' },
  });
  assert.match(xml, /<ConversationRelay url="wss:\/\/example\.com\/ws\/secret"/);
  assert.match(xml, /language="id-ID"/);
  assert.match(xml, /transcriptionLanguage="id-ID"/);
  assert.match(xml, /ttsLanguage="id-ID"/);
  assert.match(xml, /interruptible="any"/);
  assert.match(xml, /<Parameter name="lang" value="id"\/>/);
  assert.doesNotMatch(xml, /voice=/, 'no voice attribute until the id-ID voice name is confirmed');
  assert.match(refusalTwiml(), /<Hangup\/>/);
});

test('voice token: HS256 JWT, voice grant, short expiry, secret never in payload', () => {
  const { token, expiresAt } = mintVoiceToken({
    accountSid: 'ACtest', apiKeySid: 'SKtest', apiKeySecret: 'secret-not-real',
    outgoingApplicationSid: 'APtest', nowSeconds: 1_700_000_000, ttlSeconds: 600,
  });
  const [h, p, s] = token.split('.');
  const header = JSON.parse(Buffer.from(h, 'base64url').toString());
  const payload = JSON.parse(Buffer.from(p, 'base64url').toString());
  assert.equal(header.cty, 'twilio-fpa;v=1');
  assert.equal(payload.iss, 'SKtest');
  assert.equal(payload.sub, 'ACtest');
  assert.equal(payload.grants.voice.outgoing.application_sid, 'APtest');
  assert.equal(expiresAt - 1_700_000_000, 600);
  assert.equal(s, createHmac('sha256', 'secret-not-real').update(`${h}.${p}`).digest('base64url'));
  assert.doesNotMatch(token, /secret-not-real/);
  assert.throws(() => mintVoiceToken({ accountSid: 'AC' }), /required/);
});

async function guardedServer(extraGuards = {}) {
  const logs = [];
  const srv = await startServer({
    port: 0, host: '127.0.0.1', llm: new MockLLM(), dataDir: '/tmp/kancil-test-data',
    guards: {
      pageToken: PAGE_TOKEN, wsToken: WS_TOKEN, authToken: AUTH, publicBaseUrl: 'https://example.com',
      accountSid: 'ACtest', apiKeySid: 'SKtest', apiKeySecret: 'secret-not-real',
      twimlAppSid: 'APtest', ...extraGuards,
    },
    log: (event, data) => logs.push({ event, ...data }),
  });
  return { ...srv, logs, base: `http://127.0.0.1:${srv.port}` };
}

test('server: unsigned /twiml POST is 403, correctly signed POST returns relay TwiML', async () => {
  const srv = await guardedServer();
  try {
    // Browser test calls send lang and skip the PSTN language menu.
    const body = new URLSearchParams({ CallSid: 'CA123', From: 'client:bagus-uji', lang: 'id' });
    const unsigned = await fetch(`${srv.base}/twiml`, { method: 'POST', body });
    assert.equal(unsigned.status, 403);

    const params = Object.fromEntries(body);
    const signature = twilioSignature(AUTH, 'https://example.com/twiml', params);
    const signed = await fetch(`${srv.base}/twiml`, {
      method: 'POST', body, headers: { 'X-Twilio-Signature': signature },
    });
    assert.equal(signed.status, 200);
    const xml = await signed.text();
    assert.match(xml, /ConversationRelay/);
    assert.match(xml, new RegExp(`wss://example\\.com/ws/${WS_TOKEN}`));
    assert.ok(srv.logs.some((l) => l.event === 'twiml_rejected' && l.reason === 'bad_signature'));
  } finally { await srv.close(); }
});

test('server: test page and voice token sit behind the secret path', async () => {
  const srv = await guardedServer();
  try {
    assert.equal((await fetch(`${srv.base}/uji/wrong`)).status, 404);
    const page = await fetch(`${srv.base}/uji/${PAGE_TOKEN}`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Panggil Kancil/);
    const tok = await fetch(`${srv.base}/uji/${PAGE_TOKEN}/voice-token`);
    assert.equal(tok.status, 200);
    const { token } = await tok.json();
    assert.equal(token.split('.').length, 3);
    // Full-hour TTL so a token cannot expire during a demo call.
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
    assert.equal(payload.exp - payload.nbf, 3600);
  } finally { await srv.close(); }
});

const wsAttempt = (url) => new Promise((resolve) => {
  const ws = new WebSocket(url);
  const done = (result) => { if (!result.open) { try { ws.terminate(); } catch { /* already closed */ } } resolve(result); };
  ws.once('open', () => done({ open: true, ws }));
  ws.once('error', (e) => done({ open: false, error: String(e.message) }));
  setTimeout(() => done({ open: false, error: 'timeout' }), 3000).unref?.();
});

test('server: wrong WS token rejected, 4th concurrent call rejected, slot frees after close', async () => {
  const srv = await guardedServer();
  try {
    const bad = await wsAttempt(`ws://127.0.0.1:${srv.port}/ws/wrong-token`);
    assert.equal(bad.open, false);

    const open = [];
    for (let i = 0; i < 3; i++) {
      const c = await wsAttempt(`ws://127.0.0.1:${srv.port}/ws/${WS_TOKEN}`);
      assert.equal(c.open, true, `concurrent call ${i + 1} of 3 must open`);
      open.push(c);
    }
    const fourth = await wsAttempt(`ws://127.0.0.1:${srv.port}/ws/${WS_TOKEN}`);
    assert.equal(fourth.open, false, '4th concurrent call must be refused');

    open[0].ws.close();
    await new Promise((r) => setTimeout(r, 150));
    const again = await wsAttempt(`ws://127.0.0.1:${srv.port}/ws/${WS_TOKEN}`);
    assert.equal(again.open, true, 'slot must free after a call closes');
    again.ws.close();
    for (const c of open.slice(1)) c.ws.close();
  } finally { await srv.close(); }
});

test('server: kill switch refuses TwiML calls and REQUIRE_GUARDS refuses unguarded start', async () => {
  const srv = await guardedServer({ killSwitch: true });
  try {
    const body = new URLSearchParams({ CallSid: 'CA123' });
    const signature = twilioSignature(AUTH, 'https://example.com/twiml', Object.fromEntries(body));
    const res = await fetch(`${srv.base}/twiml`, { method: 'POST', body, headers: { 'X-Twilio-Signature': signature } });
    assert.match(await res.text(), /<Hangup\/>/);
  } finally { await srv.close(); }

  await assert.rejects(
    startServer({ port: 0, llm: new MockLLM(), guards: { requireGuards: true } }),
    /refusing to start unguarded/,
  );
});

test('server: PSTN /twiml without lang gets DTMF menu, /twiml/lang picks the language', async () => {
  const srv = await guardedServer();
  const post = async (path, fields, signPath = path) => {
    const body = new URLSearchParams(fields);
    const signature = twilioSignature(AUTH, `https://example.com${signPath}`, Object.fromEntries(body));
    const res = await fetch(`${srv.base}${path}`, {
      method: 'POST', body, headers: { 'X-Twilio-Signature': signature },
    });
    return { status: res.status, xml: await res.text() };
  };
  try {
    // No lang parameter = PSTN: bilingual Gather menu, action on /twiml/lang.
    const menu = await post('/twiml', { CallSid: 'CA123', From: '+15551234567' });
    assert.equal(menu.status, 200);
    assert.match(menu.xml, /<Gather action="https:\/\/example\.com\/twiml\/lang" method="POST" numDigits="1" timeout="5">/);
    assert.match(menu.xml, /Press 1 for English/);
    assert.match(menu.xml, /Tekan 2 untuk Bahasa Indonesia/);
    assert.match(menu.xml, /<Redirect method="POST">https:\/\/example\.com\/twiml\/lang<\/Redirect>/);
    assert.doesNotMatch(menu.xml, /ConversationRelay/);

    // Press 1 -> English relay with the English voice.
    const en = await post('/twiml/lang', { CallSid: 'CA123', Digits: '1' });
    assert.match(en.xml, /ConversationRelay/);
    assert.match(en.xml, /language="en-US"/);
    assert.match(en.xml, /<Parameter name="lang" value="en"\/>/);

    // Press 2 -> Indonesian relay (Kira voice, id-ID).
    const id = await post('/twiml/lang', { CallSid: 'CA123', Digits: '2' });
    assert.match(id.xml, /language="id-ID"/);
    assert.match(id.xml, /<Parameter name="lang" value="id"\/>/);

    // Timeout (Redirect, no Digits) and stray digits default to English.
    const timeout = await post('/twiml/lang', { CallSid: 'CA123' });
    assert.match(timeout.xml, /language="en-US"/);
    const stray = await post('/twiml/lang', { CallSid: 'CA123', Digits: '9' });
    assert.match(stray.xml, /language="en-US"/);

    // Signature must cover the exact endpoint path: signing /twiml does
    // not authorize /twiml/lang, and unsigned menu posts are refused.
    const wrongPath = await post('/twiml/lang', { CallSid: 'CA123', Digits: '2' }, '/twiml');
    assert.equal(wrongPath.status, 403);
    const unsigned = await fetch(`${srv.base}/twiml/lang`, {
      method: 'POST', body: new URLSearchParams({ Digits: '2' }),
    });
    assert.equal(unsigned.status, 403);

    // Browser calls with lang=en still go straight to the English relay.
    const browser = await post('/twiml', { CallSid: 'CA123', From: 'client:bagus-uji', lang: 'en' });
    assert.doesNotMatch(browser.xml, /<Gather/);
    assert.match(browser.xml, /language="en-US"/);
  } finally { await srv.close(); }
});
