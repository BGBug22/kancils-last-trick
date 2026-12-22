import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GroqLLM, RateLimitError, parseRetryAfterMs } from '../src/llm/groq.js';

// Tests never need a real Groq key: fake authorization + fake fetch.
const fakeAuth = async () => 'Bearer test-only';

function sse(text) {
  return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`, { status: 200 });
}

test('429 on the primary model falls through to the next model', async () => {
  const seen = [];
  const llm = new GroqLLM({
    models: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b'],
    authorizationImpl: fakeAuth,
    fetchImpl: async (url, opts) => {
      const { model } = JSON.parse(opts.body);
      seen.push(model);
      if (model === 'openai/gpt-oss-20b') return new Response('rate limited', { status: 429 });
      return sse('Ampun, Pak Buaya.');
    },
  });
  let out = '';
  for await (const d of llm.stream({ messages: [{ role: 'user', content: 'halo' }] })) out += d;
  assert.equal(out, 'Ampun, Pak Buaya.');
  assert.deepEqual(seen, ['openai/gpt-oss-20b', 'openai/gpt-oss-120b']);
  // The cooling-down primary is skipped on the next reply, no wasted 429 call.
  seen.length = 0;
  for await (const d of llm.stream({ messages: [{ role: 'user', content: 'lagi' }] })) out += d;
  assert.deepEqual(seen, ['openai/gpt-oss-120b']);
});

test('all models rate limited surfaces RateLimitError for scripted fallback', async () => {
  const llm = new GroqLLM({
    models: ['a', 'b'],
    authorizationImpl: fakeAuth,
    fetchImpl: async () => new Response('rate limited', { status: 429 }),
  });
  await assert.rejects(async () => {
    for await (const d of llm.stream({ messages: [] })) void d;
  }, RateLimitError);
});

test('all models 429, then limit recovers: LLM is used again without restart', async () => {
  let nowMs = 1_000_000;
  let limited = true;
  let calls = 0;
  const llm = new GroqLLM({
    models: ['a', 'b'],
    authorizationImpl: fakeAuth,
    now: () => nowMs,
    fetchImpl: async () => {
      calls++;
      if (limited) return new Response('rate limited', { status: 429, headers: { 'Retry-After': '30' } });
      return sse('pulih');
    },
  });
  await assert.rejects(async () => {
    for await (const d of llm.stream({ messages: [] })) void d;
  }, RateLimitError);
  assert.equal(calls, 2);
  // Still inside Retry-After cooldown: no wasted calls.
  limited = false;
  await assert.rejects(async () => {
    for await (const d of llm.stream({ messages: [] })) void d;
  }, RateLimitError);
  assert.equal(calls, 2);
  // Cooldown expires (same process, no restart): model is tried again.
  nowMs += 30_001;
  let out = '';
  for await (const d of llm.stream({ messages: [] })) out += d;
  assert.equal(out, 'pulih');
  assert.equal(calls, 3);
});

test('Retry-After parsing: seconds, HTTP date, absent', () => {
  assert.equal(parseRetryAfterMs('30', 0), 30_000);
  assert.equal(parseRetryAfterMs('0', 0), 0);
  assert.equal(parseRetryAfterMs(new Date(90_000).toUTCString(), 30_000), 60_000);
  assert.equal(parseRetryAfterMs(null, 0), null);
  assert.equal(parseRetryAfterMs('nonsense', 0), null);
});
