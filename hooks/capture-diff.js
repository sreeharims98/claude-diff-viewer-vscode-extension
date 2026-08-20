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
        const record = {
          ts: new Date().toISOString(),
          toolName,
          filePath,
          cwd: cwd || (cached && cached.cwd) || null,
          before,
          after,
          toolUseId: toolUseId || null,
        };
        fs.appendFileSync(
          path.join(LOG_DIR, `${sessionId}.jsonl`),
          JSON.stringify(record) + '\n'
        );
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
