// Text simulator: pretends to be Twilio Conversation Relay so the NPC can be
// tested without a phone. Message shapes follow the Twilio docs (see src/protocol.js).
//
//   node sim/simulator.js                      interactive, English
//   node sim/simulator.js --lang id            interactive, Indonesian
//   node sim/simulator.js --script sim/scripts/resist-en.json
//
// Interactive commands:  /i  interrupt Kancil    /d 1  press a key    /q  hang up

import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { validateOutbound } from '../src/protocol.js';

export function setupMessage({ from = '+15550100001', lang, callSid = 'CA00000000000000000000000000000000' } = {}) {
  const m = {
    type: 'setup',
    sessionId: 'VX00000000000000000000000000000000',
    accountSid: 'ACXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX',
    parentCallSid: '',
    callSid,
    from,
    to: '+15550100000',
    forwardedFrom: '',
    callType: 'PSTN',
    callerName: '',
    direction: 'inbound',
    callStatus: 'RINGING',
    customParameters: {},
  };
  if (lang) m.customParameters.lang = lang;
  return m;
}

/**
 * Runs a scripted call. Steps:
 *   { say: "text", lang?: "id-ID" }   caller speaks (a final prompt)
 *   { dtmf: "1" }                     caller presses a key
 *   { interruptAfter: n }             on Kancil's NEXT reply, barge in after n text tokens
 *   { wait: true }                    stay silent and wait for whatever Kancil does next
 * @returns {Promise<{transcript:Array, outbound:Array, ended:boolean, protocolErrors:string[]}>}
 */
export function runScript({ url, steps = [], setup = {}, onEvent = () => {}, replyTimeoutMs = 20000, waitForEndMs = 0 }) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const transcript = [];
    const outbound = [];
    const protocolErrors = [];
    let current = '';
    let tokensInReply = 0;
    let interruptAfter = null;
    let dropping = false;
    let waiter = null;
    let ended = false;
    let timer = null;
    let idx = 0;

    const done = () => { clearTimeout(timer); try { ws.close(); } catch { /* closed */ } resolve({ transcript, outbound, ended, protocolErrors }); };
    const arm = () => { clearTimeout(timer); timer = setTimeout(() => { protocolErrors.push('timeout waiting for Kancil'); done(); }, replyTimeoutMs); };
    const record = (who, text, extra = {}) => { const e = { who, text, ...extra }; transcript.push(e); onEvent(e); };

    const next = () => {
      if (ended) return done();
      if (idx >= steps.length) {
        // script finished: optionally give the server time to say goodbye and send "end"
        if (waitForEndMs > 0) { clearTimeout(timer); timer = setTimeout(done, waitForEndMs); return; }
        return done();
      }
      const step = steps[idx]; idx += 1;
      // interrupt directives right after a step apply to the reply to that step
      while (idx < steps.length && steps[idx].interruptAfter !== undefined) { interruptAfter = steps[idx].interruptAfter; idx += 1; }
      if (step.say !== undefined) {
        const m = { type: 'prompt', voicePrompt: step.say, last: true };
        if (step.lang) m.lang = step.lang;
        ws.send(JSON.stringify(m));
        record('caller', step.say);
      } else if (step.dtmf !== undefined) {
        ws.send(JSON.stringify({ type: 'dtmf', digit: String(step.dtmf) }));
        record('caller', `[key ${step.dtmf}]`);
      }
      waiter = next;
      arm();
    };

    ws.on('open', () => {
      // leading interrupt directives apply to Kancil's opening line
      while (idx < steps.length && steps[idx].interruptAfter !== undefined) { interruptAfter = steps[idx].interruptAfter; idx += 1; }
      ws.send(JSON.stringify(setupMessage(setup)));
      waiter = next;
      arm();
    });
    ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      outbound.push(m);
      const bad = validateOutbound(m);
      if (bad) protocolErrors.push(bad);
      if (m.type === 'text') {
        if (dropping) return;
        current += m.token;
        tokensInReply += 1;
        if (interruptAfter !== null && tokensInReply >= interruptAfter && !m.last) {
          // Barge-in: Twilio would stop playback and tell us what was heard so far.
          ws.send(JSON.stringify({ type: 'interrupt', utteranceUntilInterrupt: current.trim(), durationUntilInterruptMs: 400 * tokensInReply }));
          record('kancil', current.trim(), { cutOff: true });
          record('caller', '[interrupts]');
          current = ''; tokensInReply = 0; interruptAfter = null;
          // Tokens of the interrupted reply that were already on the wire are never heard by the caller:
          // drop them for a moment, then let the caller speak.
          dropping = true;
          const w = waiter; waiter = null;
          setTimeout(() => { dropping = false; w?.(); }, 60);
          return;
        }
        if (m.last) {
          record('kancil', current.trim());
          current = ''; tokensInReply = 0; interruptAfter = null;
          const w = waiter; waiter = null;
          // give an "end" message a moment to arrive before the next step
          setTimeout(() => w?.(), 30);
        }
      } else if (m.type === 'end') {
        ended = true;
        record('system', `[end] ${m.handoffData ?? ''}`);
        if (!waiter) done();
      }
    });
    ws.on('error', reject);
    ws.on('close', () => { if (!ended) done(); });
  });
}

async function interactive(url, setup) {
  const ws = new WebSocket(url);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  let heard = '';
  ws.on('open', () => ws.send(JSON.stringify(setupMessage(setup))));
  ws.on('message', (raw) => {
    const m = JSON.parse(raw.toString());
    if (m.type === 'text') {
      heard += m.token;
      process.stdout.write(m.token);
      if (m.last) { process.stdout.write('\nYou (crocodile)> '); heard = ''; }
    } else if (m.type === 'end') {
      console.log(`\n[call ended] ${m.handoffData ?? ''}`);
      rl.close(); ws.close();
    }
  });
  rl.on('line', (line) => {
    const t = line.trim();
    if (t === '/q') { rl.close(); ws.close(); return; }
    if (t === '/i') return ws.send(JSON.stringify({ type: 'interrupt', utteranceUntilInterrupt: heard.trim(), durationUntilInterruptMs: 500 }));
    if (t.startsWith('/d ')) return ws.send(JSON.stringify({ type: 'dtmf', digit: t.slice(3).trim() }));
    if (t) ws.send(JSON.stringify({ type: 'prompt', voicePrompt: t, last: true }));
  });
  process.stdout.write('Kancil: ');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (name, dflt) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : dflt; };
  const url = opt('url', 'ws://127.0.0.1:8080/ws');
  const setup = { from: opt('from', '+15550100001'), lang: opt('lang', undefined) };
  const script = opt('script', null);
  if (script) {
    const steps = JSON.parse(readFileSync(script, 'utf8'));
    const r = await runScript({ url, steps, setup, waitForEndMs: 15000, onEvent: (e) => console.log(`${e.who.toUpperCase()}: ${e.text}${e.cutOff ? ' --' : ''}`) });
    console.log(`\nended=${r.ended} protocolErrors=${JSON.stringify(r.protocolErrors)}`);
  } else {
    await interactive(url, setup);
  }
}
