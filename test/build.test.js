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
    const h = await (await fetch(`http://127.0.0.1:${s.port}/health`)).json();
    assert.equal(h.build, buildId());
    assert.equal(h.ok, true);
  } finally { await s.close(); }
});
