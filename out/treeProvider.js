"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.ClaudeDiffTreeProvider = exports.RecordNode = exports.TurnNode = exports.SessionNode = void 0;
exports.workspaceRoots = workspaceRoots;
exports.makeDiffUris = makeDiffUris;
const vscode = __importStar(require("vscode"));
const path = __importStar(require("path"));
const diffLogStore_1 = require("./diffLogStore");
const diffContentProvider_1 = require("./diffContentProvider");
class SessionNode {
    constructor(session) {
        this.session = session;
    }
}
exports.SessionNode = SessionNode;
class TurnNode {
    constructor(session, turn, 
    /** Newest turn of the session - expanded by default. */
    latest) {
        this.session = session;
        this.turn = turn;
        this.latest = latest;
    }
}
exports.TurnNode = TurnNode;
class RecordNode {
    constructor(session, record, index) {
        this.session = session;
        this.record = record;
        this.index = index;
    }
}
exports.RecordNode = RecordNode;
/** First non-empty line of a prompt, trimmed to fit a tree label. */
function promptLabel(prompt) {
    const line = prompt?.split('\n').find((l) => l.trim());
    if (!line)
        return null;
    const t = line.trim();
    return t.length > 80 ? `${t.slice(0, 80)}…` : t;
}
/** Open folders, or undefined with no folder open - then show every session. */
function workspaceRoots() {
    return vscode.workspace.workspaceFolders?.map((f) => f.uri.fsPath);
}
class ClaudeDiffTreeProvider {
    constructor() {
        this._onDidChangeTreeData = new vscode.EventEmitter();
        this.onDidChangeTreeData = this._onDidChangeTreeData.event;
    }
    refresh() {
        this._onDidChangeTreeData.fire();
    }
    getTreeItem(element) {
        if (element instanceof SessionNode) {
            const s = element.session;
            const label = s.meta.firstPrompt || `Session ${s.id.slice(0, 8)}`;
            const item = new vscode.TreeItem(label, vscode.TreeItemCollapsibleState.Collapsed);
            const fileCount = s.records.length;
            const turnCount = s.turns.length;
            item.description =
                `${s.meta.projectName ?? ''} · ${fileCount} file${fileCount === 1 ? '' : 's'}` +
                    (turnCount > 1 ? ` · ${turnCount} prompts` : '');
            item.tooltip = new vscode.MarkdownString(`**Session** \`${s.id}\`\n\n` +
                `**Project:** ${s.meta.cwd ?? 'unknown'}\n\n` +
                `**Started:** ${s.meta.startedAt ?? 'unknown'}\n\n` +
                `**Last active:** ${s.meta.lastActiveAt ?? 'unknown'}`);
            item.iconPath = new vscode.ThemeIcon('comment-discussion');
            item.contextValue = 'session';
            return item;
        }
        if (element instanceof TurnNode) {
            const t = element.turn;
            const label = promptLabel(t.prompt) ?? `Edits at ${new Date(t.ts).toLocaleTimeString()}`;
            const item = new vscode.TreeItem(label, element.latest
                ? vscode.TreeItemCollapsibleState.Expanded
                : vscode.TreeItemCollapsibleState.Collapsed);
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
    getChildren(element) {
        if (!element) {
            const sessions = (0, diffLogStore_1.listSessions)(workspaceRoots());
            vscode.commands.executeCommand('setContext', 'claudeDiffViewer.noSessions', sessions.length === 0);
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
exports.ClaudeDiffTreeProvider = ClaudeDiffTreeProvider;
function makeDiffUris(session, index) {
    const record = session.records[index];
    const base = encodeURIComponent(path.basename(record.filePath));
    const beforeUri = vscode.Uri.parse(`${diffContentProvider_1.SCHEME}:/before/${session.id}/${index}/${base}`);
    const afterUri = vscode.Uri.parse(`${diffContentProvider_1.SCHEME}:/after/${session.id}/${index}/${base}`);
    return { beforeUri, afterUri, record };
}
//# sourceMappingURL=treeProvider.js.map