// HTTP + WebSocket server for "Kancil's Last Trick".
// - WS /ws/<WS_TOKEN>          Conversation Relay socket (Twilio only)
// - POST /twiml                 TwiML webhook, X-Twilio-Signature validated;
//                               browser calls (lang param) go straight to the
//                               relay, PSTN calls get a DTMF language menu
// - POST /twiml/lang            menu choice (Digits) -> relay in that language
// - GET /uji/<PAGE_TOKEN>       judge/browser call page (Voice SDK)
// - GET /uji/<PAGE_TOKEN>/voice-token  short-lived Voice SDK access token
// - GET /uji/<PAGE_TOKEN>/score        which stories this browser has heard, how the last call ended
// - GET /uji/<PAGE_TOKEN>/turns        whose turn it is in this browser's call, as it changes (turns.js)
// - POST /uji/<PAGE_TOKEN>/speaking    the other way round: this browser hears its caller speak: over Kancil, on after a barge-in, or in his turn
// - GET /uji/<DEBUG_TOKEN>/transkrip   owner-only debug transcript (404 if unset)
// - GET /health                 includes a fingerprint of the running code (build.js)
//
// Guards (Stage 2 step A): signature validation, secret path token, at most
// 3 concurrent calls (MAX_CONCURRENT_CALLS), 5-minute hard cap per call,
// per-caller + global hourly and global daily (MAX_CALLS_PER_DAY) limits,
// kill switch. Three separate keys (audit #5): PAGE_TOKEN is the judge
// link, WS_TOKEN is only ever handed to Twilio in TwiML, DEBUG_TOKEN only
// opens the transcript. With REQUIRE_GUARDS=1 the server refuses to start
// unless PAGE_TOKEN, WS_TOKEN and TWILIO_AUTH_TOKEN are set and no two of
// PAGE/WS/DEBUG share a value, so a public deploy cannot accidentally run
// unguarded or with one key doing every job. Caller speech stays out of
// the server log unless LOG_TRANSCRIPTS=1, and is kept on disk only for
// KEEP_NOTES_DAYS days, if that is set at all (notes.js). Local dev keeps plain /ws.

import http from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { WebSocketServer } from 'ws';
import { parseInbound } from './protocol.js';
import { CallSession } from './session.js';
import { CallerMemory } from './memory.js';
import { MockLLM } from './llm/mock.js';
import { GroqLLM } from './llm/groq.js';
import { validateTwilioSignature, tokenMatches, CallLimiter } from './security.js';
import { conversationRelayTwiml, languageMenuTwiml, refusalTwiml, refusalMessage } from './twiml.js';
import { mintVoiceToken, CALLER_ID_RE } from './voice-token.js';
import { scoreCard } from './score.js';
import { TurnFeed } from './turns.js';
import { CallNotes } from './notes.js';
import { buildId } from './build.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MAX_CALL_MS = 5 * 60_000;

/**
 * Ways to decide that an English caller has finished speaking, which is most of what he hears as "slow".
 * Measured on recordings of live calls (23 Dec 2026, one phone in Indonesia), from his last word to Kancil's first:
 *   default (Deepgram nova-3)             1.3 to 2.6 s, 1.9 on average
 *   flux, Twilio's threshold of 0.8       1.8 to 2.0 s
 *   flux, threshold 0.5, at most 1 s      1.2 to 1.7 s, 1.45 on average
 *   flux, threshold 0.5, at most 0.7 s    1.0 to 1.7 s, 1.23 on average (in use)
 *   Twilio's own turnDetection            3.2 to 3.5 s
 */
export const STT_PROFILES = {
  default: {},
  flux: { transcriptionProvider: 'Deepgram', speechModel: 'flux', eotThreshold: 0.5, speechTimeout: 700, partialPrompts: true },
};

/**
 * Live call, 24 Dec 2026, 12.44 WIB: "Deepgram connection attempt timed out after 2s", and the call was dead after eleven
 * seconds. With a backup Twilio switches the call to another provider and it goes on. For English this is the backup in
 * Twilio's table. For Indonesian Twilio picks one itself: the language is not among those that have none.
 */
export const BACKUP = { en: { transcriptionProvider: 'Google', speechModel: 'telephony' }, id: {} };

/** Flux unless STT_EN=default says otherwise; STT_EN=default,flux gives each English call the next one, to compare them. */
export function sttFromEnv(env = process.env, onWarn = (m) => console.warn(m)) {
  const names = String(env.STT_EN ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const known = names.filter((n) => Object.hasOwn(STT_PROFILES, n));
  if (known.length < names.length) onWarn(`STT_EN has unknown names; using ${known.join(', ') || 'flux'}`);
  return known.length ? known : ['flux'];
}

// What a crocodile is likely to say, and names that no speech recogniser expects.
const HINTS_EN = 'Kancil, Mister Crocodile, mouse-deer, I will eat you, you are lying, tree root, ginger, golden gong, poison berries, antidote, durian';

export function makeLLM(env = process.env) {
  if ((env.LLM_MODE ?? 'groq') === 'mock') return new MockLLM();
  const model = env.GROQ_MODEL ?? 'openai/gpt-oss-20b';
  // Fallback chain verified active on the account 16 Dec 2026; free limits
  // are per model, so each step is a fresh daily quota.
  const models = [model, 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b'].filter((m, i, a) => a.indexOf(m) === i);
  return new GroqLLM({ models });
}

/**
 * Numeric limit from the environment. Unset = default silently; empty,
 * non-numeric, negative or non-finite = default with a warning, because
 * Number('') is 0 (rejects everyone) and Number('abc') is NaN (the limit
 * would never apply). An explicit "0" is honoured as 0.
 */
export function envLimit(env, name, fallback, onWarn = (m) => console.warn(m)) {
  const raw = env[name];
  if (raw === undefined) return fallback;
  const text = String(raw).trim();
  const value = text === '' ? NaN : Number(text);
  if (!Number.isFinite(value) || value < 0) {
    onWarn(`${name}=${JSON.stringify(raw)} is not a valid limit; using default ${fallback}`);
    return fallback;
  }
  return value;
}

/** How a call is played (see session.js DEFAULTS), from the environment. */
export function sessionConfigFromEnv(env = process.env, onWarn) {
  return {
    defaultLang: env.DEFAULT_LANG ?? 'id',
    // REPLY_STYLE_EN=free and REPLY_STYLE_ID=free go back to replies written entirely by the model.
    replyStyle: { en: env.REPLY_STYLE_EN === 'free' ? 'free' : 'reaction', id: env.REPLY_STYLE_ID === 'free' ? 'free' : 'reaction' },
    reactionBudgetMs: envLimit(env, 'REACTION_BUDGET_MS', 1500, onWarn),
    // SECOND_OPINION_EN=0 lets the keyword rules decide alone.
    secondOpinion: { en: env.SECOND_OPINION_EN !== '0', id: false },
  };
}

/** Guard + Twilio configuration from the environment. Secrets stay in env only. */
export function configFromEnv(env = process.env, onWarn) {
  return {
    pageToken: env.PAGE_TOKEN ?? '',
    wsToken: env.WS_TOKEN ?? '',
    debugToken: env.DEBUG_TOKEN ?? '',
    logTranscripts: env.LOG_TRANSCRIPTS === '1',
    keepNotesDays: envLimit(env, 'KEEP_NOTES_DAYS', 0, onWarn),
    authToken: env.TWILIO_AUTH_TOKEN ?? '',
    accountSid: env.TWILIO_ACCOUNT_SID ?? '',
    apiKeySid: env.TWILIO_API_KEY_SID ?? '',
    apiKeySecret: env.TWILIO_API_KEY_SECRET ?? '',
    twimlAppSid: env.TWILIO_TWIML_APP_SID ?? '',
    publicBaseUrl: (env.PUBLIC_BASE_URL ?? '').replace(/\/$/, ''),
    // Default id-ID ElevenLabs voice from Twilio's official voice table
    // (checked 15 Des 2026); override with TWILIO_VOICE_ID.
    // -v4 model with lower stability (0.35) for a more expressive, less
    // stiff delivery; format per Twilio voice-configuration docs.
    voice: env.TWILIO_VOICE_ID ?? 'gmnazjXOFoOcWA59sd5m-v4-0.35_0.8',
    // Kancil has one voice in both languages; TWILIO_VOICE_ID_EN gives English another one.
    voiceEn: env.TWILIO_VOICE_ID_EN || 'gmnazjXOFoOcWA59sd5m-v4-0.35_0.8',
    sttEn: sttFromEnv(env, onWarn),
    // SPEECH_BACKUP=off: no second provider, should Twilio ever refuse a call because of it.
    speechBackup: env.SPEECH_BACKUP !== 'off',
    lang: env.CALL_LANG ?? 'id-ID',
    killSwitch: env.KILL_SWITCH === '1',
    requireGuards: env.REQUIRE_GUARDS === '1',
    maxCallMs: envLimit(env, 'MAX_CALL_MS', MAX_CALL_MS, onWarn),
    maxPerCallerPerHour: envLimit(env, 'MAX_CALLS_PER_HOUR', 6, onWarn),
    maxGlobalPerHour: envLimit(env, 'MAX_GLOBAL_CALLS_PER_HOUR', 20, onWarn),
    maxConcurrent: envLimit(env, 'MAX_CONCURRENT_CALLS', 3, onWarn),
    maxGlobalPerDay: envLimit(env, 'MAX_CALLS_PER_DAY', 25, onWarn),
  };
}

const readBody = (req) => new Promise((resolve, reject) => {
  const chunks = [];
  let size = 0;
  req.on('data', (c) => { size += c.length; if (size > 64 * 1024) { reject(new Error('body too large')); req.destroy(); } else chunks.push(c); });
  req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  req.on('error', reject);
});

/** Pathname of a request target, or null when it is not a parseable URL
 *  (e.g. a raw "GET //"). fetch/URL clients normalise these away, but a raw
 *  socket can send them, and an unguarded new URL() here used to kill the
 *  whole process (audit follow-up). Callers answer 400 and close. */
const requestPath = (req) => {
  try { return new URL(req.url, 'http://localhost').pathname; } catch { return null; }
};

/** decodeURIComponent that returns null instead of throwing URIError on
 *  malformed escapes such as "/ws/%" or "/uji/%". */
const safeDecode = (text) => {
  try { return decodeURIComponent(text); } catch { return null; }
};

/**
 * @returns {Promise<{port:number, close:()=>Promise<void>, sessions:Set<CallSession>, limiter:CallLimiter}>}
 */
export function startServer({ port = 8080, host = '127.0.0.1', llm = makeLLM(), dataDir = join(ROOT, 'data'), config = {}, guards = {}, log } = {}) {
  const g = { pageToken: '', wsToken: '', debugToken: '', logTranscripts: false, authToken: '', publicBaseUrl: '', lang: 'id-ID', maxCallMs: MAX_CALL_MS, ...guards };
  if (g.requireGuards) {
    const keys = [['PAGE_TOKEN', g.pageToken], ['WS_TOKEN', g.wsToken], ['DEBUG_TOKEN', g.debugToken]]
      .filter(([, v]) => v);
    const dup = keys.find(([n, v], i) => keys.some(([n2, v2], j) => j > i && v === v2 && n !== n2));
    if (!g.pageToken || !g.wsToken || !g.authToken || dup) {
      return Promise.reject(new Error('REQUIRE_GUARDS=1 but PAGE_TOKEN / WS_TOKEN / TWILIO_AUTH_TOKEN missing or two access keys share a value: refusing to start unguarded'));
    }
  }
  const baseLogger = log ?? ((event, data = {}) => console.log(JSON.stringify({ t: new Date().toISOString(), event, ...data })));
  // Recent call events, readable only behind DEBUG_TOKEN, so a test call can be
  // checked (what STT heard vs what Kancil answered) without the caller having
  // to write it down. In memory unless KEEP_NOTES_DAYS is set (notes.js). The
  // server log itself carries no caller/Kancil speech unless LOG_TRANSCRIPTS=1.
  const notes = new CallNotes({ dir: dataDir, keepDays: g.keepNotesDays ?? 0, onWarn: (message) => baseLogger('notes_warning', { message }), ...(g.now ? { now: g.now } : {}) });
  const build = buildId();
  const logger = (event, data = {}) => {
    if (['call_start', 'speaking', 'partial', 'caller', 'hold', 'kancil', 'talks_over', 'interrupt', 'lost_words', 'llm_gate', 'llm_fallback', 'second_opinion', 'call_end', 'twilio_error', 'providers'].includes(event)) {
      notes.add(event, data);
    }
    if (!g.logTranscripts && (event === 'caller' || event === 'kancil' || event === 'llm_gate') && 'text' in data) {
      const { text, ...rest } = data;
      baseLogger(event, { ...rest, chars: String(text ?? '').length });
      return;
    }
    baseLogger(event, data);
  };
  // Corrupt callers.json / failed memory saves warn through the log and
  // never stop the server (see memory.js).
  const memory = new CallerMemory({ dir: dataDir, onWarn: (message) => logger('memory_warning', { message }) });
  const sessions = new Set();
  const turns = new TurnFeed();
  const limiter = new CallLimiter({ maxConcurrent: g.maxConcurrent ?? 3, maxPerCallerPerHour: g.maxPerCallerPerHour ?? 6, maxGlobalPerHour: g.maxGlobalPerHour ?? 20, maxGlobalPerDay: g.maxGlobalPerDay ?? 25, dailyFile: join(dataDir, 'daily-starts.json'), onWarn: (message) => logger('call_limit_warning', { message }), ...(g.now ? { now: g.now } : {}) });
  limiter.setKillSwitch(Boolean(g.killSwitch));
  let englishCalls = 0;
  const testPage = readFileSync(join(ROOT, 'public', 'uji.html'), 'utf8');
  const voiceSdk = readFileSync(join(ROOT, 'node_modules', '@twilio', 'voice-sdk', 'dist', 'twilio.min.js'));

  const publicUrl = (req, path) => g.publicBaseUrl
    ? `${g.publicBaseUrl}${path}`
    : `https://${req.headers.host}${path}`;

  const server = http.createServer(async (req, res) => {
    const path = requestPath(req);
    if (path === null) {
      logger('bad_request', { reason: 'invalid_url' });
      res.writeHead(400, { 'Content-Type': 'text/plain', Connection: 'close' });
      res.end('bad request');
      return;
    }
    const url = new URL(req.url, 'http://localhost');
    try {
      if (path === '/health') {
        // Readable from anywhere: the static door page (docs/index.html) waits here until a sleeping server is awake.
        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: true, build, llm: llm.name, calls: sessions.size, killed: limiter.killed }));
        return;
      }

      if ((path === '/twiml' || path === '/twiml/lang') && req.method === 'POST') {
        const params = Object.fromEntries(new URLSearchParams(await readBody(req)));
        if (g.authToken) {
          // Twilio signs the exact webhook URL, so each endpoint validates
          // against its own public path (menu action included).
          const ok = validateTwilioSignature({
            authToken: g.authToken,
            url: publicUrl(req, path),
            params,
            signature: req.headers['x-twilio-signature'],
          });
          if (!ok) {
            logger('twiml_rejected', { reason: 'bad_signature', path });
            res.writeHead(403, { 'Content-Type': 'text/plain' });
            res.end('forbidden');
            return;
          }
        }
        if (limiter.killed && path === '/twiml' && params.lang === undefined) {
          // No language chosen yet: refuse before the menu, bilingually.
          logger('twiml_rejected', { reason: 'kill_switch', path });
          res.writeHead(200, { 'Content-Type': 'text/xml' });
          res.end(refusalTwiml(`${refusalMessage('kill_switch', 'en')} ${refusalMessage('kill_switch', 'id')}`, 'en-US'));
          return;
        }
        // PSTN callers arrive without a lang parameter: offer the DTMF
        // language menu first. Browser test calls always send lang (en/id)
        // and skip straight to the relay, unchanged.
        if (path === '/twiml' && params.lang === undefined) {
          res.writeHead(200, { 'Content-Type': 'text/xml' });
          res.end(languageMenuTwiml(publicUrl(req, '/twiml/lang')));
          return;
        }
        // Menu choice: 2 = Bahasa Indonesia; 1, timeout (no Digits) and
        // anything else default to English for judges.
        const wantEn = path === '/twiml/lang'
          ? String(params.Digits ?? '') !== '2'
          : String(params.lang ?? '').toLowerCase().startsWith('en');
        // Peek at every limit before the relay opens: a refused caller
        // hears a polite spoken message in their chosen language instead
        // of a silent WebSocket 429. Peeking consumes no quota; the start
        // is recorded once at WebSocket setup. The WebSocket guard below
        // still catches calls that race in together.
        const peek = limiter.peek(params.From || 'unknown');
        if (!peek.ok) {
          logger('twiml_rejected', { reason: peek.reason, path });
          res.writeHead(200, { 'Content-Type': 'text/xml' });
          res.end(refusalTwiml(refusalMessage(peek.reason, wantEn ? 'en' : 'id'), wantEn ? 'en-US' : 'id-ID'));
          return;
        }
        const stt = wantEn ? (g.sttEn ?? ['default'])[englishCalls++ % (g.sttEn?.length || 1)] : 'default';
        const wsBase = publicUrl(req, '').replace(/^https:/, 'wss:').replace(/^http:/, 'ws:');
        const wsUrl = `${wsBase}/ws${g.wsToken ? `/${g.wsToken}` : ''}`;
        res.writeHead(200, { 'Content-Type': 'text/xml' });
        res.end(conversationRelayTwiml({
          wsUrl,
          lang: wantEn ? 'en-US' : g.lang,
          // English voice comes from TWILIO_VOICE_ID_EN (see configFromEnv);
          // Indonesian callers keep Kira. Voice is fixed at TwiML time per call.
          voice: wantEn ? g.voiceEn : (g.voice || undefined),
          // Speaker events tell us when he stopped and when Kancil started: the wait as Twilio measures it.
          // "config-updated" names the speech providers of this call, and says when a backup takes over.
          events: wantEn ? 'speaker-events config-updated' : 'config-updated',
          // Indonesian calls keep Twilio's default recogniser: Flux does not know the language. They set no speechTimeout,
          // which without Flux is a silence added after the last word. One second of it (live call, 24 Dec 2026, 14.05 WIB)
          // took the average wait for an answer from 2.0 to 2.9 seconds.
          ...(wantEn ? { hints: HINTS_EN, ...STT_PROFILES[stt] } : {}),
          ...(g.speechBackup === false ? {} : { failover: BACKUP[wantEn ? 'en' : 'id'] }),
          customParameters: { lang: wantEn ? 'en' : (g.lang.startsWith('id') ? 'id' : 'en'), ...(stt === 'default' ? {} : { stt }) },
        }));
        return;
      }

      const uji = path.match(/^\/uji\/([^/]+)(\/voice-token|\/score|\/turns|\/speaking|\/twilio\.min\.js|\/transkrip)?$/);
      if (uji && req.method === (uji[2] === '/speaking' ? 'POST' : 'GET')) {
        // Transcript is DEBUG_TOKEN-only and dead (404) when it is unset;
        // page, voice-token, score, turns, speaking and the SDK script are PAGE_TOKEN-only. Neither
        // accepts WS_TOKEN, and PAGE_TOKEN opens neither socket nor transcript.
        const expected = uji[2] === '/transkrip' ? g.debugToken : g.pageToken;
        const presented = safeDecode(uji[1]);
        if (presented === null) {
          logger('bad_request', { reason: 'malformed_escape' });
          res.writeHead(400, { 'Content-Type': 'text/plain', Connection: 'close' });
          res.end('bad request');
          return;
        }
        if (!tokenMatches(expected, presented)) {
          logger('uji_rejected', { reason: 'bad_token' });
          res.writeHead(404, { 'Content-Type': 'text/plain' });
          res.end('not found');
          return;
        }
        if (!uji[2]) {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(testPage);
          return;
        }
        if (uji[2] === '/transkrip') {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify(notes.list()));
          return;
        }
        if (uji[2] === '/twilio.min.js') {
          res.writeHead(200, { 'Content-Type': 'application/javascript', 'Cache-Control': 'public, max-age=86400' });
          res.end(voiceSdk);
          return;
        }
        if (uji[2] === '/score') {
          // The random id is known only to the browser that made it; anything else gets an empty card.
          const identity = url.searchParams.get('identity') ?? '';
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify(scoreCard(memory.get(CALLER_ID_RE.test(identity) ? `client:${identity}` : ''))));
          return;
        }
        if (uji[2] === '/turns') {
          const identity = url.searchParams.get('identity') ?? '';
          if (!CALLER_ID_RE.test(identity) || !turns.add(`client:${identity}`, res)) {
            // 204 tells the browser not to come back; the page then shows what it can hear by itself.
            res.writeHead(204, { 'Cache-Control': 'no-store' });
            res.end();
          }
          return;
        }
        if (uji[2] === '/speaking') {
          const from = `client:${url.searchParams.get('identity')}`;
          for (const s of sessions) if (s.from === from) s.pageHearsCaller();
          res.writeHead(204, { 'Cache-Control': 'no-store' });
          res.end();
          return;
        }
        // Full-hour token: the endpoint already sits behind the secret
        // path, so a longer TTL adds no exposure, and a 10-minute token
        // from an earlier call expiring mid-recording painted an
        // AccessTokenExpired error over a healthy call (18 Dec 2026).
        // Per-browser caller identity (audit #2): the page sends its random
        // juri_<16 hex> id; mintVoiceToken strictly validates it and swaps
        // anything empty/invalid for a fresh server-made id.
        const { token, identity, expiresAt } = mintVoiceToken({
          accountSid: g.accountSid, apiKeySid: g.apiKeySid,
          apiKeySecret: g.apiKeySecret, outgoingApplicationSid: g.twimlAppSid,
          identity: url.searchParams.get('identity') ?? undefined,
          ttlSeconds: 3600,
        });
        logger('voice_token_minted', { identity, expiresAt });
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ token, identity }));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('not found');
    } catch (e) {
      logger('http_error', { error: String(e.message).slice(0, 160) });
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('error');
    }
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  server.on('upgrade', (req, socket, head) => {
    const path = requestPath(req);
    const m = path?.match(/^\/ws(?:\/([^/]+))?$/);
    const presented = m?.[1] ? safeDecode(m[1]) : '';
    if (path === null || presented === null) {
      logger('bad_request', { reason: path === null ? 'invalid_url' : 'malformed_escape' });
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    const tokenOk = g.wsToken ? tokenMatches(g.wsToken, presented) : Boolean(m);
    if (!m || !tokenOk) {
      logger('ws_rejected', { reason: 'bad_token' });
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }
    const slot = limiter.tryAcquire();
    if (!slot.ok) {
      logger('ws_rejected', { reason: slot.reason });
      socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.__slot = slot;
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws) => {
    const session = new CallSession({
      llm,
      memory,
      config,
      log: (event, data) => { logger(event, data); turns.tell(session.from, event, data); },
      send: (m) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); },
    });
    sessions.add(session);
    // Hard cap: no call may run past maxCallMs, whatever the game state.
    const cap = setTimeout(() => {
      logger('call_cap_reached', { maxCallMs: g.maxCallMs });
      ws.close(1000, 'max call duration');
    }, g.maxCallMs);
    cap.unref?.();
    let bad = 0;
    ws.on('message', (raw) => {
      const parsed = parseInbound(raw);
      if (!parsed.ok) {
        bad += 1;
        logger('bad_message', { error: parsed.error });
        if (bad >= 10) ws.close(1007, 'Too many malformed messages');
        return;
      }
      bad = 0;
      if (parsed.msg.type === 'setup' && !ws.__identified) {
        ws.__identified = true;
        const hourly = limiter.checkHourly(parsed.msg.from || 'anonymous');
        if (!hourly.ok) {
          logger('ws_rejected', { reason: hourly.reason });
          ws.close(1008, 'call limit reached');
          return;
        }
      }
      session.handle(parsed.msg);
    });
    ws.on('close', () => { clearTimeout(cap); session.close(); sessions.delete(session); ws.__slot?.release(); });
    ws.on('error', (e) => logger('ws_error', { error: String(e.message) }));
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const actual = server.address().port;
      logger('listening', { url: `ws://${host}:${actual}/ws${g.wsToken ? '/<token>' : ''}`, llm: llm.name, guards: Boolean(g.pageToken && g.wsToken && g.authToken) });
      resolve({
        port: actual,
        sessions,
        limiter,
        close: () => new Promise((done) => {
          logger('closing', { calls: sessions.size });
          for (const s of sessions) s.lineErrorAt = s.now(); // it is us who end these calls: no "You hung up on me!" next time
          for (const c of wss.clients) c.terminate();
          turns.close();
          wss.close(() => server.close(() => done()));
        }),
      });
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  startServer({
    port: Number(process.env.PORT ?? 8080),
    host: process.env.HOST ?? '127.0.0.1',
    dataDir: process.env.DATA_DIR ?? join(ROOT, 'data'),
    config: sessionConfigFromEnv(),
    guards: configFromEnv(),
  }).then(({ close }) => {
    // The host stops a server with SIGTERM: when a new version takes over, and whenever it puts an idle one to sleep.
    // Dying of the signal is reported there as a crash. So close up, finish what is being written, and leave with code 0.
    process.on('SIGTERM', () => {
      setTimeout(() => process.exit(0), 3000).unref(); // whatever still hangs by then is let go
      close();
    });
  }).catch((e) => { console.error(e.message); process.exit(1); });
}
