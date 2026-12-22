import test from 'node:test';
import assert from 'node:assert/strict';
import { conversationRelayTwiml } from '../src/twiml.js';
import { configFromEnv } from '../src/server.js';

test('speech-to-text model: absent by default, both attributes together when set', () => {
  const base = { wsUrl: 'wss://example.com/ws', lang: 'en-US' };
  assert.doesNotMatch(conversationRelayTwiml(base), /transcriptionProvider|speechModel/);
  assert.doesNotMatch(conversationRelayTwiml({ ...base, speechModel: 'flux' }), /speechModel/);
  assert.match(conversationRelayTwiml({ ...base, transcriptionProvider: 'Deepgram', speechModel: 'flux' }), /transcriptionProvider="Deepgram" speechModel="flux"/);
  assert.equal(configFromEnv({}).sttModelEn, '');
  assert.equal(configFromEnv({ STT_MODEL_EN: 'flux' }).sttModelEn, 'flux');
});
