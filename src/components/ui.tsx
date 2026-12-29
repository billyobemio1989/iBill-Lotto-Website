import React from 'react';
import {
  GAME_LIST,
  GameId,
  padNumber,
} from '../../shared/lotto.ts';

interface LottoBallsProps {
  numbers: number[];
  matchedNumbers?: number[];
  size?: 'sm' | 'md' | 'lg';
  compact?: boolean;
}

export function LottoBalls({
  numbers,
  matchedNumbers = [],
  size = 'md',
  compact = false,
}: LottoBallsProps) {
  const matchedSet = new Set(matchedNumbers);
  const sizeClass =
    size === 'sm'
      ? 'w-8 h-8 text-xs'
      : size === 'lg'
        ? 'w-11 h-11 text-base'
        : 'w-9 h-9 text-sm';

  return (
    <div className={`flex flex-wrap items-center ${compact ? 'gap-1.5' : 'gap-2'}`}>
      {numbers.map((num, idx) => {
        const isMatched = matchedSet.has(num);
        return (
          <span
            key={`${num}-${idx}`}
            className={`${sizeClass} inline-flex items-center justify-center rounded-full font-mono font-semibold tabular-nums select-none transition-colors ${
              isMatched
                ? 'bg-amber-400 text-zinc-950 ring-2 ring-amber-300/70'
                : 'bg-zinc-900 text-amber-300 border border-amber-500/35'
            }`}
          >
            {padNumber(num)}
          </span>
        );
      })}
    </div>
  );
}

export function DisclaimerBanner({ compact = false }: { compact?: boolean }) {
  return (
    <aside
      className={`border border-zinc-800/90 bg-zinc-900/50 rounded-xl ${
        compact ? 'px-3.5 py-2.5 text-xs' : 'px-4 py-3 text-xs sm:text-sm'
      } text-zinc-400 leading-relaxed`}
    >
      <span className="font-semibold text-zinc-200">No odds advantage: </span>
      Every PCSO lotto draw is an independent random event. Past results, frequency
      weights, overdue gaps, follow-on counts, and generated pools do not predict
      future draws or improve your odds of winning. Play responsibly.
    </aside>
  );
}

export function GameSelector({
  value,
  onChange,
  includeAll = false,
  allLabel = 'All games',
}: {
  value: GameId | 'all';
  onChange: (next: any) => void;
  includeAll?: boolean;
  allLabel?: string;
}) {
  return (
    <div
      className="flex flex-wrap sm:flex-nowrap items-center gap-1 p-1 bg-zinc-900 border border-zinc-800 rounded-xl overflow-x-auto max-w-full"
      role="tablist"
      aria-label="Filter by lotto game"
    >
      {includeAll && (
        <button
          type="button"
          role="tab"
          aria-selected={value === 'all'}
          onClick={() => onChange('all')}
          className={`min-h-[38px] px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            value === 'all'
              ? 'bg-amber-500 text-zinc-950 font-semibold'
              : 'text-zinc-400 hover:text-zinc-100'
          }`}
        >
          <span className="sm:hidden">All</span>
          <span className="hidden sm:inline">{allLabel}</span>
        </button>
      )}
      {GAME_LIST.map((game) => {
        const active = value === game.id;
        return (
          <button
            key={game.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(game.id)}
            className={`min-h-[38px] px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums ${
              active
                ? 'bg-amber-500 text-zinc-950 font-semibold'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            {game.shortName}
          </button>
        );
      })}
    </div>
  );
}

export function EmptyNotice({
  title,
  message,
  action,
}: {
  title: string;
  message: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="border border-zinc-800 bg-zinc-900/40 rounded-2xl p-6 text-center space-y-2">
      <h3 className="text-base font-semibold text-zinc-100">{title}</h3>
      <p className="text-sm text-zinc-400 max-w-md mx-auto">{message}</p>
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    };
  }

  override componentDidCatch(error: Error) {
    console.error('UI ErrorBoundary caught:', error);
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full border border-zinc-800 bg-zinc-900 rounded-2xl p-6 space-y-3">
            <h1 className="text-lg font-semibold text-amber-400">Something went wrong</h1>
            <p className="text-sm text-zinc-400 break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-amber-500 text-zinc-950 text-sm font-semibold hover:bg-amber-400 transition-colors cursor-pointer"
            >
              Reload page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
