// Offline LLM stand-in: speaks the scripted line for each beat, streamed in small chunks.
import { scriptedLine } from '../persona.js';

export class MockLLM {
  constructor({ chunkDelayMs = 0 } = {}) {
    this.name = 'mock';
    this.chunkDelayMs = chunkDelayMs;
    this.calls = 0;
  }

  async *stream({ beat, signal }) {
    this.calls += 1;
    const words = scriptedLine(beat).split(/(?<=\s)/);
    for (const w of words) {
      if (signal?.aborted) return;
      if (this.chunkDelayMs) await new Promise((r) => setTimeout(r, this.chunkDelayMs));
      yield w;
    }
  }
}
