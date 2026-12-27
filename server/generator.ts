import crypto from 'node:crypto';
import {
  DrawRecord,
  GAMES,
  GameId,
  SYSTEM_12_COUNT,
} from '../shared/lotto.ts';

export interface NumberWeight {
  number: number;
  countAll: number;
  countRecent: number;
  rateAll: number;
  rateRecent: number;
  weight: number;
}

export interface GeneratedPoolResult {
  gameId: GameId;
  shuffled: number[];
  sorted: number[];
  drawCountAll: number;
  drawCountRecent: number;
  attempts: number;
  weights: NumberWeight[];
  topWeights: NumberWeight[];
  generatedAt: string;
  poolSignature: string;
}

/** Cryptographically secure uniform float in [0, 1) with 53-bit precision. */
export function secureRandomFloat(): number {
  const buf = crypto.randomBytes(7);
  // Build a 53-bit unsigned integer
  const high = buf.readUInt32BE(0) >>> 11; // 21 bits
  const low = buf.readUInt32BE(3); // 32 bits
  const val = high * 0x100000000 + low;
  return val / 0x20000000000000; // 2^53
}

/** Encodes a set of numbers (1..58) into a single BigInt bitmask. */
export function encodeNumbersMask(nums: number[]): bigint {
  let mask = 0n;
  for (const n of nums) {
    mask |= 1n << BigInt(n);
  }
  return mask;
}

/** Fisher-Yates shuffle using crypto.randomInt. */
export function secureShuffle<T>(arr: readonly T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Exact smoothed weight formula required by specification:
 *   p = 6 / N
 *   rate(window) = (timesSeen + 50p) / (drawsInWindow + 50)
 *   weight = 0.5 * rate(all) / p + 0.5 * rate(last 100) / p
 */
export function computeNumberWeights(
  gameId: GameId,
  confirmedDrawsChronological: DrawRecord[]
): { weights: NumberWeight[]; drawCountAll: number; drawCountRecent: number } {
  const N = GAMES[gameId].maxNumber;
  const p = 6 / N;
  const priorDraws = 50;
  const priorCount = priorDraws * p;

  const drawCountAll = confirmedDrawsChronological.length;
  const recentWindow = confirmedDrawsChronological.slice(-100);
  const drawCountRecent = recentWindow.length;

  const countsAll = new Array<number>(N + 1).fill(0);
  const countsRecent = new Array<number>(N + 1).fill(0);

  for (const draw of confirmedDrawsChronological) {
    for (const num of draw.sorted) {
      if (num >= 1 && num <= N) countsAll[num]++;
    }
  }
  for (const draw of recentWindow) {
    for (const num of draw.sorted) {
      if (num >= 1 && num <= N) countsRecent[num]++;
    }
  }

  const weights: NumberWeight[] = [];
  for (let num = 1; num <= N; num++) {
    const rateAll = (countsAll[num] + priorCount) / (drawCountAll + priorDraws);
    const rateRecent = (countsRecent[num] + priorCount) / (drawCountRecent + priorDraws);
    const weight = 0.5 * (rateAll / p) + 0.5 * (rateRecent / p);
    weights.push({
      number: num,
      countAll: countsAll[num],
      countRecent: countsRecent[num],
      rateAll,
      rateRecent,
      weight,
    });
  }

  return { weights, drawCountAll, drawCountRecent };
}

/**
 * Weighted random sampling without replacement using a CSPRNG.
 */
export function sampleWeightedWithoutReplacement(
  items: readonly NumberWeight[],
  count: number,
  rng: () => number = secureRandomFloat
): number[] {
  if (count > items.length) {
    throw new Error(`Cannot sample ${count} items from pool of ${items.length}.`);
  }
  const remaining = items.map((item) => ({
    number: item.number,
    weight: Math.max(item.weight, 1e-9),
  }));
  const picked: number[] = [];

  for (let k = 0; k < count; k++) {
    let totalWeight = 0;
    for (const r of remaining) totalWeight += r.weight;

    let threshold = rng() * totalWeight;
    let chosenIdx = remaining.length - 1;
    for (let i = 0; i < remaining.length; i++) {
      threshold -= remaining[i].weight;
      if (threshold <= 0) {
        chosenIdx = i;
        break;
      }
    }
    picked.push(remaining[chosenIdx].number);
    remaining.splice(chosenIdx, 1);
  }

  return picked;
}

export function poolContainsPastWin(poolMask: bigint, pastMasks: readonly bigint[]): boolean {
  for (let i = 0; i < pastMasks.length; i++) {
    const m = pastMasks[i];
    if ((poolMask & m) === m) return true;
  }
  return false;
}

export function signPoolPayload(
  secret: string,
  payload: { gameId: GameId; userId: string; sorted: number[]; generatedAt: string }
): string {
  const data = `${payload.gameId}|${payload.userId}|${payload.sorted.join('-')}|${payload.generatedAt}`;
  return crypto.createHmac('sha256', secret).update(data).digest('hex');
}

/**
 * Server-only System 12 pool generator.
 * Guarantees no past confirmed 6-number winning set is fully inside the 12-number pool.
 */
export function generateSystem12Pool(
  gameId: GameId,
  confirmedDrawsChronological: DrawRecord[],
  options: {
    userId: string;
    signingSecret: string;
    rng?: () => number;
    maxAttempts?: number;
    now?: Date;
  }
): GeneratedPoolResult {
  const { weights, drawCountAll, drawCountRecent } = computeNumberWeights(
    gameId,
    confirmedDrawsChronological
  );
  const pastMasks = confirmedDrawsChronological.map((d) => encodeNumbersMask(d.sorted));
  const maxAttempts = options.maxAttempts ?? 500;
  const rng = options.rng ?? secureRandomFloat;

  let chosen: number[] | null = null;
  let attempts = 0;

  while (attempts < maxAttempts) {
    attempts++;
    const candidate = sampleWeightedWithoutReplacement(weights, SYSTEM_12_COUNT, rng);
    const mask = encodeNumbersMask(candidate);
    if (!poolContainsPastWin(mask, pastMasks)) {
      chosen = candidate;
      break;
    }
  }

  if (!chosen) {
    throw new Error(
      `Could not find a collision-free System 12 pool for ${gameId} after ${maxAttempts} attempts.`
    );
  }

  const sorted = [...chosen].sort((a, b) => a - b);
  const shuffled = secureShuffle(chosen);
  const generatedAt = (options.now ?? new Date()).toISOString();
  const poolSignature = signPoolPayload(options.signingSecret, {
    gameId,
    userId: options.userId,
    sorted,
    generatedAt,
  });

  const topWeights = [...weights]
    .sort((a, b) => b.weight - a.weight || a.number - b.number)
    .slice(0, 12);

  return {
    gameId,
    shuffled,
    sorted,
    drawCountAll,
    drawCountRecent,
    attempts,
    weights,
    topWeights,
    generatedAt,
    poolSignature,
  };
}
