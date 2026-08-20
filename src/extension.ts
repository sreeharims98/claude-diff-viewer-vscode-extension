import * as vscode from 'vscode';
import * as path from 'path';
import { ClaudeDiffContentProvider, SCHEME } from './diffContentProvider';
import { ClaudeDiffTreeProvider, makeDiffUris, SessionNode } from './treeProvider';
import { installHooks } from './hookInstaller';
import { clearLogs, deleteSession } from './diffLogStore';

export function activate(context: vscode.ExtensionContext) {
  const contentProvider = new ClaudeDiffContentProvider();
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(SCHEME, contentProvider)
  );

  const treeProvider = new ClaudeDiffTreeProvider();
  context.subscriptions.push(
    vscode.window.registerTreeDataProvider('claudeDiffSessions', treeProvider)
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('claudeDiffViewer.refresh', () => treeProvider.refresh())
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('claudeDiffViewer.installHooks', () => installHooks(context))
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('claudeDiffViewer.deleteSession', async (node: SessionNode) => {
      const session = node?.session;
      if (!session) return;
      const label = session.meta.firstPrompt || `Session ${session.id.slice(0, 8)}`;
      const confirm = await vscode.window.showWarningMessage(
        `Delete recorded diffs for "${label}"? This cannot be undone.`,
        { modal: true },
        'Delete'
      );
      if (confirm === 'Delete') {
        deleteSession(session.id);
        treeProvider.refresh();
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('claudeDiffViewer.clearLogs', async () => {
      const confirm = await vscode.window.showWarningMessage(
        'Delete all recorded Claude diff logs? This cannot be undone.',
        { modal: true },
        'Delete'
      );
      if (confirm === 'Delete') {
        clearLogs();
        treeProvider.refresh();
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(
      'claudeDiffViewer.openDiff',
      (session: SessionNode['session'], index: number) => {
        const { beforeUri, afterUri, record } = makeDiffUris(session, index);
        const title = `${path.basename(record.filePath)} (Claude edit, ${new Date(record.ts).toLocaleString()})`;
        vscode.commands.executeCommand('vscode.diff', beforeUri, afterUri, title);
      }
    )
  );

  // Sessions are filtered to the open folders, so re-list when those change.
  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(() => treeProvider.refresh())
  );

  // Log files are written by an external process (the Claude Code hook),
  // so poll for changes rather than relying on VS Code's file watcher.
  const pollInterval = setInterval(() => treeProvider.refresh(), 4000);
  context.subscriptions.push({ dispose: () => clearInterval(pollInterval) });
}

export function deactivate() {}
