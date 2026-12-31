// Eine neue Datei, die in sw.js fehlt, fiele sonst erst ohne Netz auf
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const seen = new Set();
(function follow(f) { for (const [, d] of read(f).matchAll(/^import.*from '\.\/([\w-]+\.js)'/gm)) if (!seen.has(d)) { seen.add(d); follow(d); } })('app.js');

test('alle Dateien der App sind auch ohne Netz da', () => {
  const files = read('sw.js').match(/const FILES = \[([^\]]*)\]/)[1];
  for (const f of seen) assert.ok(files.includes(`'${f}'`), f);
});
