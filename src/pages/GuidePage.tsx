import React from 'react';
import { ExternalLink } from 'lucide-react';
import {
  GAME_LIST,
  PCSO_VERIFY_URL,
  SYSTEM_12_COMBINATIONS,
  SYSTEM_12_COST_PHP,
  formatPhp,
} from '../../shared/lotto.ts';
import { DisclaimerBanner } from '../components/ui.tsx';

export function GuidePage() {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1
          className="text-3xl font-bold tracking-tight text-zinc-50"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          How iBill Lotto works
        </h1>
        <p className="text-sm text-zinc-400">
          Draw schedules, result verification rules, System 12 pool math, privacy protections, and responsible play.
        </p>
      </div>

      {/* Draw schedule */}
      <section className="border border-zinc-800 bg-zinc-900/40 rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-zinc-800/80">
          <h2 className="text-base font-semibold text-zinc-100">Official draw schedule (9:00 PM Asia/Manila)</h2>
        </div>
        <div className="divide-y divide-zinc-800/70">
          {GAME_LIST.map((game) => (
            <div key={game.id} className="p-4 flex flex-wrap items-center justify-between gap-2 text-sm">
              <div className="font-medium text-zinc-100">{game.name}</div>
              <div className="text-xs text-zinc-400 tabular-nums">
                {game.drawDayLabels.join(' · ')} · Range 1–{game.maxNumber}
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="border border-zinc-800 bg-zinc-900/30 rounded-2xl p-5 space-y-2.5">
          <h2 className="text-base font-semibold text-zinc-100">01. Automated result fetching</h2>
          <p className="text-sm text-zinc-400 leading-relaxed">
            A built-in background task automatically fetches official draw results from GMA News Online after each 9:00 PM Manila draw (with automatic retries through midnight and hourly catch-up) using a fixed host, strict date validation, no redirects, a 5-second timeout, and a response size cap.
          </p>
          <p className="text-sm text-zinc-400 leading-relaxed">
            Valid fetched results are automatically saved as confirmed and immediately matched against your saved and generated combinations in My Tickets. You can cross-check any draw on{' '}
            <a
              href={PCSO_VERIFY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="text-amber-400 hover:underline inline-flex items-center gap-1"
            >
              PCSO Search
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
            . Holiday no-result days are handled normally without guessing numbers.
          </p>
        </section>

        <section className="border border-zinc-800 bg-zinc-900/30 rounded-2xl p-5 space-y-2.5">
          <h2 className="text-base font-semibold text-zinc-100">02. System 12 pool generator</h2>
          <p className="text-sm text-zinc-400 leading-relaxed">
            The server computes smoothed weights using <span className="font-mono text-zinc-200">p = 6/N</span> and a 50-draw prior across all-time and last-100 draws, then samples 12 unique numbers without replacement with a cryptographically secure random source.
          </p>
          <p className="text-sm text-zinc-400 leading-relaxed">
            If any past winning 6-number set lies completely inside the pool, the server automatically redraws. Playing all 12 numbers as System 12 equals {SYSTEM_12_COMBINATIONS.toLocaleString('en-US')} combinations (about {formatPhp(SYSTEM_12_COST_PHP)}).
          </p>
        </section>

        <section className="border border-zinc-800 bg-zinc-900/30 rounded-2xl p-5 space-y-2.5">
          <h2 className="text-base font-semibold text-zinc-100">03. Privacy & Firestore security</h2>
          <p className="text-sm text-zinc-400 leading-relaxed">
            Tickets are stored under your private user path. Firestore security rules enforce that each signed-in user can read or modify only their own tickets.
          </p>
          <p className="text-sm text-zinc-400 leading-relaxed">
            Pool locks (one pool per game per 24 hours) are enforced both by the server and by Firestore rules checking server timestamps.
          </p>
        </section>

        <section className="border border-zinc-800 bg-zinc-900/30 rounded-2xl p-5 space-y-2.5">
          <h2 className="text-base font-semibold text-zinc-100">04. Cloud Scheduler setup (optional)</h2>
          <p className="text-sm text-zinc-400 leading-relaxed">
            To trigger fetches even if the server scales down when idle, configure Cloud Scheduler to POST to <span className="font-mono text-zinc-200 break-all">/api/cron/fetch-scheduled</span> with <span className="font-mono text-zinc-200">Authorization: Bearer &lt;SCHEDULER_SECRET&gt;</span> at:
          </p>
          <div className="font-mono text-xs text-amber-200/90 bg-zinc-950 border border-zinc-800 rounded-xl p-3">
            30 21,22,23 * * *  (Asia/Manila)
          </div>
          <p className="text-xs text-zinc-500">
            Already confirmed draws for the same date are automatically skipped.
          </p>
        </section>
      </div>

      <DisclaimerBanner />
    </div>
  );
}
