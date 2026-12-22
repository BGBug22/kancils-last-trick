// Offline LLM stand-in: speaks the scripted line for each beat, streamed in small chunks.
import { scriptedLine } from '../persona.js';
import { authoredLead } from '../reaction.js';

export class MockLLM {
  constructor({ chunkDelayMs = 0 } = {}) {
    this.name = 'mock';
    this.chunkDelayMs = chunkDelayMs;
    this.calls = 0;
  }

  /** `text` is set in the "reaction" style, where only the short answer is wanted. */
  async *stream({ beat, signal, text, purpose }) {
    this.calls += 1;
    if (purpose === 'referee') { yield 'YES'; return; } // offline, the rules always stand
    const words = (text === undefined ? scriptedLine(beat) : authoredLead(beat, text)).split(/(?<=\s)/);
    for (const w of words) {
      if (signal?.aborted) return;
      if (this.chunkDelayMs) await new Promise((r) => setTimeout(r, this.chunkDelayMs));
      yield w;
    }
  }
}
