// The fingerprint in /health lets anyone check which code the live server runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildId } from '../src/build.js';
import { mockServer, tmpDir } from './helpers.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('the same files give the same fingerprint anywhere, one changed letter gives another', () => {
  const copy = tmpDir();
  for (const d of ['src', 'public']) cpSync(join(ROOT, d), join(copy, d), { recursive: true });
  mkdirSync(join(copy, 'test')); writeFileSync(join(copy, 'test', 'x.js'), 'not part of the running code');
  assert.match(buildId(ROOT), /^[0-9a-f]{12}$/);
  assert.equal(buildId(copy), buildId(ROOT));
  writeFileSync(join(copy, 'src', 'game.js'), 'changed');
  assert.notEqual(buildId(copy), buildId(ROOT));
});

test('/health shows it', async () => {
  const s = await mockServer();
  try {
    const res = await fetch(`http://127.0.0.1:${s.port}/health`), h = await res.json();
    assert.equal(h.build, buildId());
    assert.equal(h.ok, true);
    // The static door page lives on another host and has to be able to read this one address, and only this one.
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    for (const path of ['/uji/x', '/uji/x/voice-token', '/uji/x/transkrip', '/twiml']) {
      assert.equal((await fetch(`http://127.0.0.1:${s.port}${path}`)).headers.get('access-control-allow-origin'), null, path);
    }
  } finally { await s.close(); }
});
