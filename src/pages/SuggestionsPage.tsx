import React, { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  Legend,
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
    methodAvgMatches: number;
    randomAvgMatches: number;
    methodHits3Plus: number;
    randomHits3Plus: number;
    methodDistribution: Record<number, number>;
    randomDistribution: Record<number, number>;
    trainedModelEnabled: false;
    note: string;
  };
  disclaimer: string;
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
          Deterministic 6-number blend of smoothed frequency (40%), overdue gap (30%), and follow-on patterns (30%). No language model is used to pick numbers.
        </p>
      </div>

      <GameSelector
        value={selectedGame === 'today' ? 'all' : selectedGame}
        onChange={(next: GameId | 'all') => setSelectedGame(next === 'all' ? 'today' : next)}
        includeAll
        allLabel="Today's games"
      />

      {loading ? (
        <div className="h-56 rounded-2xl bg-zinc-900/50 border border-zinc-800 animate-pulse" />
      ) : error ? (
        <EmptyNotice title="Suggestions unavailable" message={error} />
      ) : suggestions.length === 0 ? (
        <EmptyNotice
          title="No games scheduled today"
          message="Select any game tab above to inspect its blended pattern explorer."
        />
      ) : (
        <div className="space-y-8">
          {suggestions.map((item) => {
            const game = GAMES[item.gameId];
            const distData = [0, 1, 2, 3, 4].map((k) => ({
              matches: `${k} hit${k === 1 ? '' : 's'}`,
              Blended: item.backtest.methodDistribution[k] ?? 0,
              Random: item.backtest.randomDistribution[k] ?? 0,
            }));
            const randomComp = randomPicks[item.gameId];

            return (
              <section
                key={item.gameId}
                className="border border-zinc-800 bg-zinc-900/40 rounded-2xl p-5 sm:p-6 space-y-6"
              >
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-zinc-400">
                      <span className="text-lg font-semibold text-zinc-100">{game.name}</span>
                      <span>·</span>
                      <span className="tabular-nums">{item.basedOnDraws.toLocaleString('en-US')} confirmed draws</span>
                      {item.latestDrawDate && (
                        <>
                          <span>·</span>
                          <span>Latest: {buildShortDate(item.latestDrawDate)}</span>
                        </>
                      )}
                    </div>
                    <LottoBalls numbers={item.suggestedSorted} size="md" compact />
                    <div className="text-xs text-zinc-500 font-mono tabular-nums">
                      Score-ranked order: {formatNumbers(item.suggestedDrawOrder)}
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

                {/* Out-of-sample backtest */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-4 border-t border-zinc-800/80">
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold text-zinc-100">
                      Unseen-draw backtest ({item.backtest.testedDraws} draws)
                    </h3>
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="border border-zinc-800 bg-zinc-950/50 rounded-xl p-3 space-y-1">
                        <div className="text-zinc-400">Blended avg matches</div>
                        <div className="text-xl font-bold font-mono tabular-nums text-amber-400">
                          {item.backtest.methodAvgMatches.toFixed(3)}
                        </div>
                        <div className="text-zinc-500 tabular-nums">
                          3+ matches: {item.backtest.methodHits3Plus}
                        </div>
                      </div>
                      <div className="border border-zinc-800 bg-zinc-950/50 rounded-xl p-3 space-y-1">
                        <div className="text-zinc-400">Random avg matches</div>
                        <div className="text-xl font-bold font-mono tabular-nums text-zinc-200">
                          {item.backtest.randomAvgMatches.toFixed(3)}
                        </div>
                        <div className="text-zinc-500 tabular-nums">
                          3+ matches: {item.backtest.randomHits3Plus}
                        </div>
                      </div>
                    </div>
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      {item.backtest.note}
                    </p>
                  </div>

                  <div className="h-44 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={distData} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                        <XAxis dataKey="matches" tick={{ fill: '#a1a1aa', fontSize: 11 }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fill: '#71717a', fontSize: 11 }} axisLine={false} tickLine={false} />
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
                        <Bar dataKey="Blended" fill="#f59e0b" radius={[3, 3, 0, 0]} />
                        <Bar dataKey="Random" fill="#52525b" radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Top factor breakdown table */}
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
              </section>
            );
          })}
        </div>
      )}

      <DisclaimerBanner />
    </div>
  );
}
