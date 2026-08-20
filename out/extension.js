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
exports.activate = activate;
exports.deactivate = deactivate;
const vscode = __importStar(require("vscode"));
const path = __importStar(require("path"));
const diffContentProvider_1 = require("./diffContentProvider");
const treeProvider_1 = require("./treeProvider");
const hookInstaller_1 = require("./hookInstaller");
const diffLogStore_1 = require("./diffLogStore");
function activate(context) {
    const contentProvider = new diffContentProvider_1.ClaudeDiffContentProvider();
    context.subscriptions.push(vscode.workspace.registerTextDocumentContentProvider(diffContentProvider_1.SCHEME, contentProvider));
    const treeProvider = new treeProvider_1.ClaudeDiffTreeProvider();
    context.subscriptions.push(vscode.window.registerTreeDataProvider('claudeDiffSessions', treeProvider));
    context.subscriptions.push(vscode.commands.registerCommand('claudeDiffViewer.refresh', () => treeProvider.refresh()));
    context.subscriptions.push(vscode.commands.registerCommand('claudeDiffViewer.installHooks', () => (0, hookInstaller_1.installHooks)(context)));
    context.subscriptions.push(vscode.commands.registerCommand('claudeDiffViewer.deleteSession', async (node) => {
        const session = node?.session;
        if (!session)
            return;
        const label = session.meta.firstPrompt || `Session ${session.id.slice(0, 8)}`;
        const confirm = await vscode.window.showWarningMessage(`Delete recorded diffs for "${label}"? This cannot be undone.`, { modal: true }, 'Delete');
        if (confirm === 'Delete') {
            (0, diffLogStore_1.deleteSession)(session.id);
            treeProvider.refresh();
        }
    }));
    context.subscriptions.push(vscode.commands.registerCommand('claudeDiffViewer.clearLogs', async () => {
        const confirm = await vscode.window.showWarningMessage('Delete all recorded Claude diff logs? This cannot be undone.', { modal: true }, 'Delete');
        if (confirm === 'Delete') {
            (0, diffLogStore_1.clearLogs)();
            treeProvider.refresh();
        }
    }));
    context.subscriptions.push(vscode.commands.registerCommand('claudeDiffViewer.openDiff', (session, index) => {
        const { beforeUri, afterUri, record } = (0, treeProvider_1.makeDiffUris)(session, index);
        const title = `${path.basename(record.filePath)} (Claude edit, ${new Date(record.ts).toLocaleString()})`;
        vscode.commands.executeCommand('vscode.diff', beforeUri, afterUri, title);
    }));
    // Sessions are filtered to the open folders, so re-list when those change.
    context.subscriptions.push(vscode.workspace.onDidChangeWorkspaceFolders(() => treeProvider.refresh()));
    // Log files are written by an external process (the Claude Code hook),
    // so poll for changes rather than relying on VS Code's file watcher.
    const pollInterval = setInterval(() => treeProvider.refresh(), 4000);
    context.subscriptions.push({ dispose: () => clearInterval(pollInterval) });
}
function deactivate() { }
//# sourceMappingURL=extension.js.map