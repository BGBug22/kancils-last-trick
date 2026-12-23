// Deterministic game engine. No LLM, no I/O, no randomness: same inputs, same story.
//
// The caller is the crocodile (Pak Buaya) who has caught Kancil the mouse-deer.
// Kancil gets a limited number of tricks and a limited amount of time to talk his way out.

import { TRICKS, LAST_TRICKS, localize } from './tricks.js';
import { analyzeIntent, classifyDigit } from './intent.js';

export const DEFAULTS = {
  maxRounds: 4,            // 3 ordinary tricks + 1 "last trick"
  maxPressPerTrick: 2,     // neutral answers Kancil will push through before giving up on a trick
  interruptsToAbandon: 2,  // barge-ins on the same trick before Kancil drops it
  maxRetells: 2,           // stories per call that he starts again because the caller talked over them
  timeLimitMs: 180_000,
  startConfidence: 80,
};

export const ENDINGS = ['kancil_escaped', 'crocodile_wins', 'time_up'];

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

export function moodOf(confidence) {
  if (confidence >= 65) return 'smug';
  if (confidence >= 35) return 'nervous';
  return 'panicked';
}

export class Game {
  /**
   * @param {object} o
   * @param {object} o.memory  caller record from CallerMemory.get()
   * @param {() => number} [o.now]
   * @param {object} [o.config]
   * @param {'en'|'id'} [o.lang] call language; affects only wording and intent keywords, never the rules
   */
  constructor({ memory, now = Date.now, config = {}, lang = 'en' } = {}) {
    this.lang = lang === 'id' ? 'id' : 'en';
    this.cfg = { ...DEFAULTS, ...config };
    this.now = now;
    this.memory = memory ?? { calls: 0, crocWins: 0, kancilEscapes: 0, draws: 0, failedTricks: [], fellFor: [] };
    this.startedAt = null;
    this.phase = 'intro';
    this.round = 0;
    this.trick = null;
    this.pressCount = 0;
    this.interruptsOnTrick = 0;
    this.justInterrupted = false;
    this.lastCutOff = '';
    this.unheard = null;        // 'all' | 'part': the story on the table was cut off before he could hear it
    this.retold = false;        // it was already told a second time
    this.retells = 0;
    this.pardons = 0;           // how often he had to ask what the caller said
    this.ending = null;
    this.failedThisCall = [];   // [{id, reason}]
    this.usedThisCall = [];
    this.fellFor = null;
    this.recycled = false;
    // Kancil is cockier against callers he has beaten, warier of those who beat him.
    this.confidence = clamp(
      this.cfg.startConfidence - 10 * this.memory.crocWins + 5 * this.memory.kancilEscapes, 45, 95,
    );
  }

  /** Switch the call language (allowed at any time; the story state is untouched). */
  setLang(lang) { this.lang = lang === 'id' ? 'id' : 'en'; }

  get mood() { return moodOf(this.confidence); }
  get ended() { return this.phase === 'ended'; }
  elapsedMs() { return this.startedAt === null ? 0 : this.now() - this.startedAt; }
  timeLeftMs() { return Math.max(0, this.cfg.timeLimitMs - this.elapsedMs()); }

  /** Pick the next trick: never one that already failed on this caller, unless every trick has. */
  _pick(pool) {
    const failed = new Set([...this.memory.failedTricks, ...this.failedThisCall.map((f) => f.id)]);
    const used = new Set(this.usedThisCall);
    let fresh = pool.filter((t) => !failed.has(t.id) && !used.has(t.id));
    if (fresh.length === 0) {
      // Repertoire exhausted for this caller: recycle, but never within the same call.
      this.recycled = true;
      fresh = pool.filter((t) => !used.has(t.id));
      if (fresh.length === 0) fresh = pool.slice();
    }
    // Tricks the caller once fell for go to the back: Kancil assumes they learned.
    const fell = new Set(this.memory.fellFor);
    const ordered = [...fresh.filter((t) => !fell.has(t.id)), ...fresh.filter((t) => fell.has(t.id))];
    const head = ordered.filter((t) => !fell.has(t.id));
    const span = head.length || ordered.length;
    return ordered[this.memory.calls % span];
  }

  _beat(kind, extra = {}) {
    return {
      kind,
      lang: this.lang,
      trick: localize(this.trick, this.lang),
      round: this.round,
      pressCount: this.pressCount,
      maxRounds: this.cfg.maxRounds,
      mood: this.mood,
      confidence: this.confidence,
      ended: this.ended,
      ending: this.ending,
      timeLeftMs: this.timeLeftMs(),
      recycled: this.recycled,
      cutOff: this.lastCutOff,
      memory: { ...this.memory },
      ...extra,
    };
  }

  _startRound() {
    this.round += 1;
    const isLast = this.round >= this.cfg.maxRounds;
    this.trick = this._pick(isLast ? LAST_TRICKS : TRICKS);
    this.usedThisCall.push(this.trick.id);
    this.pressCount = 0;
    this.interruptsOnTrick = 0;
    this.unheard = null;
    this.retold = false;
    return isLast;
  }

  _end(ending) {
    this.phase = 'ended';
    this.ending = ending;
  }

  /** Call once, when the phone call connects. Returns the opening beat. */
  start() {
    if (this.phase !== 'intro') throw new Error('game already started');
    this.startedAt = this.now();
    this.phase = 'playing';
    this.sceneDone = false;
    this._startRound();
    return this._beat('open');
  }

  /**
   * The story on the table was never spoken, or cut off before he could hear it. Speech-to-text often splits
   * "No, I will eat you!" in two: the "No" already starts a new story, and he talks right over it.
   */
  markUnheard(share = 0) {
    if (this.phase !== 'playing' || !this.sceneDone || share >= 0.5) return;
    if (this.retold || this.retells >= this.cfg.maxRetells) return; // someone who cuts off everything is refusing
    this.unheard = share < 0.25 ? 'all' : 'part';
  }

  /**
   * The caller talked over Kancil. Returns a status object (no speech is produced here).
   * @param {string} [utteranceUntilInterrupt]
   * @param {object} [o]
   * @param {number} [o.storyHeard] share of a newly started story he heard, 0 to 1; 1 for any other reply
   */
  onInterrupt(utteranceUntilInterrupt = '', { storyHeard = 1 } = {}) {
    if (this.phase !== 'playing') return { ignored: true, mood: this.mood };
    this.markUnheard(storyHeard);
    if (this.unheard === 'all') {
      // He simply went on talking. That is not a second barge-in, so it costs Kancil nothing.
      this.lastCutOff = String(utteranceUntilInterrupt || '');
      return { ignored: false, tellAgain: true, mood: this.mood, confidence: this.confidence, willAbandonTrick: false };
    }
    this.confidence = clamp(this.confidence - 25, 0, 100);
    this.interruptsOnTrick += 1;
    this.justInterrupted = true;
    this.lastCutOff = String(utteranceUntilInterrupt || '');
    return {
      ignored: false,
      mood: this.mood,
      confidence: this.confidence,
      willAbandonTrick: this.interruptsOnTrick >= this.cfg.interruptsToAbandon,
    };
  }

  onDtmf(digit) { return this._advance(classifyDigit(digit), { via: 'dtmf', digit, plain: digit === '1' }); }
  /** `didNotMeanIt` is the referee's veto (referee.js): it can turn "he gave in" into "not yet", never the other way round. */
  onCallerTurn(text, { didNotMeanIt = false } = {}) {
    const { intent, events } = analyzeIntent(text, localize(this.trick, this.lang), this.lang);
    const plain = events.some((e) => e.why === 'release'); // "you can go" needs no story
    return this._advance(didNotMeanIt && intent === 'fall' ? 'neutral' : intent, { via: 'speech', plain });
  }

  /** The caller has gone quiet. Kancil checks he is still there; the story does not advance. */
  onSilence() {
    if (this.phase !== 'playing') return null;
    if (this.timeLeftMs() <= 0) { this._end('time_up'); return this._beat('time_up', { intent: null }); }
    this.confidence = clamp(this.confidence - 5, 0, 100);
    return this._beat('nudge', { intent: null, silent: true, scene: !this.sceneDone });
  }

  /** He spoke, but his words got lost on the line. The story stands still; Kancil asks him to say it again. */
  onLostWords() {
    if (this.phase !== 'playing' || this.timeLeftMs() <= 0) return null;
    this.pardons += 1;
    return this._beat('pardon', { intent: null, times: this.pardons });
  }

  /** Fire when the clock runs out even though nobody spoke. */
  onTimeout() {
    if (this.phase !== 'playing') return null;
    this._end('time_up');
    return this._beat('time_up', { intent: null });
  }

  _failCurrent(reason) {
    this.failedThisCall.push({ id: this.trick.id, reason });
  }

  _nextOrConcede(intent, extra) {
    if (this.round >= this.cfg.maxRounds) {
      this._end('crocodile_wins');
      return this._beat('concede', { intent, ...extra });
    }
    const failed = this.trick;
    const isLast = this._startRound();
    return this._beat(isLast ? 'last_trick' : 'switch', { intent, failedTrick: localize(failed, this.lang), ...extra });
  }

  _advance(intent, extra) {
    if (this.phase === 'intro') throw new Error('call start() first');
    // Two-stage opening: the first thing the caller says gets an answer and
    // only then the first trick is pitched. No trick can succeed or fail
    // before it has been pitched.
    if (!this.sceneDone && this.phase === 'playing') {
      this.sceneDone = true;
      this.justInterrupted = false;
      return this._beat('pitch', { intent, ...extra });
    }
    if (this.phase === 'ended') return this._beat('after_end', { intent, ...extra });

    const wasInterrupted = this.justInterrupted;
    this.justInterrupted = false;

    if (this.timeLeftMs() <= 0) {
      this._end('time_up');
      return this._beat('time_up', { intent, ...extra });
    }

    const { unheard } = this;
    this.unheard = null;
    // Whatever he said, it was not about a story he did not hear. Tell it again; it neither fails nor succeeds unheard.
    // Of a story he heard in part, a refusal counts. Only "hmm?" or "what?" gets it told again.
    if ((unheard === 'all' && !(intent === 'fall' && extra.plain)) || (unheard === 'part' && intent === 'neutral')) {
      this.retold = true;
      this.retells += 1;
      return this._beat('retell', { intent, wasInterrupted: true, ...extra });
    }

    if (intent === 'fall') {
      this.fellFor = this.trick.id;
      this.confidence = 100;
      this._end('kancil_escaped');
      return this._beat('escape', { intent, ...extra });
    }

    if (intent === 'resist') {
      this.confidence = clamp(this.confidence - 20, 0, 100);
      this._failCurrent('refused');
      return this._nextOrConcede(intent, { wasInterrupted, ...extra });
    }

    // neutral
    if (wasInterrupted && this.interruptsOnTrick >= this.cfg.interruptsToAbandon) {
      this._failCurrent('interrupted');
      return this._nextOrConcede(intent, { wasInterrupted, ...extra });
    }
    this.pressCount += 1;
    if (this.pressCount > this.cfg.maxPressPerTrick) {
      this.confidence = clamp(this.confidence - 10, 0, 100);
      this._failCurrent('stalled');
      return this._nextOrConcede(intent, { wasInterrupted, ...extra });
    }
    if (!wasInterrupted) this.confidence = clamp(this.confidence + 5, 0, 100);
    return this._beat(wasInterrupted ? 'fluster' : 'press', { intent, wasInterrupted, ...extra });
  }

  /** Summary to persist once the call is over (or dropped). */
  result() {
    return {
      ending: this.ending ?? 'hung_up',
      failedTricks: this.failedThisCall.map((f) => f.id),
      fellFor: this.fellFor,
      lastTrick: this.trick?.id ?? null,
      rounds: this.round,
      durationMs: this.elapsedMs(),
    };
  }
}
