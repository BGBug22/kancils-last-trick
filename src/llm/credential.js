// Where the Groq credential comes from. The value is fetched at request time,
// kept in memory only, and never written to disk, argv or logs.
//
// 1. Muse sandbox: a local auth daemon hands out a surrogate token; the egress
//    layer swaps in the real key on requests to api.groq.com. The real key never
//    enters this process.
// 2. Anywhere else (your own host): the standard GROQ_API_KEY environment variable.

import http from 'node:http';
import { existsSync } from 'node:fs';

const AUTHD_SOCK = process.env.JARVIS_AUTHD_SOCK || '/run/hatch/auth/authd.sock';

function surrogateFromAuthd(name) {
  const body = JSON.stringify({ name });
  return new Promise((resolve, reject) => {
    const req = http.request({
      socketPath: AUTHD_SOCK,
      path: '/v1/credentials/surrogate',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
      timeout: 5000,
    }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`credential daemon returned HTTP ${res.statusCode}`));
        try {
          const entry = JSON.parse(data).credentials.find((e) => e.name === 'access_token');
          const value = String(entry?.surrogate ?? '');
          if (!value.startsWith('hsurr:')) return reject(new Error('credential daemon returned a non-surrogate value'));
          resolve(value);
        } catch {
          reject(new Error('credential daemon returned an unreadable response'));
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('credential daemon timed out')));
    req.on('error', reject);
    req.end(body);
  });
}

let cached = null;

/** @returns {Promise<string>} value for the Authorization header ("Bearer ...") */
export async function groqAuthorization() {
  if (cached) return cached;
  if (existsSync(AUTHD_SOCK)) {
    cached = `Bearer ${await surrogateFromAuthd('custom.groq')}`;
  } else if (process.env.GROQ_API_KEY) {
    cached = `Bearer ${process.env.GROQ_API_KEY}`;
  } else {
    throw new Error('No Groq credential available: set GROQ_API_KEY or run with LLM_MODE=mock');
  }
  return cached;
}
