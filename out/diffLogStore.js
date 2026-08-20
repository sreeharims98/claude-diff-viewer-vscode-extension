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
exports.LOG_DIR = void 0;
exports.listSessions = listSessions;
exports.collapseByFile = collapseByFile;
exports.clearLogs = clearLogs;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const os = __importStar(require("os"));
exports.LOG_DIR = path.join(os.homedir(), '.claude', 'diff-logs');
function listSessions() {
    if (!fs.existsSync(exports.LOG_DIR))
        return [];
    const files = fs.readdirSync(exports.LOG_DIR);
    const sessionIds = new Set();
    for (const f of files) {
        if (f.endsWith('.jsonl'))
            sessionIds.add(f.slice(0, -'.jsonl'.length));
        else if (f.endsWith('.meta.json'))
            sessionIds.add(f.slice(0, -'.meta.json'.length));
    }
    const sessions = [];
    for (const id of sessionIds) {
        const records = collapseByFile(readRecords(id));
        if (records.length === 0)
            continue; // only show sessions that produced diffs
        sessions.push({ id, meta: readMeta(id), records });
    }
    sessions.sort((a, b) => {
        const at = a.records[a.records.length - 1]?.ts ?? '';
        const bt = b.records[b.records.length - 1]?.ts ?? '';
        return bt.localeCompare(at);
    });
    return sessions;
}
function readRecords(sessionId) {
    const p = path.join(exports.LOG_DIR, `${sessionId}.jsonl`);
    if (!fs.existsSync(p))
        return [];
    const lines = fs.readFileSync(p, 'utf8').split('\n').filter(Boolean);
    const records = [];
    for (const line of lines) {
        try {
            records.push(JSON.parse(line));
        }
        catch {
            // skip a corrupt/partial line rather than fail the whole session
        }
    }
    return records;
}
/** One entry per file: oldest `before` vs newest `after`, so a file edited
 *  five times shows up once with the whole change. */
function collapseByFile(records) {
    const byFile = new Map();
    for (const r of records) {
        const prev = byFile.get(r.filePath);
        if (!prev) {
            byFile.set(r.filePath, { ...r, editCount: 1 });
            continue;
        }
        // keep prev.before (the original state) and prev's position in the list
        prev.after = r.after;
        prev.ts = r.ts;
        prev.toolName = r.toolName;
        prev.editCount = (prev.editCount ?? 1) + 1;
    }
    return [...byFile.values()].sort((a, b) => a.ts.localeCompare(b.ts));
}
function readMeta(sessionId) {
    const p = path.join(exports.LOG_DIR, `${sessionId}.meta.json`);
    if (!fs.existsSync(p))
        return {};
    try {
        return JSON.parse(fs.readFileSync(p, 'utf8'));
    }
    catch {
        return {};
    }
}
function clearLogs() {
    if (!fs.existsSync(exports.LOG_DIR))
        return;
    for (const f of fs.readdirSync(exports.LOG_DIR)) {
        fs.unlinkSync(path.join(exports.LOG_DIR, f));
    }
}
//# sourceMappingURL=diffLogStore.js.map