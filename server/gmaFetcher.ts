import {
  DrawRecord,
  GMA_HOST,
  GameId,
  buildGmaUrls,
  isDrawDayForGame,
  parseIsoDate,
} from '../shared/lotto.ts';
import { parseDailyPageHtml, parseGamePageHtml } from './gmaParser.ts';

const FETCH_TIMEOUT_MS = 5000;
const MAX_RESPONSE_BYTES = 1_572_864; // 1.5 MB hard cap

export interface FetchDrawOutcome {
  ok: boolean;
  status: 'pending' | 'no_result' | 'error';
  record?: DrawRecord;
  reason?: string;
  attempts: {
    url: string;
    pageType: 'game' | 'daily';
    httpStatus?: number;
    error?: string;
  }[];
  fetchedAt: string;
}

/**
 * Verifies a constructed URL stays strictly locked to the fixed GMA host and path prefix.
 */
function assertSafeGmaUrl(rawUrl: string): URL {
  const url = new URL(rawUrl);
  if (url.protocol !== 'https:') {
    throw new Error('Only HTTPS is allowed for result fetching.');
  }
  if (url.origin !== GMA_HOST) {
    throw new Error(`Blocked unexpected host: ${url.origin}`);
  }
  if (!url.pathname.startsWith('/news/lotto/results')) {
    throw new Error(`Blocked unexpected path: ${url.pathname}`);
  }
  if (url.search || url.hash || url.username || url.password) {
    throw new Error('Unexpected URL query, fragment, or credentials.');
  }
  return url;
}

/**
 * Reads an HTTP response body with a strict byte limit.
 */
async function readBodyWithLimit(res: Response, limitBytes: number): Promise<string> {
  const contentLength = res.headers.get('content-length');
  if (contentLength && Number(contentLength) > limitBytes) {
    throw new Error(`Response exceeded ${limitBytes} byte safety limit.`);
  }
  const reader = res.body?.getReader();
  if (!reader) {
    const text = await res.text();
    if (Buffer.byteLength(text, 'utf8') > limitBytes) {
      throw new Error(`Response exceeded ${limitBytes} byte safety limit.`);
    }
    return text;
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > limitBytes) {
        await reader.cancel();
        throw new Error(`Response exceeded ${limitBytes} byte safety limit.`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks).toString('utf8');
}

async function safeFetchHtml(
  rawUrl: string
): Promise<{ ok: true; html: string; httpStatus: number } | { ok: false; httpStatus?: number; error: string }> {
  let safeUrl: URL;
  try {
    safeUrl = assertSafeGmaUrl(rawUrl);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Invalid URL' };
  }

  try {
    const res = await fetch(safeUrl.toString(), {
      method: 'GET',
      redirect: 'manual', // Never follow redirects
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), // 5-second hard timeout
      headers: {
        'User-Agent': 'iBillLottoResultChecker/1.0 (+https://ibill-lotto.local)',
        Accept: 'text/html,application/xhtml+xml;q=0.9',
      },
    });

    if (res.status >= 300 && res.status < 400) {
      return {
        ok: false,
        httpStatus: res.status,
        error: `Redirect rejected (HTTP ${res.status}).`,
      };
    }

    if (res.status === 404) {
      return {
        ok: false,
        httpStatus: 404,
        error: 'Page not published yet (HTTP 404).',
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        httpStatus: res.status,
        error: `Upstream returned HTTP ${res.status}.`,
      };
    }

    const contentType = res.headers.get('content-type') || '';
    if (contentType && !contentType.toLowerCase().includes('text/html') && !contentType.toLowerCase().includes('application/xhtml')) {
      return {
        ok: false,
        httpStatus: res.status,
        error: `Unexpected content-type: ${contentType}`,
      };
    }

    const html = await readBodyWithLimit(res, MAX_RESPONSE_BYTES);
    return { ok: true, html, httpStatus: res.status };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'TimeoutError'
        ? 'Request timed out after 5 seconds.'
        : err instanceof Error
          ? err.message
          : 'Network fetch failed.';
    return { ok: false, error: msg };
  }
}

/**
 * Fetches a single game draw from GMA News Online.
 * Tries game-specific URL first, then falls back to daily summary page.
 * Always saves valid fetches as status="pending". Never invents numbers.
 */
export async function fetchGameResultFromGma(
  gameId: GameId,
  isoDate: string
): Promise<FetchDrawOutcome> {
  const fetchedAt = new Date().toISOString();
  const parsedDate = parseIsoDate(isoDate);
  if (!parsedDate) {
    return {
      ok: false,
      status: 'error',
      reason: `Invalid date format: ${isoDate}. Expected YYYY-MM-DD.`,
      attempts: [],
      fetchedAt,
    };
  }

  if (!isDrawDayForGame(gameId, isoDate)) {
    return {
      ok: false,
      status: 'no_result',
      reason: `No scheduled draw for ${gameId} on ${isoDate}.`,
      attempts: [],
      fetchedAt,
    };
  }

  const urls = buildGmaUrls(gameId, isoDate);
  if (!urls) {
    return {
      ok: false,
      status: 'error',
      reason: 'Could not construct GMA source URL.',
      attempts: [],
      fetchedAt,
    };
  }

  const attempts: FetchDrawOutcome['attempts'] = [];

  // Attempt 1: Game-specific page
  const gameResp = await safeFetchHtml(urls.gameUrl);
  if (gameResp.ok) {
    const parsed = parseGamePageHtml(gameResp.html, gameId, isoDate);
    if (parsed.ok) {
      attempts.push({ url: urls.gameUrl, pageType: 'game', httpStatus: gameResp.httpStatus });
      return {
        ok: true,
        status: 'pending',
        fetchedAt,
        attempts,
        record: {
          id: `${gameId}_${isoDate}`,
          gameId,
          date: isoDate,
          drawOrder: parsed.drawOrder,
          sorted: parsed.sorted,
          status: 'pending',
          source: 'gma_game',
          sourceUrl: urls.gameUrl,
          fetchedAt,
        },
      };
    }
    attempts.push({
      url: urls.gameUrl,
      pageType: 'game',
      httpStatus: gameResp.httpStatus,
      error: parsed.reason,
    });
  } else {
    attempts.push({
      url: urls.gameUrl,
      pageType: 'game',
      httpStatus: gameResp.httpStatus,
      error: gameResp.error,
    });
  }

  // Attempt 2: Daily summary fallback page
  const dailyResp = await safeFetchHtml(urls.dailyUrl);
  if (dailyResp.ok) {
    const parsed = parseDailyPageHtml(dailyResp.html, gameId, isoDate);
    if (parsed.ok) {
      attempts.push({ url: urls.dailyUrl, pageType: 'daily', httpStatus: dailyResp.httpStatus });
      return {
        ok: true,
        status: 'pending',
        fetchedAt,
        attempts,
        record: {
          id: `${gameId}_${isoDate}`,
          gameId,
          date: isoDate,
          drawOrder: parsed.drawOrder,
          sorted: parsed.sorted,
          status: 'pending',
          source: 'gma_daily',
          sourceUrl: urls.dailyUrl,
          fetchedAt,
        },
      };
    }
    attempts.push({
      url: urls.dailyUrl,
      pageType: 'daily',
      httpStatus: dailyResp.httpStatus,
      error: parsed.reason,
    });
    const isNoResult = parsed.code === 'NO_RESULT' || parsed.code === 'HEADING_NOT_FOUND';
    return {
      ok: false,
      status: isNoResult ? 'no_result' : 'error',
      reason: parsed.reason,
      attempts,
      fetchedAt,
    };
  }

  attempts.push({
    url: urls.dailyUrl,
    pageType: 'daily',
    httpStatus: dailyResp.httpStatus,
    error: dailyResp.error,
  });

  const both404 =
    attempts.length === 2 && attempts.every((a) => a.httpStatus === 404);
  return {
    ok: false,
    status: both404 ? 'no_result' : 'error',
    reason: both404
      ? `No result published on GMA News Online for ${isoDate} (normal on holidays or before draw release).`
      : dailyResp.error || (!gameResp.ok ? gameResp.error : '') || 'Could not fetch result from GMA News Online.',
    attempts,
    fetchedAt,
  };
}
