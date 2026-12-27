import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Calendar,
  Home,
  LogOut,
  Menu,
  Shuffle,
  Sparkles,
  Ticket,
  X,
} from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { ErrorBoundary } from './components/ui.tsx';
import { apiFetch } from './lib/api.ts';
import { HomePage, OverviewPayload, PageRoute } from './pages/HomePage.tsx';
import { ResultsPage } from './pages/ResultsPage.tsx';
import { GeneratePage } from './pages/GeneratePage.tsx';
import { TicketsPage } from './pages/TicketsPage.tsx';
import { OddsPage } from './pages/OddsPage.tsx';
import { SuggestionsPage } from './pages/SuggestionsPage.tsx';
import { GuidePage } from './pages/GuidePage.tsx';

const PRIMARY_NAV: Array<{ id: PageRoute; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'results', label: 'Results', icon: Calendar },
  { id: 'generate', label: 'Generate', icon: Shuffle },
  { id: 'tickets', label: 'Tickets', icon: Ticket },
  { id: 'suggestions', label: 'Patterns', icon: Sparkles },
];

const DESKTOP_NAV: Array<{ id: PageRoute; label: string }> = [
  { id: 'results', label: 'Results' },
  { id: 'generate', label: 'Generate' },
  { id: 'tickets', label: 'My Tickets' },
  { id: 'odds', label: 'Odds' },
  { id: 'suggestions', label: 'AI Suggestions' },
];

function AppShell() {
  const { user, isAdmin, signIn, signOut, authError } = useAuth();
  const [route, setRoute] = useState<PageRoute>(() => {
    const hash = window.location.hash.replace('#', '') as PageRoute;
    const valid: PageRoute[] = ['home', 'results', 'generate', 'tickets', 'odds', 'suggestions', 'guide'];
    return valid.includes(hash) ? hash : 'home';
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  useEffect(() => {
    const valid: PageRoute[] = ['home', 'results', 'generate', 'tickets', 'odds', 'suggestions', 'guide'];
    const onHashChange = () => {
      const hash = window.location.hash.replace('#', '') as PageRoute;
      setRoute(valid.includes(hash) ? hash : 'home');
      setMenuOpen(false);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = useCallback((next: PageRoute) => {
    setRoute(next);
    setMenuOpen(false);
    window.location.hash = next === 'home' ? '' : next;
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    setOverviewError(null);
    try {
      const data = await apiFetch<OverviewPayload>('/api/overview');
      setOverview(data);
    } catch (err) {
      setOverviewError(err instanceof Error ? err.message : 'Unable to load overview.');
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const manilaDate = overview?.manila.isoDate ?? new Date().toISOString().slice(0, 10);

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col overflow-x-hidden">
      {/* Top Bar — 3-zone desktop contract, compact h-12 on mobile for <=15% sticky budget */}
      <header className="sticky top-0 z-30 h-12 md:h-16 bg-zinc-950/90 backdrop-blur-md border-b border-zinc-800/80">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4 md:gap-8">
          <button
            type="button"
            onClick={() => navigate('home')}
            className="text-xl font-bold tracking-tight text-amber-400 whitespace-nowrap shrink-0 cursor-pointer"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            iBill Lotto
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-400">
            {DESKTOP_NAV.map((item) => {
              const active = route === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  className={`whitespace-nowrap shrink-0 py-1 transition-colors cursor-pointer ${
                    active
                      ? 'text-amber-400 border-b border-amber-400'
                      : 'hover:text-zinc-100'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {user ? (
              <div className="flex items-center gap-2">
                <span className="hidden sm:inline text-xs text-zinc-400 max-w-[140px] truncate">
                  {user.displayName || user.email}
                </span>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  aria-label="Sign out"
                  className="min-h-[36px] px-3 py-1.5 rounded-lg border border-zinc-800 text-xs text-zinc-300 hover:border-zinc-600 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Sign out</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void signIn()}
                className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-amber-500 text-zinc-950 text-xs font-semibold hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign in
              </button>
            )}

            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="More pages"
              className="md:hidden min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-zinc-300 hover:bg-zinc-900 cursor-pointer"
            >
              {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile overflow drawer for Odds & Guide */}
      {menuOpen && (
        <div className="md:hidden fixed inset-x-0 top-12 z-40 bg-zinc-950/98 border-b border-zinc-800 p-4 space-y-2 shadow-xl">
          <button
            type="button"
            onClick={() => navigate('odds')}
            className={`w-full min-h-[44px] px-4 rounded-xl flex items-center gap-3 text-sm font-medium ${
              route === 'odds' ? 'bg-amber-500/15 text-amber-300' : 'text-zinc-200 hover:bg-zinc-900'
            }`}
          >
            <BarChart3 className="w-4 h-4" />
            Odds & System 12 Math
          </button>
          <button
            type="button"
            onClick={() => navigate('guide')}
            className={`w-full min-h-[44px] px-4 rounded-xl flex items-center gap-3 text-sm font-medium ${
              route === 'guide' ? 'bg-amber-500/15 text-amber-300' : 'text-zinc-200 hover:bg-zinc-900'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            Guide & Verification Rules
          </button>
        </div>
      )}

      {/* Main content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-5 sm:pt-8 pb-24 md:pb-12">
        {authError && (
          <div className="mb-4 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-200">
            {authError}
          </div>
        )}

        {route === 'home' && (
          <HomePage
            overview={overview}
            loading={loadingOverview}
            error={overviewError}
            onNavigate={navigate}
            isAdmin={isAdmin}
          />
        )}
        {route === 'results' && (
          <ResultsPage
            defaultManilaDate={manilaDate}
            onDataChanged={() => void loadOverview()}
          />
        )}
        {route === 'generate' && (
          <GeneratePage
            defaultManilaDate={manilaDate}
            onNavigateTickets={() => navigate('tickets')}
          />
        )}
        {route === 'tickets' && <TicketsPage defaultManilaDate={manilaDate} />}
        {route === 'odds' && <OddsPage />}
        {route === 'suggestions' && <SuggestionsPage />}
        {route === 'guide' && <GuidePage />}
      </main>

      {/* Quiet desktop footer */}
      <footer className="hidden md:block border-t border-zinc-800/70 bg-zinc-950">
        <div className="max-w-6xl mx-auto px-6 py-6 flex flex-wrap items-center justify-between gap-4 text-xs text-zinc-500">
          <div>iBill Lotto · PCSO results reference and statistical explorer</div>
          <div className="flex items-center gap-5">
            <button type="button" onClick={() => navigate('guide')} className="hover:text-zinc-200 cursor-pointer">
              Guide
            </button>
            <button type="button" onClick={() => navigate('odds')} className="hover:text-zinc-200 cursor-pointer">
              Odds
            </button>
            <button type="button" onClick={() => navigate('results')} className="hover:text-zinc-200 cursor-pointer">
              Results
            </button>
          </div>
        </div>
      </footer>

      {/* Mobile bottom tab bar — compact h-14 (56px), combined sticky = 104px (<15% of 812px viewport) */}
      <nav
        aria-label="Primary navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 h-14 bg-zinc-950/95 backdrop-blur-md border-t border-zinc-800/90 pb-safe"
      >
        <div className="grid grid-cols-5 h-full items-center">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            const active = route === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`h-full min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                  active ? 'text-amber-400' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
                <span className="truncate max-w-full px-1">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
