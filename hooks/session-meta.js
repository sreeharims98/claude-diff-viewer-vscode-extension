#!/usr/bin/env node
/**
 * Claude Code hook: maintains ~/.claude/diff-logs/<session_id>.meta.json
 * with a human-readable label for the session (first prompt, project,
 * start/last-active time), and appends a turn marker to
 * ~/.claude/diff-logs/<session_id>.jsonl on each prompt so edits can be
 * grouped per turn. Registered on SessionStart and UserPromptSubmit.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

const LOG_DIR = path.join(os.homedir(), '.claude', 'diff-logs');

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch (e) {
    return '';
  }
}

function main() {
  let input;
  try {
    input = JSON.parse(readStdin());
  } catch (e) {
    process.exit(0);
  }

  const { hook_event_name: event, session_id: sessionId, cwd, prompt } = input;
  if (!sessionId) process.exit(0);

  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    const metaPath = path.join(LOG_DIR, `${sessionId}.meta.json`);

    let meta = {};
    if (fs.existsSync(metaPath)) {
      try {
        meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      } catch (e) {
        /* ignore corrupt meta file, start fresh */
      }
    }

    if (event === 'SessionStart') {
      meta.cwd = cwd || meta.cwd || null;
      meta.projectName = meta.cwd ? path.basename(meta.cwd) : meta.projectName || 'unknown';
      meta.startedAt = meta.startedAt || new Date().toISOString();
    } else if (event === 'UserPromptSubmit') {
      meta.cwd = meta.cwd || cwd || null;
      meta.projectName = meta.projectName || (meta.cwd ? path.basename(meta.cwd) : 'unknown');
      if (!meta.firstPrompt && prompt) {
        meta.firstPrompt = String(prompt).slice(0, 140);
      }
      meta.lastActiveAt = new Date().toISOString();

      // Mark the start of a turn in the diff log, so edits can be grouped by
      // the prompt that caused them. Written to the same file as the diffs so
      // ordering comes for free.
      fs.appendFileSync(
        path.join(LOG_DIR, `${sessionId}.jsonl`),
        JSON.stringify({
          prompt: prompt ? String(prompt).slice(0, 300) : '',
          ts: new Date().toISOString(),
        }) + '\n'
      );
    }

    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));
  } catch (e) {
    // never break the session
  }

  process.exit(0);
}

main();
