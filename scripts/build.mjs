#!/usr/bin/env node
// Builds the static site into dist/ (the folder Cloudflare publishes).
//
// Only what the browser needs is copied: the redirect page, web/ and src/. The folder structure is kept as is because
// web/*.js imports ../src/*.js. There is no bundling or compilation: the app is plain ES modules.
//
// Usage: npm run build            (writes dist/)

import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const INCLUDE = ['index.html', 'web', 'src'];

/** Rebuilds `outDir` from scratch and returns its path. */
export function build(outDir = join(ROOT, 'dist')) {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  for (const entry of INCLUDE) cpSync(join(ROOT, entry), join(outDir, entry), { recursive: true });
  return outDir;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = build();
  console.log(`Built ${INCLUDE.join(', ')} into ${out}`);
}
