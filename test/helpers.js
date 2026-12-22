import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../src/server.js';
import { MockLLM } from '../src/llm/mock.js';

export const tmpDir = () => mkdtempSync(join(tmpdir(), 'kancil-test-'));

export async function mockServer({ llm = new MockLLM({ chunkDelayMs: 2 }), dataDir = tmpDir(), config = {} } = {}) {
  const logs = [];
  const srv = await startServer({
    port: 0,
    llm,
    dataDir,
    config: { endDelayMsPerChar: 0, ...config },
    // Production allows 3 concurrent calls; tests run calls back-to-back on
    // loopback and must not trip the balance guards. Guard behaviour itself
    // is covered in test/security.test.js with production limits.
    guards: { maxConcurrent: 4, maxPerCallerPerHour: 1000, maxGlobalPerHour: 1000, maxGlobalPerDay: 1000 },
    log: (event, data) => logs.push({ event, ...data }),
  });
  return { ...srv, url: `ws://127.0.0.1:${srv.port}/ws`, logs, dataDir };
}

export const kancilLines = (r) => r.transcript.filter((e) => e.who === 'kancil').map((e) => e.text.replace(/^\[[a-z]+\] /, ''));
