import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  DrawRecord,
  GAME_LIST,
  GAMES,
  GameId,
  PCSO_VERIFY_URL,
  buildShortDate,
  formatNumbers,
} from '../../shared/lotto.ts';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { saveDrawToFirestore } from '../lib/firestoreApi.ts';
import { DisclaimerBanner, EmptyNotice, GameSelector, LottoBalls } from '../components/ui.tsx';

interface ResultsPageProps {
  defaultManilaDate: string;
  onDataChanged: () => void;
}

interface AdminQueueResponse {
  pending: DrawRecord[];
  noResult: DrawRecord[];
  confirmedRecent: DrawRecord[];
}

export function ResultsPage({ defaultManilaDate, onDataChanged }: ResultsPageProps) {
  const { isAdmin, user } = useAuth();
  const [gameFilter, setGameFilter] = useState<GameId | 'all'>('all');
  const [draws, setDraws] = useState<DrawRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Admin state
  const [adminOpen, setAdminOpen] = useState(false);
  const [queue, setQueue] = useState<AdminQueueResponse | null>(null);
  const [fetchDate, setFetchDate] = useState(defaultManilaDate);
  const [fetchGame, setFetchGame] = useState<GameId | 'all'>('all');
  const [backfillStart, setBackfillStart] = useState(defaultManilaDate);
  const [backfillEnd, setBackfillEnd] = useState(defaultManilaDate);
  const [manualGame, setManualGame] = useState<GameId>('lotto642');
  const [manualDate, setManualDate] = useState(defaultManilaDate);
  const [manualNums, setManualNums] = useState('');
  const [manualOverwrite, setManualOverwrite] = useState(false);
  const [manualConfirmNow, setManualConfirmNow] = useState(false);
  const [adminBusy, setAdminBusy] = useState(false);
  const [adminMsg, setAdminMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadResults = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        status: 'confirmed',
        limit: '60',
      });
      if (gameFilter !== 'all') qs.set('gameId', gameFilter);
      const res = await apiFetch<{ total: number; draws: DrawRecord[] }>(
        `/api/results?${qs.toString()}`
      );
      setDraws(res.draws);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load results.');
    } finally {
      setLoading(false);
    }
  }, [gameFilter]);

  const loadAdminQueue = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const data = await apiFetch<AdminQueueResponse>('/api/admin/queue', { requireAuth: true });
      setQueue(data);
    } catch {
      // ignore if session expired
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadResults();
  }, [loadResults]);

  useEffect(() => {
    if (isAdmin && adminOpen) {
      void loadAdminQueue();
    }
  }, [isAdmin, adminOpen, loadAdminQueue]);

  const handleFetchNow = async () => {
    setAdminBusy(true);
    setAdminMsg(null);
    try {
      const res = await apiFetch<{
        outcomes: Array<{
          gameId: GameId;
          action: string;
          reason?: string;
          record?: DrawRecord;
        }>;
      }>('/api/admin/fetch-now', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          date: fetchDate,
          gameId: fetchGame,
          forceRefetchPending: true,
        }),
      });
      // Sync fetched pending/no_result docs to Firestore for durability
      for (const item of res.outcomes) {
        if (item.record && (item.action === 'fetched_pending' || item.action === 'no_result')) {
          try {
            await saveDrawToFirestore(item.record);
          } catch {
            // server store still holds record
          }
        }
      }
      const summaryText = res.outcomes.length
        ? res.outcomes
            .map((o) => `${GAMES[o.gameId].shortName}: ${o.action}${o.reason ? ` (${o.reason})` : ''}`)
            .join(' · ')
        : 'No games are scheduled on that date.';
      setAdminMsg({ type: 'ok', text: summaryText });
      await loadAdminQueue();
      onDataChanged();
    } catch (err) {
      setAdminMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Fetch failed.',
      });
    } finally {
      setAdminBusy(false);
    }
  };

  const handleBackfill = async () => {
    setAdminBusy(true);
    setAdminMsg(null);
    try {
      const res = await apiFetch<{
        datesScanned: number;
        summary: Array<{ date: string; outcomes: Array<{ gameId: GameId; action: string; record?: DrawRecord }> }>;
      }>('/api/admin/backfill', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          startDate: backfillStart,
          endDate: backfillEnd,
          gameId: fetchGame,
        }),
      });
      let fetchedCount = 0;
      for (const day of res.summary) {
        for (const o of day.outcomes) {
          if (o.action === 'fetched_pending' && o.record) {
            fetchedCount++;
            try {
              await saveDrawToFirestore(o.record);
            } catch {
              // ignore non-fatal sync error
            }
          }
        }
      }
      setAdminMsg({
        type: 'ok',
        text: `Scanned ${res.datesScanned} date(s). Saved ${fetchedCount} new pending result(s).`,
      });
      await loadAdminQueue();
      onDataChanged();
    } catch (err) {
      setAdminMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Backfill failed.',
      });
    } finally {
      setAdminBusy(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminBusy(true);
    setAdminMsg(null);
    try {
      const nums = manualNums
        .split(/[\s,\-]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map(Number);
      if (nums.length !== 6 || nums.some((n) => !Number.isInteger(n))) {
        setAdminMsg({ type: 'err', text: 'Enter exactly 6 whole numbers separated by dashes or spaces.' });
        setAdminBusy(false);
        return;
      }
      const res = await apiFetch<{ record: DrawRecord }>('/api/admin/manual-result', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          gameId: manualGame,
          date: manualDate,
          numbers: nums,
          confirmNow: manualConfirmNow,
          confirmOverwrite: manualOverwrite,
        }),
      });
      await saveDrawToFirestore(res.record);
      setAdminMsg({
        type: 'ok',
        text: `Saved ${GAMES[res.record.gameId].name} (${res.record.date}) as ${res.record.status}.`,
      });
      setManualNums('');
      setManualOverwrite(false);
      await loadAdminQueue();
      await loadResults();
      onDataChanged();
    } catch (err) {
      setAdminMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Manual entry failed.',
      });
    } finally {
      setAdminBusy(false);
    }
  };

  const handleConfirmPending = async (rec: DrawRecord) => {
    setAdminBusy(true);
    setAdminMsg(null);
    try {
      const res = await apiFetch<{ record: DrawRecord }>('/api/admin/confirm-result', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          gameId: rec.gameId,
          date: rec.date,
          drawOrder: rec.drawOrder,
        }),
      });
      await saveDrawToFirestore(res.record);
      setAdminMsg({
        type: 'ok',
        text: `Confirmed ${GAMES[rec.gameId].name} for ${rec.date}.`,
      });
      await loadAdminQueue();
      await loadResults();
      onDataChanged();
    } catch (err) {
      setAdminMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Confirmation failed.',
      });
    } finally {
      setAdminBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div className="space-y-1">
          <h1
            className="text-3xl font-bold tracking-tight text-zinc-50"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Confirmed draw results
          </h1>
          <p className="text-sm text-zinc-400">
            Showing {draws.length} of {total.toLocaleString('en-US')} confirmed draws. Only confirmed draws count in matching and statistics.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <a
            href={PCSO_VERIFY_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[40px] px-3.5 py-2 rounded-lg border border-zinc-800 bg-zinc-900 text-xs text-zinc-300 hover:border-zinc-600 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            Verify on PCSO
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setAdminOpen((v) => !v)}
              className="min-h-[40px] px-3.5 py-2 rounded-lg bg-amber-500/15 border border-amber-500/40 text-xs font-medium text-amber-300 hover:bg-amber-500/25 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              {adminOpen ? 'Hide admin tools' : 'Admin tools'}
            </button>
          )}
        </div>
      </div>

      {/* Admin verification & fetch drawer */}
      {isAdmin && adminOpen && (
        <section className="border border-amber-500/30 bg-zinc-900/70 rounded-2xl p-5 space-y-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-amber-300">
                Admin result verification and fetching
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Signed in as {user?.email}. New fetches save as pending until confirmed after comparing with PCSO.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadAdminQueue()}
              className="min-h-[36px] px-3 py-1.5 rounded-lg border border-zinc-700 text-xs text-zinc-300 hover:border-zinc-500 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Refresh queue
            </button>
          </div>

          {adminMsg && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                adminMsg.type === 'ok'
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                  : 'border-red-500/40 bg-red-500/10 text-red-200'
              }`}
            >
              {adminMsg.text}
            </div>
          )}

          {/* Fetch now + Backfill */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="space-y-3 border border-zinc-800 rounded-xl p-4 bg-zinc-950/50">
              <h3 className="text-sm font-semibold text-zinc-100">Fetch now from GMA News</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="text-xs text-zinc-400 space-y-1">
                  <span>Draw date (Manila)</span>
                  <input
                    type="date"
                    value={fetchDate}
                    onChange={(e) => setFetchDate(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-100 text-sm"
                  />
                </label>
                <label className="text-xs text-zinc-400 space-y-1">
                  <span>Game</span>
                  <select
                    value={fetchGame}
                    onChange={(e) => setFetchGame(e.target.value as GameId | 'all')}
                    className="w-full min-h-[42px] px-3 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-100 text-sm"
                  >
                    <option value="all">All scheduled games</option>
                    {GAME_LIST.map((g) => (
                      <option key={g.id} value={g.id}>{g.name}</option>
                    ))}
                  </select>
                </label>
              </div>
              <button
                type="button"
                disabled={adminBusy}
                onClick={() => void handleFetchNow()}
                className="min-h-[44px] px-4 py-2 rounded-lg bg-amber-500 text-zinc-950 text-sm font-semibold hover:bg-amber-400 disabled:opacity-50 transition-colors cursor-pointer"
              >
                {adminBusy ? 'Fetching…' : 'Fetch now'}
              </button>
            </div>

            <div className="space-y-3 border border-zinc-800 rounded-xl p-4 bg-zinc-950/50">
              <h3 className="text-sm font-semibold text-zinc-100">Backfill missing dates</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="text-xs text-zinc-400 space-y-1">
                  <span>Start date</span>
                  <input
                    type="date"
                    value={backfillStart}
                    onChange={(e) => setBackfillStart(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-100 text-sm"
                  />
                </label>
                <label className="text-xs text-zinc-400 space-y-1">
                  <span>End date (max 14 days)</span>
                  <input
                    type="date"
                    value={backfillEnd}
                    onChange={(e) => setBackfillEnd(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-100 text-sm"
                  />
                </label>
              </div>
              <button
                type="button"
                disabled={adminBusy}
                onClick={() => void handleBackfill()}
                className="min-h-[44px] px-4 py-2 rounded-lg border border-amber-500/40 text-amber-300 text-sm font-medium hover:bg-amber-500/10 disabled:opacity-50 transition-colors cursor-pointer"
              >
                {adminBusy ? 'Scanning…' : 'Run backfill'}
              </button>
            </div>
          </div>

          {/* Pending verification queue */}
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-zinc-100">
              Pending review ({queue?.pending.length ?? 0})
            </h3>
            {queue && queue.pending.length > 0 ? (
              <div className="divide-y divide-zinc-800 border border-zinc-800 rounded-xl bg-zinc-950/40">
                {queue.pending.map((rec) => (
                  <div
                    key={rec.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                  >
                    <div className="space-y-1.5">
                      <div className="text-xs text-zinc-400 flex flex-wrap items-center gap-x-2">
                        <span className="font-semibold text-zinc-100">{GAMES[rec.gameId].name}</span>
                        <span>·</span>
                        <span className="tabular-nums">{rec.date}</span>
                        <span>·</span>
                        <span>Source: {rec.source}</span>
                      </div>
                      <LottoBalls numbers={rec.drawOrder} size="sm" compact />
                      <div className="text-xs text-zinc-500 flex flex-wrap items-center gap-x-2">
                        <a
                          href={rec.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-amber-400 hover:underline"
                        >
                          Source link
                        </a>
                        <span>·</span>
                        <span>Fetched {new Date(rec.fetchedAt).toLocaleString()}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={adminBusy}
                      onClick={() => void handleConfirmPending(rec)}
                      className="min-h-[40px] px-4 py-2 rounded-lg bg-amber-500 text-zinc-950 text-xs font-semibold hover:bg-amber-400 whitespace-nowrap cursor-pointer shrink-0"
                    >
                      Confirm result
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-zinc-500">No pending fetches awaiting confirmation.</p>
            )}
          </div>

          {/* Manual result entry */}
          <form onSubmit={(e) => void handleManualSubmit(e)} className="border border-zinc-800 rounded-xl p-4 bg-zinc-950/50 space-y-3">
            <h3 className="text-sm font-semibold text-zinc-100">Manual result entry</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="text-xs text-zinc-400 space-y-1">
                <span>Game</span>
                <select
                  value={manualGame}
                  onChange={(e) => setManualGame(e.target.value as GameId)}
                  className="w-full min-h-[42px] px-3 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-100 text-sm"
                >
                  {GAME_LIST.map((g) => (
                    <option key={g.id} value={g.id}>{g.name}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-zinc-400 space-y-1">
                <span>Draw date</span>
                <input
                  type="date"
                  value={manualDate}
                  onChange={(e) => setManualDate(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-100 text-sm"
                />
              </label>
              <label className="text-xs text-zinc-400 space-y-1">
                <span>6 numbers (draw order)</span>
                <input
                  type="text"
                  placeholder="05-12-23-31-40-42"
                  value={manualNums}
                  onChange={(e) => setManualNums(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-100 font-mono text-sm"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-300">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={manualConfirmNow}
                  onChange={(e) => setManualConfirmNow(e.target.checked)}
                  className="accent-amber-500"
                />
                Mark confirmed immediately (verified on PCSO)
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={manualOverwrite}
                  onChange={(e) => setManualOverwrite(e.target.checked)}
                  className="accent-amber-500"
                />
                Replace existing confirmed result
              </label>
            </div>
            <button
              type="submit"
              disabled={adminBusy}
              className="min-h-[42px] px-4 py-2 rounded-lg bg-zinc-100 text-zinc-950 text-xs font-semibold hover:bg-white cursor-pointer"
            >
              Save manual result
            </button>
          </form>
        </section>
      )}

      <GameSelector value={gameFilter} onChange={setGameFilter} includeAll />

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-zinc-900/50 border border-zinc-800 animate-pulse" />
          ))}
        </div>
      ) : error ? (
        <EmptyNotice title="Could not load results" message={error} />
      ) : draws.length === 0 ? (
        <EmptyNotice
          title="No confirmed draws found"
          message="Try selecting another game filter."
        />
      ) : (
        <div className="border border-zinc-800 rounded-2xl overflow-hidden divide-y divide-zinc-800/80 bg-zinc-900/30">
          {draws.map((draw) => {
            const game = GAMES[draw.gameId];
            return (
              <article
                key={draw.id}
                className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-400">
                    <span className="text-sm font-semibold text-zinc-100">{game.name}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{buildShortDate(draw.date)}</span>
                    <span aria-hidden="true">·</span>
                    <span>Confirmed</span>
                    {draw.source !== 'csv' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <a
                          href={draw.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-amber-400 hover:underline inline-flex items-center gap-1"
                        >
                          Source
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </a>
                      </>
                    )}
                  </div>
                  <div className="text-xs text-zinc-500 font-mono tabular-nums">
                    Sorted: {formatNumbers(draw.sorted)}
                  </div>
                  {draw.source !== 'csv' && (
                    <div className="text-[11px] text-zinc-500 tabular-nums">
                      Fetched {new Date(draw.fetchedAt).toLocaleString()}
                    </div>
                  )}
                </div>

                <div className="shrink-0">
                  <LottoBalls numbers={draw.drawOrder} size="sm" compact />
                </div>
              </article>
            );
          })}
        </div>
      )}

      <DisclaimerBanner />
    </div>
  );
}
