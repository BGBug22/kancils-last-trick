// Server resilience (audit follow-up): malformed request targets must get a
// 400, never kill the process; a corrupt callers.json must not stop startup;
// a failed memory save must not kill the server or drop a call. The server
// runs as a separate process and requests are raw socket bytes, because
// fetch/URL would normalise the malformed targets away before sending.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { tmpDir } from './helpers.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = 'test-page-token';
const WS = 'test-ws-token';
const DEBUG = 'test-debug-token';

async function spawnServer(dataDir = tmpDir()) {
  const child = spawn(process.execPath, [join(ROOT, 'src', 'server.js')], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: '0', HOST: '127.0.0.1', DATA_DIR: dataDir, LLM_MODE: 'mock',
      REQUIRE_GUARDS: '1', PAGE_TOKEN: PAGE, WS_TOKEN: WS, DEBUG_TOKEN: DEBUG,
      TWILIO_AUTH_TOKEN: 'test-auth-token',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start; output:\n${out}`)), 10_000);
    const check = () => {
      const m = out.match(/ws:\/\/127\.0\.0\.1:(\d+)\/ws/);
      if (m) { clearTimeout(timer); resolve(Number(m[1])); }
      else if (child.exitCode !== null) { clearTimeout(timer); reject(new Error(`server exited ${child.exitCode}; output:\n${out}`)); }
      else setTimeout(check, 25);
    };
    check();
  });
  return {
    child, port, dataDir,
    output: () => out,
    alive: () => child.exitCode === null,
    async health() {
      const res = await fetch(`http://127.0.0.1:${port}/health`);
      return { status: res.status, body: await res.json().catch(() => null) };
    },
    /** Stops it the way the host does: it asks. Any other end than exit code 0 is reported there as a crash. */
    async stop() {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const gone = new Promise((r) => child.once('exit', (code, signal) => r({ code, signal })));
      const asked = performance.now();
      child.kill('SIGTERM');
      const late = setTimeout(() => child.kill('SIGKILL'), 8000);
      const end = await gone;
      clearTimeout(late);
      if (process.platform === 'win32') return; // Windows has no such signal
      assert.deepEqual(end, { code: 0, signal: null }, `asked to stop, it must leave with exit code 0; output:\n${out}`);
      assert.ok(performance.now() - asked < 2000, 'and without making the next version wait');
    },
  };
}

/** Send raw bytes, collect whatever comes back until close or timeout. */
const raw = (port, bytes) => new Promise((resolve) => {
  const sock = net.connect(port, '127.0.0.1');
  let data = '';
  const done = () => { try { sock.destroy(); } catch { /* closed */ } resolve(data); };
  sock.setTimeout(3000, done);
  sock.on('connect', () => sock.write(bytes));
  sock.on('data', (d) => { data += d; });
  sock.on('error', done);
  sock.on('close', done);
});

const upgrade = (target) =>
  `GET ${target} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n` +
  'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n';

test('resilience: malformed targets get 400, server and /health stay up', async () => {
  const s = await spawnServer();
  try {
    const cases = [
      ['GET //', 'GET // HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n'],
      ['WS /ws/%', upgrade('/ws/%')],
      ['WS //', upgrade('//')],
      ['GET /uji/%', 'GET /uji/% HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n'],
    ];
    for (const [name, bytes] of cases) {
      const res = await raw(s.port, bytes);
      assert.match(res, /^HTTP\/1\.1 400 /, `${name} must be answered 400, got: ${JSON.stringify(res.slice(0, 80))}`);
      assert.ok(s.alive(), `${name} must not kill the process; output:\n${s.output()}`);
      const h = await s.health();
      assert.equal(h.status, 200, `/health after ${name}`);
      assert.equal(h.body.ok, true);
    }
  } finally { await s.stop(); }
});

test('resilience: a malformed request leaves a call running, and a server that is stopped in mid-call blames nobody', async () => {
  const s = await spawnServer();
  const ws = new WebSocket(`ws://127.0.0.1:${s.port}/ws/${WS}`);
  try {
    const messages = [];
    ws.on('message', (d) => messages.push(JSON.parse(d.toString())));
    await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
    ws.send(JSON.stringify({ type: 'setup', callSid: 'CA-resilience', from: 'client:juri_0123456789abcdef', customParameters: { lang: 'en' } }));
    await new Promise((r) => setTimeout(r, 400));
    assert.ok(messages.length >= 1, 'Kancil greeted');
    assert.equal((await s.health()).body.calls, 1);

    const res = await raw(s.port, 'GET // HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n');
    assert.match(res, /^HTTP\/1\.1 400 /);
    assert.ok(s.alive(), `process must survive; output:\n${s.output()}`);
    assert.equal(ws.readyState, WebSocket.OPEN, 'call socket still open');
    assert.equal((await s.health()).body.calls, 1, 'call still counted');

    const before = messages.length;
    ws.send(JSON.stringify({ type: 'prompt', voicePrompt: 'No way, Kancil. You are my lunch.', last: true }));
    await new Promise((r) => setTimeout(r, 600));
    assert.ok(messages.length > before, 'Kancil still answers after the malformed request');

    const lineDead = new Promise((r) => ws.once('close', r));
    await s.stop();
    await lineDead;
    assert.match(s.output(), /"event":"closing","calls":1/);
    assert.match(s.output(), /"event":"call_end".*"ending":"line_broke"/, 'the caller did not hang up');
    assert.equal(existsSync(join(s.dataDir, 'callers.json')), false, 'so Kancil will not say that he did');
  } finally {
    try { ws.terminate(); } catch { /* closed */ }
    await s.stop();
  }
});

test('resilience: corrupt callers.json = server starts, backup kept, empty memory', async () => {
  const dataDir = tmpDir();
  const garbage = '{"callers": definitely not json';
  writeFileSync(join(dataDir, 'callers.json'), garbage);
  const s = await spawnServer(dataDir);
  try {
    const h = await s.health();
    assert.equal(h.status, 200);
    assert.ok(s.alive());
    const backups = readdirSync(dataDir).filter((f) => f.startsWith('callers.json.') && f !== 'callers.json.tmp');
    assert.equal(backups.length, 1, `exactly one backup kept, saw: ${readdirSync(dataDir).join(', ')}`);
    assert.equal(readFileSync(join(dataDir, backups[0]), 'utf8'), garbage, 'corrupt file preserved, not overwritten');
    assert.match(s.output(), /callers\.json/, 'a warning naming callers.json is logged');
    // Empty memory: a fresh call works and records from zero.
    const ws = new WebSocket(`ws://127.0.0.1:${s.port}/ws/${WS}`);
    await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
    ws.send(JSON.stringify({ type: 'setup', callSid: 'CA-corrupt', from: 'client:juri_0123456789abcdef', customParameters: { lang: 'en' } }));
    await new Promise((r) => setTimeout(r, 400));
    ws.close();
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(existsSync(join(dataDir, 'callers.json')), 'new callers.json written after the call');
    const db = JSON.parse(readFileSync(join(dataDir, 'callers.json'), 'utf8'));
    assert.equal(Object.values(db.callers)[0].calls, 1);
    assert.equal(readFileSync(join(dataDir, backups[0]), 'utf8'), garbage, 'backup still untouched');
  } finally { await s.stop(); }
});

test('resilience: memory save failure at call end keeps the server up', async () => {
  const s = await spawnServer();
  try {
    // Block the atomic-save tmp path with a directory: writeFileSync fails
    // even as root, simulating a full/unwritable DATA_DIR at save time.
    mkdirSync(join(s.dataDir, 'callers.json.tmp'));
    const ws = new WebSocket(`ws://127.0.0.1:${s.port}/ws/${WS}`);
    await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
    ws.send(JSON.stringify({ type: 'setup', callSid: 'CA-savefail', from: 'client:juri_0123456789abcdef', customParameters: { lang: 'en' } }));
    await new Promise((r) => setTimeout(r, 400));
    ws.close(); // call ends -> recordCall -> save fails
    await new Promise((r) => setTimeout(r, 500));
    assert.ok(s.alive(), `save failure must not kill the process; output:\n${s.output()}`);
    assert.equal((await s.health()).status, 200);
    assert.match(s.output(), /callers\.json.*(could not be saved|save)/i, 'save failure is logged as a warning');
  } finally { await s.stop(); }
});
