// Twilio Conversation Relay WebSocket message shapes.
// Source of truth: https://www.twilio.com/docs/voice/conversationrelay/websocket-messages
// (read 2026-12-12, page "Updated: 2026-11-18"). Field names below are copied from that page.

export const INBOUND_TYPES = ['setup', 'prompt', 'dtmf', 'interrupt', 'info', 'error'];

const isStr = (v) => typeof v === 'string';

/**
 * Parse and validate one raw WebSocket frame coming from Conversation Relay.
 * @returns {{ok:true,msg:object}|{ok:false,error:string}}
 */
export function parseInbound(raw) {
  let msg;
  try {
    msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8'));
  } catch {
    return { ok: false, error: 'not valid JSON' };
  }
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return { ok: false, error: 'not a JSON object' };
  if (!INBOUND_TYPES.includes(msg.type)) return { ok: false, error: `unknown type: ${String(msg.type)}` };

  switch (msg.type) {
    case 'setup':
      if (!isStr(msg.callSid) || !msg.callSid) return { ok: false, error: 'setup.callSid missing' };
      if (msg.from !== undefined && !isStr(msg.from)) return { ok: false, error: 'setup.from must be a string' };
      break;
    case 'prompt':
      if (!isStr(msg.voicePrompt)) return { ok: false, error: 'prompt.voicePrompt must be a string' };
      if (msg.last !== undefined && typeof msg.last !== 'boolean') return { ok: false, error: 'prompt.last must be a boolean' };
      break;
    case 'dtmf':
      if (!isStr(msg.digit) || !/^[0-9#*]$/.test(msg.digit)) return { ok: false, error: 'dtmf.digit invalid' };
      break;
    case 'interrupt':
      if (msg.utteranceUntilInterrupt !== undefined && !isStr(msg.utteranceUntilInterrupt)) {
        return { ok: false, error: 'interrupt.utteranceUntilInterrupt must be a string' };
      }
      if (msg.durationUntilInterruptMs !== undefined && typeof msg.durationUntilInterruptMs !== 'number') {
        return { ok: false, error: 'interrupt.durationUntilInterruptMs must be a number' };
      }
      break;
    case 'error':
      if (msg.description !== undefined && !isStr(msg.description)) return { ok: false, error: 'error.description must be a string' };
      break;
    default:
      break;
  }
  return { ok: true, msg };
}

/** Outbound "text" message. Only documented fields are ever emitted. */
export function textMessage(token, last = false, opts = {}) {
  if (!isStr(token)) throw new TypeError('token must be a string (it cannot be null)');
  const m = { type: 'text', token, last: Boolean(last) };
  if (typeof opts.interruptible === 'boolean') m.interruptible = opts.interruptible;
  if (typeof opts.preemptible === 'boolean') m.preemptible = opts.preemptible;
  if (isStr(opts.lang)) m.lang = opts.lang;
  return m;
}

/** Outbound "end" message. handoffData must be a string (JSON-encode structured data). */
export function endMessage(handoffData) {
  const m = { type: 'end' };
  if (handoffData !== undefined) m.handoffData = isStr(handoffData) ? handoffData : JSON.stringify(handoffData);
  return m;
}

const OUT_FIELDS = {
  text: ['type', 'token', 'last', 'lang', 'interruptible', 'preemptible'],
  end: ['type', 'handoffData'],
};

/** Used by tests and the simulator to check that we never send unknown fields (Twilio rejects them, error 64107). */
export function validateOutbound(m) {
  if (!m || typeof m !== 'object') return 'not an object';
  const allowed = OUT_FIELDS[m.type];
  if (!allowed) return `unsupported outbound type: ${String(m.type)}`;
  for (const k of Object.keys(m)) if (!allowed.includes(k)) return `unknown field: ${k}`;
  if (m.type === 'text') {
    if (!isStr(m.token)) return 'text.token must be a string';
    if (typeof m.last !== 'boolean') return 'text.last must be a boolean';
  }
  if (m.type === 'end' && m.handoffData !== undefined && !isStr(m.handoffData)) return 'end.handoffData must be a string';
  return null;
}
