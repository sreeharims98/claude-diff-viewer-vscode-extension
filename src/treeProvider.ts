import * as vscode from 'vscode';
import * as path from 'path';
import { listSessions, Session, DiffRecord } from './diffLogStore';
import { SCHEME } from './diffContentProvider';

export class SessionNode {
  constructor(public readonly session: Session) {}
}

export class RecordNode {
  constructor(
    public readonly session: Session,
    public readonly record: DiffRecord,
    public readonly index: number
  ) {}
}

type TreeNode = SessionNode | RecordNode;

/** Open folders, or undefined with no folder open - then show every session. */
export function workspaceRoots(): string[] | undefined {
  return vscode.workspace.workspaceFolders?.map((f) => f.uri.fsPath);
}

export class ClaudeDiffTreeProvider implements vscode.TreeDataProvider<TreeNode> {
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  getTreeItem(element: TreeNode): vscode.TreeItem {
    if (element instanceof SessionNode) {
      const s = element.session;
      const label = s.meta.firstPrompt || `Session ${s.id.slice(0, 8)}`;
      const item = new vscode.TreeItem(label, vscode.TreeItemCollapsibleState.Collapsed);
      const fileCount = s.records.length;
      item.description = `${s.meta.projectName ?? ''} · ${fileCount} file${fileCount === 1 ? '' : 's'}`;
      item.tooltip = new vscode.MarkdownString(
        `**Session** \`${s.id}\`\n\n` +
          `**Project:** ${s.meta.cwd ?? 'unknown'}\n\n` +
          `**Started:** ${s.meta.startedAt ?? 'unknown'}\n\n` +
          `**Last active:** ${s.meta.lastActiveAt ?? 'unknown'}`
      );
      item.iconPath = new vscode.ThemeIcon('comment-discussion');
      item.contextValue = 'session';
      return item;
    }

    const r = element.record;
    const isNewFile = r.before === null;
    const item = new vscode.TreeItem(path.basename(r.filePath), vscode.TreeItemCollapsibleState.None);
    const edits = r.editCount ?? 1;
    item.description =
      `${new Date(r.ts).toLocaleTimeString()} · ${r.toolName}` +
      (edits > 1 ? ` · ${edits} edits` : '');
    item.tooltip = r.filePath;
    item.resourceUri = vscode.Uri.file(r.filePath);
    item.iconPath = new vscode.ThemeIcon(isNewFile ? 'diff-added' : 'diff-modified');
    item.command = {
      command: 'claudeDiffViewer.openDiff',
      title: 'Open Diff',
      arguments: [element.session, element.index],
    };
    item.contextValue = 'record';
    return item;
  }

  getChildren(element?: TreeNode): TreeNode[] {
    if (!element) {
      const sessions = listSessions(workspaceRoots());
      vscode.commands.executeCommand(
        'setContext',
        'claudeDiffViewer.noSessions',
        sessions.length === 0
      );
      return sessions.map((s) => new SessionNode(s));
    }
    if (element instanceof SessionNode) {
      return element.session.records.map((r, i) => new RecordNode(element.session, r, i));
    }
    return [];
  }
}

export function makeDiffUris(session: Session, index: number) {
  const record = session.records[index];
  const base = encodeURIComponent(path.basename(record.filePath));
  const beforeUri = vscode.Uri.parse(`${SCHEME}:/before/${session.id}/${index}/${base}`);
  const afterUri = vscode.Uri.parse(`${SCHEME}:/after/${session.id}/${index}/${base}`);
  return { beforeUri, afterUri, record };
}
