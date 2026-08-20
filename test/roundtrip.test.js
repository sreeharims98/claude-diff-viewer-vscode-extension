// End-to-end: hook writes deltas -> store rebuilds exact before/after.
// Run: npm run compile && node test/roundtrip.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'cdv-test-'));
const home = path.join(sandbox, 'home');
const tmp = path.join(sandbox, 'tmp');
fs.mkdirSync(home);
fs.mkdirSync(tmp);
const env = { ...process.env, HOME: home, USERPROFILE: home, TMP: tmp, TEMP: tmp, TMPDIR: tmp };

const target = path.join(sandbox, 'app.ts');
const SESSION = 'test-session';
let toolUse = 0;

function hook(event) {
  execFileSync('node', [path.join(root, 'hooks', 'capture-diff.js')], {
    env,
    input: JSON.stringify({
      hook_event_name: event,
      session_id: SESSION,
      tool_name: 'Edit',
      tool_use_id: `tu${toolUse}`,
      tool_input: { file_path: target },
      cwd: sandbox,
    }),
  });
}

/** One Claude edit: PreToolUse, the write itself, PostToolUse. */
function edit(newContent) {
  toolUse++;
  hook('PreToolUse');
  fs.writeFileSync(target, newContent);
  hook('PostToolUse');
}

const v1 = 'line\n'.repeat(400) + 'const answer = 41;\n' + 'tail\n'.repeat(400);
const v2 = v1.replace('41', '42');
const v3 = v2.replace('const answer', 'export const answer');

edit(v1); // file did not exist -> new file
edit(v2);
edit(v3);

const logPath = path.join(home, '.claude', 'diff-logs', `${SESSION}.jsonl`);
const lines = fs.readFileSync(logPath, 'utf8').split('\n').filter(Boolean);
const stored = lines.map((l) => JSON.parse(l));

assert.strictEqual(stored.length, 3, 'one record per edit');
assert.strictEqual(stored[0].newFile, true, 'first edit created the file');
assert.strictEqual(stored[1].base, undefined, 'follow-up edits chain, no base stored');
assert.strictEqual(stored[2].base, undefined);
// A chained record carries metadata plus the changed span only - never a file copy.
assert.ok(
  lines[1].length < v2.length / 10 && lines[2].length < v3.length / 10,
  `chained records should be a fraction of the file, got ${lines[1].length} and ${lines[2].length} bytes for a ${v2.length} byte file`
);

// Reader runs in a child process so it picks up the sandboxed home directory.
const out = execFileSync(
  'node',
  [
    '-e',
    `const { listSessions } = require(${JSON.stringify(path.join(root, 'out', 'diffLogStore.js'))});
     const s = listSessions()[0];
     process.stdout.write(JSON.stringify(s.records));`,
  ],
  { env, encoding: 'utf8' }
);
const records = JSON.parse(out);

assert.strictEqual(records.length, 1, 'three edits to one file collapse to one row');
assert.strictEqual(records[0].editCount, 3);
assert.strictEqual(records[0].before, null, 'file was created, so no before side');
assert.strictEqual(records[0].after, v3, 'rebuilt content matches disk exactly');
assert.strictEqual(fs.readFileSync(target, 'utf8'), v3);

console.log(
  `ok - log ${fs.statSync(logPath).size} bytes for ${(v1.length + v2.length + v3.length)} bytes of file states`
);

// Project filter: the session is listed for its own folder, hidden for another.
const filtered = (roots) =>
  JSON.parse(
    execFileSync(
      'node',
      [
        '-e',
        `const { listSessions } = require(${JSON.stringify(path.join(root, 'out', 'diffLogStore.js'))});
         process.stdout.write(JSON.stringify(listSessions(${JSON.stringify(roots)}).length));`,
      ],
      { env, encoding: 'utf8' }
    )
  );

assert.strictEqual(filtered([sandbox]), 1, 'listed for its own project');
assert.strictEqual(filtered([path.join(sandbox, 'sub', 'deep')]), 0, 'hidden for another project');
assert.strictEqual(filtered([]), 1, 'no folders open -> show everything');

// Deleting a session drops its log, its meta, and its chain cache.
const cached = path.join(tmp, 'claude-diff-cache');
assert.ok(fs.readdirSync(cached).some((f) => f.startsWith(`${SESSION}_`)), 'chain cache exists');
execFileSync(
  'node',
  [
    '-e',
    `require(${JSON.stringify(path.join(root, 'out', 'diffLogStore.js'))}).deleteSession(${JSON.stringify(SESSION)});`,
  ],
  { env }
);
assert.ok(!fs.existsSync(logPath), 'log deleted');
assert.strictEqual(
  fs.readdirSync(cached).filter((f) => f.startsWith(`${SESSION}_`)).length,
  0,
  'chain cache deleted'
);
console.log('ok - deleteSession removes log + chain cache');

fs.rmSync(sandbox, { recursive: true, force: true });
