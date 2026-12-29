import fs from 'node:fs';
import path from 'node:path';
import { DrawRecord, GameId, POOL_LOCK_MS, PoolLockRecord } from '../shared/lotto.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DRAWS_FILE = path.join(DATA_DIR, 'draws-store.json');
const LOCKS_FILE = path.join(DATA_DIR, 'locks-store.json');

function ensureParentDir(filePath: string): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  ensureParentDir(filePath);
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

/**
 * Stores server-fetched pending/confirmed/no_result records indexed by `${gameId}_${date}`.
 * Never silently overwrites a confirmed record.
 */
export class ServerDrawsStore {
  private map: Record<string, DrawRecord>;
  private readonly filePath: string;

  constructor(filePath: string = DRAWS_FILE) {
    this.filePath = filePath;
    this.map = readJsonSafe<Record<string, DrawRecord>>(this.filePath, {});
  }

  get(gameId: GameId, date: string): DrawRecord | null {
    return this.map[`${gameId}_${date}`] ?? null;
  }

  listAll(): DrawRecord[] {
    return Object.values(this.map).sort((a, b) => {
      const cmp = b.date.localeCompare(a.date);
      return cmp !== 0 ? cmp : a.gameId.localeCompare(b.gameId);
    });
  }

  saveFetched(
    record: DrawRecord
  ): { saved: boolean; reason?: string; record: DrawRecord } {
    const existing = this.map[record.id];
    if (existing && existing.status === 'confirmed') {
      return {
        saved: false,
        reason: `Confirmed result already exists for ${record.gameId} on ${record.date}. Confirmed results are never overwritten silently.`,
        record: existing,
      };
    }
    this.map[record.id] = record;
    writeJsonAtomic(this.filePath, this.map);
    return { saved: true, record };
  }

  saveAdminConfirmed(
    record: DrawRecord,
    allowOverwriteConfirmed: boolean
  ): { saved: boolean; reason?: string; record: DrawRecord } {
    const existing = this.map[record.id];
    if (existing && existing.status === 'confirmed' && !allowOverwriteConfirmed) {
      return {
        saved: false,
        reason: `Confirmed result already exists for ${record.gameId} on ${record.date}. Confirm explicit overwrite to replace.`,
        record: existing,
      };
    }
    this.map[record.id] = record;
    writeJsonAtomic(this.filePath, this.map);
    return { saved: true, record };
  }

  deletePending(gameId: GameId, date: string): boolean {
    const key = `${gameId}_${date}`;
    const existing = this.map[key];
    if (!existing || existing.status === 'confirmed') return false;
    delete this.map[key];
    writeJsonAtomic(this.filePath, this.map);
    return true;
  }
}

/**
 * Server-enforced 24-hour generation lock store keyed by `${userId}:${gameId}`.
 */
export class ServerPoolLockStore {
  private map: Record<string, PoolLockRecord>;
  private readonly filePath: string;

  constructor(filePath: string = LOCKS_FILE) {
    this.filePath = filePath;
    this.map = readJsonSafe<Record<string, PoolLockRecord>>(this.filePath, {});
  }

  private key(userId: string, gameId: GameId): string {
    return `${userId}:${gameId}`;
  }

  getActiveLock(userId: string, gameId: GameId, nowMs: number = Date.now()): PoolLockRecord | null {
    const record = this.map[this.key(userId, gameId)];
    if (!record) return null;
    const untilMs = Date.parse(record.lockedUntil);
    if (!Number.isFinite(untilMs) || nowMs >= untilMs) {
      return null;
    }
    return record;
  }

  getAllActiveLocksForUser(userId: string, nowMs: number = Date.now()): PoolLockRecord[] {
    const out: PoolLockRecord[] = [];
    for (const [k, rec] of Object.entries(this.map)) {
      if (!k.startsWith(`${userId}:`)) continue;
      const untilMs = Date.parse(rec.lockedUntil);
      if (Number.isFinite(untilMs) && nowMs < untilMs) {
        out.push(rec);
      }
    }
    return out;
  }

  acquireLock(
    userId: string,
    gameId: GameId,
    data: Omit<PoolLockRecord, 'userId' | 'gameId' | 'lockedUntil'>,
    nowMs: number = Date.now()
  ): PoolLockRecord {
    const record: PoolLockRecord = {
      userId,
      gameId,
      generatedAt: data.generatedAt,
      lockedUntil: new Date(nowMs + POOL_LOCK_MS).toISOString(),
      shuffledNumbers: data.shuffledNumbers,
      sortedNumbers: data.sortedNumbers,
      poolSignature: data.poolSignature,
      drawCountAll: data.drawCountAll,
      drawCountRecent: data.drawCountRecent,
      attempts: data.attempts,
    };
    this.map[this.key(userId, gameId)] = record;
    writeJsonAtomic(this.filePath, this.map);
    return record;
  }

  /** Helper strictly for unit tests (never exposed on HTTP). */
  clearForTest(userId: string, gameId: GameId): void {
    delete this.map[this.key(userId, gameId)];
  }
}
