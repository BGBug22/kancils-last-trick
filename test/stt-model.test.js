// How the end of an English turn is found, and which words speech-to-text is told to expect.
import test from 'node:test';
import assert from 'node:assert/strict';
import { conversationRelayTwiml } from '../src/twiml.js';
import { STT_PROFILES, configFromEnv, speechTimeoutFromEnv, sttFromEnv, startServer } from '../src/server.js';
import { MockLLM } from '../src/llm/mock.js';
import { tmpDir } from './helpers.js';

const base = { wsUrl: 'wss://example.com/ws', lang: 'en-US' };

test('nothing is sent to Twilio unless it is asked for', () => {
  assert.doesNotMatch(conversationRelayTwiml(base), /transcriptionProvider|speechModel|speechTimeout|eotThreshold|partialPrompts|hints|events/);
  assert.doesNotMatch(conversationRelayTwiml({ ...base, speechModel: 'flux' }), /speechModel/, 'a model never goes without its provider');
  const flux = conversationRelayTwiml({ ...base, ...STT_PROFILES.flux });
  assert.match(flux, /transcriptionProvider="Deepgram" speechModel="flux" speechTimeout="700" eotThreshold="0.5" partialPrompts="true"/);
  const { eotThreshold, speechTimeout } = STT_PROFILES.flux; // the ranges in Twilio's docs; outside them the setting is refused
  assert.ok(eotThreshold >= 0.5 && eotThreshold <= 0.9 && speechTimeout >= 600 && speechTimeout <= 5000);
  assert.match(conversationRelayTwiml({ ...base, hints: 'Kancil, "root"' }), /hints="Kancil, &quot;root&quot;"/);
  assert.match(conversationRelayTwiml({ ...base, events: 'speaker-events' }), /events="speaker-events"/);
});

test('STT_EN: one name, several names, or nothing usable', () => {
  const warnings = [];
  assert.deepEqual(sttFromEnv({}), ['flux'], 'the quickest one we measured');
  assert.deepEqual(sttFromEnv({ STT_EN: 'default' }), ['default']);
  assert.deepEqual(sttFromEnv({ STT_EN: 'flux' }), ['flux']);
  assert.deepEqual(sttFromEnv({ STT_EN: ' default, flux ' }), ['default', 'flux']);
  assert.deepEqual(sttFromEnv({ STT_EN: 'fluks,constructor' }, (m) => warnings.push(m)), ['flux']);
  assert.equal(warnings.length, 1);
  assert.deepEqual(sttFromEnv({ STT_EN: 'flux,turn' }, (m) => warnings.push(m)), ['flux'], 'yesterday\'s setting still starts');
  assert.deepEqual(configFromEnv({ STT_EN: 'flux' }).sttEn, ['flux']);
});

test('SPEECH_TIMEOUT_ID: how long an Indonesian call listens for more, within what Twilio accepts', () => {
  const warnings = []; const read = (v) => speechTimeoutFromEnv(v === undefined ? {} : { SPEECH_TIMEOUT_ID: v }, (m) => warnings.push(m));
  assert.deepEqual([undefined, '700', '5000', 'auto'].map(read), [1000, 700, 5000, 0]); assert.equal(warnings.length, 0);
  assert.deepEqual(['599', '5001', 'cepat', ''].map(read), [1000, 1000, 1000, 1000]); assert.equal(warnings.length, 4);
  assert.equal(configFromEnv({ SPEECH_TIMEOUT_ID: '1200' }).speechTimeoutId, 1200);
});

test('on the server: English calls take turns, Indonesian calls keep Twilio\'s own recogniser', async () => {
  const s = await startServer({ port: 0, llm: new MockLLM(), dataDir: tmpDir(), log: () => {}, guards: { sttEn: ['default', 'flux'], maxPerCallerPerHour: 100 } });
  try {
    const ask = async (lang) => (await fetch(`http://127.0.0.1:${s.port}/twiml`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ lang, From: 'client:juri_0123456789abcdef' }) })).text();
    const seen = [];
    for (const lang of ['en', 'id', 'en', 'en', 'id', 'en']) seen.push([lang, await ask(lang)]);
    const en = seen.filter(([l]) => l === 'en').map(([, x]) => x);
    const relay = (x) => x.match(/<ConversationRelay [^>]*>/)[0]; // without the backup inside it
    for (const x of [en[0], en[2]]) { assert.doesNotMatch(relay(x), /speechModel|eotThreshold/); assert.doesNotMatch(x, /name="stt"/); }
    for (const x of [en[1], en[3]]) { assert.match(x, /speechModel="flux"/); assert.match(x, /name="stt" value="flux"/); }
    for (const x of en) { assert.match(x, /hints="Kancil, Mister Crocodile/); assert.match(x, /events="speaker-events config-updated"/); }
    for (const [, x] of seen.filter(([l]) => l === 'id')) { assert.match(x, /language="id-ID"[^>]* speechTimeout="1000" events="config-updated"/); assert.doesNotMatch(x, /speechModel|partialPrompts|hints|speaker-events|name="stt"/); }
  } finally { await s.close(); }
});
