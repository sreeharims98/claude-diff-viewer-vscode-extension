import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

const MATCHER = 'Write|Edit|MultiEdit|NotebookEdit';

function addHook(settings: any, event: string, matcher: string | null, command: string) {
  settings.hooks = settings.hooks || {};
  settings.hooks[event] = settings.hooks[event] || [];

  const entry: any = { hooks: [{ type: 'command', command }] };
  if (matcher !== null) entry.matcher = matcher;

  const alreadyPresent = settings.hooks[event].some(
    (e: any) => JSON.stringify(e) === JSON.stringify(entry)
  );
  if (!alreadyPresent) settings.hooks[event].push(entry);
}

export async function installHooks(context: vscode.ExtensionContext): Promise<void> {
  const claudeDir = path.join(os.homedir(), '.claude');
  const hooksDir = path.join(claudeDir, 'hooks');
  fs.mkdirSync(hooksDir, { recursive: true });

  const sourceHooksDir = path.join(context.extensionPath, 'hooks');
  const captureDiffDest = path.join(hooksDir, 'capture-diff.js');
  const sessionMetaDest = path.join(hooksDir, 'session-meta.js');

  fs.copyFileSync(path.join(sourceHooksDir, 'capture-diff.js'), captureDiffDest);
  fs.copyFileSync(path.join(sourceHooksDir, 'session-meta.js'), sessionMetaDest);

  const settingsPath = path.join(claudeDir, 'settings.json');
  let settings: any = {};

  if (fs.existsSync(settingsPath)) {
    const raw = fs.readFileSync(settingsPath, 'utf8');
    try {
      settings = raw.trim() ? JSON.parse(raw) : {};
    } catch {
      const choice = await vscode.window.showWarningMessage(
        `${settingsPath} isn't valid JSON. Back it up and start a fresh hooks section?`,
        'Back Up & Continue',
        'Cancel'
      );
      if (choice !== 'Back Up & Continue') {
        vscode.window.showInformationMessage('Hook install cancelled — settings.json was left untouched.');
        return;
      }
      fs.copyFileSync(settingsPath, `${settingsPath}.bak`);
      settings = {};
    }
  }

  const nodeCmd = (scriptPath: string) => `node "${scriptPath}"`;

  addHook(settings, 'PreToolUse', MATCHER, nodeCmd(captureDiffDest));
  addHook(settings, 'PostToolUse', MATCHER, nodeCmd(captureDiffDest));
  addHook(settings, 'SessionStart', null, nodeCmd(sessionMetaDest));
  addHook(settings, 'UserPromptSubmit', null, nodeCmd(sessionMetaDest));

  fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2));

  vscode.window.showInformationMessage(
    'Claude Diff Viewer hooks installed. Diffs from your next Claude Code session will appear in this view automatically — no commits needed.'
  );
}
