// Run: npm run compile && node test/collapse.test.js
const assert = require('assert');
const { collapseByFile } = require('../out/diffLogStore');

const rec = (ts, filePath, before, after) => ({
  ts, filePath, before, after, toolName: 'Edit', cwd: null, toolUseId: null,
});

const out = collapseByFile([
  rec('2026-01-01T00:00:00Z', 'a.ts', 'v0', 'v1'),
  rec('2026-01-01T00:01:00Z', 'b.ts', null, 'new'),
  rec('2026-01-01T00:02:00Z', 'a.ts', 'v1', 'v2'),
]);

assert.strictEqual(out.length, 2, 'one entry per file');
const a = out.find((r) => r.filePath === 'a.ts');
assert.strictEqual(a.before, 'v0', 'keeps oldest before');
assert.strictEqual(a.after, 'v2', 'keeps newest after');
assert.strictEqual(a.editCount, 2);
assert.strictEqual(out[out.length - 1].filePath, 'a.ts', 'sorted oldest -> newest ts');
console.log('ok');
