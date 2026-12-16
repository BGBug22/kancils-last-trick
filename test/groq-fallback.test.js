import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GroqLLM, RateLimitError } from '../src/llm/groq.js';

function sse(text) {
  return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`, { status: 200 });
}

test('429 on the primary model falls through to the next model', async () => {
  const seen = [];
  const llm = new GroqLLM({
    models: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b'],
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
  // The exhausted primary is skipped on the next reply, no wasted 429 call.
  seen.length = 0;
  for await (const d of llm.stream({ messages: [{ role: 'user', content: 'lagi' }] })) out += d;
  assert.deepEqual(seen, ['openai/gpt-oss-120b']);
});

test('all models rate limited surfaces RateLimitError for scripted fallback', async () => {
  const llm = new GroqLLM({
    models: ['a', 'b'],
    fetchImpl: async () => new Response('rate limited', { status: 429 }),
  });
  await assert.rejects(async () => {
    for await (const d of llm.stream({ messages: [] })) void d;
  }, RateLimitError);
});
