// A short fingerprint of the code that is running, shown by GET /health.
// Anyone can compare it with a clone of this repository (`npm run build-id`) and see from the outside
// whether the live server really runs these files.

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export function buildId(root = ROOT) {
  const files = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(dir, e.name));
      else files.push(relative(root, join(dir, e.name)).split(sep).join('/'));
    }
  };
  walk(join(root, 'src'));
  walk(join(root, 'public'));
  const hash = createHash('sha256');
  for (const f of files.sort()) hash.update(`${f}\n`).update(readFileSync(join(root, f))).update('\n');
  return hash.digest('hex').slice(0, 12);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(buildId());
