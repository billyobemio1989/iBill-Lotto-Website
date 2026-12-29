import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  GAME_LIST,
  SYSTEM_12_COMBINATIONS,
  SYSTEM_12_COST_PHP,
  buildGmaUrls,
  combinations,
  computeOddsForGame,
  getScheduledGamesForDate,
  isDrawDayForGame,
  matchTicketToDraw,
  parseIsoDate,
  parseUsDateToIso,
  validateNumbersForGame,
} from '../shared/lotto.ts';
import { parseDailyPageHtml, parseGamePageHtml } from '../server/gmaParser.ts';
import { loadHistoricalCsvSummary } from '../server/csvImporter.ts';
import {
  computeNumberWeights,
  encodeNumbersMask,
  generateSystem12Pool,
  poolContainsPastWin,
} from '../server/generator.ts';
import { ServerDrawsStore, ServerPoolLockStore } from '../server/store.ts';
import { isVerifiedAdminToken, safeCompareSecret } from '../server/auth.ts';
import {
  buildSuggestionsForGame,
  computeFactorScoresFromScratch,
  erfc,
  hypergeometricMatchProbs,
  hypergeometricMoments,
  normalCdf,
  selectTopSixForStrategy,
} from '../server/suggestions.ts';

test('URL builder uses fixed GMA host, slug enum, lowercase month, two-digit day', () => {
  const urls = buildGmaUrls('grandlotto655', '2026-01-05');
  assert.deepEqual(urls, {
    gameUrl: 'https://www.gmanetwork.com/news/lotto/results/grandlotto655-january-05-2026/',
    dailyUrl: 'https://www.gmanetwork.com/news/lotto/results-january-05-2026/',
  });
  assert.equal(buildGmaUrls('lotto642', '2026-02-30'), null);
  assert.equal(buildGmaUrls('lotto642', 'not-a-date'), null);
});

test('Dates and Asia/Manila draw days match PCSO schedule', () => {
  assert.ok(parseIsoDate('2026-12-26'));
  assert.equal(parseIsoDate('2026-02-29'), null); // 2026 not a leap year
  assert.equal(parseUsDateToIso('1/3/2016'), '2016-01-03');
  assert.equal(parseUsDateToIso('12/26/2026'), '2026-12-26');

  // 2026-12-26 is Saturday -> 6/42 and 6/55
  assert.equal(isDrawDayForGame('lotto642', '2026-12-26'), true);
  assert.equal(isDrawDayForGame('grandlotto655', '2026-12-26'), true);
  assert.equal(isDrawDayForGame('megalotto645', '2026-12-26'), false);
  assert.equal(isDrawDayForGame('superlotto649', '2026-12-26'), false);
  assert.equal(isDrawDayForGame('ultralotto658', '2026-12-26'), false);

  // 2026-12-27 is Sunday -> 6/49 and 6/58
  const sundayGames = getScheduledGamesForDate('2026-12-27').map((g) => g.id);
  assert.deepEqual(sundayGames, ['superlotto649', 'ultralotto658']);
});

test('Number validation rejects duplicates, out-of-range, and wrong count', () => {
  const ok = validateNumbersForGame([30, 5, 42, 12, 1, 20], 'lotto642', 6);
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.deepEqual(ok.drawOrder, [30, 5, 42, 12, 1, 20]);
    assert.deepEqual(ok.sorted, [1, 5, 12, 20, 30, 42]);
  }
  assert.equal(validateNumbersForGame([1, 2, 3, 4, 5, 43], 'lotto642', 6).ok, false);
  assert.equal(validateNumbersForGame([1, 2, 3, 4, 5, 5], 'lotto642', 6).ok, false);
  assert.equal(validateNumbersForGame([1, 2, 3, 4, 5], 'lotto642', 6).ok, false);
});

test('GMA game page parser accepts valid result preserving draw order & sorted copy', () => {
  const sampleHtml = `
    <html>
      <head><title>Lotto 6/42 results December 26, 2026 - GMA News</title></head>
      <body>
        <article>
          <h1>Lotto 6/42 Results - December 26, 2026</h1>
          <div class="winning-numbers">30-40-29-01-33-16</div>
        </article>
      </body>
    </html>
  `;
  const parsed = parseGamePageHtml(sampleHtml, 'lotto642', '2026-12-26');
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.deepEqual(parsed.drawOrder, [30, 40, 29, 1, 33, 16]);
    assert.deepEqual(parsed.sorted, [1, 16, 29, 30, 33, 40]);
  }
});

test('GMA game page parser rejects wrong date and invalid/out-of-range numbers', () => {
  const wrongDateHtml = `
    <html><head><title>Lotto 6/42 December 24, 2026</title></head>
    <body><article><div class="winning-numbers">30-40-29-01-33-16</div></article></body></html>
  `;
  const resDate = parseGamePageHtml(wrongDateHtml, 'lotto642', '2026-12-26');
  assert.equal(resDate.ok, false);
  if (!resDate.ok) assert.equal(resDate.code, 'DATE_MISMATCH');

  const outOfRangeHtml = `
    <html><head><title>Lotto 6/42 December 26, 2026</title></head>
    <body><article><div class="winning-numbers">30-40-29-01-33-55</div></article></body></html>
  `;
  const resRange = parseGamePageHtml(outOfRangeHtml, 'lotto642', '2026-12-26');
  assert.equal(resRange.ok, false);
  if (!resRange.ok) assert.equal(resRange.code, 'INVALID_NUMBERS');
});

test('GMA daily page parser ignores undrawn games mentioned in intro text', () => {
  const dailyHtml = `
    <html>
      <head><title>PCSO Lotto Results December 26, 2026</title></head>
      <body>
        <article>
          <h1>Lotto Results: December 26, 2026</h1>
          <p>Tonight features Lotto 6/42 and Grand Lotto 6/55. Ultra Lotto 6/58 and Superlotto 6/49 are not drawn tonight. Previous 6/58 jackpot was huge: 01-02-03-04-05-58.</p>
          <h2>Lotto 6/42</h2>
          <p>30-40-29-01-33-16</p>
          <h2>Grand Lotto 6/55</h2>
          <p>11-22-33-44-55-05</p>
        </article>
      </body>
    </html>
  `;
  const r642 = parseDailyPageHtml(dailyHtml, 'lotto642', '2026-12-26');
  assert.equal(r642.ok, true);
  if (r642.ok) assert.deepEqual(r642.drawOrder, [30, 40, 29, 1, 33, 16]);

  const r655 = parseDailyPageHtml(dailyHtml, 'grandlotto655', '2026-12-26');
  assert.equal(r655.ok, true);
  if (r655.ok) assert.deepEqual(r655.drawOrder, [11, 22, 33, 44, 55, 5]);

  // 6/58 appears ONLY in intro prose — must NOT parse!
  const r658 = parseDailyPageHtml(dailyHtml, 'ultralotto658', '2026-12-26');
  assert.equal(r658.ok, false);
});

test('Holiday / no result page handled cleanly without inventing numbers', () => {
  const holidayHtml = `
    <html><head><title>PCSO Lotto December 25, 2026</title></head>
    <body><article><h1>December 25, 2026</h1><p>Draw suspended in observance of Christmas Day. No result.</p></article></body></html>
  `;
  const res = parseGamePageHtml(holidayHtml, 'megalotto645', '2026-12-25');
  assert.equal(res.ok, false);
  if (!res.ok) assert.equal(res.code, 'NO_RESULT');
});

test('Historical CSV importer deduplicates 14 rows and sorts oldest-first', () => {
  const csvPath = path.resolve(process.cwd(), 'public/assets/aistudio/All_Games_in__1389e8ac.csv');
  assert.equal(fs.existsSync(csvPath), true);
  const summary = loadHistoricalCsvSummary(csvPath);
  assert.equal(summary.totalRows, 8166);
  assert.equal(summary.duplicateRowsSkipped, 14);
  assert.equal(summary.invalidRowsSkipped, 0);
  assert.equal(summary.importedRows, 8152);

  for (const game of GAME_LIST) {
    const list = summary.drawsByGame[game.id];
    for (let i = 1; i < list.length; i++) {
      assert.ok(list[i].date > list[i - 1].date, `${game.id} dates must be strictly increasing`);
    }
  }
});

test('System 12 weighted generator uses exact formula and avoids past winning subsets', () => {
  const csvSummary = loadHistoricalCsvSummary();
  const draws = csvSummary.drawsByGame.lotto642;
  const { weights } = computeNumberWeights('lotto642', draws);

  // Verify exact formula for ball #1
  const p = 6 / 42;
  const countAll = draws.filter((d) => d.sorted.includes(1)).length;
  const recent100 = draws.slice(-100);
  const countRecent = recent100.filter((d) => d.sorted.includes(1)).length;
  const expectedRateAll = (countAll + 50 * p) / (draws.length + 50);
  const expectedRateRecent = (countRecent + 50 * p) / (recent100.length + 50);
  const expectedWeight = 0.5 * (expectedRateAll / p) + 0.5 * (expectedRateRecent / p);
  assert.ok(Math.abs(weights[0].weight - expectedWeight) < 1e-9);

  const pool = generateSystem12Pool('lotto642', draws, {
    userId: 'user_test',
    signingSecret: 'test_secret_1234567890',
  });
  assert.equal(pool.shuffled.length, 12);
  assert.equal(new Set(pool.shuffled).size, 12);
  assert.deepEqual([...pool.shuffled].sort((a, b) => a - b), pool.sorted);

  // Confirm ZERO past confirmed 6-number winners appear inside the pool
  const poolMask = encodeNumbersMask(pool.sorted);
  const pastMasks = draws.map((d) => encodeNumbersMask(d.sorted));
  assert.equal(poolContainsPastWin(poolMask, pastMasks), false);

  // System 12 constants
  assert.equal(combinations(12, 6), SYSTEM_12_COMBINATIONS);
  assert.equal(SYSTEM_12_COMBINATIONS, 924);
  assert.equal(SYSTEM_12_COST_PHP, 23100);
});

test('Odds calculation and ticket matching are exact', () => {
  const odds642 = computeOddsForGame('lotto642');
  assert.equal(odds642[0].totalCombinations, 5245786);
  assert.equal(odds642[0].ways, 1);

  const m = matchTicketToDraw([1, 5, 12, 20, 30, 42], [1, 12, 30, 31, 32, 33]);
  assert.equal(m.matchCount, 3);
  assert.equal(m.isPrizeTier, true);
});

test('Permissions, admin spoofing guard, scheduler secret, and 24-hour lock', () => {
  // Unverified spoofed admin email must be rejected
  assert.equal(
    isVerifiedAdminToken({
      email: 'billyobemio1989@gmail.com',
      email_verified: false,
    } as any),
    false
  );
  // Verified admin email allowed
  assert.equal(
    isVerifiedAdminToken({
      email: 'billyobemio1989@gmail.com',
      email_verified: true,
    } as any),
    true
  );
  // Non-admin verified email rejected
  assert.equal(
    isVerifiedAdminToken({
      email: 'other@example.com',
      email_verified: true,
    } as any),
    false
  );
  // Mixed-case/padded verified admin email allowed
  assert.equal(
    isVerifiedAdminToken({
      email: '  BillyObemio1989@gmail.com  ',
      email_verified: true,
    } as any),
    true
  );
  // Fallback email from firebase.identities allowed when email_verified is true
  assert.equal(
    isVerifiedAdminToken({
      email_verified: true,
      firebase: { identities: { email: ['billyobemio1989@gmail.com'] } },
    } as any),
    true
  );
  // Misformatted / quoted / different ADMIN_EMAILS env must NOT lock out bootstrap admin
  const prevAdminEnv = process.env.ADMIN_EMAILS;
  try {
    process.env.ADMIN_EMAILS = '"other-admin@example.com", "MY_ADMIN_EMAIL"';
    assert.equal(
      isVerifiedAdminToken({
        email: 'billyobemio1989@gmail.com',
        email_verified: true,
      } as any),
      true
    );
    assert.equal(
      isVerifiedAdminToken({
        email: 'other-admin@example.com',
        email_verified: true,
      } as any),
      true
    );
    assert.equal(
      isVerifiedAdminToken({
        email: 'stranger@example.com',
        email_verified: true,
      } as any),
      false
    );
  } finally {
    if (prevAdminEnv === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = prevAdminEnv;
  }

  // Constant-time secret check
  assert.equal(safeCompareSecret('mysecretvalue1234', 'mysecretvalue1234'), true);
  assert.equal(safeCompareSecret('wrongsecret123456', 'mysecretvalue1234'), false);

  // 24h lock enforcement & confirmed draw overwrite protection (isolated temp files)
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ibill-lotto-test-'));
  try {
    const lockStore = new ServerPoolLockStore(path.join(tmpDir, 'locks.json'));
    const baseMs = Date.UTC(2026, 11, 27, 12, 0, 0);
    lockStore.acquireLock(
      'unit_u1',
      'lotto642',
      {
        generatedAt: new Date(baseMs).toISOString(),
        shuffledNumbers: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
        sortedNumbers: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
        poolSignature: 'a'.repeat(64),
        drawCountAll: 100,
        drawCountRecent: 100,
        attempts: 1,
      },
      baseMs
    );
    assert.ok(lockStore.getActiveLock('unit_u1', 'lotto642', baseMs + 60_000));
    assert.ok(lockStore.getActiveLock('unit_u1', 'lotto642', baseMs + 23 * 3600_000));
    assert.equal(lockStore.getActiveLock('unit_u1', 'lotto642', baseMs + 24 * 3600_000 + 1), null);

    const drawsStore = new ServerDrawsStore(path.join(tmpDir, 'draws.json'));
    const testDate = '2099-01-01';
    const confirmedRec = {
      id: `lotto642_${testDate}`,
      gameId: 'lotto642' as const,
      date: testDate,
      drawOrder: [1, 2, 3, 4, 5, 6],
      sorted: [1, 2, 3, 4, 5, 6],
      status: 'confirmed' as const,
      source: 'manual' as const,
      sourceUrl: 'https://www.pcso.gov.ph/SearchLottoResult.aspx',
      fetchedAt: new Date().toISOString(),
    };
    drawsStore.saveAdminConfirmed(confirmedRec, true);
    const blocked = drawsStore.saveFetched({ ...confirmedRec, status: 'pending', drawOrder: [7, 8, 9, 10, 11, 12], sorted: [7, 8, 9, 10, 11, 12] });
    assert.equal(blocked.saved, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('AI Suggestions run 1,000-draw leak-free backtest, 5,000 Monte Carlo sims, 5 strategies, and Bonferroni significance', () => {
  const csvSummary = loadHistoricalCsvSummary();
  const draws = csvSummary.drawsByGame.lotto642;
  const s = buildSuggestionsForGame('lotto642', draws);

  assert.equal(s.suggestedSorted.length, 6);
  assert.equal(new Set(s.suggestedSorted).size, 6);
  assert.equal(s.backtest.trainedModelEnabled, false);
  assert.equal(s.backtest.leakFreeVerified, true);
  assert.equal(s.backtest.testedDraws, 1000);
  assert.equal(s.backtest.monteCarlo.simulations, 5000);
  assert.equal(s.backtest.strategies.length, 5);
  assert.equal(s.backtest.strategiesTested, 5);
  assert.equal(s.backtest.bonferroniAlpha, 0.01);

  // Exact Hypergeometric(42, 6, 6) probabilities sum to 1 and match E[X] = 36/42
  const probs = hypergeometricMatchProbs(42);
  const probSum = probs.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(probSum - 1) < 1e-9);
  const moments = hypergeometricMoments(42);
  assert.ok(Math.abs(moments.mean - 36 / 42) < 1e-9);

  // Monte Carlo simulated mean matches exact theoretical expectation closely
  assert.ok(
    Math.abs(s.backtest.monteCarlo.simulatedMeanAvgMatches - moments.mean) < 0.005,
    `Monte Carlo mean ${s.backtest.monteCarlo.simulatedMeanAvgMatches} drifted from ${moments.mean}`
  );
  assert.equal(s.backtest.monteCarlo.histogram.length, 18);

  // Exact erfc / normalCdf checks
  assert.ok(Math.abs(erfc(0) - 1) < 1e-6);
  assert.ok(Math.abs(normalCdf(0) - 0.5) < 1e-6);
  assert.ok(Math.abs(normalCdf(1.959964) - 0.975) < 1e-4);

  // Every strategy is computed independently with quarters and valid p-values
  const ids = new Set(s.backtest.strategies.map((st) => st.id));
  assert.deepEqual(ids, new Set(['blended', 'equalBlend', 'frequency', 'gap', 'followOn']));
  for (const st of s.backtest.strategies) {
    assert.equal(st.testedDraws, 1000);
    assert.equal(st.quarters.length, 4);
    assert.ok(st.pValueTwoSided >= 0 && st.pValueTwoSided <= 1);
    assert.ok(st.pValueAdjusted >= st.pValueTwoSided && st.pValueAdjusted <= 1);
    assert.ok(st.empiricalPercentile >= 0 && st.empiricalPercentile <= 100);
    assert.ok(st.ci95Low <= st.avgMatches && st.avgMatches <= st.ci95High);
  }
});

test('Zero data leakage: mutating draw t and future draws never changes scores computed before draw t', () => {
  const csvSummary = loadHistoricalCsvSummary();
  const draws = csvSummary.drawsByGame.megalotto645;
  const cutoff = 700;

  const originalPrefix = draws.slice(0, cutoff);
  const originalScores = computeFactorScoresFromScratch('megalotto645', originalPrefix);

  // Perturb draw `cutoff` and all subsequent draws dramatically
  const perturbedDraws = draws.map((d, idx) =>
    idx >= cutoff
      ? { ...d, sorted: [1, 2, 3, 4, 5, 6], drawOrder: [6, 5, 4, 3, 2, 1] }
      : d
  );
  const perturbedPrefixScores = computeFactorScoresFromScratch(
    'megalotto645',
    perturbedDraws.slice(0, cutoff)
  );

  assert.deepEqual(perturbedPrefixScores, originalScores);

  // All 5 strategies' picks for draw `cutoff` are identical before/after future mutation
  for (const id of ['blended', 'equalBlend', 'frequency', 'gap', 'followOn'] as const) {
    assert.deepEqual(
      selectTopSixForStrategy(perturbedPrefixScores, id),
      selectTopSixForStrategy(originalScores, id)
    );
  }
});
