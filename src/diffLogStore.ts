import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

export interface DiffRecord {
  ts: string;
  toolName: string;
  filePath: string;
  cwd: string | null;
  before: string | null;
  after: string | null;
  toolUseId: string | null;
  editCount?: number;
}

export interface SessionMeta {
  cwd?: string;
  projectName?: string;
  startedAt?: string;
  firstPrompt?: string;
  lastActiveAt?: string;
}

/** One user prompt and the edits it produced, as a slice of `Session.records`. */
export interface Turn {
  prompt: string | null;
  ts: string;
  start: number;
  count: number;
}

export interface Session {
  id: string;
  meta: SessionMeta;
  /** Every edit, oldest first, collapsed per file *within* a turn. */
  records: DiffRecord[];
  /** Oldest first. Always at least one entry when `records` is non-empty. */
  turns: Turn[];
}

export const LOG_DIR = path.join(os.homedir(), '.claude', 'diff-logs');

/** True when `p` is `root` or lives under it (case-insensitive on Windows). */
function isInside(root: string, p: string | null | undefined): boolean {
  if (!p) return false;
  const rel = path.relative(root, p);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * `roots` are the open workspace folders. A session belongs to a project when
 * it ran there, or when it edited a file there - a session started one level up
 * still counts if it touched the project. Pass nothing (or an empty list) to
 * list every recorded session.
 */
export function listSessions(roots?: string[]): Session[] {
  if (!fs.existsSync(LOG_DIR)) return [];

  const files = fs.readdirSync(LOG_DIR);
  const sessionIds = new Set<string>();
  for (const f of files) {
    if (f.endsWith('.jsonl')) sessionIds.add(f.slice(0, -'.jsonl'.length));
    else if (f.endsWith('.meta.json')) sessionIds.add(f.slice(0, -'.meta.json'.length));
  }

  const sessions: Session[] = [];
  for (const id of sessionIds) {
    const { records, turns } = readSession(id);
    if (records.length === 0) continue; // only show sessions that produced diffs
    const meta = readMeta(id);
    if (
      roots?.length &&
      !roots.some((r) => isInside(r, meta.cwd) || records.some((rec) => isInside(r, rec.filePath)))
    ) {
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

/** A turn marker line, written by the session-meta hook on each prompt. */
interface StoredPrompt {
  prompt: string;
  ts: string;
}

/** Stored line: a delta, plus a full base only when it can't be chained. */
interface StoredRecord extends Omit<DiffRecord, 'before' | 'after'> {
  base?: string | null;
  d?: [number, number, string];
  newFile?: boolean;
  before?: string | null; // pre-delta format, still readable
  after?: string | null;
}

/** Inverse of the hook's `delta()`: splice `ins` over `del` chars at `p`. */
export function applyDelta(base: string, [p, del, ins]: [number, number, string]): string {
  return base.slice(0, p) + ins + base.slice(p + del);
}

/**
 * Reads a session log into per-turn groups. Edits are collapsed per file
 * *inside* each turn, so a file touched in three turns shows up three times -
 * one entry per prompt - instead of once for the whole session. Logs written
 * before turn markers existed have no prompt lines: everything lands in a
 * single turn with a null prompt.
 */
function readSession(sessionId: string): { records: DiffRecord[]; turns: Turn[] } {
  const records: DiffRecord[] = [];
  const turns: Turn[] = [];

  for (const group of readRecords(sessionId)) {
    const collapsed = collapseByFile(group.records);
    if (collapsed.length === 0) continue; // a prompt that edited nothing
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

interface TurnGroup {
  prompt: string | null;
  ts: string | null;
  records: DiffRecord[];
}

function readRecords(sessionId: string): TurnGroup[] {
  const groups: TurnGroup[] = [{ prompt: null, ts: null, records: [] }];
  const p = path.join(LOG_DIR, `${sessionId}.jsonl`);
  if (!fs.existsSync(p)) return groups;

  const lines = fs.readFileSync(p, 'utf8').split('\n').filter(Boolean);
  const lastAfter = new Map<string, string>(); // per file, to rebuild chained bases
  for (const line of lines) {
    let s: StoredRecord | StoredPrompt;
    try {
      s = JSON.parse(line);
    } catch {
      continue; // skip a corrupt/partial line rather than fail the whole session
    }

    if ('prompt' in s) {
      groups.push({ prompt: s.prompt || null, ts: s.ts, records: [] });
      continue;
    }
    const records = groups[groups.length - 1].records;

    if (!s.d) {
      // pre-delta format: full before/after were stored inline
      const r = s as DiffRecord;
      records.push(r);
      if (r.after !== null) lastAfter.set(r.filePath, r.after);
      continue;
    }

    const base = s.base ?? lastAfter.get(s.filePath);
    if (base === undefined) continue; // chain broken (logs cleared mid-session)
    const after = applyDelta(base, s.d);
    lastAfter.set(s.filePath, after);
    records.push({ ...s, before: s.newFile ? null : base, after });
  }
  return groups;
}

/** One entry per file: oldest `before` vs newest `after`, so a file edited
 *  five times shows up once with the whole change. */
export function collapseByFile(records: DiffRecord[]): DiffRecord[] {
  const byFile = new Map<string, DiffRecord>();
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

function readMeta(sessionId: string): SessionMeta {
  const p = path.join(LOG_DIR, `${sessionId}.meta.json`);
  if (!fs.existsSync(p)) return {};
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return {};
  }
}

const CACHE_DIR = path.join(os.tmpdir(), 'claude-diff-cache');

export function clearLogs(): void {
  // The hook's cache holds each file's last logged content; deltas chain onto
  // it, so it has to go too or the next record chains onto a deleted record.
  fs.rmSync(CACHE_DIR, { recursive: true, force: true });

  if (!fs.existsSync(LOG_DIR)) return;
  for (const f of fs.readdirSync(LOG_DIR)) {
    fs.unlinkSync(path.join(LOG_DIR, f));
  }
}

export function deleteSession(sessionId: string): void {
  for (const f of [`${sessionId}.jsonl`, `${sessionId}.meta.json`]) {
    fs.rmSync(path.join(LOG_DIR, f), { force: true });
  }
  // Drop this session's chain cache too, so a still-running session starts a
  // fresh record with a full base instead of chaining onto deleted records.
  if (!fs.existsSync(CACHE_DIR)) return;
  for (const f of fs.readdirSync(CACHE_DIR)) {
    if (f.startsWith(`${sessionId}_`)) fs.rmSync(path.join(CACHE_DIR, f), { force: true });
  }
}
