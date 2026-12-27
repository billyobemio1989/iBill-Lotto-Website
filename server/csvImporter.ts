import fs from 'node:fs';
import path from 'node:path';
import {
  DrawRecord,
  GAME_IDS,
  GameId,
  getGameByCsvName,
  parseUsDateToIso,
  validateNumbersForGame,
} from '../shared/lotto.ts';

export interface CsvImportSummary {
  totalRows: number;
  importedRows: number;
  duplicateRowsSkipped: number;
  invalidRowsSkipped: number;
  byGame: Record<GameId, { count: number; earliest: string; latest: string }>;
  drawsByGame: Record<GameId, DrawRecord[]>;
  allDrawsSortedDesc: DrawRecord[];
  importedAt: string;
}

export function parseCsvDraws(csvText: string): CsvImportSummary {
  const lines = csvText.split(/\r?\n/);
  const seenKeys = new Set<string>();
  const drawsByGame: Record<GameId, DrawRecord[]> = {
    lotto642: [],
    megalotto645: [],
    superlotto649: [],
    grandlotto655: [],
    ultralotto658: [],
  };

  let totalRows = 0;
  let duplicateRowsSkipped = 0;
  let invalidRowsSkipped = 0;
  const importedAt = new Date().toISOString();

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i].trim();
    if (!rawLine) continue;
    // Skip header row
    if (i === 0 && rawLine.toUpperCase().startsWith('LOTTO GAME')) {
      continue;
    }

    totalRows++;
    const parts = rawLine.split(',');
    if (parts.length < 3) {
      invalidRowsSkipped++;
      continue;
    }

    const game = getGameByCsvName(parts[0]);
    const isoDate = parseUsDateToIso(parts[2]);
    const numTokens = parts[1].trim().split('-').map((t) => Number(t.trim()));

    if (!game || !isoDate) {
      invalidRowsSkipped++;
      continue;
    }

    const validated = validateNumbersForGame(numTokens, game.id, 6);
    if (!validated.ok) {
      invalidRowsSkipped++;
      continue;
    }

    const key = `${game.id}_${isoDate}`;
    if (seenKeys.has(key)) {
      duplicateRowsSkipped++;
      continue;
    }
    seenKeys.add(key);

    drawsByGame[game.id].push({
      id: key,
      gameId: game.id,
      date: isoDate,
      drawOrder: validated.drawOrder,
      sorted: validated.sorted,
      status: 'confirmed',
      source: 'csv',
      sourceUrl: '/assets/aistudio/All_Games_in__1389e8ac.csv',
      fetchedAt: importedAt,
      confirmedAt: importedAt,
      confirmedBy: 'historical_csv',
    });
  }

  // Sort strictly oldest-first per game so "last 100" and follow-on transitions are exact
  const byGame = {} as Record<GameId, { count: number; earliest: string; latest: string }>;
  const allDraws: DrawRecord[] = [];
  let importedRows = 0;

  for (const gameId of GAME_IDS) {
    drawsByGame[gameId].sort((a, b) => a.date.localeCompare(b.date));
    const list = drawsByGame[gameId];
    importedRows += list.length;
    byGame[gameId] = {
      count: list.length,
      earliest: list[0]?.date ?? '',
      latest: list[list.length - 1]?.date ?? '',
    };
    allDraws.push(...list);
  }

  const allDrawsSortedDesc = [...allDraws].sort((a, b) => {
    const cmp = b.date.localeCompare(a.date);
    return cmp !== 0 ? cmp : a.gameId.localeCompare(b.gameId);
  });

  return {
    totalRows,
    importedRows,
    duplicateRowsSkipped,
    invalidRowsSkipped,
    byGame,
    drawsByGame,
    allDrawsSortedDesc,
    importedAt,
  };
}

let cachedSummary: CsvImportSummary | null = null;

export function loadHistoricalCsvSummary(csvPath?: string): CsvImportSummary {
  if (cachedSummary && !csvPath) return cachedSummary;
  const resolved =
    csvPath ??
    path.resolve(process.cwd(), 'public/assets/aistudio/All_Games_in__1389e8ac.csv');
  const content = fs.readFileSync(resolved, 'utf8');
  const summary = parseCsvDraws(content);
  if (!csvPath) {
    cachedSummary = summary;
  }
  return summary;
}
