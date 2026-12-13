// The static build (dist/) is what Cloudflare publishes: it must be self-contained and match the wrangler config.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { build, ROOT } from '../scripts/build.mjs';

const out = build(mkdtempSync(join(tmpdir(), 'blindfold-dist-')));
test.after(() => rmSync(out, { recursive: true, force: true }));

const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const files = walk(out).map((p) => relative(out, p));

test('the build contains the app and the engine, and nothing else', () => {
  for (const f of ['index.html', 'web/index.html', 'web/app.js', 'web/bluetooth.js', 'web/sound.js', 'web/style.css', 'src/cube.js', 'src/bld.js', 'src/giiker.js', 'src/trainer.js']) {
    assert.ok(files.includes(f), `${f} is missing from the build`);
  }
  for (const f of files) assert.match(f, /^(index\.html|web\/|src\/)/, `${f} should not be published`);
  assert.ok(!files.some((f) => /test|scripts|README|LICENSE|package\.json|\.md$/.test(f)));
});

test('every relative import in the built JavaScript resolves to a file inside the build', () => {
  const importRe = /(?:from\s+|import\s*\(\s*|import\s+)['"](\.{1,2}\/[^'"]+)['"]/g;
  let checked = 0;
  for (const f of files.filter((x) => x.endsWith('.js'))) {
    const source = readFileSync(join(out, f), 'utf8');
    for (const [, spec] of source.matchAll(importRe)) {
      const target = resolve(dirname(join(out, f)), spec);
      assert.ok(target.startsWith(out), `${f} imports ${spec}, which leaves the build folder`);
      assert.ok(existsSync(target), `${f} imports ${spec}, which is not in the build`);
      checked++;
    }
  }
  assert.ok(checked > 15, `only ${checked} imports checked`);
});

test('the pages reference files that exist in the build', () => {
  const page = readFileSync(join(out, 'web/index.html'), 'utf8');
  for (const [, ref] of page.matchAll(/(?:src|href)="([^"#:]+\.(?:js|css))"/g)) {
    assert.ok(existsSync(join(out, 'web', ref)), `web/index.html references ${ref}`);
  }
  const root = readFileSync(join(out, 'index.html'), 'utf8');
  assert.match(root, /url=web\//, 'the root page redirects to web/');
});

test('wrangler.jsonc publishes the build folder under the package name', () => {
  const wrangler = JSON.parse(readFileSync(join(ROOT, 'wrangler.jsonc'), 'utf8')); // plain JSON: no comments allowed here
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(wrangler.name, pkg.name, 'Cloudflare requires the Worker name to match the project name');
  assert.equal(wrangler.assets.directory, './dist');
  assert.equal(pkg.scripts.build, 'node scripts/build.mjs');
  assert.ok(readFileSync(join(ROOT, '.gitignore'), 'utf8').split('\n').includes('dist/'), 'dist/ must not be committed');
});
