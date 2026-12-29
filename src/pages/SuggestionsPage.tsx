import React, { useCallback, useEffect, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  ComposedChart,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Shuffle } from 'lucide-react';
import {
  GAMES,
  GameId,
  buildShortDate,
  formatNumbers,
  padNumber,
} from '../../shared/lotto.ts';
import { apiFetch } from '../lib/api.ts';
import { DisclaimerBanner, EmptyNotice, GameSelector, LottoBalls } from '../components/ui.tsx';

type StrategyId = 'blended' | 'equalBlend' | 'frequency' | 'gap' | 'followOn';

interface SuggestionFactorRow {
  number: number;
  frequencyScore: number;
  overdueGap: number;
  overdueScore: number;
  followOnHits: number;
  followOnScore: number;
  blendedScore: number;
  countAll: number;
  countRecent: number;
}

interface WindowMetric {
  label: string;
  startDate: string;
  endDate: string;
  draws: number;
  avgMatches: number;
  beatsExpected: boolean;
}

interface StrategyBacktestResult {
  id: StrategyId;
  label: string;
  shortLabel: string;
  testedDraws: number;
  totalMatches: number;
  avgMatches: number;
  sampleSdPerDraw: number;
  ci95Low: number;
  ci95High: number;
  deltaVsExpected: number;
  zScore: number;
  pValueTwoSided: number;
  pValueOneSided: number;
  pValueAdjusted: number;
  empiricalPercentile: number;
  empiricalPValueOneSided: number;
  statisticallySignificantRaw: boolean;
  statisticallySignificantAdjusted: boolean;
  outperformsRandomAdjusted: boolean;
  hits3Plus: number;
  hits3PlusRate: number;
  hits4Plus: number;
  hits5Plus: number;
  hits6: number;
  matchDistribution: Record<number, number>;
  quarters: WindowMetric[];
  quartersBeatingExpected: number;
}

interface HistogramBin {
  center: number;
  label: string;
  count: number;
}

interface MonteCarloSummary {
  simulations: number;
  drawsPerSimulation: number;
  theoreticalExpectedAvg: number;
  theoreticalSdPerDraw: number;
  theoreticalSeOfMean: number;
  theoreticalDistribution: Record<number, number>;
  theoreticalHits3PlusRate: number;
  simulatedMeanAvgMatches: number;
  simulatedSdAvgMatches: number;
  simulatedP05: number;
  simulatedP50: number;
  simulatedP95: number;
  simulatedMin: number;
  simulatedMax: number;
  simulatedMeanHits3Plus: number;
  simulatedHits3PlusRate: number;
  histogram: HistogramBin[];
}

interface GameSuggestionResult {
  gameId: GameId;
  basedOnDraws: number;
  latestDrawDate: string | null;
  latestDrawNumbers: number[];
  suggestedDrawOrder: number[];
  suggestedSorted: number[];
  breakdown: SuggestionFactorRow[];
  weightsUsed: {
    frequency: number;
    overdueGap: number;
    followOn: number;
  };
  backtest: {
    testedDraws: number;
    warmupDraws: number;
    testStartDate: string | null;
    testEndDate: string | null;
    leakFreeVerified: boolean;
    alpha: number;
    bonferroniAlpha: number;
    strategiesTested: number;
    anyStrategyOutperformsAdjusted: boolean;
    summaryVerdict: string;
    methodAvgMatches: number;
    randomAvgMatches: number;
    methodHits3Plus: number;
    randomHits3Plus: number;
    methodDistribution: Record<number, number>;
    randomDistribution: Record<number, number>;
    trainedModelEnabled: false;
    note: string;
    monteCarlo: MonteCarloSummary;
    strategies: StrategyBacktestResult[];
  };
  disclaimer: string;
}

function formatSigned(value: number, digits = 4): string {
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${value.toFixed(digits)}`;
}

function formatPValue(p: number): string {
  if (p < 0.001) return '<0.001';
  return p.toFixed(3);
}

export function SuggestionsPage() {
  const [selectedGame, setSelectedGame] = useState<GameId | 'today'>('today');
  const [suggestions, setSuggestions] = useState<GameSuggestionResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [randomPicks, setRandomPicks] = useState<Record<string, number[]>>({});

  const loadSuggestions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = selectedGame === 'today' ? '' : `?gameId=${selectedGame}`;
      const res = await apiFetch<{ suggestions: GameSuggestionResult[] }>(`/api/suggestions${qs}`);
      setSuggestions(res.suggestions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load statistical suggestions.');
    } finally {
      setLoading(false);
    }
  }, [selectedGame]);

  useEffect(() => {
    void loadSuggestions();
  }, [loadSuggestions]);

  const handleRollRandom = async (gameId: GameId) => {
    try {
      const res = await apiFetch<{ numbers: number[] }>(`/api/suggestions/random/${gameId}`);
      setRandomPicks((prev) => ({ ...prev, [gameId]: res.numbers }));
    } catch {
      // ignore transient error
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1
          className="text-3xl font-bold tracking-tight text-zinc-50"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          AI Suggestions
        </h1>
        <p className="text-sm text-zinc-400">
          Leak-free expanding-window backtest across up to 1,000 unseen draws per game vs 5,000 Monte Carlo random portfolios, comparing 5 independent strategies with Bonferroni significance testing. No language model is used.
        </p>
      </div>

      <GameSelector
        value={selectedGame === 'today' ? 'all' : selectedGame}
        onChange={(next: GameId | 'all') => setSelectedGame(next === 'all' ? 'today' : next)}
        includeAll
        allLabel="Today's games"
      />

      {loading ? (
        <div className="space-y-4">
          <div className="h-64 rounded-2xl bg-zinc-900/50 border border-zinc-800 animate-pulse" />
          <div className="h-56 rounded-2xl bg-zinc-900/50 border border-zinc-800 animate-pulse" />
        </div>
      ) : error ? (
        <EmptyNotice title="Suggestions unavailable" message={error} />
      ) : suggestions.length === 0 ? (
        <EmptyNotice
          title="No games scheduled today"
          message="Select any game tab above to inspect its multi-strategy backtest."
        />
      ) : (
        <div className="space-y-8">
          {suggestions.map((item) => {
            const game = GAMES[item.gameId];
            const bt = item.backtest;
            const mc = bt.monteCarlo;
            const blended = bt.strategies.find((s) => s.id === 'blended');
            const bestOther = [...bt.strategies]
              .filter((s) => s.id !== 'blended')
              .sort((a, b) => b.avgMatches - a.avgMatches)[0];

            const distData = [0, 1, 2, 3, 4].map((k) => ({
              matches: `${k} hit${k === 1 ? '' : 's'}`,
              Blended: bt.methodDistribution[k] ?? 0,
              Expected: Number((mc.theoreticalDistribution[k] ?? 0).toFixed(1)),
            }));

            const quarterData = (blended?.quarters ?? []).map((q) => ({
              quarter: q.label,
              Blended: Number(q.avgMatches.toFixed(4)),
              range: `${buildShortDate(q.startDate)} – ${buildShortDate(q.endDate)} (${q.draws})`,
            }));

            const histDomainMin = Math.min(
              mc.simulatedMin,
              ...bt.strategies.map((s) => s.avgMatches)
            );
            const histDomainMax = Math.max(
              mc.simulatedMax,
              ...bt.strategies.map((s) => s.avgMatches)
            );
            const pad = Math.max(0.004, (histDomainMax - histDomainMin) * 0.06);

            const randomComp = randomPicks[item.gameId];

            return (
              <section
                key={item.gameId}
                className="border border-zinc-800 bg-zinc-900/40 rounded-2xl p-5 sm:p-6 space-y-6"
              >
                {/* Header & current blended 6 */}
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                  <div className="space-y-2">
                    <div className="space-y-0.5">
                      <div className="text-lg font-semibold text-zinc-100">{game.name}</div>
                      <div className="flex flex-wrap items-center gap-x-2 text-xs text-zinc-400">
                        <span className="tabular-nums">{item.basedOnDraws.toLocaleString('en-US')} confirmed draws</span>
                        {item.latestDrawDate && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Latest {buildShortDate(item.latestDrawDate)}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <LottoBalls numbers={item.suggestedSorted} size="md" compact />
                    <div className="text-xs text-zinc-500 font-mono tabular-nums">
                      Score-ranked: {formatNumbers(item.suggestedDrawOrder)}
                    </div>
                  </div>

                  <div className="shrink-0 space-y-2">
                    <button
                      type="button"
                      onClick={() => void handleRollRandom(item.gameId)}
                      className="min-h-[40px] px-3.5 py-2 rounded-lg border border-zinc-700 text-xs text-zinc-200 hover:border-amber-500/60 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
                      Compare random 6
                    </button>
                    {randomComp && (
                      <div className="space-y-1">
                        <div className="text-[11px] text-zinc-500">Pure random baseline:</div>
                        <div className="font-mono text-xs text-zinc-300 tabular-nums">
                          {formatNumbers(randomComp)}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Research KPI summary strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-zinc-800/80 text-xs">
                  <div className="border border-zinc-800 bg-zinc-950/50 rounded-xl p-3 space-y-1">
                    <div className="text-zinc-400">Unseen draws</div>
                    <div className="text-xl font-bold font-mono tabular-nums text-zinc-100">
                      {bt.testedDraws.toLocaleString('en-US')}
                    </div>
                    <div className="text-[11px] text-zinc-500 tabular-nums">
                      {bt.warmupDraws.toLocaleString('en-US')} prior warmup
                    </div>
                  </div>
                  <div className="border border-zinc-800 bg-zinc-950/50 rounded-xl p-3 space-y-1">
                    <div className="text-zinc-400">Random portfolios</div>
                    <div className="text-xl font-bold font-mono tabular-nums text-zinc-100">
                      {mc.simulations.toLocaleString('en-US')}
                    </div>
                    <div className="text-[11px] text-zinc-500 tabular-nums">
                      P05–P95: {mc.simulatedP05.toFixed(3)}–{mc.simulatedP95.toFixed(3)}
                    </div>
                  </div>
                  <div className="border border-zinc-800 bg-zinc-950/50 rounded-xl p-3 space-y-1">
                    <div className="text-zinc-400">Blended vs E[X]</div>
                    <div className="text-xl font-bold font-mono tabular-nums text-amber-400">
                      {blended ? blended.avgMatches.toFixed(4) : bt.methodAvgMatches.toFixed(4)}
                    </div>
                    <div className="text-[11px] text-zinc-500 tabular-nums">
                      {blended ? `${formatSigned(blended.deltaVsExpected, 4)} · ${blended.empiricalPercentile.toFixed(1)}th pct` : ''}
                    </div>
                  </div>
                  <div className="border border-zinc-800 bg-zinc-950/50 rounded-xl p-3 space-y-1">
                    <div className="text-zinc-400">Blended p (adj.)</div>
                    <div className="text-xl font-bold font-mono tabular-nums text-zinc-100">
                      {blended ? formatPValue(blended.pValueAdjusted) : '—'}
                    </div>
                    <div className="text-[11px] text-zinc-500 tabular-nums">
                      {blended ? `z=${formatSigned(blended.zScore, 2)} · α=${bt.bonferroniAlpha.toFixed(2)}` : ''}
                    </div>
                  </div>
                </div>

                {/* Honest verdict line */}
                <div className="space-y-1">
                  <p className="text-xs sm:text-sm text-zinc-200 leading-relaxed">
                    {bt.summaryVerdict}
                  </p>
                  <p className="text-[11px] text-zinc-500 leading-relaxed">
                    {bt.note}
                  </p>
                </div>

                {/* Monte Carlo distribution histogram with exact markers */}
                {mc.histogram.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-sm font-semibold text-zinc-100">
                        Monte Carlo distribution ({mc.simulations.toLocaleString('en-US')} random portfolios)
                      </h3>
                      <span className="text-[11px] text-zinc-500 tabular-nums">
                        Exact E[X] = {mc.theoreticalExpectedAvg.toFixed(4)} · Sim mean = {mc.simulatedMeanAvgMatches.toFixed(4)} · Sim SD = {mc.simulatedSdAvgMatches.toFixed(4)}
                      </span>
                    </div>
                    <div className="h-52 w-full border border-zinc-800/80 bg-zinc-950/40 rounded-xl p-2 sm:p-3">
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart
                          data={mc.histogram}
                          margin={{ top: 18, right: 12, left: -18, bottom: 2 }}
                        >
                          <XAxis
                            dataKey="center"
                            type="number"
                            domain={[histDomainMin - pad, histDomainMax + pad]}
                            tickFormatter={(v: number) => v.toFixed(3)}
                            tick={{ fill: '#a1a1aa', fontSize: 10 }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            tick={{ fill: '#71717a', fontSize: 10 }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip
                            labelFormatter={(v) => `Avg matches/draw: ${Number(v).toFixed(4)}`}
                            formatter={(val) => [val, 'Random portfolios']}
                            contentStyle={{
                              backgroundColor: '#18181b',
                              borderColor: '#3f3f46',
                              borderRadius: 10,
                              fontSize: 12,
                              color: '#f4f4f5',
                            }}
                          />
                          <Area
                            type="monotone"
                            dataKey="count"
                            stroke="#71717a"
                            fill="#3f3f46"
                            fillOpacity={0.55}
                            strokeWidth={1.5}
                            isAnimationActive={false}
                          />
                          <ReferenceLine
                            x={mc.theoreticalExpectedAvg}
                            stroke="#d4d4d8"
                            strokeDasharray="3 3"
                            label={{
                              value: 'E[X]',
                              position: 'top',
                              fill: '#d4d4d8',
                              fontSize: 10,
                            }}
                          />
                          {blended && (
                            <ReferenceLine
                              x={blended.avgMatches}
                              stroke="#f59e0b"
                              strokeWidth={2}
                            />
                          )}
                          {bestOther && (
                            <ReferenceLine
                              x={bestOther.avgMatches}
                              stroke="#38bdf8"
                              strokeWidth={1.5}
                              strokeDasharray="4 2"
                            />
                          )}
                        </ComposedChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-400 font-mono tabular-nums">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 border-t border-dashed border-zinc-300" aria-hidden="true" />
                        <span className="font-sans">E[X]</span> {mc.theoreticalExpectedAvg.toFixed(4)}
                      </span>
                      {blended && (
                        <span className="inline-flex items-center gap-1.5 text-amber-300">
                          <span className="w-3 border-t-2 border-amber-500" aria-hidden="true" />
                          <span className="font-sans">Blended</span> {blended.avgMatches.toFixed(4)}
                        </span>
                      )}
                      {bestOther && (
                        <span className="inline-flex items-center gap-1.5 text-sky-300">
                          <span className="w-3 border-t border-dashed border-sky-400" aria-hidden="true" />
                          <span className="font-sans">Best single/equal ({bestOther.shortLabel})</span> {bestOther.avgMatches.toFixed(4)}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {/* Independent strategy comparison table */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-sm font-semibold text-zinc-100">
                      Strategy comparison ({bt.strategiesTested} independent tests)
                    </h3>
                    <span className="text-[11px] text-zinc-500">
                      Significance requires Bonferroni-adjusted p &lt; 0.05 (raw p &lt; {bt.bonferroniAlpha.toFixed(2)})
                    </span>
                  </div>
                  <div className="overflow-x-auto border border-zinc-800 rounded-xl">
                    <table className="w-full text-left text-xs min-w-[660px]">
                      <thead className="bg-zinc-950/60 text-zinc-400 border-b border-zinc-800">
                        <tr>
                          <th className="py-2.5 px-3 font-medium">Strategy</th>
                          <th className="py-2.5 px-3 font-medium">Avg (95% CI)</th>
                          <th className="py-2.5 px-3 font-medium">Δ vs E[X]</th>
                          <th className="py-2.5 px-3 font-medium">3+ hits</th>
                          <th className="py-2.5 px-3 font-medium">Sim pct</th>
                          <th className="py-2.5 px-3 font-medium">z-score</th>
                          <th className="py-2.5 px-3 font-medium">p (raw)</th>
                          <th className="py-2.5 px-3 font-medium">p (adj.)</th>
                          <th className="py-2.5 px-3 font-medium">Quarters &gt; E[X]</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/70 font-mono tabular-nums">
                        {bt.strategies.map((st) => (
                          <tr
                            key={st.id}
                            className={st.id === 'blended' ? 'bg-amber-500/5' : ''}
                          >
                            <td className="py-2.5 px-3 font-sans font-medium text-zinc-100 whitespace-nowrap">
                              {st.label}
                            </td>
                            <td className="py-2.5 px-3 text-zinc-200 whitespace-nowrap">
                              {st.avgMatches.toFixed(4)}{' '}
                              <span className="text-zinc-500 text-[11px]">
                                ({st.ci95Low.toFixed(3)}–{st.ci95High.toFixed(3)})
                              </span>
                            </td>
                            <td
                              className={`py-2.5 px-3 whitespace-nowrap ${
                                st.deltaVsExpected > 0 ? 'text-amber-300' : 'text-zinc-400'
                              }`}
                            >
                              {formatSigned(st.deltaVsExpected, 4)}
                            </td>
                            <td className="py-2.5 px-3 text-zinc-300">{st.hits3Plus}</td>
                            <td className="py-2.5 px-3 text-zinc-300">{st.empiricalPercentile.toFixed(1)}%</td>
                            <td className="py-2.5 px-3 text-zinc-300">{formatSigned(st.zScore, 2)}</td>
                            <td className="py-2.5 px-3 text-zinc-300">{formatPValue(st.pValueTwoSided)}</td>
                            <td
                              className={`py-2.5 px-3 font-semibold ${
                                st.outperformsRandomAdjusted ? 'text-amber-400' : 'text-zinc-400'
                              }`}
                            >
                              {formatPValue(st.pValueAdjusted)}
                            </td>
                            <td className="py-2.5 px-3 text-zinc-300">
                              {st.quartersBeatingExpected}/{st.quarters.length}
                            </td>
                          </tr>
                        ))}
                        <tr className="bg-zinc-950/40 text-zinc-400">
                          <td className="py-2.5 px-3 font-sans whitespace-nowrap">
                            Random mean ({mc.simulations.toLocaleString('en-US')} sims)
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {mc.simulatedMeanAvgMatches.toFixed(4)}{' '}
                            <span className="text-zinc-500 text-[11px]">
                              (P05–P95: {mc.simulatedP05.toFixed(3)}–{mc.simulatedP95.toFixed(3)})
                            </span>
                          </td>
                          <td className="py-2.5 px-3">0.0000</td>
                          <td className="py-2.5 px-3">{mc.simulatedMeanHits3Plus.toFixed(1)}</td>
                          <td className="py-2.5 px-3">50.0%</td>
                          <td className="py-2.5 px-3">0.00</td>
                          <td className="py-2.5 px-3">—</td>
                          <td className="py-2.5 px-3">—</td>
                          <td className="py-2.5 px-3">—</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Quarter consistency & match-count distribution */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-2">
                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold text-zinc-100">
                      Consistency across unseen quarters (Blended)
                    </h3>
                    <div className="h-48 w-full border border-zinc-800/80 bg-zinc-950/40 rounded-xl p-2 sm:p-3">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={quarterData} margin={{ top: 10, right: 8, left: -18, bottom: 0 }}>
                          <XAxis dataKey="quarter" tick={{ fill: '#a1a1aa', fontSize: 11 }} axisLine={false} tickLine={false} />
                          <YAxis
                            domain={[Math.max(0, mc.theoreticalExpectedAvg - 0.25), mc.theoreticalExpectedAvg + 0.25]}
                            tickFormatter={(v: number) => v.toFixed(2)}
                            tick={{ fill: '#71717a', fontSize: 10 }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip
                            formatter={(val) => [Number(val).toFixed(4), 'Blended avg']}
                            labelFormatter={(_label, payload) => {
                              const row = payload?.[0]?.payload as { quarter?: string; range?: string } | undefined;
                              return row ? `${row.quarter}: ${row.range}` : '';
                            }}
                            contentStyle={{
                              backgroundColor: '#18181b',
                              borderColor: '#3f3f46',
                              borderRadius: 10,
                              fontSize: 12,
                              color: '#f4f4f5',
                            }}
                          />
                          <ReferenceLine y={mc.theoreticalExpectedAvg} stroke="#d4d4d8" strokeDasharray="3 3" />
                          <Bar dataKey="Blended" fill="#f59e0b" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold text-zinc-100">
                      Match count distribution (0–4 hits)
                    </h3>
                    <div className="h-48 w-full border border-zinc-800/80 bg-zinc-950/40 rounded-xl p-2 sm:p-3">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={distData} margin={{ top: 10, right: 8, left: -20, bottom: 0 }}>
                          <XAxis dataKey="matches" tick={{ fill: '#a1a1aa', fontSize: 11 }} axisLine={false} tickLine={false} />
                          <YAxis tick={{ fill: '#71717a', fontSize: 10 }} axisLine={false} tickLine={false} />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: '#18181b',
                              borderColor: '#3f3f46',
                              borderRadius: 10,
                              fontSize: 12,
                              color: '#f4f4f5',
                            }}
                          />
                          <Legend wrapperStyle={{ fontSize: 11, color: '#a1a1aa' }} />
                          <Bar dataKey="Blended" fill="#f59e0b" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                          <Bar dataKey="Expected" fill="#52525b" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </div>

                {/* Top factor breakdown table */}
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold text-zinc-100">
                    Top 6 factor scores (next draw)
                  </h3>
                  <div className="overflow-x-auto border border-zinc-800 rounded-xl">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-zinc-950/60 text-zinc-400 border-b border-zinc-800">
                        <tr>
                          <th className="py-2.5 px-3 font-medium">Ball</th>
                          <th className="py-2.5 px-3 font-medium">Frequency</th>
                          <th className="py-2.5 px-3 font-medium">Gap (draws)</th>
                          <th className="py-2.5 px-3 font-medium">Follow-on</th>
                          <th className="py-2.5 px-3 font-medium">Blend</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/70 font-mono tabular-nums">
                        {item.breakdown.slice(0, 6).map((row) => (
                          <tr key={row.number}>
                            <td className="py-2.5 px-3 text-amber-300 font-semibold">
                              {padNumber(row.number)}
                            </td>
                            <td className="py-2.5 px-3 text-zinc-300">{row.frequencyScore.toFixed(2)}</td>
                            <td className="py-2.5 px-3 text-zinc-300">{row.overdueGap}</td>
                            <td className="py-2.5 px-3 text-zinc-300">{row.followOnHits}</td>
                            <td className="py-2.5 px-3 text-zinc-100">{row.blendedScore.toFixed(3)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      )}

      <DisclaimerBanner />
    </div>
  );
}
