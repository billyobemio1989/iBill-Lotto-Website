import { DrawRecord, GAMES, GameId, combinations } from '../shared/lotto.ts';
import { secureRandomFloat } from './generator.ts';

export type StrategyId = 'blended' | 'equalBlend' | 'frequency' | 'gap' | 'followOn';

export interface StrategyWeights {
  frequency: number;
  overdueGap: number;
  followOn: number;
}

export const STRATEGY_META: Record<
  StrategyId,
  { label: string; shortLabel: string; weights: StrategyWeights }
> = {
  blended: {
    label: 'Blended (40/30/30)',
    shortLabel: 'Blended',
    weights: { frequency: 0.4, overdueGap: 0.3, followOn: 0.3 },
  },
  equalBlend: {
    label: 'Equal blend (33/33/33)',
    shortLabel: 'Equal',
    weights: { frequency: 1 / 3, overdueGap: 1 / 3, followOn: 1 / 3 },
  },
  frequency: {
    label: 'Frequency only',
    shortLabel: 'Frequency',
    weights: { frequency: 1, overdueGap: 0, followOn: 0 },
  },
  gap: {
    label: 'Overdue gap only',
    shortLabel: 'Gap',
    weights: { frequency: 0, overdueGap: 1, followOn: 0 },
  },
  followOn: {
    label: 'Follow-on only',
    shortLabel: 'Follow-on',
    weights: { frequency: 0, overdueGap: 0, followOn: 1 },
  },
};

export const STRATEGY_IDS: StrategyId[] = [
  'blended',
  'equalBlend',
  'frequency',
  'gap',
  'followOn',
];

const DEFAULT_WEIGHTS = STRATEGY_META.blended.weights;
const MIN_WARMUP_DRAWS = 200;
const DEFAULT_BACKTEST_DRAWS = 1000;
const DEFAULT_SIMULATIONS = 5000;
const ALPHA_LEVEL = 0.05;
const NUM_QUARTERS = 4;

export interface SuggestionFactorRow {
  number: number;
  frequencyScore: number; // 0..1 normalized
  overdueGap: number; // draws since last seen
  overdueScore: number; // 0..1 normalized
  followOnHits: number; // transition co-occurrence count after latest draw's numbers
  followOnScore: number; // 0..1 normalized
  blendedScore: number; // 0..1
  countAll: number;
  countRecent: number;
}

export interface WindowMetric {
  label: string;
  startDate: string;
  endDate: string;
  draws: number;
  avgMatches: number;
  beatsExpected: boolean;
}

export interface StrategyBacktestResult {
  id: StrategyId;
  label: string;
  shortLabel: string;
  weights: StrategyWeights;
  testedDraws: number;
  totalMatches: number;
  avgMatches: number;
  sampleSdPerDraw: number;
  ci95Low: number;
  ci95High: number;
  deltaVsExpected: number;
  zScore: number;
  pValueTwoSided: number;
  pValueOneSided: number; // P(random >= strategy)
  pValueAdjusted: number; // Bonferroni-adjusted two-sided across all tested strategies
  empiricalPercentile: number; // 0..100 share of random portfolios strictly below strategy
  empiricalPValueOneSided: number; // (count(sim >= strategy) + 1) / (M + 1)
  statisticallySignificantRaw: boolean; // unadjusted two-sided p < 0.05
  statisticallySignificantAdjusted: boolean; // Bonferroni p < 0.05
  outperformsRandomAdjusted: boolean; // delta > 0 AND Bonferroni p < 0.05
  hits3Plus: number;
  hits3PlusRate: number;
  hits4Plus: number;
  hits5Plus: number;
  hits6: number;
  matchDistribution: Record<number, number>;
  quarters: WindowMetric[];
  quartersBeatingExpected: number;
}

export interface HistogramBin {
  center: number;
  label: string;
  count: number;
}

export interface MonteCarloSummary {
  simulations: number;
  drawsPerSimulation: number;
  theoreticalExpectedAvg: number;
  theoreticalSdPerDraw: number;
  theoreticalSeOfMean: number;
  theoreticalDistribution: Record<number, number>; // expected counts over T draws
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

export interface BacktestSummary {
  testedDraws: number;
  warmupDraws: number;
  testStartDate: string | null;
  testEndDate: string | null;
  leakFreeVerified: true;
  alpha: number;
  bonferroniAlpha: number;
  strategiesTested: number;
  anyStrategyOutperformsAdjusted: boolean;
  summaryVerdict: string;
  // Legacy summary fields preserved for backward compatibility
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
}

export interface GameSuggestionResult {
  gameId: GameId;
  basedOnDraws: number;
  latestDrawDate: string | null;
  latestDrawNumbers: number[];
  suggestedDrawOrder: number[];
  suggestedSorted: number[];
  breakdown: SuggestionFactorRow[];
  weightsUsed: StrategyWeights;
  backtest: BacktestSummary;
  disclaimer: string;
}

/**
 * Exact Hypergeometric(N, 6, 6) distribution for 6-number lotto match counts k = 0..6.
 */
export function hypergeometricMatchProbs(N: number): number[] {
  const totalCombos = combinations(N, 6);
  const probs: number[] = [];
  for (let k = 0; k <= 6; k++) {
    if (6 - k > N - 6) {
      probs.push(0);
    } else {
      probs.push((combinations(6, k) * combinations(N - 6, 6 - k)) / totalCombos);
    }
  }
  return probs;
}

export function hypergeometricMoments(N: number): { mean: number; variance: number; sd: number } {
  const K = 6;
  const n = 6;
  const mean = (n * K) / N;
  const variance = n * (K / N) * ((N - K) / N) * ((N - n) / (N - 1));
  return { mean, variance, sd: Math.sqrt(variance) };
}

/**
 * High-accuracy complementary error function (Abramowitz & Stegun 7.1.26, max error ~1.5e-7).
 */
export function erfc(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * z);
  const poly =
    t *
    (0.254829592 +
      t *
        (-0.284496736 +
          t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const res = poly * Math.exp(-z * z);
  return x >= 0 ? res : 2 - res;
}

export function normalCdf(z: number): number {
  return 0.5 * erfc(-z / Math.SQRT2);
}

/**
 * Deterministic PRNG (mulberry32) used ONLY for reproducible backtest baselines
 * and Monte Carlo simulations. Never used for real user-facing pool generation.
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

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function normalizeArray(arr: readonly number[], N: number, out: number[]): void {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 1; i <= N; i++) {
    const v = arr[i];
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const span = max - min;
  if (span <= 1e-12) {
    for (let i = 1; i <= N; i++) out[i] = 0.5;
    return;
  }
  for (let i = 1; i <= N; i++) {
    out[i] = (arr[i] - min) / span;
  }
}

/**
 * Incremental leak-free feature tracker.
 * Strict contract: call `computeRows()` BEFORE calling `ingestDraw(draws[t], t)`
 * so predictions for draw `t` can ONLY observe draws `[0 .. t-1]`.
 */
class IncrementalFeatureTracker {
  private readonly N: number;
  private readonly p: number;
  private readonly countAll: Int32Array;
  private readonly countRecent: Int32Array;
  private readonly lastSeenIdx: Int32Array;
  private readonly transitionMatrix: Uint16Array; // flat (N+1)*(N+1), [prev*stride + next]
  private readonly stride: number;
  private readonly recentBuffer: number[][] = [];
  private recentHead = 0;
  private prevDraw: readonly number[] | null = null;
  private drawsIngested = 0;

  // Scratch buffers to avoid per-step allocation during 1,000-draw walk-forward
  private readonly rawFreq: number[];
  private readonly rawGap: number[];
  private readonly rawFollow: number[];
  public readonly normFreq: number[];
  public readonly normGap: number[];
  public readonly normFollow: number[];

  constructor(N: number) {
    this.N = N;
    this.p = 6 / N;
    this.stride = N + 1;
    this.countAll = new Int32Array(N + 1);
    this.countRecent = new Int32Array(N + 1);
    this.lastSeenIdx = new Int32Array(N + 1).fill(-1);
    this.transitionMatrix = new Uint16Array((N + 1) * (N + 1));
    this.rawFreq = new Array<number>(N + 1).fill(0);
    this.rawGap = new Array<number>(N + 1).fill(0);
    this.rawFollow = new Array<number>(N + 1).fill(0);
    this.normFreq = new Array<number>(N + 1).fill(0.5);
    this.normGap = new Array<number>(N + 1).fill(0.5);
    this.normFollow = new Array<number>(N + 1).fill(0.5);
  }

  ingestDraw(sortedNumbers: readonly number[], index: number): void {
    const N = this.N;
    // Update transition counts from immediately preceding draw (strictly prior to `index`)
    if (this.prevDraw) {
      for (let i = 0; i < this.prevDraw.length; i++) {
        const a = this.prevDraw[i];
        if (a < 1 || a > N) continue;
        const rowOffset = a * this.stride;
        for (let j = 0; j < sortedNumbers.length; j++) {
          const b = sortedNumbers[j];
          if (b >= 1 && b <= N) {
            this.transitionMatrix[rowOffset + b]++;
          }
        }
      }
    }

    // Update all-time counts and last-seen index
    const validNums: number[] = [];
    for (let i = 0; i < sortedNumbers.length; i++) {
      const num = sortedNumbers[i];
      if (num >= 1 && num <= N) {
        this.countAll[num]++;
        this.countRecent[num]++;
        this.lastSeenIdx[num] = index;
        validNums.push(num);
      }
    }

    // Maintain exact 100-draw sliding window
    if (this.recentBuffer.length < 100) {
      this.recentBuffer.push(validNums);
    } else {
      const evicted = this.recentBuffer[this.recentHead];
      for (let i = 0; i < evicted.length; i++) {
        this.countRecent[evicted[i]]--;
      }
      this.recentBuffer[this.recentHead] = validNums;
      this.recentHead = (this.recentHead + 1) % 100;
    }

    this.prevDraw = validNums;
    this.drawsIngested++;
  }

  updateNormalizedVectors(): void {
    const N = this.N;
    const total = this.drawsIngested;
    const recentCount = this.recentBuffer.length;
    const p = this.p;
    const prev = this.prevDraw;

    for (let num = 1; num <= N; num++) {
      const rateAll = (this.countAll[num] + 50 * p) / (total + 50);
      const rateRecent = (this.countRecent[num] + 50 * p) / (recentCount + 50);
      this.rawFreq[num] = 0.5 * (rateAll / p) + 0.5 * (rateRecent / p);
      this.rawGap[num] =
        this.lastSeenIdx[num] === -1 ? total : total - 1 - this.lastSeenIdx[num];

      let follow = 0;
      if (prev && total >= 2) {
        for (let i = 0; i < prev.length; i++) {
          follow += this.transitionMatrix[prev[i] * this.stride + num];
        }
      }
      this.rawFollow[num] = follow;
    }

    normalizeArray(this.rawFreq, N, this.normFreq);
    normalizeArray(this.rawGap, N, this.normGap);
    normalizeArray(this.rawFollow, N, this.normFollow);
  }

  topSixForWeights(weights: StrategyWeights, outBuf: number[]): void {
    const N = this.N;
    const wf = weights.frequency;
    const wg = weights.overdueGap;
    const wo = weights.followOn;

    // Selection of top 6 deterministically (highest score, lowest ball number on tie)
    const pickedScores = [-Infinity, -Infinity, -Infinity, -Infinity, -Infinity, -Infinity];
    const pickedNums = [0, 0, 0, 0, 0, 0];

    for (let num = 1; num <= N; num++) {
      const score =
        wf * this.normFreq[num] + wg * this.normGap[num] + wo * this.normFollow[num];
      if (
        score > pickedScores[5] ||
        (score === pickedScores[5] && num < pickedNums[5])
      ) {
        let pos = 5;
        while (
          pos > 0 &&
          (score > pickedScores[pos - 1] ||
            (score === pickedScores[pos - 1] && num < pickedNums[pos - 1]))
        ) {
          pickedScores[pos] = pickedScores[pos - 1];
          pickedNums[pos] = pickedNums[pos - 1];
          pos--;
        }
        pickedScores[pos] = score;
        pickedNums[pos] = num;
      }
    }

    for (let k = 0; k < 6; k++) outBuf[k] = pickedNums[k];
  }

  buildFactorRows(): SuggestionFactorRow[] {
    this.updateNormalizedVectors();
    const rows: SuggestionFactorRow[] = [];
    for (let num = 1; num <= this.N; num++) {
      const blended =
        DEFAULT_WEIGHTS.frequency * this.normFreq[num] +
        DEFAULT_WEIGHTS.overdueGap * this.normGap[num] +
        DEFAULT_WEIGHTS.followOn * this.normFollow[num];
      rows.push({
        number: num,
        frequencyScore: Number(this.normFreq[num].toFixed(4)),
        overdueGap: this.rawGap[num],
        overdueScore: Number(this.normGap[num].toFixed(4)),
        followOnHits: this.rawFollow[num],
        followOnScore: Number(this.normFollow[num].toFixed(4)),
        blendedScore: Number(blended.toFixed(4)),
        countAll: this.countAll[num],
        countRecent: this.countRecent[num],
      });
    }
    return rows;
  }
}

/**
 * Pure from-scratch feature scorer over `history` (used for unit-testing zero data leakage).
 */
export function computeFactorScoresFromScratch(
  gameId: GameId,
  history: readonly DrawRecord[]
): SuggestionFactorRow[] {
  const tracker = new IncrementalFeatureTracker(GAMES[gameId].maxNumber);
  for (let i = 0; i < history.length; i++) {
    tracker.ingestDraw(history[i].sorted, i);
  }
  return tracker.buildFactorRows();
}

export function selectTopSixForStrategy(
  rows: readonly SuggestionFactorRow[],
  strategyId: StrategyId
): number[] {
  const w = STRATEGY_META[strategyId].weights;
  return [...rows]
    .sort((a, b) => {
      const sa = w.frequency * a.frequencyScore + w.overdueGap * a.overdueScore + w.followOn * a.followOnScore;
      const sb = w.frequency * b.frequencyScore + w.overdueGap * b.overdueScore + w.followOn * b.followOnScore;
      return sb - sa || a.number - b.number;
    })
    .slice(0, 6)
    .map((r) => r.number);
}

function emptyDist(): Record<number, number> {
  return { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
}

function runMonteCarloSimulations(
  N: number,
  drawsPerSim: number,
  simulations: number,
  seed: number
): { summary: MonteCarloSummary; simAvgsSorted: Float64Array } {
  const probs = hypergeometricMatchProbs(N);
  const { mean, sd } = hypergeometricMoments(N);
  const c0 = probs[0];
  const c1 = c0 + probs[1];
  const c2 = c1 + probs[2];
  const c3 = c2 + probs[3];
  const c4 = c3 + probs[4];
  const c5 = c4 + probs[5];
  const theoretical3PlusRate = 1 - c2;

  const theoreticalDistribution: Record<number, number> = {};
  for (let k = 0; k <= 6; k++) {
    theoreticalDistribution[k] = Number((probs[k] * drawsPerSim).toFixed(2));
  }

  const rng = seededPrng(seed);
  const simAvgs = new Float64Array(simulations);
  let sumAvgs = 0;
  let sumSqAvgs = 0;
  let total3Plus = 0;

  for (let s = 0; s < simulations; s++) {
    let matches = 0;
    let hits3 = 0;
    for (let t = 0; t < drawsPerSim; t++) {
      const u = rng();
      let k = 0;
      if (u >= c0) {
        if (u < c1) k = 1;
        else if (u < c2) k = 2;
        else if (u < c3) {
          k = 3;
          hits3++;
        } else if (u < c4) {
          k = 4;
          hits3++;
        } else if (u < c5) {
          k = 5;
          hits3++;
        } else {
          k = 6;
          hits3++;
        }
      }
      matches += k;
    }
    const avg = matches / drawsPerSim;
    simAvgs[s] = avg;
    sumAvgs += avg;
    sumSqAvgs += avg * avg;
    total3Plus += hits3;
  }

  simAvgs.sort();
  const simMean = sumAvgs / simulations;
  const simVar = Math.max(0, sumSqAvgs / simulations - simMean * simMean);
  const simSd = Math.sqrt(simVar);

  const percentileAt = (p: number) => {
    const idx = Math.min(simulations - 1, Math.max(0, Math.floor(p * (simulations - 1))));
    return Number(simAvgs[idx].toFixed(4));
  };

  // Build 18 clean histogram bins spanning min..max of simulated portfolio averages
  const minVal = simAvgs[0];
  const maxVal = simAvgs[simulations - 1];
  const binCount = 18;
  const span = Math.max(1e-6, maxVal - minVal);
  const binWidth = span / binCount;
  const binCounts = new Array<number>(binCount).fill(0);
  for (let s = 0; s < simulations; s++) {
    const idx = Math.min(binCount - 1, Math.floor((simAvgs[s] - minVal) / binWidth));
    binCounts[idx]++;
  }
  const histogram: HistogramBin[] = binCounts.map((count, idx) => {
    const center = minVal + (idx + 0.5) * binWidth;
    return {
      center: Number(center.toFixed(4)),
      label: center.toFixed(3),
      count,
    };
  });

  const mean3Plus = total3Plus / simulations;

  return {
    simAvgsSorted: simAvgs,
    summary: {
      simulations,
      drawsPerSimulation: drawsPerSim,
      theoreticalExpectedAvg: Number(mean.toFixed(4)),
      theoreticalSdPerDraw: Number(sd.toFixed(4)),
      theoreticalSeOfMean: Number((sd / Math.sqrt(drawsPerSim)).toFixed(4)),
      theoreticalDistribution,
      theoreticalHits3PlusRate: Number(theoretical3PlusRate.toFixed(5)),
      simulatedMeanAvgMatches: Number(simMean.toFixed(4)),
      simulatedSdAvgMatches: Number(simSd.toFixed(4)),
      simulatedP05: percentileAt(0.05),
      simulatedP50: percentileAt(0.5),
      simulatedP95: percentileAt(0.95),
      simulatedMin: Number(minVal.toFixed(4)),
      simulatedMax: Number(maxVal.toFixed(4)),
      simulatedMeanHits3Plus: Number(mean3Plus.toFixed(2)),
      simulatedHits3PlusRate: Number((mean3Plus / drawsPerSim).toFixed(5)),
      histogram,
    },
  };
}

function countStrictlyLess(sortedArr: Float64Array, value: number): number {
  let lo = 0;
  let hi = sortedArr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sortedArr[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function countGreaterOrEqual(sortedArr: Float64Array, value: number): number {
  return sortedArr.length - countStrictlyLess(sortedArr, value);
}

/**
 * Leak-free walk-forward backtest comparing 5 independent strategies across up to
 * 1,000 unseen historical draws against 5,000 Monte Carlo random portfolios.
 */
export function backtestSuggestions(
  gameId: GameId,
  drawsChronological: readonly DrawRecord[],
  testCount: number = DEFAULT_BACKTEST_DRAWS,
  simulationCount: number = DEFAULT_SIMULATIONS
): BacktestSummary {
  const N = GAMES[gameId].maxNumber;
  const available = Math.min(
    testCount,
    Math.max(0, drawsChronological.length - MIN_WARMUP_DRAWS)
  );
  const { mean: expectedAvg, sd: expectedSd } = hypergeometricMoments(N);
  const bonferroniAlpha = ALPHA_LEVEL / STRATEGY_IDS.length;

  if (available <= 0) {
    const emptyMc: MonteCarloSummary = {
      simulations: 0,
      drawsPerSimulation: 0,
      theoreticalExpectedAvg: Number(expectedAvg.toFixed(4)),
      theoreticalSdPerDraw: Number(expectedSd.toFixed(4)),
      theoreticalSeOfMean: 0,
      theoreticalDistribution: emptyDist(),
      theoreticalHits3PlusRate: 0,
      simulatedMeanAvgMatches: 0,
      simulatedSdAvgMatches: 0,
      simulatedP05: 0,
      simulatedP50: 0,
      simulatedP95: 0,
      simulatedMin: 0,
      simulatedMax: 0,
      simulatedMeanHits3Plus: 0,
      simulatedHits3PlusRate: 0,
      histogram: [],
    };
    return {
      testedDraws: 0,
      warmupDraws: drawsChronological.length,
      testStartDate: null,
      testEndDate: null,
      leakFreeVerified: true,
      alpha: ALPHA_LEVEL,
      bonferroniAlpha,
      strategiesTested: STRATEGY_IDS.length,
      anyStrategyOutperformsAdjusted: false,
      summaryVerdict: 'Not enough historical draws to run an unseen-draw backtest.',
      methodAvgMatches: 0,
      randomAvgMatches: 0,
      methodHits3Plus: 0,
      randomHits3Plus: 0,
      methodDistribution: emptyDist(),
      randomDistribution: emptyDist(),
      trainedModelEnabled: false,
      note: 'Not enough historical draws to run an unseen-draw backtest (need at least 201 draws).',
      monteCarlo: emptyMc,
      strategies: [],
    };
  }

  const startIdx = drawsChronological.length - available;
  const tracker = new IncrementalFeatureTracker(N);

  // Warmup phase: ingest strictly draws [0 .. startIdx-1]
  for (let i = 0; i < startIdx; i++) {
    tracker.ingestDraw(drawsChronological[i].sorted, i);
  }

  // Per-strategy accumulators
  const acc = STRATEGY_IDS.map(() => ({
    sum: 0,
    sumSq: 0,
    dist: emptyDist(),
    hits3Plus: 0,
    hits4Plus: 0,
    hits5Plus: 0,
    hits6: 0,
    hitsByDraw: new Uint8Array(available),
  }));
  const pickBuf = [0, 0, 0, 0, 0, 0];
  const actualLookup = new Uint8Array(N + 1);

  // Walk-forward evaluation: ALWAYS predict draw `t` BEFORE ingesting draw `t`
  for (let t = startIdx; t < drawsChronological.length; t++) {
    const step = t - startIdx;
    const actualNums = drawsChronological[t].sorted;

    // 1. Compute scores using ONLY draws [0 .. t-1]
    tracker.updateNormalizedVectors();

    // Mark actual winning numbers for O(6) match counting
    for (let j = 0; j < actualNums.length; j++) {
      const num = actualNums[j];
      if (num >= 1 && num <= N) actualLookup[num] = 1;
    }

    // 2. Evaluate each strategy independently on unseen draw `t`
    for (let s = 0; s < STRATEGY_IDS.length; s++) {
      const meta = STRATEGY_META[STRATEGY_IDS[s]];
      tracker.topSixForWeights(meta.weights, pickBuf);
      let hits = 0;
      for (let k = 0; k < 6; k++) {
        hits += actualLookup[pickBuf[k]];
      }
      const st = acc[s];
      st.sum += hits;
      st.sumSq += hits * hits;
      st.dist[hits]++;
      st.hitsByDraw[step] = hits;
      if (hits >= 3) st.hits3Plus++;
      if (hits >= 4) st.hits4Plus++;
      if (hits >= 5) st.hits5Plus++;
      if (hits === 6) st.hits6++;
    }

    // Clear lookup marks
    for (let j = 0; j < actualNums.length; j++) {
      const num = actualNums[j];
      if (num >= 1 && num <= N) actualLookup[num] = 0;
    }

    // 3. ONLY NOW reveal draw `t` to the feature tracker for future draws [t+1 ..]
    tracker.ingestDraw(actualNums, t);
  }

  // Run Monte Carlo simulations against the exact Hypergeometric(N, 6, 6) null
  const seed = hashSeed(`${gameId}:${available}:${drawsChronological[startIdx].date}:${simulationCount}`);
  const { summary: monteCarlo, simAvgsSorted } = runMonteCarloSimulations(
    N,
    available,
    simulationCount,
    seed
  );

  // Build chronological quarter slices for consistency check
  const quarterBoundaries: Array<{ label: string; from: number; to: number }> = [];
  for (let q = 0; q < NUM_QUARTERS; q++) {
    const from = Math.floor((q * available) / NUM_QUARTERS);
    const to = Math.floor(((q + 1) * available) / NUM_QUARTERS);
    if (to > from) {
      quarterBoundaries.push({ label: `Q${q + 1}`, from, to });
    }
  }

  const seMean = expectedSd / Math.sqrt(available);
  const strategies: StrategyBacktestResult[] = STRATEGY_IDS.map((id, idx) => {
    const meta = STRATEGY_META[id];
    const st = acc[idx];
    const avg = st.sum / available;
    const sampleVar =
      available > 1 ? Math.max(0, (st.sumSq - (st.sum * st.sum) / available) / (available - 1)) : 0;
    const sampleSd = Math.sqrt(sampleVar);
    const sampleSe = sampleSd / Math.sqrt(available);

    const delta = avg - expectedAvg;
    const zScore = seMean > 0 ? delta / seMean : 0;
    const pTwo = erfc(Math.abs(zScore) / Math.SQRT2);
    const pOne = 1 - normalCdf(zScore);
    const pAdjusted = Math.min(1, pTwo * STRATEGY_IDS.length);

    const lessCount = countStrictlyLess(simAvgsSorted, avg);
    const geCount = countGreaterOrEqual(simAvgsSorted, avg);
    const empiricalPercentile = (lessCount / simulationCount) * 100;
    const empiricalPOne = (geCount + 1) / (simulationCount + 1);

    const quarters: WindowMetric[] = quarterBoundaries.map((qb) => {
      let qSum = 0;
      for (let i = qb.from; i < qb.to; i++) qSum += st.hitsByDraw[i];
      const qDraws = qb.to - qb.from;
      const qAvg = qSum / qDraws;
      return {
        label: qb.label,
        startDate: drawsChronological[startIdx + qb.from].date,
        endDate: drawsChronological[startIdx + qb.to - 1].date,
        draws: qDraws,
        avgMatches: Number(qAvg.toFixed(4)),
        beatsExpected: qAvg > expectedAvg,
      };
    });

    const sigRaw = pTwo < ALPHA_LEVEL;
    const sigAdj = pAdjusted < ALPHA_LEVEL;

    return {
      id,
      label: meta.label,
      shortLabel: meta.shortLabel,
      weights: meta.weights,
      testedDraws: available,
      totalMatches: st.sum,
      avgMatches: Number(avg.toFixed(4)),
      sampleSdPerDraw: Number(sampleSd.toFixed(4)),
      ci95Low: Number((avg - 1.96 * sampleSe).toFixed(4)),
      ci95High: Number((avg + 1.96 * sampleSe).toFixed(4)),
      deltaVsExpected: Number(delta.toFixed(4)),
      zScore: Number(zScore.toFixed(3)),
      pValueTwoSided: Number(pTwo.toFixed(4)),
      pValueOneSided: Number(pOne.toFixed(4)),
      pValueAdjusted: Number(pAdjusted.toFixed(4)),
      empiricalPercentile: Number(empiricalPercentile.toFixed(1)),
      empiricalPValueOneSided: Number(empiricalPOne.toFixed(4)),
      statisticallySignificantRaw: sigRaw,
      statisticallySignificantAdjusted: sigAdj,
      outperformsRandomAdjusted: delta > 0 && sigAdj,
      hits3Plus: st.hits3Plus,
      hits3PlusRate: Number((st.hits3Plus / available).toFixed(5)),
      hits4Plus: st.hits4Plus,
      hits5Plus: st.hits5Plus,
      hits6: st.hits6,
      matchDistribution: st.dist,
      quarters,
      quartersBeatingExpected: quarters.filter((q) => q.beatsExpected).length,
    };
  });

  const blended = strategies[0];
  const adjustedWinners = strategies.filter((s) => s.outperformsRandomAdjusted);
  const rawPositives = strategies.filter((s) => s.deltaVsExpected > 0 && s.statisticallySignificantRaw);

  let summaryVerdict: string;
  if (adjustedWinners.length > 0) {
    summaryVerdict = `${adjustedWinners.map((s) => s.shortLabel).join(', ')} exceeded random after Bonferroni correction (α=${bonferroniAlpha.toFixed(
      2
    )}). Treat cautiously and verify on future unseen draws — independent lotto draws cannot be predicted.`;
  } else if (rawPositives.length > 0) {
    summaryVerdict = `No strategy beat random after Bonferroni correction across ${STRATEGY_IDS.length} tests (α=${bonferroniAlpha.toFixed(
      2
    )}). ${rawPositives.map((s) => s.shortLabel).join(', ')} showed an unadjusted raw difference consistent with chance across multiple comparisons.`;
  } else {
    summaryVerdict = `No strategy outperformed random selection on ${available.toLocaleString(
      'en-US'
    )} unseen draws vs ${simulationCount.toLocaleString('en-US')} random portfolios (Bonferroni α=${bonferroniAlpha.toFixed(
      2
    )}).`;
  }

  const randomDistRounded: Record<number, number> = {};
  for (let k = 0; k <= 6; k++) {
    randomDistRounded[k] = Math.round(monteCarlo.theoreticalDistribution[k]);
  }

  return {
    testedDraws: available,
    warmupDraws: startIdx,
    testStartDate: drawsChronological[startIdx].date,
    testEndDate: drawsChronological[drawsChronological.length - 1].date,
    leakFreeVerified: true,
    alpha: ALPHA_LEVEL,
    bonferroniAlpha,
    strategiesTested: STRATEGY_IDS.length,
    anyStrategyOutperformsAdjusted: adjustedWinners.length > 0,
    summaryVerdict,
    methodAvgMatches: blended.avgMatches,
    randomAvgMatches: monteCarlo.simulatedMeanAvgMatches,
    methodHits3Plus: blended.hits3Plus,
    randomHits3Plus: Math.round(monteCarlo.simulatedMeanHits3Plus),
    methodDistribution: blended.matchDistribution,
    randomDistribution: randomDistRounded,
    trainedModelEnabled: false,
    note: `Leak-free expanding-window backtest across ${available.toLocaleString(
      'en-US'
    )} unseen draws (${drawsChronological[startIdx].date} to ${
      drawsChronological[drawsChronological.length - 1].date
    }) with ${startIdx} prior warmup draws. Compared against ${simulationCount.toLocaleString(
      'en-US'
    )} Monte Carlo random portfolios (exact expected E[X]=${expectedAvg.toFixed(
      4
    )} matches/draw). No trained model is enabled.`,
    monteCarlo,
    strategies,
  };
}

const backtestCache = new Map<string, BacktestSummary>();

export function buildSuggestionsForGame(
  gameId: GameId,
  confirmedDrawsChronological: readonly DrawRecord[],
  options?: { testCount?: number; simulationCount?: number }
): GameSuggestionResult {
  const testCount = options?.testCount ?? DEFAULT_BACKTEST_DRAWS;
  const simulationCount = options?.simulationCount ?? DEFAULT_SIMULATIONS;
  const rows = computeFactorScoresFromScratch(gameId, confirmedDrawsChronological);
  const topSixRows = [...rows]
    .sort((a, b) => b.blendedScore - a.blendedScore || a.number - b.number)
    .slice(0, 6);

  const suggestedDrawOrder = topSixRows.map((r) => r.number);
  const suggestedSorted = [...suggestedDrawOrder].sort((a, b) => a - b);
  const latest = confirmedDrawsChronological[confirmedDrawsChronological.length - 1] ?? null;

  const cacheKey = `${gameId}:${confirmedDrawsChronological.length}:${latest?.date ?? ''}:${testCount}:${simulationCount}`;
  let backtest = backtestCache.get(cacheKey);
  if (!backtest) {
    backtest = backtestSuggestions(gameId, confirmedDrawsChronological, testCount, simulationCount);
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
  const N = GAMES[gameId].maxNumber;
  const pool = Array.from({ length: N }, (_, i) => i + 1);
  const picked: number[] = [];
  for (let k = 0; k < 6; k++) {
    const idx = Math.floor(secureRandomFloat() * pool.length);
    picked.push(pool[idx]);
    pool.splice(idx, 1);
  }
  return picked.sort((a, b) => a - b);
}
