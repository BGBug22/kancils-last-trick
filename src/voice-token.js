// Twilio Voice SDK access token (Stage 2, step C), minted on our server so
// no Twilio credential ever reaches the browser page. JWT HS256 signed with
// the API Key Secret, per Twilio's official Voice JS SDK docs:
// https://www.twilio.com/docs/voice/sdks/javascript/get-started
// Short-lived by design (default 10 minutes): a leaked page link cannot be
// reused to spend the balance for long.
import { createHmac } from 'node:crypto';

const b64url = (buf) => Buffer.from(buf).toString('base64url');

/**
 * @param {object} o
 * @param {string} o.accountSid        Twilio account SID (AC...)
 * @param {string} o.apiKeySid         API Key SID (SK...)
 * @param {string} o.apiKeySecret      API Key secret (env only, never logged)
 * @param {string} o.outgoingApplicationSid  TwiML App SID (AP...) whose Voice URL is our /twiml
 * @param {string} [o.identity]        browser client identity
 * @param {number} [o.ttlSeconds]      token lifetime, capped at 3600
 * @param {number} [o.nowSeconds]      injectable clock for tests
 */
export function mintVoiceToken({
  accountSid, apiKeySid, apiKeySecret, outgoingApplicationSid,
  identity = 'bagus-uji', ttlSeconds = 600, nowSeconds = Math.floor(Date.now() / 1000),
}) {
  for (const [name, v] of Object.entries({ accountSid, apiKeySid, apiKeySecret, outgoingApplicationSid })) {
    if (!v) throw new TypeError(`${name} is required`);
  }
  const ttl = Math.min(Math.max(60, ttlSeconds), 3600);
  const header = { typ: 'JWT', alg: 'HS256', cty: 'twilio-fpa;v=1' };
  const payload = {
    jti: `${apiKeySid}-${nowSeconds}`,
    iss: apiKeySid,
    sub: accountSid,
    nbf: nowSeconds,
    exp: nowSeconds + ttl,
    grants: {
      identity,
      voice: { outgoing: { application_sid: outgoingApplicationSid } },
    },
  };
  const unsigned = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const signature = createHmac('sha256', apiKeySecret).update(unsigned).digest('base64url');
  return { token: `${unsigned}.${signature}`, identity, expiresAt: payload.exp };
}
