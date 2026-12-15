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
  assert.match(html, /<button id="panggil" disabled>Panggil Kancil<\/button>/);
  assert.match(html, /Menyiapkan\/Membangunkan Kancil\.\.\./);
});

test('uji page: polls /health and enables call only after 200', () => {
  assert.match(html, /fetch\('\/health'/);
  assert.match(html, /HEALTH_INTERVAL_MS = 3000/);
  assert.match(html, /HEALTH_TIMEOUT_MS = 3 \* 60 \* 1000/);
  assert.match(html, /if \(res\.ok\) \{[\s\S]*btnPanggil\.disabled = false;/);
});

test('uji page: timeout shows failure message and retry button', () => {
  assert.match(html, /id="coba-lagi"/);
  assert.match(html, /belum bangun juga setelah 3 menit/);
  assert.match(html, /btnCobaLagi\.addEventListener\('click', tungguServerSiap\)/);
});
