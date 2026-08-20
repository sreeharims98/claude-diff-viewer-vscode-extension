// Prompt markers group a session's edits per turn.
// Run: npm run compile && node test/turns.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'cdv-turns-'));
const home = path.join(sandbox, 'home');
const tmp = path.join(sandbox, 'tmp');
fs.mkdirSync(home);
fs.mkdirSync(tmp);
const env = { ...process.env, HOME: home, USERPROFILE: home, TMP: tmp, TEMP: tmp, TMPDIR: tmp };

const target = path.join(sandbox, 'app.ts');
const SESSION = 'turns-session';
let toolUse = 0;

const run = (script, input) =>
  execFileSync('node', [path.join(root, 'hooks', script)], { env, input: JSON.stringify(input) });

const promptHook = (prompt) =>
  run('session-meta.js', {
    hook_event_name: 'UserPromptSubmit',
    session_id: SESSION,
    cwd: sandbox,
    prompt,
  });

function edit(newContent) {
  toolUse++;
  const payload = {
    session_id: SESSION,
    tool_name: 'Edit',
    tool_use_id: `tu${toolUse}`,
    tool_input: { file_path: target },
    cwd: sandbox,
  };
  run('capture-diff.js', { ...payload, hook_event_name: 'PreToolUse' });
  fs.writeFileSync(target, newContent);
  run('capture-diff.js', { ...payload, hook_event_name: 'PostToolUse' });
}

promptHook('first ask\nwith a second line');
edit('v1\n');
edit('v2\n');
promptHook('second ask');
edit('v3\n');

const session = JSON.parse(
  execFileSync(
    'node',
    [
      '-e',
      `const { listSessions } = require(${JSON.stringify(path.join(root, 'out', 'diffLogStore.js'))});
       process.stdout.write(JSON.stringify(listSessions()[0]));`,
    ],
    { env, encoding: 'utf8' }
  )
);

assert.strictEqual(session.turns.length, 2, 'one turn per prompt that edited something');
assert.strictEqual(session.turns[0].prompt, 'first ask\nwith a second line');
assert.strictEqual(session.turns[1].prompt, 'second ask');
assert.strictEqual(session.records.length, 2, 'file edited in two turns -> one row per turn');

const rowsOf = (t) => session.records.slice(t.start, t.start + t.count);
const [t1, t2] = session.turns.map(rowsOf);
assert.strictEqual(t1[0].editCount, 2, 'both edits of turn 1 collapse into its row');
assert.strictEqual(t1[0].before, null, 'turn 1 created the file');
assert.strictEqual(t1[0].after, 'v2\n');
assert.strictEqual(t2[0].before, 'v2\n', 'turn 2 diffs against where turn 1 left off');
assert.strictEqual(t2[0].after, 'v3\n');

// Logs written before turn markers existed: no prompt lines, still one turn.
const legacy = path.join(home, '.claude', 'diff-logs', 'legacy.jsonl');
fs.writeFileSync(
  legacy,
  JSON.stringify({
    ts: '2026-01-01T00:00:00Z',
    toolName: 'Edit',
    filePath: path.join(sandbox, 'old.ts'),
    cwd: sandbox,
    before: 'a',
    after: 'b',
    toolUseId: null,
  }) + '\n'
);
const legacySession = JSON.parse(
  execFileSync(
    'node',
    [
      '-e',
      `const { listSessions } = require(${JSON.stringify(path.join(root, 'out', 'diffLogStore.js'))});
       process.stdout.write(JSON.stringify(listSessions().find((s) => s.id === 'legacy')));`,
    ],
    { env, encoding: 'utf8' }
  )
);
assert.strictEqual(legacySession.turns.length, 1, 'legacy log lands in a single turn');
assert.strictEqual(legacySession.turns[0].prompt, null);

console.log('ok - edits grouped per prompt');
fs.rmSync(sandbox, { recursive: true, force: true });
