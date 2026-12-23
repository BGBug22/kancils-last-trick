import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'uji.html'),
  'utf8',
);

test('uji page: call button starts disabled while server wakes', () => {
  assert.match(html, /<button id="panggil" class="besar" disabled>Call Kancil<\/button>/);
  assert.match(html, /Menyiapkan\/Membangunkan Kancil\.\.\./);
});

test('uji page: polls /health and enables call only after 200', () => {
  assert.match(html, /fetch\('\/health'/);
  assert.match(html, /HEALTH_INTERVAL_MS = 3000/);
  assert.match(html, /HEALTH_TIMEOUT_MS = 3 \* 60 \* 1000/);
  assert.match(html, /if \(res\.ok\) \{[\s\S]*btnPanggil\.disabled = false;/);
});

test('uji page: stale device cannot paint AccessTokenExpired over a live call', () => {
  // Leftover Device from an earlier call is destroyed before a new one,
  // its errors are ignored, token expiry refreshes silently, and the
  // device is torn down when the call ends (18 Dec 2026 recording bug).
  assert.match(html, /if \(device\) \{ try \{ device\.destroy\(\); \}/);
  assert.match(html, /if \(thisDevice !== device\) return;/);
  assert.match(html, /AccessTokenExpired\|token\.\*expir/);
  assert.match(html, /on\('tokenWillExpire'/);
  assert.match(html, /updateToken\(t\)/);
  assert.match(html, /thisDevice\.destroy\(\); \} catch/);
});

test('uji page: timeout shows failure message and retry button', () => {
  assert.match(html, /id="coba-lagi"/);
  assert.match(html, /belum bangun juga setelah 3 menit/);
  assert.match(html, /btnCobaLagi\.addEventListener\('click', tungguServerSiap\)/);
});
