// TwiML for the Conversation Relay connection (Stage 2, step C).
// Attribute names per Twilio's official Conversation Relay TwiML docs:
// https://www.twilio.com/docs/voice/twiml/connect/conversationrelay
// The id-ID voice name is configurable because the exact catalogue entry must
// be confirmed in the Twilio Console before the first paid call (see NOTES).

const esc = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

const BACKUP_ATTRS = ['transcriptionProvider', 'speechModel', 'ttsProvider', 'voice'];

/**
 * @param {object} o
 * @param {string} o.wsUrl        public wss:// URL of our relay socket (includes secret path token)
 * @param {string} [o.lang]       BCP-47 language for transcription + speech (default id-ID)
 * @param {string} [o.voice]      TTS voice name; omitted = Twilio default for the language
 * @param {string} [o.transcriptionProvider] speech-to-text provider, sent only together with speechModel
 * @param {string} [o.speechModel] speech-to-text model
 * @param {number} [o.speechTimeout] silence in ms after which his turn is over (600 to 5000)
 * @param {number} [o.eotThreshold] with Flux: how sure it must be that he has finished (0.5 to 0.9)
 * @param {boolean} [o.partialPrompts] with Flux: also send what was heard so far, marked last=false
 * @param {string} [o.hints] comma-separated words the caller is likely to say
 * @param {string} [o.events] extra messages to receive, space-separated, for example "speaker-events config-updated"
 * @param {object} [o.failover] what takes over when the first speech provider fails: { transcriptionProvider, speechModel,
 *                 ttsProvider, voice }. What is left out is Twilio's own choice for the language; {} leaves out everything.
 * @param {string} [o.welcomeGreeting]
 * @param {object} [o.customParameters] passed through to the setup message
 */
export function conversationRelayTwiml({ wsUrl, lang = 'id-ID', voice, ttsProvider = 'ElevenLabs', transcriptionProvider, speechModel, speechTimeout, eotThreshold, partialPrompts, hints, events, welcomeGreeting, failover, customParameters = {} }) {
  if (!wsUrl) throw new TypeError('wsUrl is required');
  const attrs = [
    `url="${esc(wsUrl)}"`,
    `language="${esc(lang)}"`,
    `transcriptionLanguage="${esc(lang)}"`,
    `ttsLanguage="${esc(lang)}"`,
  ];
  if (voice) attrs.push(`ttsProvider="${esc(ttsProvider)}"`, `voice="${esc(voice)}"`);
  if (transcriptionProvider && speechModel) attrs.push(`transcriptionProvider="${esc(transcriptionProvider)}"`, `speechModel="${esc(speechModel)}"`);
  if (speechTimeout) attrs.push(`speechTimeout="${esc(speechTimeout)}"`);
  if (eotThreshold) attrs.push(`eotThreshold="${esc(eotThreshold)}"`);
  if (partialPrompts) attrs.push('partialPrompts="true"');
  if (hints) attrs.push(`hints="${esc(hints)}"`);
  if (events) attrs.push(`events="${esc(events)}"`);
  if (welcomeGreeting) attrs.push(`welcomeGreeting="${esc(welcomeGreeting)}"`);
  attrs.push('interruptible="any"', 'dtmfDetection="true"');
  const params = Object.entries(customParameters)
    .map(([k, v]) => `      <Parameter name="${esc(k)}" value="${esc(v)}"/>`)
    .join('\n');
  // https://www.twilio.com/docs/voice/conversationrelay/provider-failover: one <Language> for each language to protect
  const backup = failover && [`code="${esc(lang)}"`, ...BACKUP_ATTRS.filter((k) => failover[k]).map((k) => `${k}="${esc(failover[k])}"`)].join(' ');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Response>',
    '  <Connect>',
    `    <ConversationRelay ${attrs.join(' ')}>`,
    ...(backup ? ['      <Failover>', `        <Language ${backup}/>`, '      </Failover>'] : []),
    ...(params ? [params] : []),
    '    </ConversationRelay>',
    '  </Connect>',
    '</Response>',
    '',
  ].join('\n');
}

/**
 * Spoken refusal when a guard rejects a call before the relay opens.
 * Busy (all lines in use) is worded differently from quota exhausted, in
 * the language the caller chose. Kill switch reads as unavailable.
 */
export function refusalMessage(reason, lang = 'id') {
  const en = String(lang).toLowerCase().startsWith('en');
  if (reason === 'concurrent_limit') {
    return en
      ? 'Sorry, Kancil is busy tricking another crocodile right now. Please try again in a few minutes.'
      : 'Maaf, Kancil sedang sibuk menipu buaya lain. Coba lagi beberapa menit lagi, ya.';
  }
  if (reason === 'kill_switch') {
    return en
      ? 'Sorry, Kancil cannot take calls right now. Please try again later.'
      : 'Maaf, Kancil sedang tidak bisa menerima telepon. Coba lagi nanti, ya.';
  }
  return en
    ? 'Sorry, the call limit for Kancil has been reached for now. Please try again later.'
    : 'Maaf, jatah panggilan Kancil sudah habis untuk saat ini. Coba lagi nanti, ya.';
}

export function refusalTwiml(message, lang = 'id-ID') {
  const sayLang = String(lang).toLowerCase().startsWith('en') ? 'en-US' : 'id-ID';
  const text = message ?? refusalMessage('kill_switch', sayLang);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Response>',
    `  <Say language="${sayLang}">${esc(text)}</Say>`,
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
