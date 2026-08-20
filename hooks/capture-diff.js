#!/usr/bin/env node
/**
 * Claude Code hook: captures a before/after content snapshot for every
 * file-editing tool call and appends it to a per-session log file at
 * ~/.claude/diff-logs/<session_id>.jsonl
 *
 * Registered for both PreToolUse and PostToolUse on the same matcher
 * (Write|Edit|MultiEdit|NotebookEdit). It never blocks a tool call and
 * never touches git.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const DIFF_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const CACHE_DIR = path.join(os.tmpdir(), 'claude-diff-cache');
const LOG_DIR = path.join(os.homedir(), '.claude', 'diff-logs');

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch (e) {
    return '';
  }
}

function safeReadFile(p) {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch (e) {
    return null; // doesn't exist yet, unreadable, or binary
  }
}

function ensureDir(d) {
  fs.mkdirSync(d, { recursive: true });
}

function getTargetFilePath(toolName, toolInput) {
  if (!toolInput) return null;
  if (toolName === 'NotebookEdit') {
    return toolInput.notebook_path || toolInput.notebookPath || null;
  }
  return toolInput.file_path || null;
}

/**
 * Smallest exact splice turning `a` into `b`: trim the common prefix and the
 * common suffix, keep what is left. Edit/Write change one contiguous span, so
 * this is normally a few hundred bytes instead of a whole file copy. Scattered
 * changes (MultiEdit) just widen the span - never wrong, only bigger.
 * Returns [prefixLen, deletedLen, insertedText].
 */
function delta(a, b) {
  const max = Math.min(a.length, b.length);
  let p = 0;
  while (p < max && a[p] === b[p]) p++;
  let s = 0;
  while (s < max - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  return [p, a.length - p - s, b.slice(p, b.length - s)];
}

function lastStatePath(sessionId, filePath) {
  const key = crypto.createHash('md5').update(filePath).digest('hex').slice(0, 12);
  return path.join(CACHE_DIR, `${sessionId}_${key}.last`);
}

function main() {
  let input;
  try {
    input = JSON.parse(readStdin());
  } catch (e) {
    process.exit(0);
  }

  const {
    hook_event_name: event,
    session_id: sessionId,
    tool_name: toolName,
    tool_input: toolInput,
    tool_use_id: toolUseId,
    cwd,
  } = input;

  if (!event || !toolName || !sessionId || !DIFF_TOOLS.has(toolName)) {
    process.exit(0);
  }

  const filePath = getTargetFilePath(toolName, toolInput);
  if (!filePath) process.exit(0);

  try {
    const cacheKey = `${sessionId}_${toolUseId || 'noid'}.json`;
    const cachePath = path.join(CACHE_DIR, cacheKey);

    if (event === 'PreToolUse') {
      ensureDir(CACHE_DIR);
      const before = safeReadFile(filePath);
      fs.writeFileSync(
        cachePath,
        JSON.stringify({ filePath, before, cwd: cwd || null, toolName })
      );
    } else if (event === 'PostToolUse') {
      let cached = null;
      if (fs.existsSync(cachePath)) {
        try {
          cached = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
        } catch (e) {
          /* ignore corrupt cache entry */
        }
      }
      const before = cached ? cached.before : null;
      const after = safeReadFile(filePath);

      if (before !== after) {
        ensureDir(LOG_DIR);
        // Chain records: when this file's previously logged `after` still
        // matches what we read pre-edit, the reader rebuilds `before` from it
        // and we store no base at all. Otherwise (first edit of the file, or
        // the file changed outside Claude) store the full base once.
        const lastPath = lastStatePath(sessionId, filePath);
        const lastAfter = safeReadFile(lastPath);
        const record = {
          ts: new Date().toISOString(),
          toolName,
          filePath,
          cwd: cwd || (cached && cached.cwd) || null,
          // omitted (undefined drops out of JSON) when the reader can chain
          base: lastAfter !== null && lastAfter === before ? undefined : before || '',
          d: delta(before || '', after || ''),
          newFile: before === null,
          toolUseId: toolUseId || null,
        };
        fs.appendFileSync(
          path.join(LOG_DIR, `${sessionId}.jsonl`),
          JSON.stringify(record) + '\n'
        );
        try {
          fs.writeFileSync(lastPath, after === null ? '' : after);
        } catch (e) {
          /* next record just stores a full base instead */
        }
      }

      if (fs.existsSync(cachePath)) {
        try {
          fs.unlinkSync(cachePath);
        } catch (e) {
          /* ignore */
        }
      }
    }
  } catch (e) {
    // A hook must never break the Claude Code session, so swallow all errors.
  }

  process.exit(0);
}

main();
