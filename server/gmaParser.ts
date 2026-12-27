import * as cheerio from 'cheerio';
import {
  GAMES,
  GameId,
  MONTHS_TITLE,
  parseIsoDate,
  validateNumbersForGame,
} from '../shared/lotto.ts';

export type ParseResult =
  | {
      ok: true;
      drawOrder: number[];
      sorted: number[];
      matchedDateText: string;
    }
  | {
      ok: false;
      code:
        | 'INVALID_DATE'
        | 'DATE_MISMATCH'
        | 'NO_RESULT'
        | 'HEADING_NOT_FOUND'
        | 'INVALID_NUMBERS';
      reason: string;
    };

function buildDatePatterns(isoDate: string): RegExp[] {
  const parsed = parseIsoDate(isoDate);
  if (!parsed) return [];
  const fullMonth = MONTHS_TITLE[parsed.month - 1];
  const shortMonth = fullMonth.slice(0, 3);
  const dd = String(parsed.day).padStart(2, '0');
  const d = String(parsed.day);
  const mm = String(parsed.month).padStart(2, '0');
  const yyyy = String(parsed.year);

  return [
    new RegExp(`\\b${fullMonth}\\s+0?${d},?\\s+${yyyy}\\b`, 'i'),
    new RegExp(`\\b${shortMonth}\\.?\\s+0?${d},?\\s+${yyyy}\\b`, 'i'),
    new RegExp(`\\b0?${d}\\s+${fullMonth}\\s+${yyyy}\\b`, 'i'),
    new RegExp(`\\b${yyyy}-${mm}-${dd}\\b`),
  ];
}

function pageHasRequestedDate(text: string, isoDate: string): string | null {
  const patterns = buildDatePatterns(isoDate);
  for (const pat of patterns) {
    const m = pat.exec(text);
    if (m) return m[0];
  }
  return null;
}

function detectNoResultText(text: string): boolean {
  return /\b(no\s+draw|no\s+result|draw\s+suspended|suspended\s+in\s+observance|holy\s+week|holiday\s+break)\b/i.test(
    text
  );
}

/**
 * Extracts a hyphen-separated OR space-separated sequence of exactly 6 1-2 digit numbers.
 * Strictly ignores strings that contain a 7th number immediately adjacent.
 */
function extractSixTuple(text: string, allowSpaces = true): number[] | null {
  const sep = allowSpaces ? '(?:\\s*[-–—]\\s*|\\s+)' : '\\s*[-–—]\\s*';
  const regex = new RegExp(
    `(?<!\\d)(\\d{1,2})${sep}(\\d{1,2})${sep}(\\d{1,2})${sep}(\\d{1,2})${sep}(\\d{1,2})${sep}(\\d{1,2})(?!\\d)`
  );
  const m = regex.exec(text.trim());
  if (!m) return null;
  // Reject if the entire trimmed snippet is strictly numeric with 7+ numbers
  const onlyNumsCheck = text.trim().match(/^\d{1,2}(?:[\s\-–—]+\d{1,2})+$/);
  if (onlyNumsCheck) {
    const allTokens = text.trim().split(/[\s\-–—]+/).filter(Boolean);
    if (allTokens.length !== 6) return null;
  }
  return [m[1], m[2], m[3], m[4], m[5], m[6]].map((s) => Number(s));
}

function extractBallElements($: cheerio.CheerioAPI, scope: cheerio.Cheerio<any>): number[] | null {
  const candidates: number[] = [];
  scope
    .find(
      '.winning-number-container_numbers .circle, .circle h3, .ball, .lotto-ball, .winning-number, .result-ball, .lotto-number, [class*="ball"], li'
    )
    .each((_, el) => {
      const node = $(el);
      // Avoid double-counting parent .circle and child h3
      if (node.is('.circle') && node.find('h3').length > 0) return;
      const txt = node.text().trim();
      if (/^\d{1,2}$/.test(txt)) {
        candidates.push(Number(txt));
      }
    });
  if (candidates.length === 6) return candidates;
  return null;
}

/**
 * Parses a GMA News Online game-specific result page:
 * https://www.gmanetwork.com/news/lotto/results/{slug}-{month}-{dd}-{yyyy}/
 */
export function parseGamePageHtml(
  html: string,
  gameId: GameId,
  isoDate: string
): ParseResult {
  const parsedDate = parseIsoDate(isoDate);
  if (!parsedDate) {
    return { ok: false, code: 'INVALID_DATE', reason: `Invalid date: ${isoDate}` };
  }

  const $ = cheerio.load(html);
  $('script, style, noscript, nav, footer, .related-stories, .sidebar').remove();

  const titleText = $('title').text() + ' ' + $('h1').text();
  const bodyText = $('article, main, .lotto-results, body').first().text().replace(/\s+/g, ' ').trim();

  const matchedDateText =
    pageHasRequestedDate(titleText, isoDate) ?? pageHasRequestedDate(bodyText, isoDate);
  if (!matchedDateText) {
    if (detectNoResultText(bodyText)) {
      return {
        ok: false,
        code: 'NO_RESULT',
        reason: `No draw reported for ${GAMES[gameId].name} on ${isoDate}.`,
      };
    }
    return {
      ok: false,
      code: 'DATE_MISMATCH',
      reason: `Page did not display the requested draw date (${isoDate}).`,
    };
  }

  // Priority 1: Live GMA exact DOM container (.winning-number-container_numbers .circle)
  const gmaCircles = $('.winning-number-container_numbers .circle');
  let rawNumbers: number[] | null = null;
  if (gmaCircles.length > 0) {
    const nums: number[] = [];
    gmaCircles.each((_, el) => {
      const txt = $(el).text().trim();
      if (/^\d{1,2}$/.test(txt)) nums.push(Number(txt));
    });
    if (nums.length === 6) {
      rawNumbers = nums;
    } else if (nums.length > 0) {
      return {
        ok: false,
        code: 'INVALID_NUMBERS',
        reason: `Expected 6 numbers in GMA result container for ${GAMES[gameId].name}, found ${nums.length}.`,
      };
    }
  }

  // Priority 2: Other structured winning-number containers
  if (!rawNumbers) {
    const resultContainers = $(
      '.winning-numbers, .lotto-result-numbers, .lotto-numbers, .result-combination, .lotto_result_content, .winning-number-container, .article-body, main, article'
    );
    resultContainers.each((_, el) => {
      if (rawNumbers) return;
      const container = $(el);
      const fromBalls = extractBallElements($, container);
      if (fromBalls) {
        rawNumbers = fromBalls;
        return;
      }
      const text = container.text().replace(/\s+/g, ' ');
      const tuple = extractSixTuple(text, false) ?? extractSixTuple(text, true);
      if (tuple) {
        rawNumbers = tuple;
      }
    });
  }

  if (!rawNumbers) {
    if (detectNoResultText(bodyText)) {
      return {
        ok: false,
        code: 'NO_RESULT',
        reason: `No result available for ${GAMES[gameId].name} on ${isoDate} (possible holiday/suspension).`,
      };
    }
    return {
      ok: false,
      code: 'INVALID_NUMBERS',
      reason: `Could not locate a 6-number combination for ${GAMES[gameId].name} on ${isoDate}.`,
    };
  }

  const check = validateNumbersForGame(rawNumbers, gameId, 6);
  if (!check.ok) {
    return { ok: false, code: 'INVALID_NUMBERS', reason: check.reason };
  }

  return {
    ok: true,
    drawOrder: check.drawOrder,
    sorted: check.sorted,
    matchedDateText,
  };
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesGameHeading(text: string, gameId: GameId): boolean {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length > 60) return false;
  const game = GAMES[gameId];
  return game.gmaHeadingAliases.some((alias) => {
    const re = new RegExp(`^\\s*${escapeRegex(alias)}(?:\\s+results?|\\s+draw|\\s*:|\\s*$)` , 'i');
    return re.test(clean);
  });
}

/**
 * Parses a GMA News Online daily summary page:
 * https://www.gmanetwork.com/news/lotto/results-{month}-{dd}-{yyyy}/
 *
 * CRITICAL RULE: Intro text names games that were NOT drawn that day.
 * Read numbers ONLY when they directly follow the game's heading/row label.
 */
export function parseDailyPageHtml(
  html: string,
  gameId: GameId,
  isoDate: string
): ParseResult {
  const parsedDate = parseIsoDate(isoDate);
  if (!parsedDate) {
    return { ok: false, code: 'INVALID_DATE', reason: `Invalid date: ${isoDate}` };
  }

  const $ = cheerio.load(html);
  $('script, style, noscript, nav, footer, .related-stories, .sidebar').remove();

  const headerAndMain = ($('title').text() + ' ' + $('h1').text() + ' ' + $('article, main, body').first().text())
    .replace(/\s+/g, ' ')
    .trim();

  const matchedDateText = pageHasRequestedDate(headerAndMain, isoDate);
  if (!matchedDateText) {
    return {
      ok: false,
      code: 'DATE_MISMATCH',
      reason: `Daily page did not display the requested draw date (${isoDate}).`,
    };
  }

  const game = GAMES[gameId];
  let foundHeading = false;
  let candidateNumbers: number[] | null = null;
  let sawInvalidTuple = false;

  // Priority 1: Live GMA daily layout: <a class="lotto-type-link" data-type="Lotto 6/42" data-date="December 26, 2026"><h3>Lotto 6/42:</h3></a> followed immediately by <p>30 40 29 01 33 16</p>
  $('.lotto_result-container a.lotto-type-link, a.lotto-type-link').each((_, el) => {
    if (candidateNumbers) return;
    const link = $(el);
    const dataType = (link.attr('data-type') || link.text()).trim();
    const dataDate = (link.attr('data-date') || '').trim();
    if (!matchesGameHeading(dataType, gameId)) return;
    if (dataDate && !pageHasRequestedDate(dataDate, isoDate)) return;

    foundHeading = true;
    const nextP = link.nextAll('p').first();
    if (nextP.length > 0) {
      const pText = nextP.text().replace(/\s+/g, ' ').trim();
      const tuple = extractSixTuple(pText, true);
      if (tuple) {
        candidateNumbers = tuple;
      } else if (/\d{1,2}[\s\-]+\d{1,2}[\s\-]+\d{1,2}/.test(pText)) {
        sawInvalidTuple = true;
      }
    }
  });

  // Priority 2: Generic headings (h2, h3, h4, dt, th, td, strong, b) where numbers directly follow
  if (!candidateNumbers) {
    const headingCandidates = $('h2, h3, h4, h5, dt, th, td, strong, b, .game-title, .lotto-game-name');

    headingCandidates.each((_, el) => {
      if (candidateNumbers) return;
      const node = $(el);
      const label = node.text().replace(/\s+/g, ' ').trim();
      if (!matchesGameHeading(label, gameId)) return;

      foundHeading = true;

      // Case A: Table row <tr>
      const parentRow = node.closest('tr');
      if (parentRow.length > 0 && (node.is('td') || node.is('th'))) {
        const nextCells = node.nextAll('td').toArray();
        for (const cell of nextCells) {
          const cellBalls = extractBallElements($, $(cell));
          const tuple = cellBalls ?? extractSixTuple($(cell).text(), true);
          if (tuple) {
            candidateNumbers = tuple;
            return;
          }
        }
        return;
      }

      // Case B: Inline label <strong>Lotto 6/42:</strong> 01-02-03-04-05-06
      if (node.is('strong') || node.is('b')) {
        const parentBlock = node.parent();
        const parentText = parentBlock.text().replace(/\s+/g, ' ').trim();
        const afterLabel = parentText.slice(parentText.toLowerCase().indexOf(label.toLowerCase()) + label.length);
        const snippet = afterLabel.slice(0, 60);
        if (!/6\/\d{2}/.test(snippet)) {
          const tuple = extractSixTuple(snippet, true);
          if (tuple) {
            candidateNumbers = tuple;
            return;
          }
        }
      }

      // Case C: If heading is wrapped inside an <a> (e.g. GMA daily page), step up to the wrapper's next sibling
      const anchorParent = node.parent().is('a') ? node.parent() : node;
      let sibling = anchorParent.next();
      let hops = 0;
      while (sibling.length > 0 && hops < 2) {
        const tagName = (sibling.prop('tagName') || '').toLowerCase();
        if (/^h[1-6]$/.test(tagName)) break;
        const sibText = sibling.text().replace(/\s+/g, ' ').trim();
        if (!sibText) {
          sibling = sibling.next();
          continue;
        }
        const mentionsOtherGame = /6\/(42|45|49|55|58)/.exec(sibText);
        if (mentionsOtherGame && mentionsOtherGame[0] !== game.shortName) {
          break;
        }
        const fromBalls = extractBallElements($, sibling);
        const tuple = fromBalls ?? extractSixTuple(sibText, true);
        if (tuple) {
          candidateNumbers = tuple;
          return;
        }
        if (/\d{1,2}[\s\-–—]+\d{1,2}[\s\-–—]+\d{1,2}/.test(sibText)) {
          sawInvalidTuple = true;
          break;
        }
        hops++;
        sibling = sibling.next();
      }
    });
  }

  if (!foundHeading) {
    return {
      ok: false,
      code: 'HEADING_NOT_FOUND',
      reason: `Daily page did not include a ${game.name} result heading for ${isoDate}.`,
    };
  }

  if (!candidateNumbers) {
    return {
      ok: false,
      code: sawInvalidTuple ? 'INVALID_NUMBERS' : 'NO_RESULT',
      reason: sawInvalidTuple
        ? `Numbers directly under ${game.name} heading on ${isoDate} were invalid or incomplete.`
        : `No 6-number result directly followed the ${game.name} heading on ${isoDate}.`,
    };
  }

  const check = validateNumbersForGame(candidateNumbers, gameId, 6);
  if (!check.ok) {
    return { ok: false, code: 'INVALID_NUMBERS', reason: check.reason };
  }

  return {
    ok: true,
    drawOrder: check.drawOrder,
    sorted: check.sorted,
    matchedDateText,
  };
}
