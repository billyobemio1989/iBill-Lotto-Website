import React, { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Lock, Shuffle, TicketPlus } from 'lucide-react';
import {
  GAMES,
  GameId,
  PoolLockRecord,
  SYSTEM_12_COMBINATIONS,
  SYSTEM_12_COST_PHP,
  formatNumbers,
  formatPhp,
  padNumber,
} from '../../shared/lotto.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { apiFetch } from '../lib/api.ts';
import {
  createUserTicket,
  getFirestorePoolLock,
  saveFirestorePoolLock,
} from '../lib/firestoreApi.ts';
import { DisclaimerBanner, GameSelector, LottoBalls } from '../components/ui.tsx';

interface NumberWeightRow {
  number: number;
  countAll: number;
  countRecent: number;
  rateAll: number;
  rateRecent: number;
  weight: number;
}

interface GeneratePageProps {
  defaultManilaDate: string;
  onNavigateTickets: () => void;
}

function formatCountdown(lockedUntilIso: string, nowMs: number): string {
  const diff = Math.max(0, Date.parse(lockedUntilIso) - nowMs);
  const hours = Math.floor(diff / 3_600_000);
  const mins = Math.floor((diff % 3_600_000) / 60_000);
  const secs = Math.floor((diff % 60_000) / 1000);
  return `${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

export function GeneratePage({ defaultManilaDate, onNavigateTickets }: GeneratePageProps) {
  const { user, authReady, signIn } = useAuth();
  const [gameId, setGameId] = useState<GameId>('lotto642');
  const [weights, setWeights] = useState<NumberWeightRow[]>([]);
  const [drawCounts, setDrawCounts] = useState({ all: 0, recent: 0 });
  const [activeLock, setActiveLock] = useState<PoolLockRecord | null>(null);
  const [generating, setGenerating] = useState(false);
  const [savingTicket, setSavingTicket] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());

  // Tick countdown only while a lock is active
  useEffect(() => {
    if (!activeLock) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [activeLock]);

  const loadStatsAndLock = useCallback(async () => {
    setFeedback(null);
    try {
      const stats = await apiFetch<{
        drawCountAll: number;
        drawCountRecent: number;
        weights: NumberWeightRow[];
      }>(`/api/stats/${gameId}`);
      setWeights(stats.weights);
      setDrawCounts({ all: stats.drawCountAll, recent: stats.drawCountRecent });
    } catch {
      // ignore
    }

    if (!authReady || !user) {
      setActiveLock(null);
      return;
    }

    try {
      const res = await apiFetch<{ locks: PoolLockRecord[] }>('/api/generator/locks', {
        requireAuth: true,
      });
      const match = res.locks.find((l) => l.gameId === gameId) ?? null;
      if (match) {
        setActiveLock(match);
        return;
      }
    } catch {
      // fall through to Firestore lock check
    }

    const fsLock = await getFirestorePoolLock(user.uid, gameId);
    setActiveLock(fsLock);
  }, [gameId, authReady, user]);

  useEffect(() => {
    void loadStatsAndLock();
  }, [loadStatsAndLock]);

  const handleGenerate = async () => {
    if (!user) {
      await signIn();
      return;
    }
    setGenerating(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{
        pool: {
          shuffled: number[];
          sorted: number[];
          drawCountAll: number;
          drawCountRecent: number;
          attempts: number;
          lockedUntil: string;
          generatedAt: string;
          poolSignature: string;
        };
        lock: PoolLockRecord;
      }>('/api/generator/pool', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({ gameId }),
      });

      setActiveLock(res.lock);
      await saveFirestorePoolLock(user.uid, res.lock);
      setFeedback({
        type: 'ok',
        text: `Generated collision-free System 12 pool in ${res.pool.attempts} attempt(s). Locked for 24 hours.`,
      });
    } catch (err) {
      const maybeLock = (err as { payload?: { lock?: PoolLockRecord } })?.payload?.lock;
      if (maybeLock) setActiveLock(maybeLock);
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Generation failed.',
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveAsTicket = async () => {
    if (!user || !activeLock) return;
    setSavingTicket(true);
    setFeedback(null);
    try {
      await createUserTicket(user.uid, {
        gameId,
        targetDate: defaultManilaDate,
        numbers: activeLock.sortedNumbers,
        playType: 'system12',
        label: `System 12 pool (${defaultManilaDate})`,
      });
      setFeedback({
        type: 'ok',
        text: 'Saved System 12 pool to My Tickets.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not save ticket.',
      });
    } finally {
      setSavingTicket(false);
    }
  };

  const game = GAMES[gameId];
  const isLocked = activeLock !== null && Date.parse(activeLock.lockedUntil) > nowMs;
  const chartData = [...weights]
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 12)
    .map((w) => ({
      ball: padNumber(w.number),
      weight: Number(w.weight.toFixed(3)),
      all: w.countAll,
      recent: w.countRecent,
    }));

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1
          className="text-3xl font-bold tracking-tight text-zinc-50"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          System 12 pool generator
        </h1>
        <p className="text-sm text-zinc-400">
          Server-side weighted sampling without replacement using a cryptographically secure random source. One pool per game every 24 hours per signed-in account.
        </p>
      </div>

      <GameSelector value={gameId} onChange={setGameId} />

      {/* Explicit System 12 cost notice */}
      <div className="border border-amber-500/30 bg-amber-500/5 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-sm">
        <div className="text-amber-100">
          <span className="font-semibold text-amber-400">System 12 notice: </span>
          12 numbers is System 12 —{' '}
          <span className="font-mono tabular-nums font-semibold">
            {SYSTEM_12_COMBINATIONS.toLocaleString('en-US')}
          </span>{' '}
          combinations, about{' '}
          <span className="font-mono tabular-nums font-semibold">
            {formatPhp(SYSTEM_12_COST_PHP)}
          </span>{' '}
          at ₱25 per 6-number line.
        </div>
      </div>

      {/* Main generator panel */}
      <section className="border border-zinc-800 bg-zinc-900/40 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-zinc-100">{game.name}</h2>
            <p className="text-xs text-zinc-400 tabular-nums">
              {drawCounts.all.toLocaleString('en-US')} confirmed draws · last {drawCounts.recent} recent window · range 1–{game.maxNumber}
            </p>
          </div>
          {isLocked && activeLock && (
            <div className="text-xs text-amber-400 font-mono tabular-nums inline-flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              Unlocks in {formatCountdown(activeLock.lockedUntil, nowMs)}
            </div>
          )}
        </div>

        {feedback && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs ${
              feedback.type === 'ok'
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                : 'border-red-500/40 bg-red-500/10 text-red-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {isLocked && activeLock ? (
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="text-xs text-zinc-400">Shuffled draw pool (12 unique numbers)</div>
              <LottoBalls numbers={activeLock.shuffledNumbers} size="lg" />
            </div>
            <div className="pt-2 border-t border-zinc-800/80 space-y-1">
              <div className="text-xs text-zinc-500">Sorted line</div>
              <div className="text-sm sm:text-base font-mono text-zinc-200 tabular-nums break-words">
                {formatNumbers(activeLock.sortedNumbers)}
              </div>
            </div>
            <div className="text-xs text-zinc-500">
              No past confirmed 6-number winning set appears inside this 12-number pool.
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                disabled={savingTicket}
                onClick={() => void handleSaveAsTicket()}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-500 text-zinc-950 text-sm font-semibold hover:bg-amber-400 inline-flex items-center gap-2 cursor-pointer"
              >
                <TicketPlus className="w-4 h-4" aria-hidden="true" />
                {savingTicket ? 'Saving…' : 'Save to My Tickets'}
              </button>
              <button
                type="button"
                onClick={onNavigateTickets}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-zinc-700 text-zinc-200 text-sm hover:border-zinc-500 cursor-pointer"
              >
                View My Tickets
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-zinc-400 leading-relaxed max-w-2xl">
              When you generate a pool, the server blends all-time and last-100-draw smoothed frequencies, draws 12 unique numbers without replacement, and redraws automatically if any past confirmed winning set is completely inside the pool.
            </p>
            <button
              type="button"
              disabled={generating}
              onClick={() => void handleGenerate()}
              className="min-h-[48px] px-6 py-2.5 rounded-xl bg-amber-500 text-zinc-950 text-sm font-semibold hover:bg-amber-400 disabled:opacity-50 inline-flex items-center gap-2 cursor-pointer"
            >
              <Shuffle className="w-4 h-4" aria-hidden="true" />
              {user
                ? generating
                  ? 'Generating on server…'
                  : `Generate ${game.shortName} System 12 pool`
                : 'Sign in with Google to generate'}
            </button>
          </div>
        )}
      </section>

      {/* Formula & Top Weights chart */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="border border-zinc-800 bg-zinc-900/30 rounded-2xl p-5 space-y-3">
          <h3 className="text-base font-semibold text-zinc-100">Exact weighting formula</h3>
          <div className="font-mono text-xs text-amber-200/90 bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-1.5 overflow-x-auto">
            <div>p = 6 / {game.maxNumber} ({(6 / game.maxNumber).toFixed(4)})</div>
            <div>rate(window) = (timesSeen + 50p) / (draws + 50)</div>
            <div>weight = 0.5 × rate(all)/p + 0.5 × rate(last 100)/p</div>
          </div>
          <p className="text-xs text-zinc-400 leading-relaxed">
            The prior of 50 virtual draws shrinks noisy small-sample counts back toward the uniform baseline of <span className="font-mono text-zinc-200">1.000</span>. Remember: past frequency never alters future draw probability.
          </p>
        </div>

        <div className="border border-zinc-800 bg-zinc-900/30 rounded-2xl p-5 space-y-3">
          <h3 className="text-base font-semibold text-zinc-100">Top 12 relative weights</h3>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <XAxis dataKey="ball" tick={{ fill: '#a1a1aa', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis domain={[0.8, 'auto']} tick={{ fill: '#71717a', fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip
                  cursor={{ fill: 'rgba(245, 158, 11, 0.08)' }}
                  contentStyle={{
                    backgroundColor: '#18181b',
                    borderColor: '#3f3f46',
                    borderRadius: 10,
                    fontSize: 12,
                    color: '#f4f4f5',
                  }}
                />
                <ReferenceLine y={1} stroke="#52525b" strokeDasharray="3 3" />
                <Bar dataKey="weight" fill="#f59e0b" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      <DisclaimerBanner />
    </div>
  );
}
