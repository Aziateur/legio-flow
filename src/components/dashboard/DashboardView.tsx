import React, { Suspense, lazy, useState } from 'react';
import { useStorage } from '../../context/StorageContext';
import { getLevelCapabilities } from '../../lib/levelFeatures';
import { loadProblemsLedgerView, loadSpreadsheetMatrixView } from '../../lib/chunkPrefetch';
import { ErrorBoundary } from '../common/ErrorBoundary';
import { RetractButton } from '../common/RetractButton';
import { useRetractable } from '../../lib/useRetractable';
import { SystemFlagModal, SystemFlagModalTab, inferFeatureFromFlag } from '../common/SystemFlagModal';
import { AlertTriangle, Clock, Flag, LayoutDashboard, MapPin, Plus, Table, Wrench } from 'lucide-react';

const SpreadsheetMatrixView = lazy(loadSpreadsheetMatrixView);
const ProblemsLedgerView = lazy(loadProblemsLedgerView);

type DashboardFocus = 'both' | 'matrix' | 'problems' | 'signals';

const SectionFallback: React.FC = () => (
  <div className="rounded-3xl border border-slate-800 bg-slate-900/60 p-10 text-center text-xs font-mono uppercase tracking-wider text-slate-500">
    Loading panel...
  </div>
);

export const DashboardView: React.FC = () => {
  const { systemLevel, problems, systemFlags } = useStorage();
  const caps = getLevelCapabilities(systemLevel);
  const canShowMatrix = caps.weeksMatrix;
  const canShowProblems = caps.problemsInboxLite;

  const [focus, setFocus] = useState<DashboardFocus>('both');
  const [flagModalTab, setFlagModalTab] = useState<SystemFlagModalTab | null>(null);
  const [signalsRetracted, toggleSignalsRetracted] = useRetractable('dashboard_signals', false);
  const [matrixRetracted, toggleMatrixRetracted] = useRetractable('dashboard_matrix', false);
  const [problemsRetracted, toggleProblemsRetracted] = useRetractable('dashboard_problems', false);

  const safeProblems = Array.isArray(problems) ? problems : [];
  const safeSystemFlags = Array.isArray(systemFlags) ? systemFlags : [];
  const openProblemsCount = safeProblems.filter(p => p?.status === 'open').length;
  const testingProblemsCount = safeProblems.filter(p => p?.status === 'testing').length;
  const openSystemFlags = safeSystemFlags.filter(
    f => f && (f.status === 'open' || f.status === 'investigating')
  );

  const showMatrix = canShowMatrix && (focus === 'both' || focus === 'matrix');
  const showProblems = canShowProblems && (focus === 'both' || focus === 'problems');
  const showSignals = focus === 'both' || focus === 'signals';

  return (
    <div className="w-full max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* Compact Dashboard Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-3xl border border-slate-800 bg-slate-900/90 p-5 shadow-xl">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-2xl bg-amber-500/15 text-amber-400 border border-amber-500/30 shrink-0">
            <LayoutDashboard className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-widest text-amber-400">
              Command Dashboard
            </span>
            <h1 className="text-lg sm:text-xl font-extrabold text-slate-100">
              Weekly Matrix, Problems &amp; System Signals
            </h1>
            <p className="text-xs text-slate-400">
              {openProblemsCount} open problem{openProblemsCount === 1 ? '' : 's'}
              {testingProblemsCount > 0 ? ` · ${testingProblemsCount} testing` : ''} ·{' '}
              {openSystemFlags.length} open system signal{openSystemFlags.length === 1 ? '' : 's'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setFlagModalTab('capture')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/35 text-xs font-extrabold transition-colors"
          >
            <Flag className="w-3.5 h-3.5" />
            <span>Flag What Feels Off</span>
          </button>

          {canShowMatrix && canShowProblems && (
            <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1">
              {(
                [
                  { id: 'both', label: 'All', icon: LayoutDashboard },
                  { id: 'matrix', label: 'Weekly Matrix', icon: Table },
                  { id: 'problems', label: 'Problems', icon: AlertTriangle },
                  {
                    id: 'signals',
                    label: `Feels Off (${openSystemFlags.length})`,
                    icon: Flag
                  }
                ] as const
              ).map(tab => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFocus(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                      focus === tab.id
                        ? 'bg-amber-500 text-slate-950 shadow-sm'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* System Signals Card ("What Feels Off in the System Itself") */}
      {showSignals && (
        <section className="rounded-3xl border border-rose-500/30 bg-slate-900/90 p-5 shadow-xl space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              className="flex items-center gap-2.5 cursor-pointer select-none min-w-0 flex-1"
              onClick={toggleSignalsRetracted}
            >
              <div className="p-2 rounded-xl bg-rose-500/15 text-rose-400 border border-rose-500/35 shrink-0">
                <Flag className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-100">
                  App Feels Off — Updates To Do ({openSystemFlags.length} pending)
                </h2>
                {!signalsRetracted && (
                  <p className="text-[11px] text-slate-400">
                    Record when any feature in LEGIO feels off → builds your prioritized list of app updates to make.
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFlagModalTab('capture')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500 hover:bg-rose-400 text-slate-950 text-xs font-extrabold transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Record Feature Off</span>
              </button>
              <button
                type="button"
                onClick={() => setFlagModalTab('updates')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 text-xs font-extrabold transition-colors"
              >
                <Wrench className="w-3.5 h-3.5" />
                <span>Updates To Do ({openSystemFlags.length})</span>
              </button>
              <RetractButton
                isRetracted={signalsRetracted}
                onToggle={toggleSignalsRetracted}
                label="App Feels Off"
              />
            </div>
          </div>

          {!signalsRetracted && (
            openSystemFlags.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-400 flex flex-wrap items-center justify-between gap-2">
              <span>
                No open system signals right now. Anytime anything in LEGIO feels off, hit{' '}
                <strong className="text-rose-300">Feels Off</strong> in the top navbar (or press{' '}
                <kbd className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-[10px]">
                  Alt+Shift+F
                </kbd>
                ).
              </span>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {(focus === 'signals' ? openSystemFlags : openSystemFlags.slice(0, 4)).map(flag => {
                const occs = Array.isArray(flag.occurrences) ? flag.occurrences : [];
                const shots = Array.isArray(flag.screenshots) ? flag.screenshots : [];
                const latest = occs[0];
                return (
                  <button
                    key={flag.id}
                    type="button"
                    onClick={() => setFlagModalTab('updates')}
                    className="text-left rounded-2xl bg-slate-950/85 hover:bg-slate-950 border border-slate-800 hover:border-amber-500/40 p-3.5 space-y-1.5 transition-colors"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                      <div className="flex items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-200 border border-amber-500/35 font-extrabold">
                          {inferFeatureFromFlag(flag)}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md font-extrabold uppercase border ${
                            flag.severity === 'deeply_wrong'
                              ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                              : flag.severity === 'fighting_me'
                              ? 'bg-orange-500/15 text-orange-300 border-orange-500/35'
                              : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                          }`}
                        >
                          {flag.severity === 'deeply_wrong'
                            ? 'Deeply Wrong'
                            : flag.severity === 'fighting_me'
                            ? 'Fighting Me'
                            : 'Feels Off'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 text-slate-400">
                        {occs.length > 1 && (
                          <span className="font-mono font-bold text-amber-300">
                            {occs.length}×
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 font-mono">
                          <Clock className="w-2.5 h-2.5 text-amber-400" />
                          {latest
                            ? `${latest.date || ''} ${latest.time || ''}`.trim()
                            : (flag.createdAt || '').slice(0, 10)}
                        </span>
                      </div>
                    </div>
                    {flag.proposedUpdate ? (
                      <div className="text-xs sm:text-sm font-bold text-amber-200 line-clamp-2">
                        Update: {flag.proposedUpdate}
                      </div>
                    ) : null}
                    <div className="text-xs text-slate-200 line-clamp-2">
                      {flag.whatFeelsOff}
                    </div>
                    {shots.length > 0 && (
                      <div className="flex items-center gap-1.5 pt-0.5">
                        {shots.slice(0, 3).map(shot => (
                          <img
                            key={shot.id}
                            src={shot.dataUrl}
                            alt="Issue screenshot thumbnail"
                            className="w-16 h-10 rounded-lg object-cover border border-slate-700"
                          />
                        ))}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-cyan-300/90">
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span className="font-bold">{latest?.area || flag.area}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          ))}
        </section>
      )}

      {/* Weekly Matrix Section */}
      {showMatrix && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2 px-1">
            <div
              className="flex items-center gap-2 cursor-pointer select-none"
              onClick={toggleMatrixRetracted}
            >
              <Table className="w-4 h-4 text-amber-400" />
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-300">
                Weekly Matrix &amp; Consistency Archive
              </h2>
            </div>
            <RetractButton
              isRetracted={matrixRetracted}
              onToggle={toggleMatrixRetracted}
              label="Weekly Matrix"
            />
          </div>
          {!matrixRetracted && (
            <ErrorBoundary label="Weekly Matrix">
              <Suspense fallback={<SectionFallback />}>
                <SpreadsheetMatrixView />
              </Suspense>
            </ErrorBoundary>
          )}
        </section>
      )}

      {/* Problems Section */}
      {showProblems && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2 px-1">
            <div
              className="flex items-center gap-2 cursor-pointer select-none"
              onClick={toggleProblemsRetracted}
            >
              <AlertTriangle className="w-4 h-4 text-rose-400" />
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-300">
                Problems Ledger ({openProblemsCount} open
                {testingProblemsCount > 0 ? ` · ${testingProblemsCount} testing` : ''})
              </h2>
            </div>
            <RetractButton
              isRetracted={problemsRetracted}
              onToggle={toggleProblemsRetracted}
              label="Problems Ledger"
            />
          </div>
          {!problemsRetracted && (
            <ErrorBoundary label="Problems Ledger">
              <Suspense fallback={<SectionFallback />}>
                <ProblemsLedgerView />
              </Suspense>
            </ErrorBoundary>
          )}
        </section>
      )}

      {flagModalTab !== null && (
        <ErrorBoundary
          variant="modal"
          label="App Feels Off Modal"
          resetLabel="Close"
          onReset={() => setFlagModalTab(null)}
        >
          <SystemFlagModal
            isOpen={flagModalTab !== null}
            initialTab={flagModalTab || 'capture'}
            onClose={() => setFlagModalTab(null)}
          />
        </ErrorBoundary>
      )}
    </div>
  );
};
