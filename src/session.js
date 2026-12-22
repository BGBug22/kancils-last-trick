// One CallSession per phone call (per WebSocket). Glues together the protocol,
// the deterministic game, caller memory and the LLM.

import { Game } from './game.js';
import { buildMessages, scriptedLine } from './persona.js';
import { SentenceSplitter, sanitizeForSpeech, harmonizeIndonesian, dropRepeatedAddress } from './speech.js';
import { gateReply } from './gate.js';
import { textMessage, endMessage } from './protocol.js';
import { detectLang, normalizeLang } from './intent.js';

const DEFAULTS = {
  defaultLang: 'en',
  maxSentencesPerTurn: 8,
  // Time we wait after the final line before sending "end", so the goodbye is not cut off.
  // How Conversation Relay treats "end" while speech is still playing is NOT verified yet (stage 3).
  endDelayMsPerChar: 70,
  // When true, every reply carries the BCP-47 `lang` field on its first text token.
  // Off by default: the Twilio docs say a language without TTS settings returns error 64106.
  emitLang: false,
  // Dead air is the worst moment of a voice call: after this much caller silence Kancil speaks up.
  // Whether Conversation Relay reports silence some other way is NOT verified yet (stage 3).
  idleNudgeMs: 25_000,
  idleNudgeMax: 2,
  bcp47: { en: 'en-US', id: 'id-ID' },
  game: {},
};

export class CallSession {
  /**
   * @param {object} o
   * @param {(msg:object)=>void} o.send      sends one JSON message to Conversation Relay
   * @param {object} o.llm                   { name, stream({messages, beat, signal}) }
   * @param {import('./memory.js').CallerMemory} o.memory
   * @param {()=>number} [o.now]
   * @param {(event:string, data?:object)=>void} [o.log]
   * @param {object} [o.config]
   */
  constructor({ send, llm, memory, now = Date.now, log = () => {}, config = {} }) {
    this.send = send;
    this.llm = llm;
    this.memory = memory;
    this.now = now;
    this.log = log;
    this.cfg = { ...DEFAULTS, ...config };
    this.game = null;
    this.from = null;
    this.lang = normalizeLang(this.cfg.defaultLang) ?? 'en';
    this.langLocked = false;
    this.callerTurns = 0;
    this.history = [];
    this.abort = null;
    this.turn = Promise.resolve();
    this.recorded = false;
    this.timer = null;
    this.idleTimer = null;
    this.idleNudges = 0;
    this.endTimer = null;
    this.stats = { turns: 0, llmFallbacks: 0, gateDrops: 0, firstTokenMs: [] };
  }

  /** Feed one validated inbound message. Returns a promise that settles when the reply (if any) has been sent. */
  handle(msg) {
    switch (msg.type) {
      case 'setup': return this._onSetup(msg);
      case 'prompt': return this._onPrompt(msg);
      case 'interrupt': return this._onInterrupt(msg);
      case 'dtmf': return this._onDtmf(msg);
      case 'error': this.log('twilio_error', { description: msg.description }); return Promise.resolve();
      default: return Promise.resolve(); // "info" and anything else: nothing to do
    }
  }

  _onSetup(msg) {
    if (this.game) return Promise.resolve(); // reconnect or duplicate setup: keep the running game
    this.from = msg.from ?? '';
    const asked = normalizeLang(msg.customParameters?.lang ?? msg.customParameters?.language);
    if (asked) { this.lang = asked; this.langLocked = true; }
    const record = this.memory.get(this.from);
    this.game = new Game({ memory: record, now: this.now, config: this.cfg.game, lang: this.lang });
    this.log('call_start', { caller: this.memory.keyFor(this.from)?.slice(0, 8) ?? 'anonymous', priorCalls: record.calls, lang: this.lang, langFromParameter: this.langLocked });
    const beat = this.game.start();
    this.timer = setTimeout(() => {
      const b = this.game.onTimeout();
      if (b) this._enqueue(b, '');
    }, this.game.cfg.timeLimitMs);
    this.timer.unref?.();
    return this._enqueue(beat, '');
  }

  _onPrompt(msg) {
    if (!this.game) return Promise.resolve();
    if (msg.last === false) return Promise.resolve(); // partial transcript: wait for the final one
    this._callerActive();
    if (!String(msg.voicePrompt).trim()) {
      // An empty transcript is silence, not an answer: nudge, do not advance the story or lock the language.
      const beat = this.game.onSilence();
      return beat ? this._enqueue(beat, this.lang === 'id' ? '(Pak Buaya diam saja.)' : '(Mister Crocodile says nothing.)') : Promise.resolve();
    }
    this.callerTurns += 1;
    // Language: an explicit setup parameter wins; otherwise guess once from the first thing the caller says.
    if (!this.langLocked && this.callerTurns === 1) {
      const guess = detectLang(msg.voicePrompt, msg.lang);
      if (guess && guess !== this.lang) {
        this.lang = guess;
        this.game.setLang(guess);
        this.log('lang_switch', { lang: guess });
      }
      this.langLocked = true;
    }
    this.log('caller', { text: msg.voicePrompt });
    const beat = this.game.onCallerTurn(msg.voicePrompt);
    if (beat.kind === 'after_end') return Promise.resolve();
    return this._enqueue(beat, msg.voicePrompt);
  }

  _onDtmf(msg) {
    if (!this.game) return Promise.resolve();
    this._callerActive();
    const beat = this.game.onDtmf(msg.digit);
    if (beat.kind === 'after_end') return Promise.resolve();
    const note = this.lang === 'id' ? `(menekan tombol ${msg.digit})` : `(presses key ${msg.digit})`;
    return this._enqueue(beat, note);
  }

  _onInterrupt(msg) {
    if (!this.game) return Promise.resolve();
    this._callerActive();
    this.abort?.abort(new Error('caller interrupted'));
    const status = this.game.onInterrupt(msg.utteranceUntilInterrupt ?? '');
    // The caller only heard part of the last reply: remember what was actually heard.
    const lastAssistant = this.history.findLast?.((h) => h.role === 'assistant');
    if (lastAssistant && typeof msg.utteranceUntilInterrupt === 'string') {
      lastAssistant.content = `${msg.utteranceUntilInterrupt}...`;
    }
    this.log('interrupt', { mood: status.mood, willAbandonTrick: status.willAbandonTrick });
    return Promise.resolve();
  }

  _callerActive() {
    this.idleNudges = 0;
    clearTimeout(this.idleTimer);
  }

  _armIdle() {
    clearTimeout(this.idleTimer);
    if (!this.cfg.idleNudgeMs || this.idleNudges >= this.cfg.idleNudgeMax || !this.game || this.game.ended) return;
    this.idleTimer = setTimeout(() => {
      const beat = this.game?.onSilence();
      if (!beat) return;
      this.idleNudges += 1;
      this.log('idle_nudge', { count: this.idleNudges });
      this._enqueue(beat, this.lang === 'id' ? '(Pak Buaya diam saja.)' : '(Mister Crocodile says nothing.)');
    }, this.cfg.idleNudgeMs);
    this.idleTimer.unref?.();
  }

  /** Replies are produced strictly one at a time; a newer turn cancels the one in flight. */
  _enqueue(beat, callerText) {
    this.abort?.abort(new Error('superseded by a newer turn'));
    const ctl = new AbortController();
    this.abort = ctl;
    this.turn = this.turn.then(() => this._speak(beat, callerText, ctl)).catch((e) => this.log('turn_error', { error: String(e?.message ?? e) }));
    return this.turn;
  }

  async _speak(beat, callerText, ctl) {
    if (ctl.signal.aborted && !beat.ended) return;
    this.stats.turns += 1;
    const messages = buildMessages({ beat, history: this.history, callerText });
    const splitter = new SentenceSplitter(beat.lang, { englishAddress: beat.lang === 'en' });
    const spoken = [];
    let pending = null;
    let first = true;
    const t0 = performance.now();
    let firstTokenMs = null;

    const emit = (sentence, last) => {
      const opts = {};
      if (first && this.cfg.emitLang) opts.lang = this.cfg.bcp47[beat.lang] ?? this.cfg.bcp47.en;
      const wire = sentence;
      first = false;
      this.send(textMessage(last ? wire : `${wire} `, last, opts));
    };
    const address = { seen: false, lang: beat.lang };
    const offer = (raw) => {
      const sentence = dropRepeatedAddress(beat.lang === 'id' ? harmonizeIndonesian(raw) : raw, address);
      // A model loop repeating the previous sentence word for word is not acting; say it once.
      const norm = (s) => s.toLowerCase().replace(/[^a-z ]/g, '').trim();
      if (norm(sentence) && norm(sentence) === norm(pending ?? spoken.at(-1) ?? '')) return true;
      if (spoken.length + (pending ? 1 : 0) >= this.cfg.maxSentencesPerTurn) return false;
      // Buffer the whole reply and send it as ONE token: sentence-by-sentence
      // tokens made the TTS stutter and drop words on a real phone call
      // (Bagus, 15 Des 2026). The LLM finishes in a few hundred ms anyway.
      if (pending !== null) spoken.push(pending);
      pending = sentence;
      return true;
    };

    let failed = null;
    let source = 'llm';
    try {
      outer: for await (const chunk of this.llm.stream({ messages, beat, signal: ctl.signal })) {
        if (ctl.signal.aborted) break;
        if (firstTokenMs === null) firstTokenMs = performance.now() - t0;
        for (const s of splitter.push(chunk)) if (!offer(s)) break outer;
      }
      if (!ctl.signal.aborted) for (const s of splitter.flush()) if (!offer(s)) break;
    } catch (e) {
      failed = e;
    }

    const interrupted = ctl.signal.aborted && !failed?.name?.includes('RateLimit');
    if (interrupted && !beat.ended) {
      // Barge-in or a newer turn: stop talking. Twilio already stopped playback.
      if (spoken.length) this.history.push({ role: 'user', content: this._userLine(callerText) }, { role: 'assistant', content: spoken.join(' ') });
      return;
    }

    // Nothing the model wrote is spoken before the gate has read it (see gate.js).
    // The reply is already complete here, so the check costs no waiting time.
    if (pending !== null) { spoken.push(pending); pending = null; }
    let rejected = false;
    if (spoken.length) {
      const verdict = gateReply(spoken, beat, callerText);
      if (verdict.dropped.length) {
        this.stats.gateDrops += verdict.dropped.length;
        this.log('llm_gate', { beat: beat.kind, trick: beat.trick?.id, action: verdict.ok ? 'dropped' : 'scripted', reasons: verdict.dropped.map((d) => d.reason), text: verdict.dropped.map((d) => d.text).filter(Boolean).join(' | ') });
      }
      rejected = !verdict.ok;
      spoken.length = 0;
      spoken.push(...verdict.sentences);
      if (rejected) address.seen = false;
    }

    if (spoken.length === 0) {
      // The LLM gave us nothing usable (error, timeout, empty answer, rejected by the gate): use the scripted line.
      source = 'script';
      this.stats.llmFallbacks += 1;
      this.log('llm_fallback', { reason: failed ? String(failed.message).replace(/\borg_[A-Za-z0-9]+/g, 'org_[redacted]').slice(0, 160) : (rejected ? 'rejected by gate' : 'empty reply'), beat: beat.kind });
      const parts = new SentenceSplitter(beat.lang, { englishAddress: beat.lang === 'en' });
      const sentences = [...parts.push(`${sanitizeForSpeech(scriptedLine(beat), beat.lang)} `), ...parts.flush()];
      for (const s of sentences) offer(s);
    } else if (firstTokenMs !== null) {
      this.stats.firstTokenMs.push(Math.round(firstTokenMs));
    }
    if (pending !== null) { spoken.push(pending); pending = null; }
    if (spoken.length) emit(spoken.join(' '), true);

    this.history.push({ role: 'user', content: this._userLine(callerText) }, { role: 'assistant', content: spoken.join(' ') });
    this.log('kancil', { beat: beat.kind, trick: beat.trick?.id, mood: beat.mood, lang: beat.lang, source, firstTokenMs: firstTokenMs === null ? null : Math.round(firstTokenMs), totalMs: Math.round(performance.now() - t0), text: spoken.join(' ') });

    if (beat.ended) this._finish(beat, spoken.join(' '));
    else this._armIdle();
  }

  _userLine(callerText) {
    if (callerText) return callerText;
    return this.lang === 'id' ? '(panggilan tersambung)' : '(the call connects)';
  }

  _finish(beat, lastLine) {
    this._record();
    clearTimeout(this.timer);
    const delay = Math.round(lastLine.length * this.cfg.endDelayMsPerChar);
    const sendEnd = () => this.send(endMessage({ reasonCode: 'story-ended', ending: beat.ending }));
    if (delay <= 0) sendEnd();
    else { this.endTimer = setTimeout(sendEnd, delay); this.endTimer.unref?.(); }
  }

  _record() {
    if (this.recorded || !this.game) return;
    this.recorded = true;
    const result = this.game.result();
    this.memory.recordCall(this.from, result);
    this.log('call_end', { ...result, llm: this.llm.name, llmFallbacks: this.stats.llmFallbacks, gateDrops: this.stats.gateDrops });
  }

  /** Call when the WebSocket closes (caller hung up, or the story ended). */
  close() {
    this.abort?.abort(new Error('call closed'));
    clearTimeout(this.timer);
    clearTimeout(this.idleTimer);
    this._record();
  }
}
