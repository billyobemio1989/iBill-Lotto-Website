import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import {
  DrawRecord,
  GAMES,
  GameId,
  PCSO_VERIFY_URL,
  buildShortDate,
  formatNumbers,
} from '../../shared/lotto.ts';
import { apiFetch } from '../lib/api.ts';
import { DisclaimerBanner, EmptyNotice, GameSelector, LottoBalls } from '../components/ui.tsx';

export function ResultsPage() {
  const [gameFilter, setGameFilter] = useState<GameId | 'all'>('all');
  const [draws, setDraws] = useState<DrawRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  useEffect(() => {
    void loadResults();
  }, [loadResults]);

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
            Showing {draws.length} of {total.toLocaleString('en-US')} confirmed draws. Official results are fetched automatically from GMA News after each 9:00 PM Manila draw.
          </p>
        </div>

        <a
          href={PCSO_VERIFY_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[40px] px-3.5 py-2 rounded-lg border border-zinc-800 bg-zinc-900 text-xs text-zinc-300 hover:border-zinc-600 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          Verify on PCSO
          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
        </a>
      </div>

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
                  </div>
                  <div className="text-xs text-zinc-500 font-mono tabular-nums">
                    Sorted: {formatNumbers(draw.sorted)}
                  </div>
                  {draw.source !== 'csv' && (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-500 tabular-nums">
                      <span>Fetched {new Date(draw.fetchedAt).toLocaleString()}</span>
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
