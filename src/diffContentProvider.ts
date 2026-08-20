import * as vscode from 'vscode';
import { listSessions } from './diffLogStore';

export const SCHEME = 'claude-diff';

/**
 * URIs look like: claude-diff:/before/<sessionId>/<recordIndex>/<basename>
 * The basename segment is only there so VS Code can guess a language mode
 * for syntax highlighting; it isn't used to look anything up.
 */
export class ClaudeDiffContentProvider implements vscode.TextDocumentContentProvider {
  provideTextDocumentContent(uri: vscode.Uri): string {
    const parts = uri.path.split('/').filter(Boolean);
    const [side, sessionId, indexStr] = parts;
    const index = parseInt(indexStr, 10);

    const session = listSessions().find((s) => s.id === sessionId);
    if (!session) return '';

    const record = session.records[index];
    if (!record) return '';

    const content = side === 'before' ? record.before : record.after;
    return content ?? '';
  }
}
