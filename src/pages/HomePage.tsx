import React from 'react';
import { ArrowRight, ExternalLink } from 'lucide-react';
import {
  DrawRecord,
  GAME_LIST,
  GameConfig,
  PCSO_VERIFY_URL,
  buildShortDate,
  formatNumbers,
  formatPhp,
} from '../../shared/lotto.ts';
import { DisclaimerBanner, LottoBalls } from '../components/ui.tsx';

export type PageRoute =
  | 'home'
  | 'results'
  | 'generate'
  | 'tickets'
  | 'odds'
  | 'suggestions'
  | 'guide';

export interface OverviewPayload {
  manila: {
    isoDate: string;
    hour: number;
    minute: number;
    dayOfWeek: number;
    formattedDate: string;
    formattedTime: string;
  };
  pcsoVerifyUrl: string;
  todaysGames: GameConfig[];
  latestConfirmed: Record<string, DrawRecord | null>;
  pendingByToday: Record<string, DrawRecord | null>;
  pendingCount: number;
  csvSummary: {
    totalRows: number;
    importedRows: number;
    duplicateRowsSkipped: number;
    invalidRowsSkipped: number;
    byGame: Record<string, { count: number; earliest: string; latest: string }>;
    importedAt: string;
  };
  system12: {
    combinations: number;
    costPhp: number;
  };
}

interface HomePageProps {
  overview: OverviewPayload | null;
  loading: boolean;
  error: string | null;
  onNavigate: (route: PageRoute) => void;
  isAdmin: boolean;
}

export function HomePage({
  overview,
  loading,
  error,
  onNavigate,
  isAdmin,
}: HomePageProps) {
  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-36 rounded-2xl bg-zinc-900/60 border border-zinc-800 animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-44 rounded-2xl bg-zinc-900/60 border border-zinc-800 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !overview) {
    return (
      <div className="border border-zinc-800 bg-zinc-900/60 rounded-2xl p-6 text-sm text-zinc-300">
        {error || 'Unable to load draw schedule right now.'}
      </div>
    );
  }

  const { manila, todaysGames, latestConfirmed, pendingByToday, csvSummary } = overview;

  return (
    <div className="space-y-8">
      {/* Hero section */}
      <section className="border border-zinc-800 bg-zinc-900/40 rounded-2xl p-5 sm:p-8 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6">
        <div className="space-y-3 max-w-2xl">
          <div className="text-xs text-zinc-400 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>{manila.formattedDate}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{manila.formattedTime}</span>
            <span aria-hidden="true">·</span>
            <span>Draws at 9:00 PM PHT</span>
          </div>
          <h1
            className="text-3xl sm:text-5xl font-bold tracking-normal text-zinc-50 leading-[1.08]"
            style={{ fontFamily: 'var(--font-display)', textWrap: 'balance' }}
          >
            Verified PCSO lotto results and transparent pool math
          </h1>
          <p className="text-sm sm:text-base text-zinc-400 leading-relaxed max-w-xl">
            Track official 9 PM draws, check saved tickets automatically, and inspect{' '}
            <span className="text-zinc-200 tabular-nums">
              {csvSummary.importedRows.toLocaleString('en-US')}
            </span>{' '}
            deduplicated historical draws from 2016 onward.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('generate')}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-amber-500 text-zinc-950 text-sm font-semibold hover:bg-amber-400 transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            Generate System 12
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('results')}
            className="min-h-[44px] px-5 py-2.5 rounded-xl border border-zinc-700 bg-zinc-900 text-zinc-100 text-sm font-medium hover:border-zinc-500 transition-colors whitespace-nowrap cursor-pointer"
          >
            Browse results
          </button>
        </div>
      </section>

      {/* Today's scheduled games */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg sm:text-xl font-semibold text-zinc-100">
            Today&apos;s draws ({todaysGames.length})
          </h2>
          <div className="text-xs text-zinc-400 flex items-center gap-2">
            <span>9:00 PM Asia/Manila</span>
            {isAdmin && overview.pendingCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => onNavigate('results')}
                  className="text-amber-400 hover:text-amber-300 underline underline-offset-4 cursor-pointer"
                >
                  {overview.pendingCount} pending review
                </button>
              </>
            )}
          </div>
        </div>

        <div
          className={`grid grid-cols-1 sm:grid-cols-2 ${
            todaysGames.length >= 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-2'
          } gap-4`}
        >
          {todaysGames.map((game) => {
            const pendingToday = pendingByToday[game.id];
            const latest = latestConfirmed[game.id];
            const isConfirmedToday = latest?.date === manila.isoDate;

            return (
              <article
                key={game.id}
                className="border border-zinc-800 bg-zinc-900/40 rounded-2xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-base font-semibold text-zinc-100">{game.name}</h3>
                    <span className="text-xs text-zinc-400 tabular-nums whitespace-nowrap">
                      1 to {game.maxNumber}
                    </span>
                  </div>
                  <div className="text-xs text-zinc-400 flex items-center gap-2">
                    <span>{game.drawDayLabels.join(' · ')}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      Min {formatPhp(game.jackpotMinPhp)}
                    </span>
                  </div>
                </div>

                {isConfirmedToday && latest ? (
                  <div className="space-y-2">
                    <div className="text-xs text-amber-400 font-medium">
                      Confirmed for today
                    </div>
                    <LottoBalls numbers={latest.drawOrder} size="sm" compact />
                    <div className="text-xs text-zinc-500 font-mono tabular-nums">
                      Sorted: {formatNumbers(latest.sorted)}
                    </div>
                  </div>
                ) : pendingToday ? (
                  <div className="space-y-1.5">
                    <div className="text-xs text-amber-300 font-medium">
                      Fetched · awaiting admin confirmation
                    </div>
                    <p className="text-xs text-zinc-400">
                      Only confirmed results are used for ticket matching and statistics.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <div className="text-xs text-zinc-300 font-medium">
                      Scheduled for 9:00 PM PHT
                    </div>
                    <p className="text-xs text-zinc-500">
                      Auto-checked at 9:30, 10:30, and 11:30 PM Manila.
                    </p>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>

      {/* Latest confirmed results across all 5 games */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg sm:text-xl font-semibold text-zinc-100">
            Latest confirmed results
          </h2>
          <a
            href={PCSO_VERIFY_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-zinc-400 hover:text-amber-300 inline-flex items-center gap-1 transition-colors"
          >
            Compare on PCSO
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
        </div>

        <div className="border border-zinc-800 rounded-2xl overflow-hidden divide-y divide-zinc-800/80 bg-zinc-900/30">
          {GAME_LIST.map((game) => {
            const draw = latestConfirmed[game.id];
            return (
              <div
                key={game.id}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-sm font-semibold text-zinc-100">{game.name}</span>
                    <span aria-hidden="true" className="text-zinc-600">·</span>
                    <span className="text-xs text-zinc-400 tabular-nums">
                      {draw ? buildShortDate(draw.date) : 'No confirmed draw'}
                    </span>
                  </div>
                  {draw && (
                    <div className="text-xs text-zinc-500 font-mono tabular-nums">
                      Sorted: {formatNumbers(draw.sorted)}
                    </div>
                  )}
                </div>

                {draw ? (
                  <div className="shrink-0">
                    <LottoBalls numbers={draw.drawOrder} size="sm" compact />
                  </div>
                ) : (
                  <span className="text-xs text-zinc-500">Pending</span>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Dataset overview */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="border border-zinc-800 bg-zinc-900/30 rounded-2xl p-4 space-y-1">
          <div className="text-xs text-zinc-400">Historical draws</div>
          <div className="text-2xl font-bold text-zinc-100 tabular-nums">
            {csvSummary.importedRows.toLocaleString('en-US')}
          </div>
          <div className="text-xs text-zinc-500 tabular-nums">
            {csvSummary.duplicateRowsSkipped} duplicates removed
          </div>
        </div>
        <div className="border border-zinc-800 bg-zinc-900/30 rounded-2xl p-4 space-y-1">
          <div className="text-xs text-zinc-400">System 12 pool</div>
          <div className="text-2xl font-bold text-amber-400 tabular-nums">924</div>
          <div className="text-xs text-zinc-500 tabular-nums">Combinations (~₱23,100)</div>
        </div>
        <div className="border border-zinc-800 bg-zinc-900/30 rounded-2xl p-4 space-y-1">
          <div className="text-xs text-zinc-400">Active games</div>
          <div className="text-2xl font-bold text-zinc-100 tabular-nums">5</div>
          <div className="text-xs text-zinc-500">6/42 through 6/58</div>
        </div>
        <div className="border border-zinc-800 bg-zinc-900/30 rounded-2xl p-4 space-y-1">
          <div className="text-xs text-zinc-400">Generation lock</div>
          <div className="text-2xl font-bold text-zinc-100 tabular-nums">24 hr</div>
          <div className="text-xs text-zinc-500">Per game per account</div>
        </div>
      </section>

      <DisclaimerBanner />
    </div>
  );
}
