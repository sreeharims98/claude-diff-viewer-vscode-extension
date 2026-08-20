import * as vscode from 'vscode';
import * as path from 'path';
import { listSessions, Session, DiffRecord, Turn } from './diffLogStore';
import { SCHEME } from './diffContentProvider';

export class SessionNode {
  constructor(public readonly session: Session) {}
}

export class TurnNode {
  constructor(
    public readonly session: Session,
    public readonly turn: Turn,
    /** Newest turn of the session - expanded by default. */
    public readonly latest: boolean
  ) {}
}

export class RecordNode {
  constructor(
    public readonly session: Session,
    public readonly record: DiffRecord,
    public readonly index: number
  ) {}
}

type TreeNode = SessionNode | TurnNode | RecordNode;

/** First non-empty line of a prompt, trimmed to fit a tree label. */
function promptLabel(prompt: string | null): string | null {
  const line = prompt?.split('\n').find((l) => l.trim());
  if (!line) return null;
  const t = line.trim();
  return t.length > 80 ? `${t.slice(0, 80)}…` : t;
}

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
      const turnCount = s.turns.length;
      item.description =
        `${s.meta.projectName ?? ''} · ${fileCount} file${fileCount === 1 ? '' : 's'}` +
        (turnCount > 1 ? ` · ${turnCount} prompts` : '');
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

    if (element instanceof TurnNode) {
      const t = element.turn;
      const label = promptLabel(t.prompt) ?? `Edits at ${new Date(t.ts).toLocaleTimeString()}`;
      const item = new vscode.TreeItem(
        label,
        element.latest
          ? vscode.TreeItemCollapsibleState.Expanded
          : vscode.TreeItemCollapsibleState.Collapsed
      );
      item.description =
        `${new Date(t.ts).toLocaleTimeString()} · ${t.count} file${t.count === 1 ? '' : 's'}`;
      item.tooltip = new vscode.MarkdownString(t.prompt ?? '_(no prompt recorded)_');
      item.iconPath = new vscode.ThemeIcon('comment');
      item.contextValue = 'turn';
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
      const s = element.session;
      // One prompt (or a log from before turn markers existed): skip the extra
      // level and list the files straight away.
      if (s.turns.length <= 1) {
        return s.records.map((r, i) => new RecordNode(s, r, i));
      }
      // Newest prompt first - that's the change you just asked for.
      return s.turns
        .map((t, i) => new TurnNode(s, t, i === s.turns.length - 1))
        .reverse();
    }
    if (element instanceof TurnNode) {
      const { session, turn } = element;
      return session.records
        .slice(turn.start, turn.start + turn.count)
        .map((r, i) => new RecordNode(session, r, turn.start + i));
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
