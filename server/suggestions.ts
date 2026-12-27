import { DrawRecord, GAMES, GameId } from '../shared/lotto.ts';
import { secureRandomFloat } from './generator.ts';

export interface SuggestionFactorRow {
  number: number;
  frequencyScore: number; // 0..1 normalized
  overdueGap: number; // draws since last seen
  overdueScore: number; // 0..1 normalized
  followOnHits: number; // appearances right after latest draw's numbers
  followOnScore: number; // 0..1 normalized
  blendedScore: number; // 0..1
  countAll: number;
  countRecent: number;
}

export interface BacktestSummary {
  testedDraws: number;
  methodAvgMatches: number;
  randomAvgMatches: number;
  methodHits3Plus: number;
  randomHits3Plus: number;
  methodDistribution: Record<number, number>;
  randomDistribution: Record<number, number>;
  trainedModelEnabled: false;
  note: string;
}

export interface GameSuggestionResult {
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
  backtest: BacktestSummary;
  disclaimer: string;
}

const DEFAULT_WEIGHTS = {
  frequency: 0.4,
  overdueGap: 0.3,
  followOn: 0.3,
};

function computeScoresAt(
  gameId: GameId,
  history: readonly DrawRecord[]
): SuggestionFactorRow[] {
  const N = GAMES[gameId].maxNumber;
  const p = 6 / N;
  const totalDraws = history.length;
  const recent = history.slice(-100);
  const recentCount = recent.length;

  const countAll = new Array<number>(N + 1).fill(0);
  const countRecent = new Array<number>(N + 1).fill(0);
  const lastSeenIdx = new Array<number>(N + 1).fill(-1);

  for (let i = 0; i < totalDraws; i++) {
    for (const num of history[i].sorted) {
      if (num >= 1 && num <= N) {
        countAll[num]++;
        lastSeenIdx[num] = i;
      }
    }
  }
  for (const d of recent) {
    for (const num of d.sorted) {
      if (num >= 1 && num <= N) countRecent[num]++;
    }
  }

  // Follow-on matrix strictly relative to the immediately preceding draw's 6 numbers
  const followOnHits = new Array<number>(N + 1).fill(0);
  if (totalDraws >= 2) {
    const latestSet = new Set(history[totalDraws - 1].sorted);
    for (let i = 0; i < totalDraws - 1; i++) {
      const hasTrigger = history[i].sorted.some((num) => latestSet.has(num));
      if (!hasTrigger) continue;
      for (const nextNum of history[i + 1].sorted) {
        if (nextNum >= 1 && nextNum <= N) {
          followOnHits[nextNum]++;
        }
      }
    }
  }

  const rawFreq = new Array<number>(N + 1).fill(0);
  const rawGap = new Array<number>(N + 1).fill(0);
  for (let num = 1; num <= N; num++) {
    const rateAll = (countAll[num] + 50 * p) / (totalDraws + 50);
    const rateRecent = (countRecent[num] + 50 * p) / (recentCount + 50);
    rawFreq[num] = 0.5 * (rateAll / p) + 0.5 * (rateRecent / p);
    rawGap[num] = lastSeenIdx[num] === -1 ? totalDraws : totalDraws - 1 - lastSeenIdx[num];
  }

  const normalize = (arr: number[]): number[] => {
    let min = Infinity;
    let max = -Infinity;
    for (let i = 1; i <= N; i++) {
      if (arr[i] < min) min = arr[i];
      if (arr[i] > max) max = arr[i];
    }
    const span = max - min;
    const out = new Array<number>(N + 1).fill(0.5);
    if (span <= 1e-9) return out;
    for (let i = 1; i <= N; i++) {
      out[i] = (arr[i] - min) / span;
    }
    return out;
  };

  const normFreq = normalize(rawFreq);
  const normGap = normalize(rawGap);
  const normFollow = normalize(followOnHits);

  const rows: SuggestionFactorRow[] = [];
  for (let num = 1; num <= N; num++) {
    const blended =
      DEFAULT_WEIGHTS.frequency * normFreq[num] +
      DEFAULT_WEIGHTS.overdueGap * normGap[num] +
      DEFAULT_WEIGHTS.followOn * normFollow[num];
    rows.push({
      number: num,
      frequencyScore: Number(normFreq[num].toFixed(4)),
      overdueGap: rawGap[num],
      overdueScore: Number(normGap[num].toFixed(4)),
      followOnHits: followOnHits[num],
      followOnScore: Number(normFollow[num].toFixed(4)),
      blendedScore: Number(blended.toFixed(4)),
      countAll: countAll[num],
      countRecent: countRecent[num],
    });
  }

  return rows;
}

function pickRandomSix(N: number, rng: () => number): number[] {
  const pool = Array.from({ length: N }, (_, i) => i + 1);
  const picked: number[] = [];
  for (let k = 0; k < 6; k++) {
    const idx = Math.floor(rng() * pool.length);
    picked.push(pool[idx]);
    pool.splice(idx, 1);
  }
  return picked;
}

/**
 * Deterministic PRNG (mulberry32) used ONLY for reproducible backtest baselines.
 * Never used for real user-facing pool generation.
 */
function seededPrng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Walk-forward out-of-sample evaluation on unseen draws.
 * Strictly compares blended heuristic vs random 6-number picks on draws[start..end-1].
 */
export function backtestSuggestions(
  gameId: GameId,
  drawsChronological: readonly DrawRecord[],
  testCount: number = 120
): BacktestSummary {
  const N = GAMES[gameId].maxNumber;
  const available = Math.min(testCount, Math.max(0, drawsChronological.length - 120));
  const methodDist: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  const randomDist: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };

  if (available <= 0) {
    return {
      testedDraws: 0,
      methodAvgMatches: 0,
      randomAvgMatches: 0,
      methodHits3Plus: 0,
      randomHits3Plus: 0,
      methodDistribution: methodDist,
      randomDistribution: randomDist,
      trainedModelEnabled: false,
      note: 'Not enough historical draws to run an unseen-draw backtest.',
    };
  }

  const startIdx = drawsChronological.length - available;
  const rng = seededPrng(gameId.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7));
  let methodSum = 0;
  let randomSum = 0;
  let method3Plus = 0;
  let random3Plus = 0;

  for (let t = startIdx; t < drawsChronological.length; t++) {
    const historySlice = drawsChronological.slice(0, t);
    const actualSet = new Set(drawsChronological[t].sorted);

    const scores = computeScoresAt(gameId, historySlice);
    const topSix = [...scores]
      .sort((a, b) => b.blendedScore - a.blendedScore || a.number - b.number)
      .slice(0, 6)
      .map((r) => r.number);
    const randSix = pickRandomSix(N, rng);

    const mHits = topSix.filter((n) => actualSet.has(n)).length;
    const rHits = randSix.filter((n) => actualSet.has(n)).length;

    methodDist[mHits]++;
    randomDist[rHits]++;
    methodSum += mHits;
    randomSum += rHits;
    if (mHits >= 3) method3Plus++;
    if (rHits >= 3) random3Plus++;
  }

  const methodAvg = methodSum / available;
  const randomAvg = randomSum / available;
  const expectedAvg = (6 * 6) / N;

  return {
    testedDraws: available,
    methodAvgMatches: Number(methodAvg.toFixed(3)),
    randomAvgMatches: Number(randomAvg.toFixed(3)),
    methodHits3Plus: method3Plus,
    randomHits3Plus: random3Plus,
    methodDistribution: methodDist,
    randomDistribution: randomDist,
    trainedModelEnabled: false,
    note: `Walk-forward test on ${available} unseen draws. Theoretical random expectation is ${expectedAvg.toFixed(
      3
    )} matches/draw. No trained model is enabled because historical heuristics have not beaten random odds on unseen draws.`,
  };
}

const backtestCache = new Map<string, BacktestSummary>();

export function buildSuggestionsForGame(
  gameId: GameId,
  confirmedDrawsChronological: readonly DrawRecord[]
): GameSuggestionResult {
  const rows = computeScoresAt(gameId, confirmedDrawsChronological);
  const topSixRows = [...rows]
    .sort((a, b) => b.blendedScore - a.blendedScore || a.number - b.number)
    .slice(0, 6);

  const suggestedDrawOrder = topSixRows.map((r) => r.number);
  const suggestedSorted = [...suggestedDrawOrder].sort((a, b) => a - b);
  const latest = confirmedDrawsChronological[confirmedDrawsChronological.length - 1] ?? null;

  const cacheKey = `${gameId}:${confirmedDrawsChronological.length}:${latest?.date ?? ''}`;
  let backtest = backtestCache.get(cacheKey);
  if (!backtest) {
    backtest = backtestSuggestions(gameId, confirmedDrawsChronological, 120);
    backtestCache.set(cacheKey, backtest);
  }

  // Keep top 12 breakdown rows for concise inspection without hiding real data
  const breakdown = [...rows]
    .sort((a, b) => b.blendedScore - a.blendedScore || a.number - b.number)
    .slice(0, 12);

  return {
    gameId,
    basedOnDraws: confirmedDrawsChronological.length,
    latestDrawDate: latest?.date ?? null,
    latestDrawNumbers: latest?.sorted ?? [],
    suggestedDrawOrder,
    suggestedSorted,
    breakdown,
    weightsUsed: DEFAULT_WEIGHTS,
    backtest,
    disclaimer:
      'Every draw is an independent random event. Blending frequency, overdue gap, and follow-on counts is purely descriptive and does not improve your odds of winning.',
  };
}

export function buildRandomComparisonPick(gameId: GameId): number[] {
  return pickRandomSix(GAMES[gameId].maxNumber, secureRandomFloat).sort((a, b) => a - b);
}
