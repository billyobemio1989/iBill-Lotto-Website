import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Trash2 } from 'lucide-react';
import {
  DrawRecord,
  GAMES,
  GameId,
  PoolLockRecord,
  TicketRecord,
  buildShortDate,
  formatNumbers,
  formatPhp,
  matchTicketToDraw,
} from '../../shared/lotto.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { deleteUserTicket, listUserTickets } from '../lib/firestoreApi.ts';
import { apiFetch } from '../lib/api.ts';
import { DisclaimerBanner, EmptyNotice, GameSelector, LottoBalls } from '../components/ui.tsx';

interface DisplayCombination {
  id: string;
  origin: 'saved' | 'generated';
  gameId: GameId;
  targetDate: string;
  numbers: number[];
  playType: 'standard6' | 'system12';
  label?: string;
  createdAt: string;
}

function getManilaIsoFromTimestamp(isoTimestamp: string): string {
  const dt = new Date(isoTimestamp);
  if (Number.isNaN(dt.getTime())) return isoTimestamp.slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(dt);
}

function getPrizeTierLabel(gameId: GameId, matchCount: number): string {
  const game = GAMES[gameId];
  if (matchCount === 6) return `Jackpot (min ${formatPhp(game.jackpotMinPhp)})`;
  if (matchCount === 5) return `Up to ${formatPhp(game.prizesPhp.match5)}`;
  if (matchCount === 4) return `Up to ${formatPhp(game.prizesPhp.match4)}`;
  if (matchCount === 3) return `${formatPhp(game.prizesPhp.match3)} fixed`;
  return 'No prize tier';
}

export function TicketsPage() {
  const { user, authReady, signIn } = useAuth();
  const [gameFilter, setGameFilter] = useState<GameId | 'all'>('all');
  const [savedTickets, setSavedTickets] = useState<TicketRecord[]>([]);
  const [generatedLocks, setGeneratedLocks] = useState<PoolLockRecord[]>([]);
  const [confirmedDraws, setConfirmedDraws] = useState<DrawRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(
    async (isManualRefresh = false) => {
      if (!authReady || !user) return;
      if (isManualRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const [userTickets, resultsRes, locksRes] = await Promise.all([
          listUserTickets(user.uid),
          apiFetch<{ draws: DrawRecord[] }>('/api/results?status=confirmed&limit=250'),
          apiFetch<{ locks: PoolLockRecord[] }>('/api/generator/locks', { requireAuth: true }).catch(
            () => ({ locks: [] as PoolLockRecord[] })
          ),
        ]);
        setSavedTickets(userTickets);
        setConfirmedDraws(resultsRes.draws);
        setGeneratedLocks(locksRes.locks);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load your tickets.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [authReady, user]
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const handleDelete = async (ticketId: string) => {
    if (!user) return;
    try {
      await deleteUserTicket(user.uid, ticketId);
      setSavedTickets((prev) => prev.filter((t) => t.id !== ticketId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete ticket.');
    }
  };

  // Index confirmed draws by `${gameId}_${date}` for exact matching
  const confirmedMap = useMemo(() => {
    const map = new Map<string, DrawRecord>();
    for (const d of confirmedDraws) {
      map.set(`${d.gameId}_${d.date}`, d);
    }
    return map;
  }, [confirmedDraws]);

  // Merge saved Firestore tickets + active generated System 12 pools (avoiding exact duplicates)
  const allCombinations = useMemo<DisplayCombination[]>(() => {
    const items: DisplayCombination[] = savedTickets.map((t) => ({
      id: t.id,
      origin: 'saved',
      gameId: t.gameId,
      targetDate: t.targetDate,
      numbers: t.numbers,
      playType: t.playType,
      label: t.label,
      createdAt: t.createdAt,
    }));

    const existingSignatures = new Set(
      savedTickets.map((t) => `${t.gameId}:${[...t.numbers].sort((a, b) => a - b).join('-')}`)
    );

    for (const lock of generatedLocks) {
      const sorted = [...lock.sortedNumbers].sort((a, b) => a - b);
      const sig = `${lock.gameId}:${sorted.join('-')}`;
      if (existingSignatures.has(sig)) continue;
      const genDate = getManilaIsoFromTimestamp(lock.generatedAt);
      items.push({
        id: `pool_${lock.gameId}_${genDate}`,
        origin: 'generated',
        gameId: lock.gameId,
        targetDate: genDate,
        numbers: sorted,
        playType: 'system12',
        label: 'Active System 12 pool',
        createdAt: lock.generatedAt,
      });
    }

    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [savedTickets, generatedLocks]);

  const filteredCombinations = useMemo(() => {
    if (gameFilter === 'all') return allCombinations;
    return allCombinations.filter((item) => item.gameId === gameFilter);
  }, [allCombinations, gameFilter]);

  if (!authReady) {
    return <div className="h-40 rounded-2xl bg-zinc-900/50 border border-zinc-800 animate-pulse" />;
  }

  if (!user) {
    return (
      <div className="space-y-6">
        <div className="space-y-1">
          <h1
            className="text-3xl font-bold tracking-tight text-zinc-50"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            My tickets
          </h1>
          <p className="text-sm text-zinc-400">
            View your saved and generated combinations filtered by game, automatically matched against confirmed PCSO draw results.
          </p>
        </div>
        <EmptyNotice
          title="Sign in to view your tickets"
          message="Each user can only view their own saved and generated combinations, enforced directly in Firestore security rules."
          action={
            <button
              type="button"
              onClick={() => void signIn()}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-amber-500 text-zinc-950 text-sm font-semibold hover:bg-amber-400 cursor-pointer"
            >
              Sign in with Google
            </button>
          }
        />
        <DisclaimerBanner />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div className="space-y-1">
          <h1
            className="text-3xl font-bold tracking-tight text-zinc-50"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            My tickets
          </h1>
          <p className="text-sm text-zinc-400">
            {filteredCombinations.length} combination{filteredCombinations.length === 1 ? '' : 's'} for{' '}
            {gameFilter === 'all' ? 'all games' : GAMES[gameFilter].name} · automatically matched against confirmed draw results.
          </p>
        </div>

        <button
          type="button"
          disabled={refreshing || loading}
          onClick={() => void loadData(true)}
          className="min-h-[40px] px-3.5 py-2 rounded-lg border border-zinc-800 bg-zinc-900 text-xs text-zinc-300 hover:border-zinc-600 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
          Refresh matches
        </button>
      </div>

      {/* Game Selection filter replacing manual Add a Ticket form */}
      <GameSelector value={gameFilter} onChange={setGameFilter} includeAll />

      {error && (
        <div className="border border-red-500/40 bg-red-500/10 text-red-200 rounded-xl px-4 py-3 text-xs">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div key={i} className="h-32 rounded-2xl bg-zinc-900/50 border border-zinc-800 animate-pulse" />
          ))}
        </div>
      ) : filteredCombinations.length === 0 ? (
        <EmptyNotice
          title={
            gameFilter === 'all'
              ? 'No saved or generated combinations yet'
              : `No combinations for ${GAMES[gameFilter].name}`
          }
          message="Generate a System 12 pool on the Generate page to see it tracked and automatically matched against official draws here."
        />
      ) : (
        <div className="space-y-3">
          {filteredCombinations.map((item) => {
            const game = GAMES[item.gameId];
            const exactDraw = confirmedMap.get(`${item.gameId}_${item.targetDate}`) ?? null;
            const match = exactDraw ? matchTicketToDraw(item.numbers, exactDraw.sorted) : null;
            const prizeLabel = match ? getPrizeTierLabel(item.gameId, match.matchCount) : null;

            return (
              <article
                key={item.id}
                className="border border-zinc-800 bg-zinc-900/40 rounded-2xl p-4 sm:p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-400">
                      <span className="text-sm font-semibold text-zinc-100">{game.name}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{buildShortDate(item.targetDate)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.playType === 'system12' ? 'System 12' : 'Standard 6'}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.origin === 'generated' ? 'Generated pool' : 'Saved'}</span>
                      {item.label && item.origin === 'saved' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-zinc-300">{item.label}</span>
                        </>
                      )}
                    </div>

                    {exactDraw && match ? (
                      <div className="space-y-1">
                        <div
                          className={`text-xs font-medium ${
                            match.isPrizeTier ? 'text-amber-300' : 'text-zinc-300'
                          }`}
                        >
                          Matched {match.matchCount} of 6 · {prizeLabel}
                          {match.isPrizeTier ? ' (verify claim with PCSO)' : ''}
                        </div>
                        <div className="text-[11px] text-zinc-500 font-mono tabular-nums">
                          Winning draw: {formatNumbers(exactDraw.sorted)}
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs text-zinc-500">
                        Waiting for confirmed result for {item.targetDate} (checked automatically after 9:00 PM PHT)
                      </div>
                    )}
                  </div>

                  {item.origin === 'saved' && (
                    <button
                      type="button"
                      aria-label="Delete ticket"
                      onClick={() => void handleDelete(item.id)}
                      className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-zinc-500 hover:text-red-400 hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <LottoBalls
                  numbers={item.numbers}
                  matchedNumbers={match?.matchedNumbers ?? []}
                  size="sm"
                  compact
                />
              </article>
            );
          })}
        </div>
      )}

      <DisclaimerBanner />
    </div>
  );
}
