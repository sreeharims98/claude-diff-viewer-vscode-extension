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
exports.applyDelta = applyDelta;
exports.collapseByFile = collapseByFile;
exports.clearLogs = clearLogs;
exports.deleteSession = deleteSession;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const os = __importStar(require("os"));
exports.LOG_DIR = path.join(os.homedir(), '.claude', 'diff-logs');
/** True when `p` is `root` or lives under it (case-insensitive on Windows). */
function isInside(root, p) {
    if (!p)
        return false;
    const rel = path.relative(root, p);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}
/**
 * `roots` are the open workspace folders. A session belongs to a project when
 * it ran there, or when it edited a file there - a session started one level up
 * still counts if it touched the project. Pass nothing (or an empty list) to
 * list every recorded session.
 */
function listSessions(roots) {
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
        const { records, turns } = readSession(id);
        if (records.length === 0)
            continue; // only show sessions that produced diffs
        const meta = readMeta(id);
        if (roots?.length &&
            !roots.some((r) => isInside(r, meta.cwd) || records.some((rec) => isInside(r, rec.filePath)))) {
            continue;
        }
        sessions.push({ id, meta, records, turns });
    }
    sessions.sort((a, b) => {
        const at = a.records[a.records.length - 1]?.ts ?? '';
        const bt = b.records[b.records.length - 1]?.ts ?? '';
        return bt.localeCompare(at);
    });
    return sessions;
}
/** Inverse of the hook's `delta()`: splice `ins` over `del` chars at `p`. */
function applyDelta(base, [p, del, ins]) {
    return base.slice(0, p) + ins + base.slice(p + del);
}
/**
 * Reads a session log into per-turn groups. Edits are collapsed per file
 * *inside* each turn, so a file touched in three turns shows up three times -
 * one entry per prompt - instead of once for the whole session. Logs written
 * before turn markers existed have no prompt lines: everything lands in a
 * single turn with a null prompt.
 */
function readSession(sessionId) {
    const records = [];
    const turns = [];
    for (const group of readRecords(sessionId)) {
        const collapsed = collapseByFile(group.records);
        if (collapsed.length === 0)
            continue; // a prompt that edited nothing
        turns.push({
            prompt: group.prompt,
            ts: group.ts ?? collapsed[0].ts,
            start: records.length,
            count: collapsed.length,
        });
        records.push(...collapsed);
    }
    return { records, turns };
}
function readRecords(sessionId) {
    const groups = [{ prompt: null, ts: null, records: [] }];
    const p = path.join(exports.LOG_DIR, `${sessionId}.jsonl`);
    if (!fs.existsSync(p))
        return groups;
    const lines = fs.readFileSync(p, 'utf8').split('\n').filter(Boolean);
    const lastAfter = new Map(); // per file, to rebuild chained bases
    for (const line of lines) {
        let s;
        try {
            s = JSON.parse(line);
        }
        catch {
            continue; // skip a corrupt/partial line rather than fail the whole session
        }
        if ('prompt' in s) {
            groups.push({ prompt: s.prompt || null, ts: s.ts, records: [] });
            continue;
        }
        const records = groups[groups.length - 1].records;
        if (!s.d) {
            // pre-delta format: full before/after were stored inline
            const r = s;
            records.push(r);
            if (r.after !== null)
                lastAfter.set(r.filePath, r.after);
            continue;
        }
        const base = s.base ?? lastAfter.get(s.filePath);
        if (base === undefined)
            continue; // chain broken (logs cleared mid-session)
        const after = applyDelta(base, s.d);
        lastAfter.set(s.filePath, after);
        records.push({ ...s, before: s.newFile ? null : base, after });
    }
    return groups;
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
const CACHE_DIR = path.join(os.tmpdir(), 'claude-diff-cache');
function clearLogs() {
    // The hook's cache holds each file's last logged content; deltas chain onto
    // it, so it has to go too or the next record chains onto a deleted record.
    fs.rmSync(CACHE_DIR, { recursive: true, force: true });
    if (!fs.existsSync(exports.LOG_DIR))
        return;
    for (const f of fs.readdirSync(exports.LOG_DIR)) {
        fs.unlinkSync(path.join(exports.LOG_DIR, f));
    }
}
function deleteSession(sessionId) {
    for (const f of [`${sessionId}.jsonl`, `${sessionId}.meta.json`]) {
        fs.rmSync(path.join(exports.LOG_DIR, f), { force: true });
    }
    // Drop this session's chain cache too, so a still-running session starts a
    // fresh record with a full base instead of chaining onto deleted records.
    if (!fs.existsSync(CACHE_DIR))
        return;
    for (const f of fs.readdirSync(CACHE_DIR)) {
        if (f.startsWith(`${sessionId}_`))
            fs.rmSync(path.join(CACHE_DIR, f), { force: true });
    }
}
//# sourceMappingURL=diffLogStore.js.map