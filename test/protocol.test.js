import test from 'node:test';
import assert from 'node:assert/strict';
import { parseInbound, textMessage, endMessage, validateOutbound } from '../src/protocol.js';

// Sample payloads copied from https://www.twilio.com/docs/voice/conversationrelay/websocket-messages
const DOC_SAMPLES = {
  setup: { type: 'setup', sessionId: 'VX00000000000000000000000000000000', accountSid: 'ACXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX', parentCallSid: '', callSid: 'CA00000000000000000000000000000000', from: '+18005550100', to: '+18005550101', forwardedFrom: '+18005550102', callType: 'PSTN', callerName: '', direction: 'inbound', callStatus: 'RINGING', customParameters: { callReference: 'bar' } },
  prompt: { type: 'prompt', voicePrompt: 'Hi! Can you tell me about life?', lang: 'en-US', last: true },
  dtmf: { type: 'dtmf', digit: '1' },
  interrupt: { type: 'interrupt', utteranceUntilInterrupt: 'Life is a complex set of', durationUntilInterruptMs: 460 },
  info: { type: 'info', name: 'configUpdated', value: { session: { ttsLanguage: 'es-ES' } } },
  error: { type: 'error', description: "Invalid message received, code: 64107, type: config, error: Unexpected fields in 'session': [foo]" },
};

test('accepts every inbound sample message from the Twilio docs', () => {
  for (const [name, sample] of Object.entries(DOC_SAMPLES)) {
    const r = parseInbound(JSON.stringify(sample));
    assert.equal(r.ok, true, `${name}: ${r.error}`);
    assert.deepEqual(r.msg, sample);
  }
});

test('rejects malformed inbound messages', () => {
  assert.equal(parseInbound('not json').ok, false);
  assert.equal(parseInbound('[]').ok, false);
  assert.equal(parseInbound('{"type":"bogus"}').ok, false);
  assert.equal(parseInbound('{"type":"setup"}').ok, false);
  assert.equal(parseInbound('{"type":"prompt","voicePrompt":5}').ok, false);
  assert.equal(parseInbound('{"type":"prompt","voicePrompt":"x","last":"yes"}').ok, false);
  assert.equal(parseInbound('{"type":"dtmf","digit":"12"}').ok, false);
  assert.equal(parseInbound('{"type":"interrupt","utteranceUntilInterrupt":7}').ok, false);
});

test('text message has exactly the documented shape', () => {
  assert.deepEqual(textMessage('Hello world!', false), { type: 'text', token: 'Hello world!', last: false });
  assert.deepEqual(textMessage('Bye.', true, { lang: 'id-ID', interruptible: true, preemptible: false }),
    { type: 'text', token: 'Bye.', last: true, interruptible: true, preemptible: false, lang: 'id-ID' });
  assert.throws(() => textMessage(null, true), TypeError);
  assert.equal(validateOutbound(textMessage('x', true)), null);
});

test('end message carries handoffData as a string', () => {
  assert.deepEqual(endMessage(), { type: 'end' });
  const m = endMessage({ reasonCode: 'story-ended', ending: 'time_up' });
  assert.equal(typeof m.handoffData, 'string');
  assert.deepEqual(JSON.parse(m.handoffData), { reasonCode: 'story-ended', ending: 'time_up' });
  assert.equal(validateOutbound(m), null);
});

test('validateOutbound flags unknown fields and types (Twilio would answer with error 64107)', () => {
  assert.match(validateOutbound({ type: 'text', token: 'x', last: true, mood: 'smug' }), /unknown field/);
  assert.match(validateOutbound({ type: 'speak', token: 'x' }), /unsupported/);
  assert.match(validateOutbound({ type: 'text', token: null, last: true }), /token/);
});
