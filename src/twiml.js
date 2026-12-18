// TwiML for the Conversation Relay connection (Stage 2, step C).
// Attribute names per Twilio's official Conversation Relay TwiML docs:
// https://www.twilio.com/docs/voice/twiml/connect/conversationrelay
// The id-ID voice name is configurable because the exact catalogue entry must
// be confirmed in the Twilio Console before the first paid call (see NOTES).

const esc = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/**
 * @param {object} o
 * @param {string} o.wsUrl        public wss:// URL of our relay socket (includes secret path token)
 * @param {string} [o.lang]       BCP-47 language for transcription + speech (default id-ID)
 * @param {string} [o.voice]      TTS voice name; omitted = Twilio default for the language
 * @param {string} [o.welcomeGreeting]
 * @param {object} [o.customParameters] passed through to the setup message
 */
export function conversationRelayTwiml({ wsUrl, lang = 'id-ID', voice, ttsProvider = 'ElevenLabs', welcomeGreeting, customParameters = {} }) {
  if (!wsUrl) throw new TypeError('wsUrl is required');
  const attrs = [
    `url="${esc(wsUrl)}"`,
    `language="${esc(lang)}"`,
    `transcriptionLanguage="${esc(lang)}"`,
    `ttsLanguage="${esc(lang)}"`,
  ];
  if (voice) attrs.push(`ttsProvider="${esc(ttsProvider)}"`, `voice="${esc(voice)}"`);
  if (welcomeGreeting) attrs.push(`welcomeGreeting="${esc(welcomeGreeting)}"`);
  attrs.push('interruptible="any"', 'dtmfDetection="true"');
  const params = Object.entries(customParameters)
    .map(([k, v]) => `      <Parameter name="${esc(k)}" value="${esc(v)}"/>`)
    .join('\n');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Response>',
    '  <Connect>',
    `    <ConversationRelay ${attrs.join(' ')}>`,
    ...(params ? [params] : []),
    '    </ConversationRelay>',
    '  </Connect>',
    '</Response>',
    '',
  ].join('\n');
}

/** Spoken refusal used when a guard rejects a call before it starts. */
export function refusalTwiml(message = 'Maaf, Kancil sedang tidak bisa menerima telepon. Coba lagi nanti, ya.') {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Response>',
    `  <Say language="id-ID">${esc(message)}</Say>`,
    '  <Hangup/>',
    '</Response>',
    '',
  ].join('\n');
}

/**
 * Bilingual DTMF language menu for PSTN callers (no lang parameter).
 * Press 1 = English, 2 = Bahasa Indonesia. The choice (Digits) is POSTed
 * to actionUrl; on timeout Twilio falls through to the Redirect, which
 * POSTs to the same endpoint with no Digits = English default for judges.
 */
export function languageMenuTwiml(actionUrl) {
  if (!actionUrl) throw new TypeError('actionUrl is required');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Response>',
    `  <Gather action="${esc(actionUrl)}" method="POST" numDigits="1" timeout="5">`,
    '    <Say language="en-US">Press 1 for English.</Say>',
    '    <Say language="id-ID">Tekan 2 untuk Bahasa Indonesia.</Say>',
    '  </Gather>',
    `  <Redirect method="POST">${esc(actionUrl)}</Redirect>`,
    '</Response>',
    '',
  ].join('\n');
}
