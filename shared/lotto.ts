export type GameId =
  | 'lotto642'
  | 'megalotto645'
  | 'superlotto649'
  | 'grandlotto655'
  | 'ultralotto658';

export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = Sun ... 6 = Sat

export interface GameConfig {
  id: GameId;
  shortName: string; // e.g., "6/42"
  name: string; // e.g., "Lotto 6/42"
  csvName: string; // Exact name in attached CSV
  gmaHeadingAliases: string[]; // Known headings on GMA daily results page
  slug: GameId;
  maxNumber: number;
  pickCount: 6;
  drawDays: DayOfWeek[]; // Asia/Manila draw days (9 PM)
  drawDayLabels: string[];
  accentHex: string;
  ticketPricePhp: number;
  jackpotMinPhp: number;
  prizesPhp: {
    match5: number;
    match4: number;
    match3: number;
  };
}

export const SYSTEM_12_COUNT = 12;
export const SYSTEM_12_COMBINATIONS = 924; // C(12, 6)
export const TICKET_PRICE_PHP = 25; // Current PCSO draw ticket price benchmark
export const SYSTEM_12_COST_PHP = SYSTEM_12_COMBINATIONS * TICKET_PRICE_PHP; // P23,100
export const GMA_HOST = 'https://www.gmanetwork.com';
export const PCSO_VERIFY_URL = 'https://www.pcso.gov.ph/SearchLottoResult.aspx';
export const MANILA_TZ = 'Asia/Manila';
export const POOL_LOCK_MS = 24 * 60 * 60 * 1000;

export const MONTHS_LOWER = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
] as const;

export const MONTHS_TITLE = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export const DAY_NAMES = [
  'Sun',
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
] as const;

export const GAMES: Record<GameId, GameConfig> = {
  lotto642: {
    id: 'lotto642',
    shortName: '6/42',
    name: 'Lotto 6/42',
    csvName: 'Lotto 6/42',
    gmaHeadingAliases: ['Lotto 6/42', '6/42 Lotto', 'Lotto6/42'],
    slug: 'lotto642',
    maxNumber: 42,
    pickCount: 6,
    drawDays: [2, 4, 6], // Tue, Thu, Sat
    drawDayLabels: ['Tue', 'Thu', 'Sat'],
    accentHex: '#f59e0b',
    ticketPricePhp: TICKET_PRICE_PHP,
    jackpotMinPhp: 5940000,
    prizesPhp: { match5: 24000, match4: 800, match3: 20 },
  },
  megalotto645: {
    id: 'megalotto645',
    shortName: '6/45',
    name: 'Megalotto 6/45',
    csvName: 'Megalotto 6/45',
    gmaHeadingAliases: ['Megalotto 6/45', 'Mega Lotto 6/45', 'MegaLotto 6/45'],
    slug: 'megalotto645',
    maxNumber: 45,
    pickCount: 6,
    drawDays: [1, 3, 5], // Mon, Wed, Fri
    drawDayLabels: ['Mon', 'Wed', 'Fri'],
    accentHex: '#fbbf24',
    ticketPricePhp: TICKET_PRICE_PHP,
    jackpotMinPhp: 8910000,
    prizesPhp: { match5: 32000, match4: 1000, match3: 30 },
  },
  superlotto649: {
    id: 'superlotto649',
    shortName: '6/49',
    name: 'Superlotto 6/49',
    csvName: 'Superlotto 6/49',
    gmaHeadingAliases: ['Superlotto 6/49', 'Super Lotto 6/49', 'SuperLotto 6/49'],
    slug: 'superlotto649',
    maxNumber: 49,
    pickCount: 6,
    drawDays: [2, 4, 0], // Tue, Thu, Sun
    drawDayLabels: ['Tue', 'Thu', 'Sun'],
    accentHex: '#d97706',
    ticketPricePhp: TICKET_PRICE_PHP,
    jackpotMinPhp: 15840000,
    prizesPhp: { match5: 50000, match4: 1200, match3: 50 },
  },
  grandlotto655: {
    id: 'grandlotto655',
    shortName: '6/55',
    name: 'Grand Lotto 6/55',
    csvName: 'Grand Lotto 6/55',
    gmaHeadingAliases: ['Grand Lotto 6/55', 'GrandLotto 6/55', 'Grandlotto 6/55'],
    slug: 'grandlotto655',
    maxNumber: 55,
    pickCount: 6,
    drawDays: [1, 3, 6], // Mon, Wed, Sat
    drawDayLabels: ['Mon', 'Wed', 'Sat'],
    accentHex: '#ea580c',
    ticketPricePhp: TICKET_PRICE_PHP,
    jackpotMinPhp: 29700000,
    prizesPhp: { match5: 100000, match4: 1500, match3: 60 },
  },
  ultralotto658: {
    id: 'ultralotto658',
    shortName: '6/58',
    name: 'Ultra Lotto 6/58',
    csvName: 'Ultra Lotto 6/58',
    gmaHeadingAliases: ['Ultra Lotto 6/58', 'UltraLotto 6/58', 'Ultralotto 6/58'],
    slug: 'ultralotto658',
    maxNumber: 58,
    pickCount: 6,
    drawDays: [2, 5, 0], // Tue, Fri, Sun
    drawDayLabels: ['Tue', 'Fri', 'Sun'],
    accentHex: '#f97316',
    ticketPricePhp: TICKET_PRICE_PHP,
    jackpotMinPhp: 49500000,
    prizesPhp: { match5: 120000, match4: 2000, match3: 100 },
  },
};

export const GAME_LIST: GameConfig[] = [
  GAMES.lotto642,
  GAMES.megalotto645,
  GAMES.superlotto649,
  GAMES.grandlotto655,
  GAMES.ultralotto658,
];

export const GAME_IDS: GameId[] = GAME_LIST.map((g) => g.id);

export function isGameId(value: string): value is GameId {
  return Object.prototype.hasOwnProperty.call(GAMES, value);
}

export function getGameByCsvName(csvName: string): GameConfig | null {
  const normalized = csvName.trim().toLowerCase();
  return (
    GAME_LIST.find((g) => g.csvName.toLowerCase() === normalized) ?? null
  );
}

export interface DrawRecord {
  id: string; // `${gameId}_${date}`
  gameId: GameId;
  date: string; // YYYY-MM-DD (Asia/Manila)
  drawOrder: number[]; // Original draw order (6 unique ints)
  sorted: number[]; // Ascending copy (6 unique ints)
  status: 'pending' | 'confirmed' | 'no_result';
  source: 'csv' | 'gma_game' | 'gma_daily' | 'manual';
  sourceUrl: string;
  fetchedAt: string; // ISO string
  confirmedAt?: string;
  confirmedBy?: string;
  note?: string;
  jackpotPhp?: number;
  winners?: number;
}

export interface PoolLockRecord {
  gameId: GameId;
  userId: string;
  generatedAt: string; // ISO timestamp
  lockedUntil: string; // ISO timestamp (+24h)
  shuffledNumbers: number[];
  sortedNumbers: number[];
  poolSignature: string;
  drawCountAll: number;
  drawCountRecent: number;
  attempts: number;
}

export interface TicketRecord {
  id: string;
  userId: string;
  gameId: GameId;
  targetDate: string; // YYYY-MM-DD
  numbers: number[]; // 6 or 12 unique ints
  playType: 'standard6' | 'system12';
  label?: string;
  createdAt: string;
}

export interface ParsedIsoDate {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  iso: string;
}

/** Strictly validates YYYY-MM-DD calendar dates (rejects 2026-02-30, etc.). */
export function parseIsoDate(iso: string): ParsedIsoDate | null {
  if (typeof iso !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 2010 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day, iso: `${match[1]}-${match[2]}-${match[3]}` };
}

/** Converts CSV M/D/YYYY to strict YYYY-MM-DD. */
export function parseUsDateToIso(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw.trim());
  if (!match) return null;
  const month = String(Number(match[1])).padStart(2, '0');
  const day = String(Number(match[2])).padStart(2, '0');
  const year = match[3];
  const parsed = parseIsoDate(`${year}-${month}-${day}`);
  return parsed ? parsed.iso : null;
}

/** Day of week (0=Sun..6=Sat) for an ISO calendar date string. */
export function getDayOfWeekFromIso(iso: string): DayOfWeek | null {
  const parsed = parseIsoDate(iso);
  if (!parsed) return null;
  const dt = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day));
  return dt.getUTCDay() as DayOfWeek;
}

export function isDrawDayForGame(gameId: GameId, iso: string): boolean {
  const dow = getDayOfWeekFromIso(iso);
  if (dow === null) return false;
  return GAMES[gameId].drawDays.includes(dow);
}

export function getScheduledGamesForDate(iso: string): GameConfig[] {
  const dow = getDayOfWeekFromIso(iso);
  if (dow === null) return [];
  return GAME_LIST.filter((g) => g.drawDays.includes(dow));
}

export function getManilaDateParts(now: Date = new Date()): {
  isoDate: string;
  hour: number;
  minute: number;
  dayOfWeek: DayOfWeek;
  formattedDate: string;
  formattedTime: string;
} {
  const dateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: MANILA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const timeFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: MANILA_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const isoDate = dateFmt.format(now); // YYYY-MM-DD
  const timeParts = timeFmt.format(now).split(':');
  const hour = Number(timeParts[0]) % 24;
  const minute = Number(timeParts[1]);
  const dayOfWeek = getDayOfWeekFromIso(isoDate) ?? (0 as DayOfWeek);
  const formattedDate = formatHumanDate(isoDate);
  const displayTime = new Intl.DateTimeFormat('en-PH', {
    timeZone: MANILA_TZ,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(now);
  return {
    isoDate,
    hour,
    minute,
    dayOfWeek,
    formattedDate,
    formattedTime: `${displayTime} PHT`,
  };
}

export function formatHumanDate(iso: string): string {
  const parsed = parseIsoDate(iso);
  if (!parsed) return iso;
  const dow = getDayOfWeekFromIso(iso);
  const dayName = dow !== null ? DAY_NAMES[dow] : '';
  return `${dayName}, ${MONTHS_TITLE[parsed.month - 1]} ${parsed.day}, ${parsed.year}`;
}

export function buildShortDate(iso: string): string {
  const parsed = parseIsoDate(iso);
  if (!parsed) return iso;
  return `${MONTHS_TITLE[parsed.month - 1].slice(0, 3)} ${parsed.day}, ${parsed.year}`;
}

export function padNumber(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatNumbers(nums: number[]): string {
  return nums.map(padNumber).join(' - ');
}

export function validateNumbersForGame(
  nums: unknown,
  gameId: GameId,
  expectedCount: number = 6
): { ok: true; drawOrder: number[]; sorted: number[] } | { ok: false; reason: string } {
  const game = GAMES[gameId];
  if (!Array.isArray(nums)) {
    return { ok: false, reason: 'Numbers must be an array.' };
  }
  if (nums.length !== expectedCount) {
    return {
      ok: false,
      reason: `Expected exactly ${expectedCount} numbers for ${game.name}, got ${nums.length}.`,
    };
  }
  const seen = new Set<number>();
  const clean: number[] = [];
  for (const val of nums) {
    if (typeof val !== 'number' || !Number.isInteger(val)) {
      return { ok: false, reason: `Invalid number value: ${String(val)}.` };
    }
    if (val < 1 || val > game.maxNumber) {
      return {
        ok: false,
        reason: `Number ${val} is outside valid range 1–${game.maxNumber} for ${game.name}.`,
      };
    }
    if (seen.has(val)) {
      return { ok: false, reason: `Duplicate number ${val} detected.` };
    }
    seen.add(val);
    clean.push(val);
  }
  return {
    ok: true,
    drawOrder: clean,
    sorted: [...clean].sort((a, b) => a - b),
  };
}

/**
 * Strictly constructs GMA News Online URLs using only the fixed host,
 * known game slug enum, lowercase English month, zero-padded day, and 4-digit year.
 */
export function buildGmaUrls(
  gameId: GameId,
  isoDate: string
): { gameUrl: string; dailyUrl: string } | null {
  if (!isGameId(gameId)) return null;
  const parsed = parseIsoDate(isoDate);
  if (!parsed) return null;
  const slug = GAMES[gameId].slug;
  const month = MONTHS_LOWER[parsed.month - 1];
  const dd = String(parsed.day).padStart(2, '0');
  const yyyy = String(parsed.year);
  return {
    gameUrl: `${GMA_HOST}/news/lotto/results/${slug}-${month}-${dd}-${yyyy}/`,
    dailyUrl: `${GMA_HOST}/news/lotto/results-${month}-${dd}-${yyyy}/`,
  };
}

export function combinations(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  const m = Math.min(k, n - k);
  let result = 1;
  for (let i = 1; i <= m; i++) {
    result = (result * (n - m + i)) / i;
  }
  return Math.round(result);
}

export interface OddsTier {
  matches: number;
  ways: number;
  totalCombinations: number;
  oddsOneIn: number;
  probabilityPercent: string;
  label: string;
  prizeNote: string;
}

export function computeOddsForGame(gameId: GameId): OddsTier[] {
  const game = GAMES[gameId];
  const N = game.maxNumber;
  const K = 6;
  const total = combinations(N, K);
  return [6, 5, 4, 3].map((m) => {
    const ways = combinations(K, m) * combinations(N - K, K - m);
    const oddsOneIn = total / ways;
    const pct = (ways / total) * 100;
    const prizeNote =
      m === 6
        ? `Jackpot (min ₱${(game.jackpotMinPhp / 1_000_000).toFixed(2)}M)`
        : m === 5
          ? `Up to ₱${game.prizesPhp.match5.toLocaleString('en-PH')}`
          : m === 4
            ? `Up to ₱${game.prizesPhp.match4.toLocaleString('en-PH')}`
            : `₱${game.prizesPhp.match3.toLocaleString('en-PH')} fixed`;
    return {
      matches: m,
      ways,
      totalCombinations: total,
      oddsOneIn,
      probabilityPercent: pct < 0.0001 ? pct.toExponential(2) + '%' : pct.toFixed(4) + '%',
      label: `${m} of 6`,
      prizeNote,
    };
  });
}

export function matchTicketToDraw(
  ticketNumbers: number[],
  drawSorted: number[]
): { matchCount: number; matchedNumbers: number[]; isPrizeTier: boolean } {
  const drawSet = new Set(drawSorted);
  const matched = ticketNumbers
    .filter((n) => drawSet.has(n))
    .sort((a, b) => a - b);
  return {
    matchCount: matched.length,
    matchedNumbers: matched,
    isPrizeTier: matched.length >= 3,
  };
}

/** Generate array of ISO dates between startIso and endIso inclusive (max 62 days). */
export function enumerateIsoDates(startIso: string, endIso: string, maxDays = 62): string[] {
  const start = parseIsoDate(startIso);
  const end = parseIsoDate(endIso);
  if (!start || !end) return [];
  const startMs = Date.UTC(start.year, start.month - 1, start.day);
  const endMs = Date.UTC(end.year, end.month - 1, end.day);
  if (endMs < startMs) return [];
  const out: string[] = [];
  for (let ms = startMs; ms <= endMs && out.length < maxDays; ms += 86400_000) {
    const dt = new Date(ms);
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dt.getUTCDate()).padStart(2, '0');
    out.push(`${y}-${m}-${d}`);
  }
  return out;
}

export function formatPhp(amount: number): string {
  return `₱${amount.toLocaleString('en-PH')}`;
}
