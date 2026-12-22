// Audit follow-up: daily cap must survive a restart (timestamps persisted in
// DATA_DIR, no caller ids), and malformed numeric env limits must fall back
// to defaults instead of 0 (reject everyone) or NaN (never enforced).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CallLimiter } from '../src/security.js';
import { startServer, configFromEnv } from '../src/server.js';
import { MockLLM } from '../src/llm/mock.js';
import { tmpDir } from './helpers.js';

const DAY = 24 * 3_600_000;
const roomy = { maxPerCallerPerHour: 1000, maxGlobalPerHour: 1000 };

test('durability: 25 calls, restart with same DATA_DIR, 26th still rejected', () => {
  const dir = tmpDir();
  const dailyFile = join(dir, 'daily-starts.json');
  let t = 1_700_000_000_000;
  const first = new CallLimiter({ ...roomy, maxGlobalPerDay: 25, dailyFile, now: () => t });
  for (let i = 0; i < 25; i += 1) assert.equal(first.checkHourly(`caller-${i}`).ok, true, `call ${i + 1}`);
  assert.equal(first.checkHourly('caller-26').reason, 'daily_limit');

  // Persisted file holds timestamps only — no caller identity.
  assert.ok(existsSync(dailyFile), 'daily history file written');
  const saved = JSON.parse(readFileSync(dailyFile, 'utf8'));
  const stamps = Array.isArray(saved) ? saved : saved.starts;
  assert.equal(stamps.length, 25);
  assert.ok(stamps.every((s) => typeof s === 'number'), 'timestamps only');
  assert.ok(!readFileSync(dailyFile, 'utf8').includes('caller'), 'no caller ids stored');

  const restarted = new CallLimiter({ ...roomy, maxGlobalPerDay: 25, dailyFile, now: () => t });
  assert.equal(restarted.peek('caller-26').reason, 'daily_limit');
  assert.equal(restarted.checkHourly('caller-26').reason, 'daily_limit');
});

test('durability: daily cap recovers after 24h, also across a restart', () => {
  const dir = tmpDir();
  const dailyFile = join(dir, 'daily-starts.json');
  let t = 1_700_000_000_000;
  const first = new CallLimiter({ ...roomy, maxGlobalPerDay: 2, dailyFile, now: () => t });
  assert.equal(first.checkHourly('a').ok, true);
  assert.equal(first.checkHourly('b').ok, true);
  assert.equal(first.checkHourly('c').reason, 'daily_limit');

  t += DAY + 1;
  const restarted = new CallLimiter({ ...roomy, maxGlobalPerDay: 2, dailyFile, now: () => t });
  assert.equal(restarted.checkHourly('c').ok, true, 'recovered after 24h + restart');
});

test('durability: corrupt or missing history file warns, limiter and server stay up', async () => {
  const dir = tmpDir();
  const dailyFile = join(dir, 'daily-starts.json');
  const warnings = [];
  const missing = new CallLimiter({ ...roomy, dailyFile, onWarn: (m) => warnings.push(m) });
  assert.equal(missing.checkHourly('a').ok, true);
  assert.ok(warnings.length >= 1, 'missing file warns');

  writeFileSync(dailyFile, 'not json {{{');
  warnings.length = 0;
  const corrupt = new CallLimiter({ ...roomy, dailyFile, onWarn: (m) => warnings.push(m) });
  assert.equal(corrupt.checkHourly('a').ok, true, 'corrupt file does not block calls');
  assert.ok(warnings.length >= 1, 'corrupt file warns');

  // Server boot with a corrupt history file in DATA_DIR still serves /health.
  writeFileSync(dailyFile, '### broken');
  const srv = await startServer({
    port: 0, llm: new MockLLM(), dataDir: dir,
    guards: { maxConcurrent: 3, maxPerCallerPerHour: 1000, maxGlobalPerHour: 1000, maxGlobalPerDay: 25 },
    log: () => {},
  });
  try {
    const res = await fetch(`http://127.0.0.1:${srv.port}/health`);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).ok, true);
  } finally {
    await srv.close();
  }
});

test('env limits: "", "abc", "-1" use default + warn; "0" stays 0; "3" is 3', () => {
  const cases = [
    ['MAX_CONCURRENT_CALLS', 'maxConcurrent', 3],
    ['MAX_CALLS_PER_DAY', 'maxGlobalPerDay', 25],
    ['MAX_CALLS_PER_HOUR', 'maxPerCallerPerHour', 6],
    ['MAX_GLOBAL_CALLS_PER_HOUR', 'maxGlobalPerHour', 20],
    ['MAX_CALL_MS', 'maxCallMs', 300_000],
  ];
  for (const [envName, key, dflt] of cases) {
    for (const bad of ['', '   ', 'abc', '-1']) {
      const warnings = [];
      const cfg = configFromEnv({ [envName]: bad }, (m) => warnings.push(m));
      assert.equal(cfg[key], dflt, `${envName}=${JSON.stringify(bad)} -> default`);
      assert.ok(warnings.some((w) => w.includes(envName)), `${envName}=${JSON.stringify(bad)} warns`);
    }
    assert.equal(configFromEnv({ [envName]: '0' })[key], 0, `${envName}=0 stays 0`);
    assert.equal(configFromEnv({ [envName]: '3' })[key], 3, `${envName}=3`);
    assert.equal(configFromEnv({})[key], dflt, `${envName} unset -> default`);
  }
  // Behavioural proof: empty concurrent no longer rejects everyone, and a
  // non-numeric daily cap is enforced at the default instead of never.
  assert.equal(new CallLimiter({ maxConcurrent: configFromEnv({ MAX_CONCURRENT_CALLS: '' }).maxConcurrent }).tryAcquire().ok, true);
  const lim = new CallLimiter({ ...roomy, maxGlobalPerDay: configFromEnv({ MAX_CALLS_PER_DAY: 'abc' }).maxGlobalPerDay, now: () => 1_700_000_000_000 });
  for (let i = 0; i < 25; i += 1) assert.equal(lim.checkHourly(`c${i}`).ok, true);
  assert.equal(lim.checkHourly('c26').reason, 'daily_limit');
});
