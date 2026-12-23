import React, { useMemo, useState } from 'react';
import {
  useStorage,
  computeWeeklyAchievedScore,
  getWeekRangeForWeekNumber
} from '../../context/StorageContext';
import { OneOffKind, PriorityScale, WeeklyPlan } from '../../types/schema';
import {
  EISENHOWER_META,
  EisenhowerTier,
  ONE_OFF_KIND_META,
  PRIORITY_SCALE_META,
  computeEisenhowerPriority,
  resolveOneOffKind,
  sortByEisenhowerPriority
} from '../../lib/taskPriority';
import { useRetractable } from '../../lib/useRetractable';
import { RetractButton } from '../common/RetractButton';
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Circle,
  CornerDownRight,
  Lightbulb,
  ListChecks,
  Search,
  Trash2
} from 'lucide-react';

interface WeeklyOneOffReviewCardProps {
  weekNumber: number;
  weekStartDate: string;
  weekEndDate: string;
}

export const WeeklyOneOffReviewCard: React.FC<WeeklyOneOffReviewCardProps> = ({
  weekNumber,
  weekStartDate,
  weekEndDate
}) => {
  const {
    checklistItems,
    saveChecklistItems,
    todayDate,
    weeklyPlans,
    saveWeeklyPlan,
    setActiveTab,
    setPlanningSubTab,
    setSelectedWeekId
  } = useStorage();

  const [isRetracted, toggleRetracted] = useRetractable('weekly_review_oneoffs', false);
  const [doneCollapsed, toggleDoneCollapsed] = useRetractable('weekly_review_oneoffs_done', true);
  const [kindTab, setKindTab] = useState<'all' | OneOffKind>('all');
  const [tierFilter, setTierFilter] = useState<'all' | EisenhowerTier | 'unrated'>('all');
  const [expandedSubIds, setExpandedSubIds] = useState<Record<string, boolean>>({});
  const [subDrafts, setSubDrafts] = useState<Record<string, string>>({});
  const [promotedNotice, setPromotedNotice] = useState<string | null>(null);

  const nextWeekNum = weekNumber + 1;
  const nextWeekId = `week_${nextWeekNum}`;
  const nextWeekPlan = weeklyPlans[nextWeekId];

  const oneOffItems = useMemo(
    () => checklistItems.filter((i) => i.recurrence === 'none'),
    [checklistItems]
  );

  const openItemsAll = useMemo(
    () => sortByEisenhowerPriority(oneOffItems.filter((i) => !i.completed)),
    [oneOffItems]
  );

  const kindCounts = useMemo(
    () => ({
      all: openItemsAll.length,
      task: openItemsAll.filter((i) => resolveOneOffKind(i) === 'task').length,
      idea: openItemsAll.filter((i) => resolveOneOffKind(i) === 'idea').length,
      research: openItemsAll.filter((i) => resolveOneOffKind(i) === 'research').length
    }),
    [openItemsAll]
  );

  const openItems = useMemo(
    () =>
      kindTab === 'all'
        ? openItemsAll
        : openItemsAll.filter((i) => resolveOneOffKind(i) === kindTab),
    [openItemsAll, kindTab]
  );

  const doneThisWeek = useMemo(
    () =>
      oneOffItems.filter(
        (i) =>
          i.completed &&
          i.completedAt &&
          i.completedAt >= weekStartDate &&
          i.completedAt <= weekEndDate
      ),
    [oneOffItems, weekStartDate, weekEndDate]
  );

  const allDoneItems = useMemo(
    () => oneOffItems.filter((i) => i.completed),
    [oneOffItems]
  );

  const filteredOpen = useMemo(() => {
    if (tierFilter === 'all') return openItems;
    return openItems.filter((item) => {
      const meta = computeEisenhowerPriority(item.urgency, item.importance);
      if (tierFilter === 'unrated') return !meta;
      return meta?.tier === tierFilter;
    });
  }, [openItems, tierFilter]);

  const countsByTier = useMemo(() => {
    const counts = { p1: 0, p2: 0, p3: 0, p4: 0, unrated: 0 };
    openItems.forEach((item) => {
      const meta = computeEisenhowerPriority(item.urgency, item.importance);
      if (!meta) counts.unrated++;
      else counts[meta.tier]++;
    });
    return counts;
  }, [openItems]);

  const handleToggleDone = (itemId: string) => {
    const updated = checklistItems.map((item) => {
      if (item.id !== itemId) return item;
      const nextDone = !item.completed;
      return {
        ...item,
        completed: nextDone,
        completedAt: nextDone ? todayDate : undefined
      };
    });
    saveChecklistItems(updated);
  };

  const handleUpdatePriority = (
    itemId: string,
    field: 'urgency' | 'importance',
    rawVal: string
  ) => {
    const parsed = rawVal ? (Number(rawVal) as PriorityScale) : undefined;
    saveChecklistItems(
      checklistItems.map((item) =>
        item.id === itemId ? { ...item, [field]: parsed } : item
      )
    );
  };

  const handleChangeKind = (itemId: string, kind: OneOffKind) => {
    saveChecklistItems(
      checklistItems.map((item) =>
        item.id === itemId ? { ...item, oneOffKind: kind } : item
      )
    );
  };

  const handleToggleSubTask = (itemId: string, subId: string) => {
    saveChecklistItems(
      checklistItems.map((item) =>
        item.id === itemId
          ? {
              ...item,
              subTasks: (item.subTasks || []).map((s) =>
                s.id === subId ? { ...s, completed: !s.completed } : s
              )
            }
          : item
      )
    );
  };

  const handleAddSubTask = (itemId: string, rawText: string) => {
    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.replace(/^\s*([•\-–—*]|\d+[\.\)])\s*/, '').trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    const now = Date.now();
    const additions = lines.map((text, idx) => ({
      id: `sub_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      text,
      completed: false
    }));
    saveChecklistItems(
      checklistItems.map((item) =>
        item.id === itemId
          ? { ...item, subTasks: [...(item.subTasks || []), ...additions] }
          : item
      )
    );
    setSubDrafts((prev) => ({ ...prev, [itemId]: '' }));
    setExpandedSubIds((prev) => ({ ...prev, [itemId]: true }));
  };

  const handleDeleteSubTask = (itemId: string, subId: string) => {
    saveChecklistItems(
      checklistItems.map((item) => {
        if (item.id !== itemId) return item;
        const remaining = (item.subTasks || []).filter((s) => s.id !== subId);
        return { ...item, subTasks: remaining.length > 0 ? remaining : undefined };
      })
    );
  };

  const handleDismiss = (itemId: string) => {
    saveChecklistItems(checklistItems.filter((item) => item.id !== itemId));
  };

  const isInNextWeek = (text: string): boolean => {
    if (!nextWeekPlan) return false;
    const norm = text.trim().toLowerCase();
    return nextWeekPlan.tasks.some((t) => t.text.trim().toLowerCase() === norm);
  };

  const handlePromoteToNextWeek = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (isInNextWeek(trimmed)) {
      setSelectedWeekId(nextWeekId);
      setPlanningSubTab('weekly');
      setActiveTab('planning');
      return;
    }

    const basePlan: WeeklyPlan =
      nextWeekPlan ||
      (() => {
        const range = getWeekRangeForWeekNumber(nextWeekNum);
        return {
          id: nextWeekId,
          weekNumber: nextWeekNum,
          startDate: range.startDate,
          endDate: range.endDate,
          focusTheme: '',
          notes: '',
          tasks: [],
          totalPossibleScore: 10,
          achievedScore: 0,
          rewards: [],
          updatedAt: new Date().toISOString()
        };
      })();

    const nextTasks = [
      ...basePlan.tasks,
      {
        id: `goal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        text: trimmed,
        score: 1,
        completed: false,
        sourceLabel: 'One-Off Triage'
      }
    ];

    saveWeeklyPlan({
      ...basePlan,
      tasks: nextTasks,
      achievedScore: computeWeeklyAchievedScore(nextTasks),
      updatedAt: new Date().toISOString()
    });
    setPromotedNotice(`Added "${trimmed.slice(0, 36)}${trimmed.length > 36 ? '…' : ''}" to Week ${nextWeekNum}`);
    setTimeout(() => setPromotedNotice(null), 2600);
  };

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 sm:p-6 shadow-xl space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div
          className="flex items-start gap-2.5 cursor-pointer select-none min-w-0 flex-1"
          onClick={toggleRetracted}
        >
          <div className="p-2 rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/30 shrink-0 mt-0.5">
            <ListChecks className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm sm:text-base font-extrabold text-slate-100">
                End-of-Week One-Offs Review (Tasks · Ideas · Research)
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-[11px] font-bold text-amber-300">
                {openItemsAll.length} open
              </span>
              {countsByTier.p1 > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/40 text-[11px] font-extrabold text-rose-300">
                  {countsByTier.p1} P1 Do Now
                </span>
              )}
              {doneThisWeek.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-bold text-emerald-300">
                  {doneThisWeek.length} done this week
                </span>
              )}
            </div>
            {!isRetracted && (
              <p className="text-xs text-slate-400 mt-0.5">
                Sort Tasks, Ideas &amp; Research by Urgency &amp; Importance, break them into sub-tasks, promote key ones to Week {nextWeekNum}, or dismiss stale ones.
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('checklist')}
            className="text-xs font-bold text-amber-400 hover:text-amber-300 transition-colors"
          >
            Open Checklist →
          </button>
          <RetractButton
            isRetracted={isRetracted}
            onToggle={toggleRetracted}
            label="One-Off Tasks Review"
          />
        </div>
      </div>

      {!isRetracted && (
        <div className="space-y-3">
          {promotedNotice && (
            <div className="px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-xs font-bold text-emerald-300">
              ✓ {promotedNotice}
            </div>
          )}

          {/* Kind Sub-Tabs: All · Tasks · Ideas · Research */}
          <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-800/80 pb-2.5">
            {(
              [
                { id: 'all', label: `All (${kindCounts.all})`, icon: ListChecks, activeCls: 'border-amber-500/40 bg-amber-500/15 text-amber-200' },
                { id: 'task', label: `Tasks (${kindCounts.task})`, icon: CheckCircle2, activeCls: ONE_OFF_KIND_META.task.tabActiveCls },
                { id: 'idea', label: `Ideas (${kindCounts.idea})`, icon: Lightbulb, activeCls: ONE_OFF_KIND_META.idea.tabActiveCls },
                { id: 'research', label: `Research (${kindCounts.research})`, icon: Search, activeCls: ONE_OFF_KIND_META.research.tabActiveCls }
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setKindTab(t.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs font-bold transition-colors ${
                    kindTab === t.id
                      ? t.activeCls
                      : 'bg-slate-950/70 text-slate-400 border-slate-800 hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          {/* Quadrant Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `All Open (${openItems.length})` },
                { id: 'p1', label: `P1 Do Now (${countsByTier.p1})` },
                { id: 'p2', label: `P2 Schedule (${countsByTier.p2})` },
                { id: 'p3', label: `P3 Quick (${countsByTier.p3})` },
                { id: 'p4', label: `P4 Later (${countsByTier.p4})` },
                { id: 'unrated', label: `Unrated (${countsByTier.unrated})` }
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setTierFilter(f.id)}
                className={`px-2.5 py-1 rounded-xl border text-[11px] font-bold transition-colors ${
                  tierFilter === f.id
                    ? f.id === 'p1'
                      ? EISENHOWER_META.p1.badgeCls
                      : f.id === 'p2'
                      ? EISENHOWER_META.p2.badgeCls
                      : f.id === 'p3'
                      ? EISENHOWER_META.p3.badgeCls
                      : 'bg-amber-500/15 text-amber-200 border-amber-500/40'
                    : 'bg-slate-950/70 text-slate-400 border-slate-800 hover:text-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Open One-Offs List */}
          {filteredOpen.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-950/50 p-4 text-center text-xs text-slate-500">
              {openItems.length === 0
                ? 'No open items in this tab — completely clear!'
                : 'No open items match this priority tier.'}
            </div>
          ) : (
            <div className="space-y-1.5">
              {filteredOpen.map((item) => {
                const itemKind = resolveOneOffKind(item);
                const kindMeta = ONE_OFF_KIND_META[itemKind];
                const eisenhower = computeEisenhowerPriority(item.urgency, item.importance);
                const alreadyInNext = isInNextWeek(item.text);
                const subs = item.subTasks || [];
                const subsDone = subs.filter((s) => s.completed).length;
                const subsOpen = Boolean(expandedSubIds[item.id]);

                return (
                  <div
                    key={item.id}
                    className={`rounded-xl border transition-colors ${
                      eisenhower?.tier === 'p1'
                        ? 'border-rose-500/35 bg-rose-500/5'
                        : itemKind === 'idea'
                        ? 'border-violet-500/30 bg-violet-500/[0.04]'
                        : itemKind === 'research'
                        ? 'border-sky-500/30 bg-sky-500/[0.04]'
                        : eisenhower?.tier === 'p2'
                        ? 'border-amber-500/30 bg-amber-500/[0.04]'
                        : 'border-slate-800 bg-slate-950/80'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2 px-3 py-2">
                      <button
                        type="button"
                        onClick={() => handleToggleDone(item.id)}
                        className="shrink-0 text-slate-400 hover:text-emerald-400 transition-colors"
                        title="Mark done"
                      >
                        <Circle className="w-4 h-4" />
                      </button>

                      {subs.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSubIds((prev) => ({ ...prev, [item.id]: !subsOpen }))
                          }
                          className="shrink-0 p-0.5 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
                          title={subsOpen ? 'Hide sub-tasks' : 'Show sub-tasks'}
                        >
                          {subsOpen ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}

                      <div className="min-w-[150px] flex-1 text-xs sm:text-sm text-slate-200">
                        <span>{item.text}</span>
                        {item.sourceDailyDate && (
                          <span className="ml-2 inline-block rounded-full border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-300 align-middle">
                            Day {item.sourceDailyDate.slice(5)}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <select
                          value={itemKind}
                          onChange={(e) => handleChangeKind(item.id, e.target.value as OneOffKind)}
                          aria-label="Item kind"
                          title="Classify as Task, Idea, or Research"
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-bold outline-none cursor-pointer ${kindMeta.badgeCls}`}
                        >
                          <option value="task">Task</option>
                          <option value="idea">💡 Idea</option>
                          <option value="research">🔍 Research</option>
                        </select>

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSubIds((prev) => ({ ...prev, [item.id]: !subsOpen }))
                          }
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-bold transition-colors ${
                            subs.length > 0 && subsDone === subs.length
                              ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                              : subs.length > 0 || subsOpen
                              ? 'border-slate-700 bg-slate-800 text-slate-200'
                              : 'border-slate-800 bg-slate-900 text-slate-500 hover:text-slate-200'
                          }`}
                        >
                          {subs.length > 0 ? `${subsDone}/${subs.length} sub` : '+ Sub'}
                        </button>

                        {eisenhower && (
                          <span
                            title={eisenhower.hint}
                            className={`rounded-md border px-1.5 py-0.5 text-[10px] font-extrabold ${eisenhower.badgeCls}`}
                          >
                            {eisenhower.shortLabel}
                          </span>
                        )}
                        <select
                          value={item.urgency ? String(item.urgency) : ''}
                          onChange={(e) => handleUpdatePriority(item.id, 'urgency', e.target.value)}
                          aria-label="Urgency"
                          title="Urgency (Low / Med / High)"
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-bold outline-none cursor-pointer ${
                            item.urgency
                              ? PRIORITY_SCALE_META[item.urgency].urgencyCls
                              : 'border-slate-800 bg-slate-900 text-slate-500 hover:text-slate-200'
                          }`}
                        >
                          <option value="">U: —</option>
                          <option value="3">U: High</option>
                          <option value="2">U: Med</option>
                          <option value="1">U: Low</option>
                        </select>
                        <select
                          value={item.importance ? String(item.importance) : ''}
                          onChange={(e) => handleUpdatePriority(item.id, 'importance', e.target.value)}
                          aria-label="Importance"
                          title="Importance (Low / Med / High)"
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-bold outline-none cursor-pointer ${
                            item.importance
                              ? PRIORITY_SCALE_META[item.importance].importanceCls
                              : 'border-slate-800 bg-slate-900 text-slate-500 hover:text-slate-200'
                          }`}
                        >
                          <option value="">I: —</option>
                          <option value="3">I: High</option>
                          <option value="2">I: Med</option>
                          <option value="1">I: Low</option>
                        </select>

                        <button
                          type="button"
                          onClick={() => handlePromoteToNextWeek(item.text)}
                          title={
                            alreadyInNext
                              ? `Already in Week ${nextWeekNum} — click to open`
                              : `Add to Week ${nextWeekNum} Plan`
                          }
                          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-bold transition-colors ${
                            alreadyInNext
                              ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                              : 'border-amber-500/35 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                          }`}
                        >
                          <ArrowUpRight className="w-3 h-3" />
                          <span>{alreadyInNext ? `✓ W${nextWeekNum}` : `+ W${nextWeekNum}`}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDismiss(item.id)}
                          title="Dismiss / delete item"
                          className="p-1 text-slate-500 hover:text-rose-400 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Collapsible Sub-Tasks inside Weekly Review */}
                    {subsOpen && (
                      <div className="border-t border-slate-800/70 bg-slate-950/60 px-3 py-2 pl-8 space-y-1.5 rounded-b-xl">
                        {subs.map((sub) => (
                          <div key={sub.id} className="flex items-center gap-2 text-xs">
                            <CornerDownRight className="w-3 h-3 text-slate-600 shrink-0" />
                            <button
                              type="button"
                              onClick={() => handleToggleSubTask(item.id, sub.id)}
                              className="shrink-0 text-slate-400 hover:text-emerald-400"
                            >
                              {sub.completed ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Circle className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <span
                              className={`flex-1 min-w-0 truncate ${
                                sub.completed ? 'line-through text-slate-500' : 'text-slate-200'
                              }`}
                            >
                              {sub.text}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleDeleteSubTask(item.id, sub.id)}
                              className="p-0.5 text-slate-600 hover:text-rose-400 shrink-0"
                              title="Delete sub-task"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            handleAddSubTask(item.id, subDrafts[item.id] || '');
                          }}
                          className="flex items-center gap-1.5 pt-1"
                        >
                          <input
                            type="text"
                            value={subDrafts[item.id] || ''}
                            onChange={(e) =>
                              setSubDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                            }
                            placeholder="Add sub-task..."
                            className="flex-1 min-w-0 rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs text-slate-200 placeholder-slate-500 outline-none focus:border-amber-500/45"
                          />
                          <button
                            type="submit"
                            disabled={!(subDrafts[item.id] || '').trim()}
                            className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-slate-200 hover:bg-slate-700 disabled:opacity-40 shrink-0"
                          >
                            Add
                          </button>
                        </form>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Completed One-Offs Sub-Tray */}
          {allDoneItems.length > 0 && (
            <div className="pt-2 border-t border-slate-800/80 space-y-2">
              <button
                type="button"
                onClick={toggleDoneCollapsed}
                className="w-full flex items-center justify-between px-3 py-1.5 rounded-xl bg-slate-950/70 hover:bg-slate-900 border border-slate-800 text-xs font-bold text-slate-400 hover:text-slate-200 transition-colors"
              >
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>
                    Completed One-Offs ({doneThisWeek.length} this week · {allDoneItems.length} total)
                  </span>
                </span>
                <span className="inline-flex items-center gap-1 text-[11px]">
                  <span>{doneCollapsed ? 'Show' : 'Hide'}</span>
                  {doneCollapsed ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5" />
                  )}
                </span>
              </button>

              {!doneCollapsed && (
                <div className="space-y-1">
                  {(doneThisWeek.length > 0 ? doneThisWeek : allDoneItems).map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-slate-950/50 border border-slate-800/70 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleDone(item.id)}
                        className="flex items-center gap-2 min-w-0 text-left text-slate-500 line-through hover:text-slate-300"
                        title="Click to reopen"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span className="truncate">{item.text}</span>
                      </button>
                      {item.completedAt && (
                        <span className="font-mono text-[10px] text-emerald-400/80 shrink-0">
                          {item.completedAt}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
