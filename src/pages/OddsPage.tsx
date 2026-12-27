import React, { useState } from 'react';
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  GAME_LIST,
  GAMES,
  GameId,
  SYSTEM_12_COMBINATIONS,
  SYSTEM_12_COST_PHP,
  combinations,
  computeOddsForGame,
  formatPhp,
} from '../../shared/lotto.ts';
import { DisclaimerBanner, GameSelector } from '../components/ui.tsx';

export function OddsPage() {
  const [gameId, setGameId] = useState<GameId>('lotto642');
  const game = GAMES[gameId];
  const tiers = computeOddsForGame(gameId);
  const totalCombos = combinations(game.maxNumber, 6);

  const comparisonData = GAME_LIST.map((g) => ({
    name: g.shortName,
    millions: Number((combinations(g.maxNumber, 6) / 1_000_000).toFixed(2)),
    total: combinations(g.maxNumber, 6),
  }));

  const system12JackpotOdds = totalCombos / SYSTEM_12_COMBINATIONS;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1
          className="text-3xl font-bold tracking-tight text-zinc-50"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Exact lotto odds
        </h1>
        <p className="text-sm text-zinc-400">
          Hypergeometric probability math for every official PCSO 6-number game. Odds never change based on past winning numbers.
        </p>
      </div>

      <GameSelector value={gameId} onChange={setGameId} />

      {/* Game odds table */}
      <section className="border border-zinc-800 bg-zinc-900/30 rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-zinc-800/80 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold text-zinc-100">{game.name}</h2>
          <span className="text-xs text-zinc-400 font-mono tabular-nums">
            Total combinations: {totalCombos.toLocaleString('en-US')}
          </span>
        </div>

        {/* Mobile stacked rows (<sm) so no column clips at 375px */}
        <div className="sm:hidden divide-y divide-zinc-800/70">
          {tiers.map((t) => (
            <div key={t.matches} className="p-4 flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-sm font-semibold text-zinc-100">{t.label}</div>
                <div className="text-xs text-zinc-400">{t.prizeNote}</div>
              </div>
              <div className="text-right space-y-0.5 shrink-0">
                <div className="text-sm font-mono font-semibold tabular-nums text-amber-300">
                  1 in {Math.round(t.oddsOneIn).toLocaleString('en-US')}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-zinc-500">
                  {t.probabilityPercent}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop / tablet table (sm+) */}
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-800 text-xs text-zinc-400 bg-zinc-950/40">
              <tr>
                <th className="py-3 px-4 font-medium">Match</th>
                <th className="py-3 px-4 font-medium">Odds (1 in)</th>
                <th className="py-3 px-4 font-medium">Probability</th>
                <th className="py-3 px-4 font-medium">Typical prize</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {tiers.map((t) => (
                <tr key={t.matches} className="hover:bg-zinc-900/50 transition-colors">
                  <td className="py-3.5 px-4 font-medium text-zinc-100 whitespace-nowrap">
                    {t.label}
                  </td>
                  <td className="py-3.5 px-4 font-mono tabular-nums text-amber-300 whitespace-nowrap">
                    1 in {Math.round(t.oddsOneIn).toLocaleString('en-US')}
                  </td>
                  <td className="py-3.5 px-4 font-mono tabular-nums text-zinc-300 whitespace-nowrap">
                    {t.probabilityPercent}
                  </td>
                  <td className="py-3.5 px-4 text-zinc-400 whitespace-nowrap">
                    {t.prizeNote}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* System 12 math & cross-game comparison */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="border border-zinc-800 bg-zinc-900/40 rounded-2xl p-5 space-y-3">
          <h3 className="text-base font-semibold text-zinc-100">System 12 cost and coverage</h3>
          <p className="text-sm text-zinc-400 leading-relaxed">
            Picking 12 numbers covers every 6-number subset inside that pool. That equals{' '}
            <span className="font-mono text-zinc-100 tabular-nums">C(12, 6) = {SYSTEM_12_COMBINATIONS.toLocaleString('en-US')}</span>{' '}
            separate lines, costing about{' '}
            <span className="font-mono text-amber-300 tabular-nums">{formatPhp(SYSTEM_12_COST_PHP)}</span>{' '}
            at ₱25 per line.
          </p>
          <div className="border-t border-zinc-800 pt-3 flex items-baseline justify-between gap-2 text-xs">
            <span className="text-zinc-400">6/6 coverage for {game.shortName}</span>
            <span className="font-mono text-zinc-200 tabular-nums">
              1 in {Math.round(system12JackpotOdds).toLocaleString('en-US')}
            </span>
          </div>
          <p className="text-xs text-zinc-500">
            Covering 924 combinations increases probability linearly with cost — your expected value per peso spent stays the same.
          </p>
        </section>

        <section className="border border-zinc-800 bg-zinc-900/40 rounded-2xl p-5 space-y-3">
          <h3 className="text-base font-semibold text-zinc-100">Jackpot combinations (millions)</h3>
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={comparisonData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <XAxis dataKey="name" tick={{ fill: '#a1a1aa', fontSize: 12 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: '#71717a', fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip
                  cursor={{ fill: 'rgba(245, 158, 11, 0.08)' }}
                  formatter={(val: unknown) => [`${String(val)}M combinations`, '6/6 pool']}
                  contentStyle={{
                    backgroundColor: '#18181b',
                    borderColor: '#3f3f46',
                    borderRadius: 10,
                    fontSize: 12,
                    color: '#f4f4f5',
                  }}
                />
                <Bar dataKey="millions" fill="#f59e0b" radius={[5, 5, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      <DisclaimerBanner />
    </div>
  );
}
