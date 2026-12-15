// Guards against a credential ever landing in the repository.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SKIP = new Set(['node_modules', 'data', '.git']);

function* files(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p); else yield p;
  }
}

const PATTERNS = [
  ['Groq API key', /gsk_[A-Za-z0-9]{20,}/],
  ['credential surrogate', /hsurr:[A-Za-z0-9_\-]{6,}/],
  ['OpenAI-style key', /\bsk-[A-Za-z0-9_\-]{20,}/],
  ['bearer token literal', /Bearer\s+[A-Za-z0-9_\-.]{24,}/],
  ['Twilio auth token assignment', /TWILIO_AUTH_TOKEN\s*[=:]\s*["']?[0-9a-f]{32}/i],
  ['Twilio account SID', /\bAC[0-9a-f]{32}\b/],
  ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];

test('no secrets in any tracked file', () => {
  let scanned = 0;
  for (const f of files(ROOT)) {
    const text = readFileSync(f, 'utf8');
    scanned += 1;
    for (const [label, re] of PATTERNS) assert.ok(!re.test(text), `${label} found in ${f}`);
  }
  assert.ok(scanned > 15, `only scanned ${scanned} files`);
});

test('.gitignore keeps caller data and env files out of git', () => {
  const gi = readFileSync(join(ROOT, '.gitignore'), 'utf8');
  for (const line of ['node_modules/', 'data/', '.env']) assert.ok(gi.split('\n').includes(line), line);
  assert.ok(!existsSync(join(ROOT, '.env')));
});
