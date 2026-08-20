"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ClaudeDiffContentProvider = exports.SCHEME = void 0;
const diffLogStore_1 = require("./diffLogStore");
exports.SCHEME = 'claude-diff';
/**
 * URIs look like: claude-diff:/before/<sessionId>/<recordIndex>/<basename>
 * The basename segment is only there so VS Code can guess a language mode
 * for syntax highlighting; it isn't used to look anything up.
 */
class ClaudeDiffContentProvider {
    provideTextDocumentContent(uri) {
        const parts = uri.path.split('/').filter(Boolean);
        const [side, sessionId, indexStr] = parts;
        const index = parseInt(indexStr, 10);
        const session = (0, diffLogStore_1.listSessions)().find((s) => s.id === sessionId);
        if (!session)
            return '';
        const record = session.records[index];
        if (!record)
            return '';
        const content = side === 'before' ? record.before : record.after;
        return content ?? '';
    }
}
exports.ClaudeDiffContentProvider = ClaudeDiffContentProvider;
//# sourceMappingURL=diffContentProvider.js.map