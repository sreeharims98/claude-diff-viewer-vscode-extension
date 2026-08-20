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

export interface Session {
  id: string;
  meta: SessionMeta;
  records: DiffRecord[];
}

export const LOG_DIR = path.join(os.homedir(), '.claude', 'diff-logs');

export function listSessions(): Session[] {
  if (!fs.existsSync(LOG_DIR)) return [];

  const files = fs.readdirSync(LOG_DIR);
  const sessionIds = new Set<string>();
  for (const f of files) {
    if (f.endsWith('.jsonl')) sessionIds.add(f.slice(0, -'.jsonl'.length));
    else if (f.endsWith('.meta.json')) sessionIds.add(f.slice(0, -'.meta.json'.length));
  }

  const sessions: Session[] = [];
  for (const id of sessionIds) {
    const records = collapseByFile(readRecords(id));
    if (records.length === 0) continue; // only show sessions that produced diffs
    sessions.push({ id, meta: readMeta(id), records });
  }

  sessions.sort((a, b) => {
    const at = a.records[a.records.length - 1]?.ts ?? '';
    const bt = b.records[b.records.length - 1]?.ts ?? '';
    return bt.localeCompare(at);
  });

  return sessions;
}

function readRecords(sessionId: string): DiffRecord[] {
  const p = path.join(LOG_DIR, `${sessionId}.jsonl`);
  if (!fs.existsSync(p)) return [];

  const lines = fs.readFileSync(p, 'utf8').split('\n').filter(Boolean);
  const records: DiffRecord[] = [];
  for (const line of lines) {
    try {
      records.push(JSON.parse(line));
    } catch {
      // skip a corrupt/partial line rather than fail the whole session
    }
  }
  return records;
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

export function clearLogs(): void {
  if (!fs.existsSync(LOG_DIR)) return;
  for (const f of fs.readdirSync(LOG_DIR)) {
    fs.unlinkSync(path.join(LOG_DIR, f));
  }
}
