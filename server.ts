import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { Request, Response } from 'express';
import { z } from 'zod';
import {
  DrawRecord,
  GAME_IDS,
  GAME_LIST,
  GAMES,
  GameId,
  PCSO_VERIFY_URL,
  SYSTEM_12_COMBINATIONS,
  SYSTEM_12_COST_PHP,
  enumerateIsoDates,
  getManilaDateParts,
  getScheduledGamesForDate,
  isDrawDayForGame,
  isGameId,
  parseIsoDate,
  validateNumbersForGame,
} from './shared/lotto.ts';
import { loadHistoricalCsvSummary } from './server/csvImporter.ts';
import { fetchGameResultFromGma } from './server/gmaFetcher.ts';
import { computeNumberWeights, generateSystem12Pool } from './server/generator.ts';
import { buildRandomComparisonPick, buildSuggestionsForGame } from './server/suggestions.ts';
import { ServerDrawsStore, ServerPoolLockStore } from './server/store.ts';
import {
  AuthedRequest,
  requireAdmin,
  requireAuth,
  requireSchedulerSecret,
} from './server/auth.ts';

const PORT = Number(process.env.PORT) || 3000;
const POOL_SIGNING_SECRET =
  process.env.POOL_SIGNING_SECRET && process.env.POOL_SIGNING_SECRET.length >= 16
    ? process.env.POOL_SIGNING_SECRET
    : crypto.randomBytes(32).toString('hex');

// Load historical CSV once at startup (deduplicated & chronologically sorted)
const csvSummary = loadHistoricalCsvSummary();
const drawsStore = new ServerDrawsStore();
const locksStore = new ServerPoolLockStore();

function getMergedConfirmedByGame(gameId: GameId): DrawRecord[] {
  const byDate = new Map<string, DrawRecord>();
  for (const d of csvSummary.drawsByGame[gameId]) {
    byDate.set(d.date, d);
  }
  for (const d of drawsStore.listAll()) {
    if (d.gameId === gameId && d.status === 'confirmed') {
      byDate.set(d.date, d);
    }
  }
  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

function getAllMergedDrawsDesc(): DrawRecord[] {
  const byId = new Map<string, DrawRecord>();
  for (const d of csvSummary.allDrawsSortedDesc) {
    byId.set(d.id, d);
  }
  for (const d of drawsStore.listAll()) {
    byId.set(d.id, d);
  }
  return Array.from(byId.values()).sort((a, b) => {
    const cmp = b.date.localeCompare(a.date);
    return cmp !== 0 ? cmp : a.gameId.localeCompare(b.gameId);
  });
}

function hasExistingConfirmed(gameId: GameId, date: string): DrawRecord | null {
  const serverRec = drawsStore.get(gameId, date);
  if (serverRec && serverRec.status === 'confirmed') return serverRec;
  const csvMatch = csvSummary.drawsByGame[gameId].find((d) => d.date === date);
  return csvMatch ?? null;
}

const FetchNowSchema = z.object({
  date: z.string().optional(),
  gameId: z.string().optional(),
  forceRefetchPending: z.boolean().optional(),
});

const BackfillSchema = z.object({
  startDate: z.string(),
  endDate: z.string(),
  gameId: z.string().optional(),
});

const ManualResultSchema = z.object({
  gameId: z.string(),
  date: z.string(),
  numbers: z.array(z.number().int()).length(6),
  confirmNow: z.boolean().optional(),
  confirmOverwrite: z.boolean().optional(),
  note: z.string().max(240).optional(),
});

const ConfirmResultSchema = z.object({
  gameId: z.string(),
  date: z.string(),
  drawOrder: z.array(z.number().int()).length(6).optional(),
  confirmOverwrite: z.boolean().optional(),
  note: z.string().max(240).optional(),
});

const GeneratePoolSchema = z.object({
  gameId: z.string(),
});

const ValidateTicketSchema = z.object({
  gameId: z.string(),
  targetDate: z.string(),
  numbers: z.array(z.number().int()),
  playType: z.enum(['standard6', 'system12']),
});

async function runScheduledFetchForDate(
  isoDate: string,
  targetGameId?: GameId,
  options: { forceRefetch?: boolean; autoConfirm?: boolean } = {}
) {
  const autoConfirm = options.autoConfirm ?? true;
  const forceRefetch = options.forceRefetch ?? false;

  const gamesToRun = targetGameId
    ? isDrawDayForGame(targetGameId, isoDate)
      ? [GAMES[targetGameId]]
      : []
    : getScheduledGamesForDate(isoDate);

  const results: Array<{
    gameId: GameId;
    date: string;
    action: 'skipped_confirmed' | 'skipped_pending' | 'fetched_confirmed' | 'fetched_pending' | 'no_result' | 'error';
    reason?: string;
    record?: DrawRecord;
    attempts: unknown[];
  }> = [];

  for (const game of gamesToRun) {
    const confirmed = hasExistingConfirmed(game.id, isoDate);
    if (confirmed) {
      results.push({
        gameId: game.id,
        date: isoDate,
        action: 'skipped_confirmed',
        reason: 'Confirmed result already exists.',
        record: confirmed,
        attempts: [],
      });
      continue;
    }

    const existing = drawsStore.get(game.id, isoDate);
    // If an older pending record exists and autoConfirm is on, confirm it directly when valid
    if (existing && existing.status === 'pending' && autoConfirm && existing.drawOrder.length === 6) {
      const upgraded: DrawRecord = {
        ...existing,
        status: 'confirmed',
        confirmedAt: new Date().toISOString(),
        confirmedBy: 'auto_gma_fetcher',
      };
      const saved = drawsStore.saveAdminConfirmed(upgraded, false);
      results.push({
        gameId: game.id,
        date: isoDate,
        action: saved.saved ? 'fetched_confirmed' : 'skipped_confirmed',
        reason: saved.reason ?? 'Upgraded pending result to confirmed.',
        record: saved.record,
        attempts: [],
      });
      continue;
    }
    if (existing && existing.status === 'pending' && !forceRefetch) {
      results.push({
        gameId: game.id,
        date: isoDate,
        action: 'skipped_pending',
        reason: 'Pending fetched result already stored.',
        record: existing,
        attempts: [],
      });
      continue;
    }

    const outcome = await fetchGameResultFromGma(game.id, isoDate);
    if (outcome.ok && outcome.record) {
      const recordToSave: DrawRecord = autoConfirm
        ? {
            ...outcome.record,
            status: 'confirmed',
            confirmedAt: outcome.fetchedAt,
            confirmedBy: 'auto_gma_fetcher',
          }
        : outcome.record;

      const saved = autoConfirm
        ? drawsStore.saveAdminConfirmed(recordToSave, false)
        : drawsStore.saveFetched(recordToSave);
      results.push({
        gameId: game.id,
        date: isoDate,
        action: saved.saved
          ? autoConfirm
            ? 'fetched_confirmed'
            : 'fetched_pending'
          : 'skipped_confirmed',
        reason: saved.reason,
        record: saved.record,
        attempts: outcome.attempts,
      });
    } else if (outcome.status === 'no_result') {
      const noResRecord: DrawRecord = {
        id: `${game.id}_${isoDate}`,
        gameId: game.id,
        date: isoDate,
        drawOrder: [],
        sorted: [],
        status: 'no_result',
        source: 'gma_daily',
        sourceUrl: outcome.attempts[outcome.attempts.length - 1]?.url || 'https://www.gmanetwork.com/news/lotto/',
        fetchedAt: outcome.fetchedAt,
        note: outcome.reason,
      };
      drawsStore.saveFetched(noResRecord);
      results.push({
        gameId: game.id,
        date: isoDate,
        action: 'no_result',
        reason: outcome.reason,
        record: noResRecord,
        attempts: outcome.attempts,
      });
    } else {
      results.push({
        gameId: game.id,
        date: isoDate,
        action: 'error',
        reason: outcome.reason,
        attempts: outcome.attempts,
      });
    }
  }

  return results;
}

function getRecentManilaDates(daysBack: number): string[] {
  const manila = getManilaDateParts();
  const parsed = parseIsoDate(manila.isoDate);
  if (!parsed) return [manila.isoDate];
  const baseMs = Date.UTC(parsed.year, parsed.month - 1, parsed.day);
  const out: string[] = [];
  for (let i = daysBack; i >= 0; i--) {
    const dt = new Date(baseMs - i * 86_400_000);
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dt.getUTCDate()).padStart(2, '0');
    out.push(`${y}-${m}-${d}`);
  }
  return out;
}

let autoFetchInFlight = false;
let lastCatchUpAtMs = 0;
let lastTodayFetchAtMs = 0;

async function runAutoFetchCycle(includeBackfillCatchUp = false): Promise<void> {
  if (autoFetchInFlight) return;
  autoFetchInFlight = true;
  try {
    const manila = getManilaDateParts();
    const nowMs = Date.now();
    const datesToCheck: string[] = [];

    if (includeBackfillCatchUp || nowMs - lastCatchUpAtMs >= 60 * 60_000) {
      lastCatchUpAtMs = nowMs;
      // Check past 3 days for any missed draws (excluding today if before 9:15 PM Manila)
      const recent = getRecentManilaDates(3);
      for (const dt of recent) {
        if (dt === manila.isoDate) {
          const pastDrawRelease = manila.hour > 21 || (manila.hour === 21 && manila.minute >= 15);
          if (pastDrawRelease) datesToCheck.push(dt);
        } else {
          datesToCheck.push(dt);
        }
      }
    } else {
      // During post-draw window (9:15 PM - 11:59 PM Manila), retry today's unconfirmed games every 10 minutes
      const inPostDrawWindow =
        (manila.hour === 21 && manila.minute >= 15) || manila.hour >= 22;
      if (inPostDrawWindow && nowMs - lastTodayFetchAtMs >= 10 * 60_000) {
        lastTodayFetchAtMs = nowMs;
        datesToCheck.push(manila.isoDate);
      }
    }

    for (const dt of datesToCheck) {
      const outcomes = await runScheduledFetchForDate(dt, undefined, { autoConfirm: true });
      for (const o of outcomes) {
        if (o.action === 'fetched_confirmed') {
          console.log(`[auto-fetch] Confirmed ${o.gameId} for ${o.date}`);
        }
      }
    }
  } catch (err) {
    console.warn('[auto-fetch] Cycle error:', err instanceof Error ? err.message : String(err));
  } finally {
    autoFetchInFlight = false;
  }
}

function startAutoFetchScheduler(): void {
  // Non-blocking startup catch-up (e.g. picks up recent draws published before server boot)
  setTimeout(() => {
    void runAutoFetchCycle(true);
  }, 1500);

  // Check every 5 minutes in Manila time (post-draw retries + hourly catch-up)
  const timer = setInterval(() => {
    void runAutoFetchCycle(false);
  }, 5 * 60_000);
  timer.unref();
}

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  app.use((_, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, time: new Date().toISOString() });
  });

  // Public overview: Manila time, today's games, latest confirmed result per game, CSV stats
  app.get('/api/overview', (_req: Request, res: Response) => {
    const manila = getManilaDateParts();
    const todaysGames = getScheduledGamesForDate(manila.isoDate);
    const latestConfirmed: Record<string, DrawRecord | null> = {};
    const pendingByToday: Record<string, DrawRecord | null> = {};

    for (const game of GAME_LIST) {
      const confirmed = getMergedConfirmedByGame(game.id);
      latestConfirmed[game.id] = confirmed[confirmed.length - 1] ?? null;
      const todayRec = drawsStore.get(game.id, manila.isoDate);
      pendingByToday[game.id] = todayRec && todayRec.status === 'pending' ? todayRec : null;
    }

    const pendingCount = drawsStore.listAll().filter((d) => d.status === 'pending').length;

    res.json({
      manila,
      pcsoVerifyUrl: PCSO_VERIFY_URL,
      todaysGames,
      latestConfirmed,
      pendingByToday,
      pendingCount,
      csvSummary: {
        totalRows: csvSummary.totalRows,
        importedRows: csvSummary.importedRows,
        duplicateRowsSkipped: csvSummary.duplicateRowsSkipped,
        invalidRowsSkipped: csvSummary.invalidRowsSkipped,
        byGame: csvSummary.byGame,
        importedAt: csvSummary.importedAt,
      },
      system12: {
        combinations: SYSTEM_12_COMBINATIONS,
        costPhp: SYSTEM_12_COST_PHP,
      },
    });
  });

  // Public results query (default confirmed only; admin can view pending/no_result)
  app.get('/api/results', (req: Request, res: Response) => {
    const gameParam = typeof req.query.gameId === 'string' ? req.query.gameId : '';
    const statusParam = typeof req.query.status === 'string' ? req.query.status : 'confirmed';
    const limitParam = Math.min(Math.max(Number(req.query.limit) || 50, 1), 250);

    if (gameParam && gameParam !== 'all' && !isGameId(gameParam)) {
      res.status(400).json({ error: 'Invalid gameId.' });
      return;
    }

    const all = getAllMergedDrawsDesc();
    const filtered = all.filter((d) => {
      if (gameParam && gameParam !== 'all' && d.gameId !== gameParam) return false;
      if (statusParam === 'all') return true;
      return d.status === statusParam;
    });

    res.json({
      total: filtered.length,
      draws: filtered.slice(0, limitParam),
    });
  });

  // Public frequency stats + exact weights formula for a game
  app.get('/api/stats/:gameId', (req: Request, res: Response) => {
    const gameId = req.params.gameId;
    if (!isGameId(gameId)) {
      res.status(400).json({ error: 'Invalid gameId.' });
      return;
    }
    const confirmed = getMergedConfirmedByGame(gameId);
    const { weights, drawCountAll, drawCountRecent } = computeNumberWeights(gameId, confirmed);
    res.json({
      gameId,
      drawCountAll,
      drawCountRecent,
      latestDate: confirmed[confirmed.length - 1]?.date ?? null,
      weights,
    });
  });

  // Public AI Suggestions (pure statistical blend — NO LLM)
  app.get('/api/suggestions', (req: Request, res: Response) => {
    const manila = getManilaDateParts();
    const gameParam = typeof req.query.gameId === 'string' ? req.query.gameId : '';
    const targetGames: GameId[] =
      gameParam && isGameId(gameParam)
        ? [gameParam]
        : getScheduledGamesForDate(manila.isoDate).map((g) => g.id);

    const suggestions = targetGames.map((gid) => {
      const confirmed = getMergedConfirmedByGame(gid);
      return buildSuggestionsForGame(gid, confirmed);
    });

    res.json({
      manilaDate: manila.isoDate,
      scheduledGameIds: getScheduledGamesForDate(manila.isoDate).map((g) => g.id),
      suggestions,
    });
  });

  app.get('/api/suggestions/random/:gameId', (req: Request, res: Response) => {
    const gameId = req.params.gameId;
    if (!isGameId(gameId)) {
      res.status(400).json({ error: 'Invalid gameId.' });
      return;
    }
    res.json({
      gameId,
      numbers: buildRandomComparisonPick(gameId),
    });
  });

  // Signed-in user: fetch active 24h locks
  app.get('/api/generator/locks', requireAuth, (req: AuthedRequest, res: Response) => {
    const uid = req.user!.uid;
    res.json({
      locks: locksStore.getAllActiveLocksForUser(uid),
    });
  });

  // Signed-in user: server-only System 12 pool generator with 24h lock
  app.post('/api/generator/pool', requireAuth, (req: AuthedRequest, res: Response) => {
    const parsed = GeneratePoolSchema.safeParse(req.body);
    if (!parsed.success || !isGameId(parsed.data.gameId)) {
      res.status(400).json({ error: 'Please select a valid PCSO game.' });
      return;
    }

    const uid = req.user!.uid;
    const gameId = parsed.data.gameId;
    const existingLock = locksStore.getActiveLock(uid, gameId);
    if (existingLock) {
      res.status(429).json({
        error: `You already generated a ${GAMES[gameId].name} pool within the last 24 hours.`,
        lock: existingLock,
      });
      return;
    }

    const confirmed = getMergedConfirmedByGame(gameId);
    const pool = generateSystem12Pool(gameId, confirmed, {
      userId: uid,
      signingSecret: POOL_SIGNING_SECRET,
    });

    const lock = locksStore.acquireLock(uid, gameId, {
      generatedAt: pool.generatedAt,
      shuffledNumbers: pool.shuffled,
      sortedNumbers: pool.sorted,
      poolSignature: pool.poolSignature,
      drawCountAll: pool.drawCountAll,
      drawCountRecent: pool.drawCountRecent,
      attempts: pool.attempts,
    });

    res.json({
      pool: {
        ...pool,
        lockedUntil: lock.lockedUntil,
      },
      lock,
      system12Notice: `12 numbers is System 12: ${SYSTEM_12_COMBINATIONS.toLocaleString('en-PH')} combinations, about ₱${SYSTEM_12_COST_PHP.toLocaleString('en-PH')}.`,
    });
  });

  // Server-side ticket validator
  app.post('/api/validate-ticket', requireAuth, (req: AuthedRequest, res: Response) => {
    const parsed = ValidateTicketSchema.safeParse(req.body);
    if (!parsed.success || !isGameId(parsed.data.gameId)) {
      res.status(400).json({ error: 'Invalid ticket payload.' });
      return;
    }
    const { gameId, targetDate, numbers, playType } = parsed.data;
    if (!parseIsoDate(targetDate)) {
      res.status(400).json({ error: 'Invalid target draw date (YYYY-MM-DD).' });
      return;
    }
    const expectedCount = playType === 'system12' ? 12 : 6;
    const check = validateNumbersForGame(numbers, gameId, expectedCount);
    if (!check.ok) {
      res.status(400).json({ error: check.reason });
      return;
    }
    res.json({
      valid: true,
      gameId,
      targetDate,
      sorted: check.sorted,
      isDrawDay: isDrawDayForGame(gameId, targetDate),
    });
  });

  // Protected Cloud Scheduler endpoint (9:30, 10:30, 11:30 PM Asia/Manila)
  app.post('/api/cron/fetch-scheduled', requireSchedulerSecret, async (req: Request, res: Response) => {
    const manila = getManilaDateParts();
    const rawDate = typeof req.body?.date === 'string' ? req.body.date : manila.isoDate;
    if (!parseIsoDate(rawDate)) {
      res.status(400).json({ error: 'Invalid date format. Expected YYYY-MM-DD.' });
      return;
    }
    const outcomes = await runScheduledFetchForDate(rawDate);
    res.json({
      date: rawDate,
      manilaTime: manila.formattedTime,
      outcomes,
    });
  });

  // Admin: list pending / no_result / recent server-fetched records
  app.get('/api/admin/queue', requireAdmin, (_req: AuthedRequest, res: Response) => {
    const serverRecords = drawsStore.listAll();
    const manila = getManilaDateParts();
    res.json({
      manila,
      pcsoVerifyUrl: PCSO_VERIFY_URL,
      pending: serverRecords.filter((r) => r.status === 'pending'),
      noResult: serverRecords.filter((r) => r.status === 'no_result').slice(0, 30),
      confirmedRecent: serverRecords.filter((r) => r.status === 'confirmed').slice(0, 30),
    });
  });

  // Admin: "Fetch now" button
  app.post('/api/admin/fetch-now', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = FetchNowSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid fetch request parameters.' });
      return;
    }
    const manila = getManilaDateParts();
    const targetDate = parsed.data.date || manila.isoDate;
    if (!parseIsoDate(targetDate)) {
      res.status(400).json({ error: 'Invalid date format. Expected YYYY-MM-DD.' });
      return;
    }
    let gameId: GameId | undefined;
    if (parsed.data.gameId && parsed.data.gameId !== 'all') {
      if (!isGameId(parsed.data.gameId)) {
        res.status(400).json({ error: 'Invalid gameId.' });
        return;
      }
      gameId = parsed.data.gameId;
    }

    const outcomes = await runScheduledFetchForDate(targetDate, gameId, {
      forceRefetch: parsed.data.forceRefetchPending ?? true,
      autoConfirm: true,
    });
    res.json({ date: targetDate, outcomes });
  });

  // Admin: Backfill missing dates (max 14 days per batch)
  app.post('/api/admin/backfill', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = BackfillSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide valid startDate and endDate (YYYY-MM-DD).' });
      return;
    }
    const dates = enumerateIsoDates(parsed.data.startDate, parsed.data.endDate, 14);
    if (dates.length === 0) {
      res.status(400).json({ error: 'Invalid date range or end date precedes start date.' });
      return;
    }
    let gameId: GameId | undefined;
    if (parsed.data.gameId && parsed.data.gameId !== 'all') {
      if (!isGameId(parsed.data.gameId)) {
        res.status(400).json({ error: 'Invalid gameId.' });
        return;
      }
      gameId = parsed.data.gameId;
    }

    const summary: Array<{ date: string; outcomes: unknown[] }> = [];
    for (const dt of dates) {
      const outcomes = await runScheduledFetchForDate(dt, gameId, {
        forceRefetch: false,
        autoConfirm: true,
      });
      if (outcomes.length > 0) {
        summary.push({ date: dt, outcomes });
      }
    }
    res.json({ datesScanned: dates.length, summary });
  });

  // Admin: Manual result entry
  app.post('/api/admin/manual-result', requireAdmin, (req: AuthedRequest, res: Response) => {
    const parsed = ManualResultSchema.safeParse(req.body);
    if (!parsed.success || !isGameId(parsed.data.gameId)) {
      res.status(400).json({ error: 'Invalid manual result payload.' });
      return;
    }
    const { gameId, date, numbers, confirmNow, confirmOverwrite, note } = parsed.data;
    if (!parseIsoDate(date)) {
      res.status(400).json({ error: 'Invalid date format. Expected YYYY-MM-DD.' });
      return;
    }
    const validated = validateNumbersForGame(numbers, gameId, 6);
    if (!validated.ok) {
      res.status(400).json({ error: validated.reason });
      return;
    }

    const nowIso = new Date().toISOString();
    const record: DrawRecord = {
      id: `${gameId}_${date}`,
      gameId,
      date,
      drawOrder: validated.drawOrder,
      sorted: validated.sorted,
      status: confirmNow ? 'confirmed' : 'pending',
      source: 'manual',
      sourceUrl: PCSO_VERIFY_URL,
      fetchedAt: nowIso,
      ...(confirmNow
        ? { confirmedAt: nowIso, confirmedBy: req.user?.email || req.user?.uid }
        : {}),
      ...(note ? { note: note.trim() } : {}),
    };

    const existingCsv = csvSummary.drawsByGame[gameId].find((d) => d.date === date);
    if (existingCsv && !confirmOverwrite) {
      res.status(409).json({
        error: `A confirmed historical CSV draw already exists for ${GAMES[gameId].name} on ${date}. Check "Replace existing confirmed result" to override.`,
      });
      return;
    }

    const result = confirmNow
      ? drawsStore.saveAdminConfirmed(record, Boolean(confirmOverwrite))
      : drawsStore.saveFetched(record);

    if (!result.saved) {
      res.status(409).json({ error: result.reason, record: result.record });
      return;
    }

    res.json({ record: result.record });
  });

  // Admin: Confirm a pending result
  app.post('/api/admin/confirm-result', requireAdmin, (req: AuthedRequest, res: Response) => {
    const parsed = ConfirmResultSchema.safeParse(req.body);
    if (!parsed.success || !isGameId(parsed.data.gameId)) {
      res.status(400).json({ error: 'Invalid confirmation payload.' });
      return;
    }
    const { gameId, date, drawOrder, confirmOverwrite, note } = parsed.data;
    const existing = drawsStore.get(gameId, date);
    if (!existing && !drawOrder) {
      res.status(404).json({ error: `No pending record found for ${GAMES[gameId].name} on ${date}.` });
      return;
    }

    const finalNumbers = drawOrder ?? existing!.drawOrder;
    const validated = validateNumbersForGame(finalNumbers, gameId, 6);
    if (!validated.ok) {
      res.status(400).json({ error: validated.reason });
      return;
    }

    const nowIso = new Date().toISOString();
    const record: DrawRecord = {
      id: `${gameId}_${date}`,
      gameId,
      date,
      drawOrder: validated.drawOrder,
      sorted: validated.sorted,
      status: 'confirmed',
      source: existing?.source ?? 'manual',
      sourceUrl: existing?.sourceUrl ?? PCSO_VERIFY_URL,
      fetchedAt: existing?.fetchedAt ?? nowIso,
      confirmedAt: nowIso,
      confirmedBy: req.user?.email || req.user?.uid,
      ...(note ? { note: note.trim() } : existing?.note ? { note: existing.note } : {}),
    };

    const saved = drawsStore.saveAdminConfirmed(record, Boolean(confirmOverwrite));
    if (!saved.saved) {
      res.status(409).json({ error: saved.reason, record: saved.record });
      return;
    }
    res.json({ record: saved.record });
  });

  // Unknown API route returns JSON 404
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}

async function startServer() {
  const app = createApp();

  if (process.env.NODE_ENV !== 'production') {
    if (process.env.DISABLE_HMR === undefined) {
      process.env.DISABLE_HMR = 'true';
    }
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      plugins: [
        {
          name: 'noop-vite-ws-when-hmr-disabled',
          enforce: 'post',
          transform(code, id) {
            if (id.includes('/vite/dist/client/client.mjs')) {
              const patched = code.replaceAll('await wsTransport.connect(handlers);', 'return;');
              if (patched !== code) {
                return { code: patched, map: null };
              }
            }
            return null;
          },
        },
      ],
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `iBill Lotto server listening on http://localhost:${PORT} (loaded ${csvSummary.importedRows} historical draws, ${csvSummary.duplicateRowsSkipped} duplicates skipped)`
    );
    startAutoFetchScheduler();
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
