// How the end of an English turn is found, and which words speech-to-text is told to expect.
import test from 'node:test';
import assert from 'node:assert/strict';
import { conversationRelayTwiml } from '../src/twiml.js';
import { STT_PROFILES, configFromEnv, sttFromEnv, startServer } from '../src/server.js';
import { MockLLM } from '../src/llm/mock.js';
import { tmpDir } from './helpers.js';

const base = { wsUrl: 'wss://example.com/ws', lang: 'en-US' };

test('nothing is sent to Twilio unless it is asked for', () => {
  assert.doesNotMatch(conversationRelayTwiml(base), /transcriptionProvider|speechModel|speechTimeout|turnDetection|hints|events/);
  assert.doesNotMatch(conversationRelayTwiml({ ...base, speechModel: 'flux' }), /speechModel/, 'a model never goes without its provider');
  assert.match(conversationRelayTwiml({ ...base, ...STT_PROFILES.flux }), /transcriptionProvider="Deepgram" speechModel="flux"/);
  assert.match(conversationRelayTwiml({ ...base, ...STT_PROFILES.timeout }), /speechTimeout="700"/);
  assert.match(conversationRelayTwiml({ ...base, ...STT_PROFILES.turn }), /turnDetection="true"/);
  assert.match(conversationRelayTwiml({ ...base, hints: 'Kancil, "root"' }), /hints="Kancil, &quot;root&quot;"/);
  assert.match(conversationRelayTwiml({ ...base, events: 'speaker-events' }), /events="speaker-events"/);
});

test('STT_EN: one name, several names, or nothing usable', () => {
  const warnings = [];
  assert.deepEqual(sttFromEnv({}), ['default']);
  assert.deepEqual(sttFromEnv({ STT_EN: 'flux' }), ['flux']);
  assert.deepEqual(sttFromEnv({ STT_EN: ' timeout, flux ,turn' }), ['timeout', 'flux', 'turn']);
  assert.deepEqual(sttFromEnv({ STT_EN: 'fluks,constructor' }, (m) => warnings.push(m)), ['default']);
  assert.equal(warnings.length, 1);
  assert.deepEqual(configFromEnv({ STT_EN: 'turn' }).sttEn, ['turn']);
});

test('on the server: English calls take turns, Indonesian calls are left alone', async () => {
  const s = await startServer({ port: 0, llm: new MockLLM(), dataDir: tmpDir(), log: () => {}, guards: { sttEn: ['timeout', 'flux', 'turn'], maxPerCallerPerHour: 100 } });
  try {
    const ask = async (lang) => (await fetch(`http://127.0.0.1:${s.port}/twiml`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ lang, From: 'client:juri_0123456789abcdef' }) })).text();
    const seen = [];
    for (const lang of ['en', 'id', 'en', 'en', 'id', 'en']) seen.push([lang, await ask(lang)]);
    const en = seen.filter(([l]) => l === 'en').map(([, x]) => x);
    assert.match(en[0], /speechTimeout="700"/); assert.match(en[0], /name="stt" value="timeout"/);
    assert.match(en[1], /speechModel="flux"/); assert.match(en[1], /name="stt" value="flux"/);
    assert.match(en[2], /turnDetection="true"/); assert.match(en[3], /speechTimeout="700"/);
    for (const x of en) { assert.match(x, /hints="Kancil, Mister Crocodile/); assert.match(x, /events="speaker-events"/); }
    for (const [, x] of seen.filter(([l]) => l === 'id')) assert.doesNotMatch(x, /speechTimeout|speechModel|turnDetection|hints|events|name="stt"/);
  } finally { await s.close(); }
});
