import React, { Suspense, lazy, useState } from 'react';
import { useStorage } from '../../context/StorageContext';
import { getLevelCapabilities } from '../../lib/levelFeatures';
import { loadProblemsLedgerView, loadSpreadsheetMatrixView } from '../../lib/chunkPrefetch';
import { AlertTriangle, LayoutDashboard, Table } from 'lucide-react';

const SpreadsheetMatrixView = lazy(loadSpreadsheetMatrixView);
const ProblemsLedgerView = lazy(loadProblemsLedgerView);

type DashboardFocus = 'both' | 'matrix' | 'problems';

const SectionFallback: React.FC = () => (
  <div className="rounded-3xl border border-slate-800 bg-slate-900/60 p-10 text-center text-xs font-mono uppercase tracking-wider text-slate-500">
    Loading panel...
  </div>
);

export const DashboardView: React.FC = () => {
  const { systemLevel, problems } = useStorage();
  const caps = getLevelCapabilities(systemLevel);
  const canShowMatrix = caps.weeksMatrix;
  const canShowProblems = caps.problemsInboxLite;

  const [focus, setFocus] = useState<DashboardFocus>('both');

  const openProblemsCount = problems.filter(p => p.status === 'open').length;
  const testingProblemsCount = problems.filter(p => p.status === 'testing').length;

  const showMatrix = canShowMatrix && (focus === 'both' || focus === 'matrix');
  const showProblems = canShowProblems && (focus === 'both' || focus === 'problems');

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
              Weekly Matrix &amp; Problems
            </h1>
            <p className="text-xs text-slate-400">
              {openProblemsCount} open problem{openProblemsCount === 1 ? '' : 's'}
              {testingProblemsCount > 0 ? ` · ${testingProblemsCount} testing` : ''} · Track consistency &amp; resolve bottlenecks in one place.
            </p>
          </div>
        </div>

        {canShowMatrix && canShowProblems && (
          <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1 self-start sm:self-auto">
            {(
              [
                { id: 'both', label: 'Both', icon: LayoutDashboard },
                { id: 'matrix', label: 'Weekly Matrix', icon: Table },
                { id: 'problems', label: 'Problems', icon: AlertTriangle }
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

      {/* Weekly Matrix Section */}
      {showMatrix && (
        <section className="space-y-3">
          <Suspense fallback={<SectionFallback />}>
            <SpreadsheetMatrixView />
          </Suspense>
        </section>
      )}

      {/* Problems Section */}
      {showProblems && (
        <section className="space-y-3">
          <Suspense fallback={<SectionFallback />}>
            <ProblemsLedgerView />
          </Suspense>
        </section>
      )}
    </div>
  );
};
