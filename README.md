# Claude Code Diff Viewer

See exactly what Claude Code changed, per chat session, without ever making a git commit.

## How it works

- Two lightweight **Claude Code hooks** (Node scripts, no dependencies) snapshot each file's content right before and right after every `Write` / `Edit` / `MultiEdit` / `NotebookEdit` tool call, and append a record to `~/.claude/diff-logs/<session_id>.jsonl`.
- A `SessionStart` / `UserPromptSubmit` hook writes a small `~/.claude/diff-logs/<session_id>.meta.json` with the project name and first prompt, so sessions get a readable label instead of a raw UUID.
- This extension reads those files and shows them in a sidebar: **Sessions → edited files → diff**. Clicking a file opens it in VS Code's normal side-by-side diff editor.
- Nothing here touches git. The "before" and "after" content is captured directly from disk, so it works even in a repo with no commits, uncommitted work, or no git at all.

## Install

1. **Install the extension**
   - `Extensions: Install from VSIX...` in VS Code, and pick `claude-diff-viewer-0.1.0.vsix`
   - or press `F5` from this project folder to run it in an Extension Development Host (run `npm install` first)

2. **Install the hooks** (one-time, per machine)
   - Open the **Claude Diffs** icon in the Activity Bar
   - Click **Install Hooks** (or run the command `Claude Diff Viewer: Install Hooks` from the Command Palette)
   - This copies `capture-diff.js` and `session-meta.js` to `~/.claude/hooks/` and registers them in `~/.claude/settings.json`. It merges into your existing settings — it won't clobber other hooks you have.

3. **Use Claude Code as normal.** Every session that edits files will show up in the sidebar, usually within a few seconds (the view auto-refreshes).

## Notes / limitations

- Diffs are only captured for sessions started *after* you install the hooks.
- Each edit stores only the changed span (common prefix and suffix are trimmed), chained to the previous edit of the same file, so the log stays small. The exception is a newly created file, where the change is the whole file — use **Claude Diff Viewer: Clear All Logs** periodically if that matters to you.
- If a Claude Code **cloud/web session** doesn't read your local `~/.claude/settings.json`, add the same hooks block to your repo's `.claude/settings.json` instead.
- Only file-editing tools are tracked (`Write`, `Edit`, `MultiEdit`, `NotebookEdit`). Changes made via `Bash` (e.g. `sed`, `npm init`) aren't captured, since there's no reliable way to know which files a shell command touched.

## Uninstalling the hooks

Remove the four hook entries from `~/.claude/settings.json` (search for `capture-diff.js` and `session-meta.js`), and optionally delete `~/.claude/hooks/` and `~/.claude/diff-logs/`.
