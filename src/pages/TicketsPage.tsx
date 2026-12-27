import React, { useCallback, useEffect, useState } from 'react';
import { Trash2, Plus } from 'lucide-react';
import {
  DrawRecord,
  GAME_LIST,
  GAMES,
  GameId,
  TicketRecord,
  buildShortDate,
  matchTicketToDraw,
} from '../../shared/lotto.ts';
import { useAuth } from '../context/AuthContext.tsx';
import {
  createUserTicket,
  deleteUserTicket,
  listUserTickets,
} from '../lib/firestoreApi.ts';
import { apiFetch } from '../lib/api.ts';
import { DisclaimerBanner, EmptyNotice, LottoBalls } from '../components/ui.tsx';

interface TicketsPageProps {
  defaultManilaDate: string;
}

export function TicketsPage({ defaultManilaDate }: TicketsPageProps) {
  const { user, authReady, signIn } = useAuth();
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [confirmedMap, setConfirmedMap] = useState<Map<string, DrawRecord>>(new Map());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Add ticket form
  const [gameId, setGameId] = useState<GameId>('lotto642');
  const [playType, setPlayType] = useState<'standard6' | 'system12'>('standard6');
  const [targetDate, setTargetDate] = useState(defaultManilaDate);
  const [rawNumbers, setRawNumbers] = useState('');
  const [label, setLabel] = useState('');
  const [saving, setSaving] = useState(false);
  const [formMsg, setFormMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadData = useCallback(async () => {
    if (!authReady || !user) return;
    setLoading(true);
    setError(null);
    try {
      const [userTickets, resultsRes] = await Promise.all([
        listUserTickets(user.uid),
        apiFetch<{ draws: DrawRecord[] }>('/api/results?status=confirmed&limit=250'),
      ]);
      const map = new Map<string, DrawRecord>();
      for (const d of resultsRes.draws) {
        map.set(`${d.gameId}_${d.date}`, d);
      }
      setConfirmedMap(map);
      setTickets(userTickets);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load your tickets.');
    } finally {
      setLoading(false);
    }
  }, [authReady, user]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAddTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    setFormMsg(null);
    try {
      const nums = rawNumbers
        .split(/[\s,\-]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map(Number);

      // Validate on the server first before storing in Firestore
      await apiFetch('/api/validate-ticket', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          gameId,
          targetDate,
          numbers: nums,
          playType,
        }),
      });

      const created = await createUserTicket(user.uid, {
        gameId,
        targetDate,
        numbers: nums,
        playType,
        label,
      });
      setTickets((prev) => [created, ...prev]);
      setRawNumbers('');
      setLabel('');
      setFormMsg({ type: 'ok', text: 'Ticket saved securely to your private account.' });
    } catch (err) {
      setFormMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not save ticket.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (ticketId: string) => {
    if (!user) return;
    try {
      await deleteUserTicket(user.uid, ticketId);
      setTickets((prev) => prev.filter((t) => t.id !== ticketId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete ticket.');
    }
  };

  if (!authReady) {
    return <div className="h-40 rounded-2xl bg-zinc-900/50 border border-zinc-800 animate-pulse" />;
  }

  if (!user) {
    return (
      <div className="space-y-6">
        <div className="space-y-1">
          <h1
            className="text-3xl font-bold tracking-tight text-zinc-50"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            My tickets
          </h1>
          <p className="text-sm text-zinc-400">
            Save your 6-number tickets or System 12 pools privately and match them automatically against confirmed PCSO results.
          </p>
        </div>
        <EmptyNotice
          title="Sign in to view your tickets"
          message="Each user can only read and manage their own tickets, enforced directly in Firestore security rules."
          action={
            <button
              type="button"
              onClick={() => void signIn()}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-amber-500 text-zinc-950 text-sm font-semibold hover:bg-amber-400 cursor-pointer"
            >
              Sign in with Google
            </button>
          }
        />
        <DisclaimerBanner />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1
          className="text-3xl font-bold tracking-tight text-zinc-50"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          My tickets
        </h1>
        <p className="text-sm text-zinc-400">
          Private to {user.email}. Matched automatically against confirmed draw results only.
        </p>
      </div>

      {/* Add ticket form */}
      <form
        onSubmit={(e) => void handleAddTicket(e)}
        className="border border-zinc-800 bg-zinc-900/40 rounded-2xl p-5 space-y-4"
      >
        <h2 className="text-base font-semibold text-zinc-100">Add a ticket</h2>
        {formMsg && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs ${
              formMsg.type === 'ok'
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                : 'border-red-500/40 bg-red-500/10 text-red-200'
            }`}
          >
            {formMsg.text}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="text-xs text-zinc-400 space-y-1">
            <span>Game</span>
            <select
              value={gameId}
              onChange={(e) => setGameId(e.target.value as GameId)}
              className="w-full min-h-[42px] px-3 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100 text-sm"
            >
              {GAME_LIST.map((g) => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>
          </label>
          <label className="text-xs text-zinc-400 space-y-1">
            <span>Play type</span>
            <select
              value={playType}
              onChange={(e) => setPlayType(e.target.value as 'standard6' | 'system12')}
              className="w-full min-h-[42px] px-3 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100 text-sm"
            >
              <option value="standard6">Standard (6 numbers)</option>
              <option value="system12">System 12 (12 numbers)</option>
            </select>
          </label>
          <label className="text-xs text-zinc-400 space-y-1">
            <span>Draw date</span>
            <input
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100 text-sm"
            />
          </label>
          <label className="text-xs text-zinc-400 space-y-1">
            <span>Label (optional)</span>
            <input
              type="text"
              maxLength={80}
              placeholder="e.g. Saturday slip"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100 text-sm"
            />
          </label>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            placeholder={
              playType === 'system12'
                ? 'Enter 12 unique numbers separated by dashes or spaces'
                : 'Enter 6 unique numbers (e.g. 05-12-19-28-35-41)'
            }
            value={rawNumbers}
            onChange={(e) => setRawNumbers(e.target.value)}
            className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-zinc-950 border border-zinc-700 text-zinc-100 font-mono text-sm"
          />
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-amber-500 text-zinc-950 text-sm font-semibold hover:bg-amber-400 inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            {saving ? 'Saving…' : 'Save ticket'}
          </button>
        </div>
      </form>

      {error && (
        <div className="border border-red-500/40 bg-red-500/10 text-red-200 rounded-xl px-4 py-3 text-xs">
          {error}
        </div>
      )}

      {loading ? (
        <div className="h-32 rounded-2xl bg-zinc-900/50 border border-zinc-800 animate-pulse" />
      ) : tickets.length === 0 ? (
        <EmptyNotice
          title="No saved tickets yet"
          message="Add a ticket above or save a System 12 pool from the Generate page to track matches automatically."
        />
      ) : (
        <div className="space-y-3">
          {tickets.map((ticket) => {
            const game = GAMES[ticket.gameId];
            const draw = confirmedMap.get(`${ticket.gameId}_${ticket.targetDate}`) ?? null;
            const match = draw ? matchTicketToDraw(ticket.numbers, draw.sorted) : null;

            return (
              <article
                key={ticket.id}
                className="border border-zinc-800 bg-zinc-900/40 rounded-2xl p-4 sm:p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-400">
                      <span className="text-sm font-semibold text-zinc-100">{game.name}</span>
                      <span>·</span>
                      <span className="tabular-nums">{buildShortDate(ticket.targetDate)}</span>
                      <span>·</span>
                      <span>{ticket.playType === 'system12' ? 'System 12' : 'Standard 6'}</span>
                      {ticket.label && (
                        <>
                          <span>·</span>
                          <span className="text-zinc-300">{ticket.label}</span>
                        </>
                      )}
                    </div>
                    {draw && match ? (
                      <div className="text-xs font-medium text-amber-400">
                        Matched {match.matchCount} of 6
                        {match.isPrizeTier ? ' · Prize tier match (verify claim with PCSO)' : ''}
                      </div>
                    ) : (
                      <div className="text-xs text-zinc-500">
                        Waiting for confirmed result for {ticket.targetDate}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    aria-label="Delete ticket"
                    onClick={() => void handleDelete(ticket.id)}
                    className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-zinc-500 hover:text-red-400 hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                <LottoBalls
                  numbers={ticket.numbers}
                  matchedNumbers={match?.matchedNumbers ?? []}
                  size="sm"
                  compact
                />
              </article>
            );
          })}
        </div>
      )}

      <DisclaimerBanner />
    </div>
  );
}
