// One CallSession per phone call (per WebSocket). Glues together the protocol,
// the deterministic game, caller memory and the LLM.

import { Game } from './game.js';
import { buildMessages, scriptedLine } from './persona.js';
import { SentenceSplitter, sanitizeForSpeech, harmonizeIndonesian, dropRepeatedAddress } from './speech.js';
import { gateReply, gateReaction, TELLS_A_TRICK } from './gate.js';
import { isDoubtful, secondOpinion } from './referee.js';
import { localize } from './tricks.js';
import { REACTS, needsModel, authoredLead, storyLine, buildReactionMessages, trimCry, leadKey } from './reaction.js';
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
  // A cough can cut Kancil off without a word reaching us. Nobody would speak again; this is when he does.
  cutNudgeMs: 10_000,
  // He cut Kancil off with a word or two: listen this long before answering, he may be in the middle of a sentence.
  // In two live calls (23 Dec 2026) the rest of "No, I will eat you!" was noticed 0.70 and 0.96 seconds after the "No."
  cutInHoldMs: 1000,
  holdMaxMs: 4000,
  // The call page hears the rest sooner than speech-to-text reports it, and says so while he talks. In a third live call
  // (17.24 WIB) that report took 1.7 seconds. Each word from the page is good for pageHoldMs, all of them for
  // pageHoldMaxMs after the "No.": a noisy room must not keep Kancil quiet.
  pageHoldMs: 1500,
  pageHoldMaxMs: 3000,
  // Twilio says that he spoke, but his words never come: ask him to say it again, a few times at most.
  lostWordsMs: 600,
  lostWordsMax: 3,
  // The call page heard him, but Twilio reports nothing at all, not even that he spoke: the same question, this long after
  // the page last heard him. His words have never taken more than 1.5 seconds.
  unheardMs: 1800,
  // Live call, 24 Dec 2026, 12.44 WIB: Twilio lost its speech-to-text and closed the call 4 ms after telling us so. A call
  // that ends this soon after such a message was not hung up by the caller.
  lineErrorMs: 5000,
  speechToText: 'Deepgram', // what we ask Twilio for (server.js). Another name in a call means that the backup is at work.
  bcp47: { en: 'en-US', id: 'id-ID' },
  // How a reply is made, per language. "free": the model writes the whole reply (persona.js).
  // "reaction": the model writes one short answer, the story line is authored (reaction.js).
  replyStyle: { en: 'free', id: 'free' },
  // In the "reaction" style the story never waits longer than this for the model.
  reactionBudgetMs: 1500,
  // Ask the model before a player loses over something that may have been a joke (referee.js).
  secondOpinion: { en: false, id: false },
  secondOpinionBudgetMs: 1200,
  game: {},
};

/**
 * The line that ends the story is heard to its end. Live call, 24 Dec 2026, 15.11 WIB: Kancil had given up, Twilio took some
 * sound for "Nah," and stopped him at 70% of his last line. Four seconds of silence, then the call was over.
 */
const lastWord = (beat) => (beat.ended ? { interruptible: false } : {});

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
    this.turns = [];              // "reaction" style: { he, lead, next, heard } per reply
    this.saidLeads = new Set();   // reactions already spoken in this call
    this.doubt = null;            // { text, ctl } while the referee is thinking
    this.held = null;             // { text, more, timer, end } while we listen whether he goes on
    this.justCut = false;         // he has cut Kancil off and nothing was answered since
    this.preparing = null;        // the beat whose reply is not sent yet
    this.lastReply = null;        // { beat, lead, text } as it was sent
    this.callerStoppedAt = null;  // by Twilio's speaker events
    this.hearsProgress = false;   // Twilio tells us in this call when he starts to speak
    this.partialNoted = false;
    this.twilioHears = false;     // Twilio has noticed him in this turn, his words are on their way
    this.kancilBusy = false;      // a reply is on its way or being spoken
    this.kancilSince = 0;
    this.overNoted = null;        // the reply for which "he talks over Kancil" is already in the notes
    this.lostTimer = null;
    this.lostWords = 0;
    this.lineErrorAt = null;      // when Twilio last reported that something of its own failed
    this.providers = { transcriptionProvider: this.cfg.speechToText }; // as Twilio names them, once it does
    this.abort = null;
    this.turn = Promise.resolve();
    this.recorded = false;
    this.timer = null;
    this.idleTimer = null;
    this.idleNudges = 0;
    this.endTimer = null;
    this.stats = { turns: 0, llmFallbacks: 0, gateDrops: 0, firstTokenMs: [], waitsMs: [] };
  }

  /** Feed one validated inbound message. Returns a promise that settles when the reply (if any) has been sent. */
  handle(msg) {
    switch (msg.type) {
      case 'setup': return this._onSetup(msg);
      case 'prompt': return this._onPrompt(msg);
      case 'interrupt': return this._onInterrupt(msg);
      case 'dtmf': return this._onDtmf(msg);
      case 'error': this.lineErrorAt = this.now(); this.log('twilio_error', { description: msg.description }); return Promise.resolve();
      case 'info': this._onInfo(msg); return Promise.resolve();
      default: return Promise.resolve();
    }
  }

  _onSetup(msg) {
    if (this.game) return Promise.resolve(); // reconnect or duplicate setup: keep the running game
    this.from = msg.from ?? '';
    const asked = normalizeLang(msg.customParameters?.lang ?? msg.customParameters?.language);
    if (asked) { this.lang = asked; this.langLocked = true; }
    const record = this.memory.get(this.from);
    this.game = new Game({ memory: record, now: this.now, config: this.cfg.game, lang: this.lang });
    this.log('call_start', { caller: this.memory.keyFor(this.from)?.slice(0, 8) ?? 'anonymous', priorCalls: record.calls, lang: this.lang, langFromParameter: this.langLocked, stt: msg.customParameters?.stt ? String(msg.customParameters.stt).slice(0, 12) : undefined });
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
    clearTimeout(this.lostTimer);
    if (msg.last === false) { this._onPartial(msg); return Promise.resolve(); } // wait for the final transcript
    this._callerActive();
    this.partialNoted = false;
    this.twilioHears = false;
    if (!String(msg.voicePrompt).trim()) {
      if (this.held) return this.held.done;
      if (this.doubt) return this.doubt.done; // he paused; the answer to his last words is on its way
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
    // He went on while we were listening ("No." "I will eat you.") or while the referee was still thinking
    // ("I will fight him." "After dinner."): judge it as one.
    const before = this.held?.text ?? this.doubt?.text;
    const text = before ? `${before} ${msg.voicePrompt}` : msg.voicePrompt;
    this.held?.end(false, true);
    this._dropDoubt('he went on talking');
    const hold = this.justCut && this.hearsProgress && this.cfg.cutInHoldMs > 0 && String(text).trim().split(/\s+/).length <= 2;
    this.justCut = false;
    return hold ? this._hold(text) : this._judge(text);
  }

  /** Answer him, or first ask the referee whether he meant it. */
  _judge(text) {
    if (this.cfg.secondOpinion?.[this.lang] && this.game.sceneDone && !this.game.ended
      && isDoubtful(text, localize(this.game.trick, this.lang), this.lang)) return this._askReferee(text);
    return this._answer(text);
  }

  /**
   * Live call, 23 Dec 2026, 06.58 WIB: "No, I will eat you!" came as "No." and "I'll eat you more.", and Kancil had
   * already begun to answer the "No.". Partial transcripts and speaker events tell us whether he goes on.
   */
  _hold(text) {
    const t0 = this.now();
    const held = { text, more: false, timer: null, t0, until: 0, page: 0 };
    held.done = new Promise((resolve) => {
      held.end = (answer, wentOn = held.more) => {
        clearTimeout(held.timer);
        this.held = null;
        this.log('hold', { ms: this.now() - t0, wentOn, ...(held.page ? { page: held.page } : {}) });
        resolve(answer ? this._judge(text) : undefined);
      };
    });
    this.held = held;
    this._holdFor(this.cfg.cutInHoldMs);
    return held.done;
  }

  _holdFor(ms) {
    const until = this.now() + ms;
    if (until <= this.held.until) return; // we already wait longer than that
    this.held.until = until;
    clearTimeout(this.held.timer);
    this.held.timer = setTimeout(() => this.held?.end(true), ms);
  }

  /** From the call page: his microphone is loud right now (server.js, POST /speaking). */
  pageHearsCaller() {
    if (this.kancilBusy && this.lastReply && this.overNoted !== this.lastReply) {
      // He talks over Kancil. For the notes: how much sooner the page knows than Twilio.
      this.overNoted = this.lastReply;
      this.log('talks_over', { afterMs: this.now() - this.kancilSince });
    }
    if (this.held) {
      this.held.page += 1;
      this._holdFor(Math.min(this.cfg.pageHoldMs, this.held.t0 + this.cfg.pageHoldMaxMs - this.now()));
      return;
    }
    // Live call, 24 Dec 2026, 01.13 WIB: in his turn he said a word, loud and clear, and Twilio never reported a thing. He
    // waited five seconds and said it again. Only calls with speaker events tell us whose turn it is.
    if (!this.cfg.unheardMs || !this.hearsProgress || this.twilioHears || !this._isHisTurn()) return;
    clearTimeout(this.lostTimer);
    this.lostTimer = setTimeout(() => this._wordsLost('page'), this.cfg.unheardMs);
    this.lostTimer.unref?.();
  }

  /** Kancil is not talking, and nothing that he will say is being prepared. */
  _isHisTurn() {
    return !this.kancilBusy && !this.doubt && !(this.preparing && !this.abort?.signal.aborted);
  }

  /** A transcript that is still growing. Its words are not used, only that he is speaking. */
  _onPartial(msg) {
    if (!String(msg.voicePrompt).trim()) return;
    this.hearsProgress = true;
    this.twilioHears = true;
    if (!this.partialNoted) { this.partialNoted = true; this.log('partial', {}); }
    this._goesOn();
  }

  _goesOn() {
    if (!this.held) return;
    this.held.more = true;
    this._holdFor(this.cfg.holdMaxMs);
  }

  _answer(text, verdict = {}) {
    this._noteUnsent();
    const beat = this.game.onCallerTurn(text, verdict);
    if (beat.kind === 'after_end') return Promise.resolve();
    return this._enqueue(beat, text);
  }

  _askReferee(text) {
    this.abort?.abort(new Error('superseded by a newer turn'));
    const doubt = { text, ctl: new AbortController() };
    const t0 = performance.now();
    const trick = localize(this.game.trick, this.lang);
    this.doubt = doubt;
    doubt.done = secondOpinion({
      llm: this.llm, trick, text, signal: doubt.ctl.signal, budgetMs: this.cfg.secondOpinionBudgetMs,
      lastLine: this.history.findLast?.((h) => h.role === 'assistant')?.content,
    }).then(({ meant, model, reason }) => {
      if (this.doubt !== doubt) return undefined; // he went on talking, pressed a key or hung up
      this.doubt = null;
      this.log('second_opinion', { trick: trick.id, meant, model, reason, ms: Math.round(performance.now() - t0) });
      return this._answer(text, { didNotMeanIt: meant === false });
    }).catch((e) => this.log('turn_error', { error: String(e?.message ?? e) }));
    return doubt.done;
  }

  _dropDoubt(why) {
    const { doubt } = this;
    this.doubt = null;
    doubt?.ctl.abort(new Error(why));
  }

  /**
   * events="speaker-events" (Twilio): { name: 'agentSpeaking' | 'clientSpeaking', value: 'on' | 'off' }. The docs name
   * the events but show no example; the shape held in two live calls. "clientSpeaking off" comes when Twilio is sure
   * that his turn is over, not at his last word, so `waitsMs` is our part of the wait only.
   */
  _onInfo(msg) {
    if (msg.name === 'configUpdated') { this._onProviders(msg.value); return; }
    const kancil = msg.name === 'agentSpeaking';
    if ((!kancil && msg.name !== 'clientSpeaking') || !['on', 'off'].includes(msg.value)) return;
    const on = msg.value === 'on';
    this.log('speaking', { who: kancil ? 'kancil' : 'caller', on });
    this.hearsProgress = true;
    if (kancil) { this.kancilBusy = on; if (on) { this.kancilSince = this.now(); this.twilioHears = false; } }
    if (!kancil) {
      this.twilioHears = true;
      this.callerStoppedAt = on ? null : this.now();
      if (on) this._goesOn();
      clearTimeout(this.lostTimer);
      if (!on && this.cfg.lostWordsMs) { this.lostTimer = setTimeout(() => this._wordsLost(), this.cfg.lostWordsMs); this.lostTimer.unref?.(); }
    } else if (on && this.callerStoppedAt !== null) {
      this.stats.waitsMs.push(this.now() - this.callerStoppedAt);
      this.callerStoppedAt = null;
    }
  }

  /**
   * events="config-updated" (Twilio): the speech providers of this call, once at its start and again when a backup has
   * taken over (twiml.js, failover). Recognition starts afresh then, and what he said in the meantime is lost: when it is
   * his turn, Kancil asks him to say it again.
   */
  _onProviders(value) {
    const list = [value?.language ?? []].flat().filter((l) => l && typeof l === 'object');
    const now = {};
    for (const key of ['transcriptionProvider', 'speechModel', 'ttsProvider', 'voice']) {
      const found = list.find((l) => typeof l[key] === 'string')?.[key];
      if (found) now[key] = found.slice(0, 60);
    }
    if (!Object.keys(now).length) return; // the first message of every call names nobody
    const was = this.providers;
    const changed = Object.keys(now).filter((k) => was[k] && was[k].toLowerCase() !== now[k].toLowerCase());
    this.providers = { ...was, ...now };
    this.log('providers', { ...now, ...(changed.length ? { changed } : {}) });
    if (changed.includes('transcriptionProvider') && this._kancilMustBeDone()) this._wordsLost('backup', true);
  }

  /** Without speaker events nobody tells us when he has finished; then the length of what he said has to do. */
  _kancilMustBeDone() {
    if (!this.lastReply) return false;
    return this.hearsProgress ? !this.kancilBusy : this.now() - this.kancilSince > this.lastReply.text.length * this.cfg.endDelayMsPerChar;
  }

  /**
   * Live call, 23 Dec 2026, 14.23 WIB: he said "No." over Kancil's last word. Twilio reported that he spoke, no words
   * followed, and both of them waited for three seconds. In the sixteen other turns of three calls the words came
   * within 3 ms of "clientSpeaking off".
   */
  _wordsLost(by, kancilIsDone = false) {
    this.partialNoted = false;
    this.twilioHears = false;
    if (this.held) { this.held.end(true); return; } // he had already said something: answer that
    if (kancilIsDone) this.kancilBusy = false;
    if (!this.game || !this._isHisTurn() || this.lostWords >= this.cfg.lostWordsMax) return;
    const beat = this.game.onLostWords();
    if (!beat) return;
    this.lostWords += 1;
    this.log('lost_words', { count: this.lostWords, by });
    this._enqueue(beat, this.lang === 'id' ? '(Pak Buaya bilang sesuatu, tapi tidak terdengar jelas.)' : '(Mister Crocodile says something, but the words get lost.)');
  }

  _onDtmf(msg) {
    if (!this.game) return Promise.resolve();
    clearTimeout(this.lostTimer);
    this._callerActive();
    this.held?.end(false);
    this._dropDoubt('he pressed a key');
    this._noteUnsent();
    const beat = this.game.onDtmf(msg.digit);
    if (beat.kind === 'after_end') return Promise.resolve();
    const note = this.lang === 'id' ? `(menekan tombol ${msg.digit})` : `(presses key ${msg.digit})`;
    return this._enqueue(beat, note);
  }

  _onInterrupt(msg) {
    if (!this.game) return Promise.resolve();
    this._callerActive();
    this.kancilBusy = false;
    // "Pardon? You are talking with..." "No!" is an answer that came early, not a barge-in.
    const asked = this.lastReply?.beat.kind === 'pardon';
    this.justCut = !asked;
    this.abort?.abort(new Error('caller interrupted'));
    const heard = this._heardOfLastReply(msg.utteranceUntilInterrupt);
    const storyHeard = heard !== null && TELLS_A_TRICK.has(this.lastReply.beat.kind) ? heard : 1;
    const status = asked ? { mood: this.game.mood } : this.game.onInterrupt(msg.utteranceUntilInterrupt ?? '', { storyHeard });
    // The caller only heard part of the last reply: remember what was actually heard.
    const lastAssistant = this.history.findLast?.((h) => h.role === 'assistant');
    if (lastAssistant && typeof msg.utteranceUntilInterrupt === 'string') {
      lastAssistant.content = `${msg.utteranceUntilInterrupt}...`;
      const lastTurn = this.turns.at(-1);
      if (lastTurn) lastTurn.heard = `${msg.utteranceUntilInterrupt}...`;
    }
    this.log('interrupt', { mood: status.mood, willAbandonTrick: status.willAbandonTrick, replyHeard: heard === null ? null : Number(heard.toFixed(2)), tellAgain: Boolean(status.tellAgain) });
    this._armIdle(this.cfg.cutNudgeMs);
    return Promise.resolve();
  }

  /** He spoke again before a new story was even sent: it never reached him. */
  _noteUnsent() {
    if (this.preparing && TELLS_A_TRICK.has(this.preparing.kind)) this.game.markUnheard();
  }

  /** How much of the story in the last reply was spoken before he cut in, from 0 to 1. Null when Twilio does not say. */
  _heardOfLastReply(until) {
    if (!this.lastReply || typeof until !== 'string') return null;
    const flat = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const all = flat(this.lastReply.text);
    const got = flat(until);
    // Words of an older reply mean that nothing of this one was spoken yet.
    const at = got ? all.indexOf(got.slice(0, 40)) : -1;
    if (at < 0) return 0;
    const lead = this.lastReply.lead ? flat(this.lastReply.lead).length + 1 : 0;
    return Math.max(0, Math.min(1, (at + got.length - lead) / Math.max(1, all.length - lead)));
  }

  _callerActive() {
    this.idleNudges = 0;
    clearTimeout(this.idleTimer);
  }

  _armIdle(ms = this.cfg.idleNudgeMs) {
    clearTimeout(this.idleTimer);
    if (!this.cfg.idleNudgeMs || this.idleNudges >= this.cfg.idleNudgeMax || !this.game || this.game.ended) return;
    this.idleTimer = setTimeout(() => {
      const beat = this.game?.onSilence();
      if (!beat) return;
      this.idleNudges += 1;
      this.log('idle_nudge', { count: this.idleNudges });
      this._enqueue(beat, this.lang === 'id' ? '(Pak Buaya diam saja.)' : '(Mister Crocodile says nothing.)');
    }, ms);
    this.idleTimer.unref?.();
  }

  /** Replies are produced strictly one at a time; a newer turn cancels the one in flight. */
  _enqueue(beat, callerText) {
    this.abort?.abort(new Error('superseded by a newer turn'));
    const ctl = new AbortController();
    this.abort = ctl;
    this.preparing = beat;
    this.turn = this.turn.then(() => this._speak(beat, callerText, ctl)).catch((e) => this.log('turn_error', { error: String(e?.message ?? e) }));
    return this.turn;
  }

  async _speak(beat, callerText, ctl) {
    if (ctl.signal.aborted && !beat.ended) return;
    this.stats.turns += 1;
    if (this.cfg.replyStyle?.[beat.lang] === 'reaction') return this._speakReaction(beat, callerText, ctl);
    const messages = buildMessages({ beat, history: this.history, callerText });
    const splitter = new SentenceSplitter(beat.lang, { englishAddress: beat.lang === 'en' });
    const spoken = [];
    let pending = null;
    let first = true;
    const t0 = performance.now();
    let firstTokenMs = null;

    const emit = (sentence, last) => {
      const opts = lastWord(beat);
      if (first && this.cfg.emitLang) opts.lang = this.cfg.bcp47[beat.lang] ?? this.cfg.bcp47.en;
      const wire = sentence;
      first = false;
      this.send(textMessage(last ? wire : `${wire} `, last, opts));
    };
    const address = { seen: false, lang: beat.lang };
    const info = {}; // which model answered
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
      outer: for await (const chunk of this.llm.stream({ messages, beat, signal: ctl.signal, info })) {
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
    this._sent(beat, '', spoken.join(' '));

    this.history.push({ role: 'user', content: this._userLine(callerText) }, { role: 'assistant', content: spoken.join(' ') });
    this.log('kancil', { beat: beat.kind, trick: beat.trick?.id, mood: beat.mood, lang: beat.lang, source, model: source === 'llm' ? info.model : undefined, firstTokenMs: firstTokenMs === null ? null : Math.round(firstTokenMs), totalMs: Math.round(performance.now() - t0), text: spoken.join(' ') });

    if (beat.ended) this._finish(beat, spoken.join(' '));
    else this._armIdle();
  }

  /**
   * "Reaction" style: [one short answer to the caller] + [authored story line], sent as one token.
   * The answer comes from the model only when there is something to answer, and never holds up the story:
   * late, missing or rejected means an authored answer instead.
   */
  async _speakReaction(beat, callerText, ctl) {
    const t0 = performance.now();
    const next = REACTS.has(beat.kind) ? storyLine(beat) : scriptedLine(beat);
    const info = {};
    let lead = '';
    let source = 'script';
    let firstTokenMs = null;

    if (needsModel(beat, callerText, this.saidLeads)) {
      let failed = null;
      const got = [];
      let late = false;
      const both = new AbortController(); // stops when the caller moves on, or when the time is up
      const { signal } = both;
      const onAbort = () => both.abort(ctl.signal.reason);
      if (ctl.signal.aborted) onAbort(); else ctl.signal.addEventListener('abort', onAbort, { once: true });
      const timer = setTimeout(() => { late = true; both.abort(new Error('reaction budget used up')); }, this.cfg.reactionBudgetMs);
      try {
        const messages = buildReactionMessages({ beat, text: callerText, next, turns: this.turns });
        const splitter = new SentenceSplitter(beat.lang, { englishAddress: beat.lang === 'en' });
        for await (const chunk of this.llm.stream({ messages, beat, signal, info, text: callerText })) {
          if (signal.aborted) break;
          if (firstTokenMs === null) firstTokenMs = performance.now() - t0;
          got.push(...splitter.push(chunk));
          if (got.length >= 3) break; // it is writing the story too; two sentences are all we would keep
        }
        if (!signal.aborted && got.length < 3) {
          // A short answer often comes without its full stop. Only a reply that ran out of tokens was really cut off.
          got.push(...splitter.flush().map((s) => (/[.!?]["')]*$/.test(s) || info.finishReason === 'length' ? s : `${s}.`)));
        }
      } catch (e) {
        failed = e;
      } finally {
        clearTimeout(timer);
        ctl.signal.removeEventListener('abort', onAbort);
      }
      if (ctl.signal.aborted) return; // barge-in or a newer turn: nothing was sent yet, so nothing was said
      const spoken = got
        .map((s) => s.replace(/^(?:Sang )?Kancil(?: says| bilang| berkata)?[,:]\s+/i, ''))
        .map((s) => dropRepeatedAddress(beat.lang === 'id' ? harmonizeIndonesian(s) : s, { seen: true, lang: beat.lang }));
      const verdict = gateReaction(spoken, { callerText, next, said: this.saidLeads, beat });
      if (verdict.dropped.length) {
        this.stats.gateDrops += verdict.dropped.length;
        this.log('llm_gate', { beat: beat.kind, trick: beat.trick?.id, action: verdict.ok ? 'dropped' : 'scripted', reasons: verdict.dropped.map((d) => d.reason), text: verdict.dropped.map((d) => d.text).join(' | ') });
      }
      if (verdict.ok) {
        lead = verdict.sentences.join(' ');
        source = 'llm';
        if (firstTokenMs !== null) this.stats.firstTokenMs.push(Math.round(firstTokenMs));
      } else {
        this.stats.llmFallbacks += 1;
        const reason = late ? `no answer within ${this.cfg.reactionBudgetMs} ms`
          : failed ? String(failed.message).replace(/\borg_[A-Za-z0-9]+/g, 'org_[redacted]').slice(0, 160)
            : (got.length ? 'rejected by gate' : 'empty reply');
        this.log('llm_fallback', { reason, beat: beat.kind });
      }
    }

    if (!lead) lead = authoredLead(beat, callerText, this.saidLeads);
    if (lead) this.saidLeads.add(leadKey(lead));
    lead = trimCry(lead, next);
    const text = [lead, sanitizeForSpeech(next, beat.lang)].filter(Boolean).join(' ');
    this.send(textMessage(text, true, { ...lastWord(beat), ...(this.cfg.emitLang && { lang: this.cfg.bcp47[beat.lang] }) }));
    this._sent(beat, lead, text);

    this.turns.push({ he: callerText, lead, next });
    this.history.push({ role: 'user', content: this._userLine(callerText) }, { role: 'assistant', content: text });
    this.log('kancil', { beat: beat.kind, trick: beat.trick?.id, mood: beat.mood, lang: beat.lang, style: 'reaction', source, model: info.model, leadWords: lead ? lead.split(/\s+/).length : 0, firstTokenMs: firstTokenMs === null ? null : Math.round(firstTokenMs), totalMs: Math.round(performance.now() - t0), text });

    if (beat.ended) this._finish(beat, text);
    else this._armIdle();
  }

  _sent(beat, lead, text) {
    this.lastReply = { beat, lead, text };
    this.kancilBusy = true;
    this.kancilSince = this.now();
    this.justCut = false;
    if (this.preparing === beat) this.preparing = null;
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
    if (!this.game.ended && this.lineErrorAt !== null && this.now() - this.lineErrorAt < this.cfg.lineErrorMs) {
      // The line broke. Kancil must not say "You hung up on me!" next time, so this call never happened.
      result.ending = 'line_broke';
    } else this.memory.recordCall(this.from, result);
    this.log('call_end', { ...result, llm: this.llm.name, llmFallbacks: this.stats.llmFallbacks, gateDrops: this.stats.gateDrops, waitsMs: [...this.stats.waitsMs] });
  }

  /** Call when the WebSocket closes (caller hung up, or the story ended). */
  close() {
    this.abort?.abort(new Error('call closed'));
    this.held?.end(false);
    this._dropDoubt('call closed');
    clearTimeout(this.timer);
    clearTimeout(this.idleTimer);
    clearTimeout(this.lostTimer);
    this._record();
  }
}
