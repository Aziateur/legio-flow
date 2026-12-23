import React, { Suspense, lazy, useState, useEffect, useMemo } from 'react';
import {
  useStorage,
  ReviewSubTab,
  getCurrentWeekRange,
  getEffectiveEpochMonday,
  getWeekRangeForWeekNumber,
  getPriorityItemsForEntry,
  formatPriorityItemsToPlanNotes,
  computeWeeklyAchievedScore,
  getActiveDailyChecklistItemsForDate,
  getDailyChecklistStatusForDate
} from '../../context/StorageContext';
import {
  WeeklyPlan,
  ReviewEntry,
  ProblemCategory,
  OutcomeAuditEntry,
  OutcomeRootCause,
  PromiseVerdict,
  HibernationAudit,
  TaskItem
} from '../../types/schema';
import { QuickCopyPasteBar } from '../common/QuickCopyPasteBar';
import { GwsAllocationCard } from '../common/GwsAllocationCard';
import { TopFocusesEditor } from '../common/TopFocusesEditor';
import { ScoreboardEditor } from '../common/ScoreboardEditor';
import { ProblemLoggerPanel } from '../problems/ProblemLoggerPanel';
import { FastDailyReviewCard } from './FastDailyReviewCard';
import { WeeklyOneOffReviewCard } from './WeeklyOneOffReviewCard';
import {
  loadMacroReviewView,
  loadProblemsLedgerView,
  loadWhatWorksPlaybookView,
  prefetchReviewSubTab
} from '../../lib/chunkPrefetch';

const ProblemsLedgerView = lazy(loadProblemsLedgerView);
const WhatWorksPlaybookView = lazy(loadWhatWorksPlaybookView);
const MacroReviewView = lazy(loadMacroReviewView);

const ReviewSubViewFallback: React.FC = () => (
  <div className="max-w-3xl mx-auto px-6 py-16 flex flex-col items-center justify-center space-y-2.5 text-slate-500">
    <div className="w-6 h-6 rounded-full border-2 border-amber-500/30 border-t-amber-400 animate-spin" />
    <span className="text-[11px] font-mono uppercase tracking-wider">Loading view...</span>
  </div>
);
import {
  AlignmentVerdictSelector,
  DailyEnergyReportCard,
  LowScoreFlagsBanner,
  PeriodAlignmentSummaryStrip,
  PeriodEnergySummaryStrip
} from './EnergyAndWarningsCard';
import { computeGwsAllocationInRange } from '../../lib/macroAnalytics';
import {
  ALIGNMENT_VERDICTS,
  MISS_CAUSE_OPTIONS,
  alignmentVerdictToScore,
  collectLowScoreWarnings,
  computePeriodAlignmentSummary,
  computePeriodEnergySummary,
  getMissCauseMeta,
  shiftDateString,
  summarizeMissCauses
} from '../../lib/energyAnalytics';
import { getLevelCapabilities } from '../../lib/levelFeatures';
import {
  formatProblemsForReviewText,
  hasExistingParent,
  missCauseToProblemCategory,
  problemOccurredInRange,
  problemOccurredOnDate
} from '../../lib/problems';
import { resolveDailyPriorityContext } from '../../lib/planHierarchy';
import { 
  FileText, 
  Timer, 
  Target, 
  TrendingUp, 
  TrendingDown,
  Minus,
  Calendar as CalendarIcon, 
  CheckCircle2,
  Circle, 
  AlertTriangle, 
  Sparkles, 
  Flame, 
  ChevronLeft, 
  ChevronRight, 
  Search, 
  Trash2, 
  ChevronDown, 
  ChevronUp, 
  Gift, 
  Award, 
  BookOpen, 
  Filter, 
  Copy, 
  ExternalLink, 
  Layers, 
  Plus, 
  X, 
  FilePlus,
  Compass,
  ArrowLeft,
  ArrowRight,
  Moon,
  Zap
} from 'lucide-react';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const stripSourceTag = (line: string): string =>
  line
    .replace(/^[•\-\s]+/, '')
    .replace(/^\[[^\]]+\]\s*/, '')
    .trim()
    .toLowerCase();

const mergeUniqueLines = (existing: string, incoming: string[]): string => {
  const currentLines = existing
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean);
  const seen = new Set(currentLines.map(stripSourceTag));
  const toAdd: string[] = [];
  incoming.forEach(item => {
    item
      .split('\n')
      .map(l => l.trim())
      .filter(Boolean)
      .forEach(sub => {
        const norm = stripSourceTag(sub);
        if (norm && !seen.has(norm)) {
          seen.add(norm);
          toAdd.push(sub);
        }
      });
  });
  return [...currentLines, ...toAdd].join('\n');
};

const dedupeLines = (items: string[]): string[] => {
  const seen = new Set<string>();
  const result: string[] = [];
  items.forEach(item => {
    item
      .split('\n')
      .map(l => l.trim())
      .filter(Boolean)
      .forEach(sub => {
        const norm = stripSourceTag(sub);
        if (norm && !seen.has(norm)) {
          seen.add(norm);
          result.push(sub);
        }
      });
  });
  return result;
};

const getMonthInfo = (monthKey: string) => {
  const [yStr, mStr] = monthKey.split('-');
  const year = parseInt(yStr) || 2026;
  const month = Math.min(12, Math.max(1, parseInt(mStr) || 1));
  const mm = String(month).padStart(2, '0');
  const lastDay = new Date(year, month, 0).getDate();
  const startDate = `${year}-${mm}-01`;
  const endDate = `${year}-${mm}-${String(lastDay).padStart(2, '0')}`;
  const label = `${MONTH_NAMES[month - 1]} ${year}`;
  const quarterNum = Math.ceil(month / 3);
  return {
    monthKey: `${year}-${mm}`,
    year,
    month,
    startDate,
    endDate,
    label,
    quarterKey: `${year}-Q${quarterNum}`
  };
};

const shiftMonthKey = (monthKey: string, delta: number): string => {
  const { year, month } = getMonthInfo(monthKey);
  const d = new Date(year, month - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const getQuarterInfo = (quarterKey: string) => {
  const [yStr, qPart] = quarterKey.split('-Q');
  const year = parseInt(yStr) || 2026;
  const qNum = Math.min(4, Math.max(1, parseInt(qPart) || 4));
  const startMonth = (qNum - 1) * 3 + 1;
  const endMonth = startMonth + 2;
  const months = [
    `${year}-${String(startMonth).padStart(2, '0')}`,
    `${year}-${String(startMonth + 1).padStart(2, '0')}`,
    `${year}-${String(endMonth).padStart(2, '0')}`
  ];
  const firstMonthInfo = getMonthInfo(months[0]);
  const lastMonthInfo = getMonthInfo(months[2]);
  const shortMonths = `${MONTH_NAMES[startMonth - 1].slice(0, 3)} – ${MONTH_NAMES[endMonth - 1].slice(0, 3)} ${year}`;
  return {
    quarterKey: `${year}-Q${qNum}`,
    year,
    qNum,
    months,
    startDate: firstMonthInfo.startDate,
    endDate: lastMonthInfo.endDate,
    label: `Q${qNum} ${year} (${shortMonths})`
  };
};

const shiftQuarterKey = (quarterKey: string, delta: number): string => {
  const { year, qNum } = getQuarterInfo(quarterKey);
  const totalQ = year * 4 + (qNum - 1) + delta;
  const nextYear = Math.floor(totalQ / 4);
  const nextQ = (totalQ % 4) + 1;
  return `${nextYear}-Q${nextQ}`;
};

const getYearInfo = (yearKey: string) => {
  const year = parseInt(yearKey, 10) || 2026;
  const quarters = [1, 2, 3, 4].map(q => `${year}-Q${q}`);
  const months = Array.from({ length: 12 }, (_, idx) => `${year}-${String(idx + 1).padStart(2, '0')}`);
  return {
    yearKey: String(year),
    year,
    startDate: `${year}-01-01`,
    endDate: `${year}-12-31`,
    quarters,
    months,
    label: String(year)
  };
};

const shiftYearKey = (yearKey: string, delta: number): string => {
  const year = parseInt(yearKey) || 2026;
  return String(year + delta);
};

export const ReviewHub: React.FC = () => {
  const { 
    reviewSubTab, 
    setReviewSubTab,
    missingPlanAlerts,
    todayDate,
    selectedDate, 
    setSelectedDate, 
    goToPreviousDay, 
    goToNextDay, 
    getEntryForDate,
    saveDailyEntry,
    dailyEntries,
    gwsSessions,
    addGWSSession,
    deleteGWSSession,
    weeklyPlans,
    selectedWeekId,
    setSelectedWeekId,
    saveWeeklyPlan,
    monthlyPlans,
    getMonthlyPlan,
    saveMonthlyPlan,
    quarterlyPlans,
    yearlyPlans,
    getYearlyPlan,
    checklistItems,
    saveChecklistItems,
    strategyPlans,
    lifePillars,
    problems,
    addProblem,
    recordProblemRecurrence,
    reviews,
    systemLevel,
    setSystemLevel,
    saveReview,
    deleteReview,
    setActiveTab,
    setPlanningSubTab,
    setSelectedDate: selectDateGlobal,
    setSelectedWeekId: selectWeekGlobal
  } = useStorage();

  const caps = getLevelCapabilities(systemLevel);
  const [preferFastDailyReview, setPreferFastDailyReview] = useState(false);
  const [trackedMissIds, setTrackedMissIds] = useState<Record<string, string>>({});
  const currentDailyEntry = getEntryForDate(selectedDate);
  const currentWeeklyPlan = weeklyPlans[selectedWeekId] || weeklyPlans['week_1'] || Object.values(weeklyPlans)[0];

  // Modal-specific draft state for compact ProblemLoggerPanel inside Create Review modal
  const [modalProblemCategory, setModalProblemCategory] = useState<ProblemCategory>('mindset');
  // Direct Close-the-Loop drafts for Weekly & Monthly reviews
  const [nextWeekGoalDraft, setNextWeekGoalDraft] = useState('');
  const [nextMonthGoalDraft, setNextMonthGoalDraft] = useState('');
  const [modalProblemTags, setModalProblemTags] = useState<string[]>([]);

  const activeProblemCount = useMemo(
    () => problems.filter(p => p.status !== 'solved' && !hasExistingParent(problems, p)).length,
    [problems]
  );

  // Create Review Modal state
  const [showCreateReviewModal, setShowCreateReviewModal] = useState(false);
  const [createReviewType, setCreateReviewType] = useState<'yearly' | 'quarterly' | 'monthly' | 'weekly' | 'daily' | 'gws'>('weekly');

  // Vault states
  const [vaultFilter, setVaultFilter] = useState<'all' | 'yearly' | 'quarterly' | 'monthly' | 'weekly' | 'daily' | 'gws'>('all');
  const [vaultSearch, setVaultSearch] = useState('');
  const [copiedReviewId, setCopiedReviewId] = useState<string | null>(null);

  // Monthly, Quarterly & Yearly active period selection
  const [selectedMonth, setSelectedMonth] = useState<string>(() => selectedDate.slice(0, 7));
  const [selectedQuarter, setSelectedQuarter] = useState<string>(() => getMonthInfo(selectedDate.slice(0, 7)).quarterKey);
  const [selectedYear, setSelectedYear] = useState<string>(() => selectedDate.slice(0, 4));
  const [monthlyScaleFilter, setMonthlyScaleFilter] = useState<'all' | 'weekly' | 'daily' | 'gws'>('all');
  const [copiedMacroType, setCopiedMacroType] = useState<'monthly' | 'quarterly' | 'yearly' | null>(null);

  // GWS filter states
  const [gwsSearchQuery, setGwsSearchQuery] = useState('');
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);

  // Weekly review form states
  const [reviewTargetWeekId, setReviewTargetWeekId] = useState<string>(selectedWeekId);
  const targetPlanForReview = weeklyPlans[reviewTargetWeekId] || currentWeeklyPlan;

  const [reviewTitle, setReviewTitle] = useState(`Week ${targetPlanForReview.weekNumber} Retrospective & Course Correction`);
  const [winsText, setWinsText] = useState(targetPlanForReview.winsNotes || '');
  const [blockersText, setBlockersText] = useState('');
  const [courseCorrectionsText, setCourseCorrectionsText] = useState(
    targetPlanForReview.courseCorrectionNotes || targetPlanForReview.reviewNotes || ''
  );
  const [clarityRating, setClarityRating] = useState(4);
  const [consistencyRating, setConsistencyRating] = useState(4);
  const [overallRating, setOverallRating] = useState(4);

  // Create New Week in Review modal
  const [showNewWeekForm, setShowNewWeekForm] = useState(false);
  const existingWeekNums = Object.values(weeklyPlans).map(p => p.weekNumber);
  const maxWeekNum = existingWeekNums.length > 0 ? Math.max(...existingWeekNums) : 1;
  const [modalNewWeekNum, setModalNewWeekNum] = useState<number>(maxWeekNum + 1);
  const [modalNewWeekFocus, setModalNewWeekFocus] = useState<string>('');

  // Daily review modal states
  const [modalDailyDate, setModalDailyDate] = useState<string>(selectedDate);
  const [modalDailyScore, setModalDailyScore] = useState<number>(8);
  const [modalDailyProblems, setModalDailyProblems] = useState<string>('');
  const [modalDailyNotes, setModalDailyNotes] = useState<string>('');

  // GWS quick review modal states
  const [modalGwsTask, setModalGwsTask] = useState<string>('');
  const [modalGwsPlanned, setModalGwsPlanned] = useState<number>(50);
  const [modalGwsActual, setModalGwsActual] = useState<number>(50);
  const [modalGwsFocus, setModalGwsFocus] = useState<number>(4);
  const [modalGwsExecution, setModalGwsExecution] = useState<number>(4);
  const [modalGwsOutput, setModalGwsOutput] = useState<number>(4);
  const [modalGwsAccomplished, setModalGwsAccomplished] = useState<string>('');
  const [modalGwsHeldBack, setModalGwsHeldBack] = useState<string>('');
  const [modalGwsImproveNext, setModalGwsImproveNext] = useState<string>('');

  // Keep reviewTargetWeekId synchronized when global selectedWeekId changes
  useEffect(() => {
    setReviewTargetWeekId(selectedWeekId);
  }, [selectedWeekId]);

  // Auto-sync weekly review form when target plan changes OR updates from cloud sync
  useEffect(() => {
    const plan = weeklyPlans[reviewTargetWeekId] || currentWeeklyPlan;
    setReviewTitle(`Week ${plan.weekNumber} Retrospective${plan.focusTheme ? `: ${plan.focusTheme}` : ''}`);
    setWinsText(plan.winsNotes || '');
    setBlockersText('');
    setCourseCorrectionsText(plan.courseCorrectionNotes || plan.reviewNotes || '');
  }, [
    reviewTargetWeekId,
    currentWeeklyPlan.id,
    targetPlanForReview.updatedAt,
    targetPlanForReview.winsNotes,
    targetPlanForReview.courseCorrectionNotes,
    targetPlanForReview.reviewNotes
  ]);

  // Computed GWS metrics (memoized so typing in Daily/Weekly/Monthly reviews never re-scans all sessions)
  const { totalGwsHours, avgGwsScore, avgFocus, avgExecution, avgOutput } = useMemo(() => {
    let mins = 0;
    let total = 0;
    let focus = 0;
    let execution = 0;
    let output = 0;
    for (const s of gwsSessions) {
      mins += s.actualMinutes || 0;
      total += s.ratings.total;
      focus += s.ratings.focus;
      execution += s.ratings.execution;
      output += s.ratings.output;
    }
    const denom = Math.max(1, gwsSessions.length);
    return {
      totalGwsHours: (mins / 60).toFixed(1),
      avgGwsScore: (total / denom).toFixed(1),
      avgFocus: (focus / denom).toFixed(1),
      avgExecution: (execution / denom).toFixed(1),
      avgOutput: (output / denom).toFixed(1)
    };
  }, [gwsSessions]);

  // Filtered GWS & improvements (only computed when GWS review tab is active)
  const isGwsTabOpen = reviewSubTab === 'gws';
  const filteredGwsSessions = useMemo(() => {
    if (!isGwsTabOpen) return [];
    const q = gwsSearchQuery.toLowerCase();
    if (!q) return gwsSessions;
    return gwsSessions.filter(
      s =>
        s.taskName.toLowerCase().includes(q) ||
        s.reflexions.accomplished.toLowerCase().includes(q) ||
        s.reflexions.heldBack.toLowerCase().includes(q) ||
        s.date.includes(gwsSearchQuery)
    );
  }, [isGwsTabOpen, gwsSessions, gwsSearchQuery]);

  const allImprovements = useMemo(() => {
    if (!isGwsTabOpen) return [];
    return gwsSessions
      .filter(s => s.reflexions.improveNext.trim().length > 0)
      .map(s => ({ date: s.date, task: s.taskName, text: s.reflexions.improveNext }));
  }, [isGwsTabOpen, gwsSessions]);

  // --- MACRO ROLLUP HELPERS (MONTHLY & QUARTERLY AGGREGATION OF SMALLER SCALES) ---
  const getSavedMonthlyReview = (monthKey: string): ReviewEntry | undefined => {
    return reviews.find(
      r => (r.periodType === 'monthly' && r.periodKey === monthKey) || r.id === `rev_monthly_${monthKey}`
    );
  };

  const getSavedQuarterlyReview = (quarterKey: string): ReviewEntry | undefined => {
    return reviews.find(
      r => (r.periodType === 'quarterly' && r.periodKey === quarterKey) || r.id === `rev_quarterly_${quarterKey}`
    );
  };

  const getSavedYearlyReview = (yearKey: string): ReviewEntry | undefined => {
    return reviews.find(
      r => (r.periodType === 'yearly' && r.periodKey === yearKey) || r.id === `rev_yearly_${yearKey}`
    );
  };

  const upsertMonthlyReview = (monthKey: string, updates: Partial<ReviewEntry>) => {
    const info = getMonthInfo(monthKey);
    const existing = getSavedMonthlyReview(monthKey);
    const entry: ReviewEntry = {
      id: existing?.id || `rev_monthly_${monthKey}`,
      title: updates.title ?? existing?.title ?? `${info.label} — Monthly Review & Course Correction`,
      periodType: 'monthly',
      periodKey: monthKey,
      startDate: info.startDate,
      endDate: info.endDate,
      score: updates.score ?? existing?.score ?? 0,
      wins: updates.wins ?? existing?.wins ?? '',
      blockers: updates.blockers ?? existing?.blockers ?? '',
      courseCorrections: updates.courseCorrections ?? existing?.courseCorrections ?? '',
      ratings: updates.ratings ?? existing?.ratings ?? { clarity: 4, consistency: 4, overall: 4 },
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    saveReview(entry);
  };

  const upsertQuarterlyReview = (quarterKey: string, updates: Partial<ReviewEntry>) => {
    const info = getQuarterInfo(quarterKey);
    const existing = getSavedQuarterlyReview(quarterKey);
    const entry: ReviewEntry = {
      ...(existing || {}),
      ...updates,
      id: existing?.id || `rev_quarterly_${quarterKey}`,
      title: updates.title ?? existing?.title ?? `${info.label} — Quarterly Strategic Review`,
      periodType: 'quarterly',
      periodKey: quarterKey,
      startDate: info.startDate,
      endDate: info.endDate,
      score: updates.score ?? existing?.score ?? 0,
      wins: updates.wins ?? existing?.wins ?? '',
      blockers: updates.blockers ?? existing?.blockers ?? '',
      courseCorrections: updates.courseCorrections ?? existing?.courseCorrections ?? '',
      ratings: updates.ratings ?? existing?.ratings ?? { clarity: 4, consistency: 4, overall: 4 },
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    saveReview(entry);
  };

  const upsertYearlyReview = (yearKey: string, updates: Partial<ReviewEntry>) => {
    const info = getYearInfo(yearKey);
    const existing = getSavedYearlyReview(yearKey);
    const entry: ReviewEntry = {
      ...(existing || {}),
      ...updates,
      id: existing?.id || `rev_yearly_${info.yearKey}`,
      title: updates.title ?? existing?.title ?? `${info.label} — Yearly Executive Review`,
      periodType: 'yearly',
      periodKey: info.yearKey,
      startDate: info.startDate,
      endDate: info.endDate,
      score: updates.score ?? existing?.score ?? 0,
      wins: updates.wins ?? existing?.wins ?? '',
      blockers: updates.blockers ?? existing?.blockers ?? '',
      courseCorrections: updates.courseCorrections ?? existing?.courseCorrections ?? '',
      ratings: updates.ratings ?? existing?.ratings ?? { clarity: 4, consistency: 4, overall: 4 },
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    saveReview(entry);
  };

  const hasDailyEnergyData = (d: { energyCheck?: any; alignmentVerdict?: any; alignmentNote?: string }) =>
    Boolean(
      (d.energyCheck &&
        (d.energyCheck.wakeUp ||
          d.energyCheck.midday ||
          d.energyCheck.night ||
          d.energyCheck.nervousSystemScore ||
          d.energyCheck.nervousSystemState ||
          d.energyCheck.nervousSystemNote?.trim())) ||
        d.alignmentVerdict ||
        d.alignmentNote?.trim()
    );

  const computeLiveHabitStatsForDays = (periodDays: Array<{ date: string }>) => {
    let locked = 0;
    let tracked = 0;
    periodDays.forEach(d => {
      const st = getDailyChecklistStatusForDate(d.date, checklistItems, dailyEntries, todayDate);
      if (st.state === 'done') {
        locked++;
        tracked++;
      } else if (st.state === 'missed') {
        tracked++;
      }
    });
    return {
      habitDaysLocked: locked,
      habitRatePct: tracked > 0 ? Math.round((locked / tracked) * 100) : 0
    };
  };

  const compileMonthData = (monthKey: string) => {
    const info = getMonthInfo(monthKey);
    const saved = getSavedMonthlyReview(monthKey);
    const monthPlan = getMonthlyPlan(monthKey);
    const monthGoals = monthPlan.tasks || [];
    const activeMonthGoals = monthGoals.filter(g => g.status !== 'parked');
    const completedMonthGoals = activeMonthGoals.filter(g => g.completed).length;
    const totalMonthGoals = activeMonthGoals.length;

    // 1. Anchor each week strictly to the single Month containing its Monday startDate (prevents boundary double-counting)
    const weeks = Object.values(weeklyPlans)
      .filter(
        w =>
          w.startDate >= info.startDate &&
          w.startDate <= info.endDate &&
          (w.tasks.length > 0 ||
            w.focusTheme.trim().length > 0 ||
            (w.winsNotes && w.winsNotes.trim().length > 0) ||
            (w.problemsEncountered && w.problemsEncountered.trim().length > 0) ||
            (w.courseCorrectionNotes && w.courseCorrectionNotes.trim().length > 0) ||
            (w.reviewNotes && w.reviewNotes.trim().length > 0))
      )
      .sort((a, b) => a.weekNumber - b.weekNumber);

    const scoredWeeks = weeks.filter(w => w.tasks.length > 0);
    const weeklyPointsAchieved = Math.round(
      scoredWeeks.reduce((acc, w) => acc + computeWeeklyAchievedScore(w.tasks), 0) * 10
    ) / 10;
    const weeklyPointsPossible = scoredWeeks.reduce((acc, w) => acc + (w.totalPossibleScore || 10), 0);
    const avgWeeklyScore =
      scoredWeeks.length > 0 ? (weeklyPointsAchieved / scoredWeeks.length).toFixed(1) : '0.0';
    const weeklyTasksDone = weeks.reduce((acc, w) => acc + w.tasks.filter(t => t.completed).length, 0);
    const weeklyTasksTotal = weeks.reduce((acc, w) => acc + w.tasks.length, 0);

    // 2. All Daily Entries & Reviews in this month (including recovery/energy-only check-in days)
    const days = Object.values(dailyEntries)
      .filter(
        d =>
          d.date >= info.startDate &&
          d.date <= info.endDate &&
          (d.executionScore > 0 ||
            (d.planNotes && d.planNotes.trim().length > 0) ||
            (d.problemsEncountered && d.problemsEncountered.trim().length > 0) ||
            (d.reviewNotes && d.reviewNotes.trim().length > 0) ||
            d.automaticTasksCompleted ||
            hasDailyEnergyData(d))
      )
      .sort((a, b) => b.date.localeCompare(a.date));

    const scoredDays = days.filter(d => d.executionScore > 0);
    const avgDailyScore =
      scoredDays.length > 0
        ? (scoredDays.reduce((acc, d) => acc + d.executionScore, 0) / scoredDays.length).toFixed(1)
        : '0.0';
    const dailyTasksDone = days.reduce((acc, d) => acc + (d.mainTasksCompleted || 0), 0);
    const dailyTasksTotal = days.reduce((acc, d) => acc + (d.mainTasksTotal || 0), 0);
    const { habitDaysLocked, habitRatePct } = computeLiveHabitStatsForDays(days);

    // 3. All GWS Sprints in this month
    const gws = gwsSessions
      .filter(s => s.date >= info.startDate && s.date <= info.endDate)
      .sort((a, b) => b.date.localeCompare(a.date));

    const gwsMinutes = gws.reduce((acc, s) => acc + (s.actualMinutes || 0), 0);
    const gwsHours = (gwsMinutes / 60).toFixed(1);
    const avgGwsTotal =
      gws.length > 0 ? (gws.reduce((acc, s) => acc + s.ratings.total, 0) / gws.length).toFixed(1) : '0.0';

    // Hierarchical 1-level-below rollup (prevents duplicating blockers imported into Daily/Weekly notes)
    const weeksWithWins = weeks.filter(w => w.winsNotes && w.winsNotes.trim());
    const weeksWithProblems = weeks.filter(w => w.problemsEncountered && w.problemsEncountered.trim());
    const weeksWithCorrections = weeks.filter(w => (w.courseCorrectionNotes || w.reviewNotes)?.trim());
    const daysWithProblemsSet = new Set(
      days.filter(d => d.problemsEncountered && d.problemsEncountered.trim()).map(d => d.date)
    );
    const daysWithReviewSet = new Set(
      days.filter(d => d.reviewNotes && d.reviewNotes.trim()).map(d => d.date)
    );

    const rolledUpWins = dedupeLines([
      ...monthGoals.filter(g => g.completed).map(g => `• [${info.label} Monthly Goal] ${g.text}`),
      ...weeksWithWins.map(w => `• [Week ${w.weekNumber}] ${w.winsNotes!.trim()}`),
      ...weeks.flatMap(w =>
        w.tasks.filter(t => t.completed).map(t => `• [Week ${w.weekNumber} Goal] ${t.text} (${t.score}pts)`)
      ),
      ...gws
        .filter(
          s =>
            s.reflexions.accomplished?.trim() &&
            !weeksWithWins.some(w => w.startDate <= s.date && s.date <= w.endDate)
        )
        .map(s => `• [${s.date} GWS: ${s.taskName}] ${s.reflexions.accomplished.trim()}`)
    ]);

    const rolledUpProblems = dedupeLines([
      ...weeksWithProblems.map(w => `• [Week ${w.weekNumber}] ${w.problemsEncountered!.trim()}`),
      ...days
        .filter(
          d =>
            d.problemsEncountered?.trim() &&
            !weeksWithProblems.some(w => w.startDate <= d.date && d.date <= w.endDate)
        )
        .map(d => `• [${d.date} Daily] ${d.problemsEncountered!.trim()}`),
      ...gws
        .filter(
          s =>
            s.reflexions.heldBack?.trim() &&
            !daysWithProblemsSet.has(s.date) &&
            !weeksWithProblems.some(w => w.startDate <= s.date && s.date <= w.endDate)
        )
        .map(s => `• [${s.date} GWS: ${s.taskName}] ${s.reflexions.heldBack.trim()}`)
    ]);

    const rolledUpCorrections = dedupeLines([
      ...weeksWithCorrections.map(
        w => `• [Week ${w.weekNumber}] ${(w.courseCorrectionNotes || w.reviewNotes)!.trim()}`
      ),
      ...days
        .filter(
          d =>
            d.reviewNotes?.trim() &&
            !weeksWithCorrections.some(w => w.startDate <= d.date && d.date <= w.endDate)
        )
        .map(d => `• [${d.date} Daily] ${d.reviewNotes!.trim()}`),
      ...gws
        .filter(
          s =>
            s.reflexions.improveNext?.trim() &&
            !daysWithReviewSet.has(s.date) &&
            !weeksWithCorrections.some(w => w.startDate <= s.date && s.date <= w.endDate)
        )
        .map(s => `• [${s.date} GWS: ${s.taskName}] ${s.reflexions.improveNext.trim()}`)
    ]);

    return {
      info,
      saved,
      monthPlan,
      monthGoals,
      completedMonthGoals,
      totalMonthGoals,
      weeks,
      weeklyPointsAchieved,
      weeklyPointsPossible,
      avgWeeklyScore,
      weeklyTasksDone,
      weeklyTasksTotal,
      days,
      avgDailyScore,
      dailyTasksDone,
      dailyTasksTotal,
      habitDaysLocked,
      habitRatePct,
      gws,
      gwsMinutes,
      gwsHours,
      avgGwsTotal,
      rolledUpWins,
      rolledUpProblems,
      rolledUpCorrections
    };
  };

  const compileQuarterData = (quarterKey: string) => {
    const info = getQuarterInfo(quarterKey);
    const saved = getSavedQuarterlyReview(quarterKey);

    // 1. All 3 Monthly Reviews & Rollups in this Quarter
    const monthsData = info.months.map(mKey => compileMonthData(mKey));

    // 2. Anchor each week strictly to the Quarter containing its Monday startDate (no boundary double-counting)
    const weeks = Object.values(weeklyPlans)
      .filter(
        w =>
          w.startDate >= info.startDate &&
          w.startDate <= info.endDate &&
          (w.tasks.length > 0 ||
            w.focusTheme.trim().length > 0 ||
            (w.winsNotes && w.winsNotes.trim().length > 0) ||
            (w.problemsEncountered && w.problemsEncountered.trim().length > 0) ||
            (w.courseCorrectionNotes && w.courseCorrectionNotes.trim().length > 0) ||
            (w.reviewNotes && w.reviewNotes.trim().length > 0))
      )
      .sort((a, b) => a.weekNumber - b.weekNumber);

    const scoredWeeks = weeks.filter(w => w.tasks.length > 0);
    const weeklyPointsAchieved = Math.round(
      scoredWeeks.reduce((acc, w) => acc + computeWeeklyAchievedScore(w.tasks), 0) * 10
    ) / 10;
    const weeklyPointsPossible = scoredWeeks.reduce((acc, w) => acc + (w.totalPossibleScore || 10), 0);
    const avgWeeklyScore =
      scoredWeeks.length > 0 ? (weeklyPointsAchieved / scoredWeeks.length).toFixed(1) : '0.0';
    const weeklyTasksDone = weeks.reduce((acc, w) => acc + w.tasks.filter(t => t.completed).length, 0);
    const weeklyTasksTotal = weeks.reduce((acc, w) => acc + w.tasks.length, 0);

    // 3. All Daily Entries & Reviews in this Quarter (including energy-only recovery days)
    const days = Object.values(dailyEntries)
      .filter(
        d =>
          d.date >= info.startDate &&
          d.date <= info.endDate &&
          (d.executionScore > 0 ||
            (d.planNotes && d.planNotes.trim().length > 0) ||
            (d.problemsEncountered && d.problemsEncountered.trim().length > 0) ||
            (d.reviewNotes && d.reviewNotes.trim().length > 0) ||
            d.automaticTasksCompleted ||
            hasDailyEnergyData(d))
      )
      .sort((a, b) => b.date.localeCompare(a.date));

    const scoredDays = days.filter(d => d.executionScore > 0);
    const avgDailyScore =
      scoredDays.length > 0
        ? (scoredDays.reduce((acc, d) => acc + d.executionScore, 0) / scoredDays.length).toFixed(1)
        : '0.0';
    const dailyTasksDone = days.reduce((acc, d) => acc + (d.mainTasksCompleted || 0), 0);
    const dailyTasksTotal = days.reduce((acc, d) => acc + (d.mainTasksTotal || 0), 0);
    const { habitDaysLocked, habitRatePct } = computeLiveHabitStatsForDays(days);

    // 4. All GWS Sprints in this Quarter
    const gws = gwsSessions
      .filter(s => s.date >= info.startDate && s.date <= info.endDate)
      .sort((a, b) => b.date.localeCompare(a.date));

    const gwsMinutes = gws.reduce((acc, s) => acc + (s.actualMinutes || 0), 0);
    const gwsHours = (gwsMinutes / 60).toFixed(1);
    const avgGwsTotal =
      gws.length > 0 ? (gws.reduce((acc, s) => acc + s.ratings.total, 0) / gws.length).toFixed(1) : '0.0';

    // Hierarchical 1-level-below rollup: Saved Monthly Reviews first, fallback to raw month rollups ONLY for months without that monthly field
    const rolledUpWins = dedupeLines([
      ...monthsData.flatMap(m =>
        m.saved?.wins?.trim()
          ? [`• [${m.info.label} Monthly] ${m.saved.wins.trim()}`]
          : m.rolledUpWins
      )
    ]);

    const rolledUpProblems = dedupeLines([
      ...monthsData.flatMap(m =>
        m.saved?.blockers?.trim()
          ? [`• [${m.info.label} Monthly] ${m.saved.blockers.trim()}`]
          : m.rolledUpProblems
      )
    ]);

    const rolledUpCorrections = dedupeLines([
      ...monthsData.flatMap(m =>
        m.saved?.courseCorrections?.trim()
          ? [`• [${m.info.label} Monthly] ${m.saved.courseCorrections.trim()}`]
          : m.rolledUpCorrections
      )
    ]);

    return {
      info,
      saved,
      monthsData,
      weeks,
      weeklyPointsAchieved,
      weeklyPointsPossible,
      avgWeeklyScore,
      weeklyTasksDone,
      weeklyTasksTotal,
      days,
      avgDailyScore,
      dailyTasksDone,
      dailyTasksTotal,
      habitDaysLocked,
      habitRatePct,
      gws,
      gwsMinutes,
      gwsHours,
      avgGwsTotal,
      rolledUpWins,
      rolledUpProblems,
      rolledUpCorrections
    };
  };

  // Discover all active months and quarters from existing data + current selectedMonth/selectedQuarter
  const allKnownMonths = Array.from(
    new Set([
      selectedDate.slice(0, 7),
      selectedMonth,
      ...Object.keys(monthlyPlans),
      ...Object.keys(dailyEntries).map(d => d.slice(0, 7)),
      ...gwsSessions.map(s => s.date.slice(0, 7)),
      ...Object.values(weeklyPlans)
        .filter(w => w.tasks.length > 0 || w.focusTheme.trim().length > 0)
        .map(w => w.startDate.slice(0, 7)),
      ...reviews.filter(r => r.periodType === 'monthly' && r.periodKey).map(r => r.periodKey!)
    ])
  ).sort();

  const allKnownQuarters = Array.from(
    new Set([
      getMonthInfo(selectedDate.slice(0, 7)).quarterKey,
      selectedQuarter,
      ...Object.keys(quarterlyPlans),
      ...allKnownMonths.map(m => getMonthInfo(m).quarterKey),
      ...reviews.filter(r => r.periodType === 'quarterly' && r.periodKey).map(r => r.periodKey!)
    ])
  ).sort();

  const compileYearData = (yearKey: string) => {
    const info = getYearInfo(yearKey);
    const saved = getSavedYearlyReview(info.yearKey);

    // 1. All 4 Quarters in this Year
    const quartersData = info.quarters.map(qKey => compileQuarterData(qKey));

    // 2. All active Months in this Year
    const monthsData = info.months
      .map(mKey => compileMonthData(mKey))
      .filter(m => !!m.saved || m.weeks.length > 0 || m.days.length > 0 || m.gws.length > 0);

    // 3. Anchor each week strictly to the Year containing its Monday startDate
    const weeks = Object.values(weeklyPlans)
      .filter(
        w =>
          w.startDate >= info.startDate &&
          w.startDate <= info.endDate &&
          (w.tasks.length > 0 ||
            w.focusTheme.trim().length > 0 ||
            (w.winsNotes && w.winsNotes.trim().length > 0) ||
            (w.problemsEncountered && w.problemsEncountered.trim().length > 0) ||
            (w.courseCorrectionNotes && w.courseCorrectionNotes.trim().length > 0) ||
            (w.reviewNotes && w.reviewNotes.trim().length > 0))
      )
      .sort((a, b) => a.weekNumber - b.weekNumber);

    const scoredWeeks = weeks.filter(w => w.tasks.length > 0);
    const weeklyPointsAchieved = Math.round(
      scoredWeeks.reduce((acc, w) => acc + computeWeeklyAchievedScore(w.tasks), 0) * 10
    ) / 10;
    const weeklyPointsPossible = scoredWeeks.reduce((acc, w) => acc + (w.totalPossibleScore || 10), 0);
    const avgWeeklyScore =
      scoredWeeks.length > 0 ? (weeklyPointsAchieved / scoredWeeks.length).toFixed(1) : '0.0';
    const weeklyTasksDone = weeks.reduce((acc, w) => acc + w.tasks.filter(t => t.completed).length, 0);
    const weeklyTasksTotal = weeks.reduce((acc, w) => acc + w.tasks.length, 0);

    // 4. All Daily Entries & Reviews in this Year (including energy-only recovery days)
    const days = Object.values(dailyEntries)
      .filter(
        d =>
          d.date >= info.startDate &&
          d.date <= info.endDate &&
          (d.executionScore > 0 ||
            (d.planNotes && d.planNotes.trim().length > 0) ||
            (d.problemsEncountered && d.problemsEncountered.trim().length > 0) ||
            (d.reviewNotes && d.reviewNotes.trim().length > 0) ||
            d.automaticTasksCompleted ||
            hasDailyEnergyData(d))
      )
      .sort((a, b) => b.date.localeCompare(a.date));

    const scoredDays = days.filter(d => d.executionScore > 0);
    const avgDailyScore =
      scoredDays.length > 0
        ? (scoredDays.reduce((acc, d) => acc + d.executionScore, 0) / scoredDays.length).toFixed(1)
        : '0.0';
    const dailyTasksDone = days.reduce((acc, d) => acc + (d.mainTasksCompleted || 0), 0);
    const dailyTasksTotal = days.reduce((acc, d) => acc + (d.mainTasksTotal || 0), 0);
    const { habitDaysLocked, habitRatePct } = computeLiveHabitStatsForDays(days);

    // 5. All GWS Sprints in this Year
    const gws = gwsSessions
      .filter(s => s.date >= info.startDate && s.date <= info.endDate)
      .sort((a, b) => b.date.localeCompare(a.date));

    const gwsMinutes = gws.reduce((acc, s) => acc + (s.actualMinutes || 0), 0);
    const gwsHours = (gwsMinutes / 60).toFixed(1);
    const avgGwsTotal =
      gws.length > 0 ? (gws.reduce((acc, s) => acc + s.ratings.total, 0) / gws.length).toFixed(1) : '0.0';

    // 6. Yearly Plan goals & focus for this Year (exclude parked goals consistently with PlanningHub & MacroReviewView)
    const yearPlan = getYearlyPlan(info.yearKey);
    const yearGoals = yearPlan.tasks || [];
    const activeYearGoals = yearGoals.filter(g => g.status !== 'parked');
    const completedYearGoals = activeYearGoals.filter(g => g.completed).length;
    const totalYearGoals = activeYearGoals.length;

    // Hierarchical 1-level-below rollup: Yearly Plan Goals + Quarterly Reviews first, fallback to unreviewed lower scales
    const rolledUpWins = dedupeLines([
      ...yearGoals
        .filter(g => g.completed)
        .map(g => `• [${info.yearKey} Yearly Goal] ${g.text}`),
      ...quartersData.flatMap(q =>
        q.saved?.wins?.trim()
          ? [`• [${q.info.quarterKey} Quarterly] ${q.saved.wins.trim()}`]
          : q.rolledUpWins
      )
    ]);

    const rolledUpProblems = dedupeLines([
      ...quartersData.flatMap(q =>
        q.saved?.blockers?.trim()
          ? [`• [${q.info.quarterKey} Quarterly] ${q.saved.blockers.trim()}`]
          : q.rolledUpProblems
      )
    ]);

    const rolledUpCorrections = dedupeLines([
      ...quartersData.flatMap(q =>
        q.saved?.courseCorrections?.trim()
          ? [`• [${q.info.quarterKey} Quarterly] ${q.saved.courseCorrections.trim()}`]
          : q.rolledUpCorrections
      )
    ]);

    return {
      info,
      saved,
      yearPlan,
      yearGoals,
      completedYearGoals,
      totalYearGoals,
      quartersData,
      monthsData,
      weeks,
      weeklyPointsAchieved,
      weeklyPointsPossible,
      avgWeeklyScore,
      weeklyTasksDone,
      weeklyTasksTotal,
      days,
      avgDailyScore,
      dailyTasksDone,
      dailyTasksTotal,
      habitDaysLocked,
      habitRatePct,
      gws,
      gwsMinutes,
      gwsHours,
      avgGwsTotal,
      rolledUpWins,
      rolledUpProblems,
      rolledUpCorrections
    };
  };

  const allKnownYears = Array.from(
    new Set([
      '2026',
      '2027',
      '2028',
      selectedDate.slice(0, 4),
      selectedYear,
      ...Object.keys(yearlyPlans),
      ...allKnownQuarters.map(q => q.slice(0, 4)),
      ...reviews.filter(r => r.periodType === 'yearly' && r.periodKey).map(r => r.periodKey!)
    ])
  ).sort();

  // --- UNIFIED VAULT ITEMS AGGREGATION ---
  interface VaultItem {
    id: string;
    type: 'yearly' | 'quarterly' | 'monthly' | 'weekly' | 'daily' | 'gws';
    dateOrPeriod: string;
    title: string;
    scoreBadge?: string;
    scoreNumber?: number;
    plannedOrContext?: string;
    reviewContent: string;
    secondaryContent?: string;
    rawDate: string;
    jumpTarget?: () => void;
  }

  // 1. Gather all Daily reviews (only compiled when Vault tab is active — prevents O(N²) rollups on every keystroke)
  const isVaultOpen = reviewSubTab === 'vault' && caps.vault;
  const dailyVaultItems: VaultItem[] = !isVaultOpen
    ? []
    : Object.values(dailyEntries)
    .filter(
      d =>
        (d.reviewNotes && d.reviewNotes.trim().length > 0) ||
        (d.problemsEncountered && d.problemsEncountered.trim().length > 0) ||
        d.executionScore > 0 ||
        (d.planNotes && d.planNotes.trim().length > 0)
    )
    .map(d => {
      const dayGws = gwsSessions.filter(s => s.date === d.date);
      const gwsSummary =
        dayGws.length > 0
          ? `\n\nGWS Sprints (${dayGws.length}):\n` +
            dayGws.map(s => `• ${s.taskName} (${s.actualMinutes}m, ${s.ratings.total}/15)`).join('\n')
          : '';
      const dayProblems = problems.filter(p => problemOccurredOnDate(p, d.date));
      const structuredProblemsText = formatProblemsForReviewText(dayProblems);
      const problemsPart = structuredProblemsText
        ? `⚠️ Problems Logged:\n${structuredProblemsText}\n\n`
        : d.problemsEncountered && d.problemsEncountered.trim()
        ? `⚠️ Problems Encountered:\n${d.problemsEncountered.trim()}\n\n`
        : '';
      const reflexionPart =
        d.reviewNotes && d.reviewNotes.trim()
          ? `⚡ Reflexion & Course Correction:\n${d.reviewNotes.trim()}`
          : 'No specific course correction note logged.';

      return {
        id: `vault_daily_${d.date}`,
        type: 'daily',
        dateOrPeriod: d.date,
        title: `Daily Review: ${d.date}`,
        scoreBadge: d.executionScore > 0 ? `Execution ${d.executionScore}/10` : undefined,
        scoreNumber: d.executionScore,
        plannedOrContext: (d.planNotes ? `Mission Plan:\n${d.planNotes}` : 'No written plan') + gwsSummary,
        reviewContent: `${problemsPart}${reflexionPart}`,
        secondaryContent: `Tasks Completed: ${d.mainTasksCompleted}/${d.mainTasksTotal} • Automatic Habits: ${d.automaticTasksCompleted ? 'Yes (Locked In)' : 'Pending'} • GWS Sessions: ${dayGws.length}`,
        rawDate: d.date,
        jumpTarget: () => {
          selectDateGlobal(d.date);
          setReviewSubTab('daily');
        }
      };
    });

  // 2. Gather all Weekly reviews (excluding completely blank auto-generated weeks)
  const weeklyVaultItems: VaultItem[] =
    !isVaultOpen || !caps.weeklyReview
      ? []
      : Object.values(weeklyPlans)
    .filter(
      w =>
        w.tasks.length > 0 ||
        w.focusTheme.trim().length > 0 ||
        (w.reviewNotes && w.reviewNotes.trim().length > 0) ||
        (w.problemsEncountered && w.problemsEncountered.trim().length > 0) ||
        (w.winsNotes && w.winsNotes.trim().length > 0) ||
        (w.courseCorrectionNotes && w.courseCorrectionNotes.trim().length > 0)
    )
    .map(w => {
      const weekStructuredProblems = formatProblemsForReviewText(
        problems.filter(p => problemOccurredInRange(p, w.startDate, w.endDate))
      );
      const structuredReview = [
        w.winsNotes?.trim() ? `1. Wins & Shipped:\n${w.winsNotes.trim()}` : '',
        weekStructuredProblems
          ? `2. Problems Logged:\n${weekStructuredProblems}`
          : w.problemsEncountered?.trim()
          ? `2. Problems Encountered:\n${w.problemsEncountered.trim()}`
          : '',
        w.courseCorrectionNotes?.trim() ? `3. Course Corrections:\n${w.courseCorrectionNotes.trim()}` : ''
      ]
        .filter(Boolean)
        .join('\n\n');

      return {
        id: `vault_weekly_${w.id}`,
        type: 'weekly',
        dateOrPeriod: `Week ${w.weekNumber} (${w.startDate} → ${w.endDate})`,
        title: `Week ${w.weekNumber} Retrospective${w.focusTheme ? `: "${w.focusTheme}"` : ''}`,
        scoreBadge: `${w.achievedScore}/${w.totalPossibleScore} pts`,
        scoreNumber: w.achievedScore,
        plannedOrContext: `Focus: ${w.focusTheme || '—'}\nTasks:\n${
          w.tasks.length > 0
            ? w.tasks
                .map(
                  t =>
                    `${t.completed ? '[x]' : '[ ]'} ${t.text} (${t.score}pts)${
                      t.subTasks && t.subTasks.length > 0
                        ? '\n' + t.subTasks.map(s => `   └ ${s.completed ? '[x]' : '[ ]'} ${s.text}`).join('\n')
                        : ''
                    }`
                )
                .join('\n')
            : 'No deliverables logged'
        }`,
        reviewContent:
          structuredReview ||
          w.reviewNotes ||
          (w.achievedScore >= 6
            ? `Achieved ${w.achievedScore}/10 points. Unlocked rewards: ${w.rewards
                .filter(r => w.achievedScore >= r.minScore)
                .map(r => r.reward)
                .join(', ')}`
            : 'Weekly retrospective pending.'),
        secondaryContent: `Unlocked Tiers: ${
          w.rewards
            .filter(r => w.achievedScore >= r.minScore)
            .map(r => `${r.minScore}+ (${r.reward})`)
            .join(' • ') || 'None yet'
        }`,
        rawDate: w.endDate,
        jumpTarget: () => {
          selectWeekGlobal(w.id);
          setReviewSubTab('weekly');
        }
      };
    });

  // 3. Gather all GWS reflexions
  const gwsVaultItems: VaultItem[] =
    !isVaultOpen || !caps.gwsReview
      ? []
      : gwsSessions.map(s => ({
    id: `vault_gws_${s.id}`,
    type: 'gws',
    dateOrPeriod: s.date,
    title: `GWS Sprint: ${s.taskName}`,
    scoreBadge: `${s.ratings.total}/15 Score`,
    scoreNumber: s.ratings.total,
    plannedOrContext: `Duration: ${s.actualMinutes}m actual (Planned: ${s.plannedMinutes}m) • Focus: ${s.ratings.focus}/5 • Execution: ${s.ratings.execution}/5 • Output: ${s.ratings.output}/5`,
    reviewContent: `1. Accomplished:\n${s.reflexions.accomplished || 'N/A'}\n\n2. What Held Me Back:\n${s.reflexions.heldBack || 'None'}\n\n3. What Will I Improve Next:\n${s.reflexions.improveNext || 'N/A'}`,
    rawDate: s.date,
    jumpTarget: () => {
      setReviewSubTab('gws');
      setExpandedSessionId(s.id);
    }
  }));

  // 4. Gather all Monthly reviews (from saved monthly reviews OR months with active smaller-scale reviews)
  const monthlyVaultItems: VaultItem[] =
    !isVaultOpen || !caps.monthlyReview
      ? []
      : allKnownMonths
    .map(mKey => {
      const mData = compileMonthData(mKey);
      const hasActivity =
        !!mData.saved ||
        mData.monthGoals.length > 0 ||
        mData.monthPlan.focusTheme.trim().length > 0 ||
        mData.weeks.length > 0 ||
        mData.days.length > 0 ||
        mData.gws.length > 0;
      if (!hasActivity) return null;

      const structuredMonthlyReview = [
        mData.saved?.wins?.trim() ? `1. Monthly Wins & Shipped:\n${mData.saved.wins.trim()}` : '',
        mData.saved?.blockers?.trim() ? `2. Problems Encountered & Bottlenecks:\n${mData.saved.blockers.trim()}` : '',
        mData.saved?.courseCorrections?.trim()
          ? `3. Monthly Course Corrections:\n${mData.saved.courseCorrections.trim()}`
          : ''
      ]
        .filter(Boolean)
        .join('\n\n');

      const autoRollupFallback = [
        mData.rolledUpWins.length > 0 ? `Rolled-Up Wins (${mData.rolledUpWins.length}):\n${mData.rolledUpWins.slice(0, 6).join('\n')}` : '',
        mData.rolledUpProblems.length > 0 ? `Rolled-Up Problems (${mData.rolledUpProblems.length}):\n${mData.rolledUpProblems.slice(0, 6).join('\n')}` : '',
        mData.rolledUpCorrections.length > 0 ? `Rolled-Up Course Corrections (${mData.rolledUpCorrections.length}):\n${mData.rolledUpCorrections.slice(0, 6).join('\n')}` : ''
      ]
        .filter(Boolean)
        .join('\n\n');

      return {
        id: `vault_monthly_${mKey}`,
        type: 'monthly' as const,
        dateOrPeriod: `${mData.info.label} (${mData.info.startDate} → ${mData.info.endDate})`,
        title: mData.saved?.title || `${mData.info.label} — Monthly Review & Multi-Scale Rollup`,
        scoreBadge:
          mData.saved?.score && mData.saved.score > 0
            ? `Month ${mData.saved.score}/10`
            : `Weeks ${mData.weeklyPointsAchieved}/${mData.weeklyPointsPossible} pts`,
        scoreNumber: mData.saved?.score || mData.weeklyPointsAchieved,
        plannedOrContext: `Monthly Focus (${mData.info.label}): ${mData.monthPlan.focusTheme || 'Not set'}\n• Monthly Goals: ${mData.completedMonthGoals}/${mData.totalMonthGoals} completed\n• Weekly Reviews: ${mData.weeks.length} weeks (${mData.weeklyPointsAchieved}/${mData.weeklyPointsPossible} pts, ${mData.weeklyTasksDone}/${mData.weeklyTasksTotal} goals done)\n• Daily Reviews: ${mData.days.length} days logged (Avg Discipline: ${mData.avgDailyScore}/10, Tasks: ${mData.dailyTasksDone}/${mData.dailyTasksTotal}, Habits: ${mData.habitRatePct}%)\n• GWS Sprints: ${mData.gws.length} sessions (${mData.gwsHours}h deep work, Avg Score: ${mData.avgGwsTotal}/15)`,
        reviewContent:
          structuredMonthlyReview ||
          autoRollupFallback ||
          'Click "Inspect / Edit" to synthesize your Monthly Review from all Weekly, Daily, and GWS data.',
        secondaryContent: `Contains: ${mData.weeks.length} Weekly Reviews • ${mData.days.length} Daily Reviews • ${mData.gws.length} GWS Sprints`,
        rawDate: mData.info.endDate,
        jumpTarget: () => {
          setSelectedMonth(mKey);
          setReviewSubTab('monthly');
        }
      };
    })
    .filter(Boolean) as VaultItem[];

  // 5. Gather all Quarterly reviews (from saved quarterly reviews OR quarters with active plans/data)
  const quarterlyVaultItems: VaultItem[] =
    !isVaultOpen || !caps.quarterlyReview
      ? []
      : allKnownQuarters
    .map(qKey => {
      const qData = compileQuarterData(qKey);
      const qPlan = quarterlyPlans[qKey];
      const hasActivity =
        !!qData.saved ||
        qData.weeks.length > 0 ||
        qData.days.length > 0 ||
        qData.gws.length > 0 ||
        !!(qPlan && (qPlan.tasks.length > 0 || qPlan.focusTheme.trim().length > 0));
      if (!hasActivity) return null;

      const structuredQuarterlyReview = [
        qData.saved?.headline?.trim() ? `Quarter Verdict: "${qData.saved.headline.trim()}"` : '',
        qData.saved?.effortVsOutcomeNote?.trim()
          ? `Effort vs. Outcome:\n${qData.saved.effortVsOutcomeNote.trim()}`
          : '',
        qData.saved?.assumptionsDisproved?.trim()
          ? `Assumptions Disproved:\n${qData.saved.assumptionsDisproved.trim()}`
          : '',
        qData.saved?.wins?.trim() ? `Biggest Wins & Deliverables:\n${qData.saved.wins.trim()}` : '',
        qData.saved?.blockers?.trim() ? `Bottlenecks:\n${qData.saved.blockers.trim()}` : '',
        qData.saved?.courseCorrections?.trim()
          ? `Next Quarter Thesis:\n${qData.saved.courseCorrections.trim()}`
          : ''
      ]
        .filter(Boolean)
        .join('\n\n');

      const autoRollupFallback = [
        qData.rolledUpWins.length > 0 ? `Quarter Rolled-Up Wins (${qData.rolledUpWins.length}):\n${qData.rolledUpWins.slice(0, 6).join('\n')}` : '',
        qData.rolledUpProblems.length > 0 ? `Quarter Rolled-Up Problems (${qData.rolledUpProblems.length}):\n${qData.rolledUpProblems.slice(0, 6).join('\n')}` : '',
        qData.rolledUpCorrections.length > 0 ? `Quarter Rolled-Up Course Corrections (${qData.rolledUpCorrections.length}):\n${qData.rolledUpCorrections.slice(0, 6).join('\n')}` : ''
      ]
        .filter(Boolean)
        .join('\n\n');

      return {
        id: `vault_quarterly_${qKey}`,
        type: 'quarterly' as const,
        dateOrPeriod: `${qData.info.label} (${qData.info.startDate} → ${qData.info.endDate})`,
        title: qData.saved?.headline?.trim()
          ? `${qData.info.quarterKey} — ${qData.saved.headline.trim()}`
          : qData.saved?.title || `${qData.info.label} — Quarterly Strategic Review`,
        scoreBadge:
          qData.saved?.score && qData.saved.score > 0
            ? `Quarter ${qData.saved.score}/10`
            : `${qData.weeklyPointsAchieved}/${qData.weeklyPointsPossible} wk pts`,
        scoreNumber: qData.saved?.score || qData.weeklyPointsAchieved,
        plannedOrContext: `90-Day Summary (${qData.info.label}):\n• Quarterly Focus: ${qPlan?.focusTheme || 'Not set'}\n• Weekly Execution: ${qData.weeks.length} weeks (Avg ${qData.avgWeeklyScore}/10)\n• Daily Discipline: ${qData.days.length}d logged (Avg ${qData.avgDailyScore}/10 · Habits ${qData.habitRatePct}%)\n• GWS Deep Work: ${qData.gwsHours}h (${qData.gws.length} sprints · Avg ${qData.avgGwsTotal}/15)`,
        reviewContent:
          structuredQuarterlyReview ||
          autoRollupFallback ||
          'Click "Inspect / Edit" to run the 5-stage Quarterly Strategic Control Loop.',
        secondaryContent: `Contains: 3 Months • ${qData.weeks.length} Weekly • ${qData.days.length} Daily • ${qData.gws.length} GWS`,
        rawDate: qData.info.endDate,
        jumpTarget: () => {
          setSelectedQuarter(qKey);
          setReviewSubTab('quarterly');
        }
      };
    })
    .filter(Boolean) as VaultItem[];

  // 6. Gather all Yearly reviews (from saved yearly reviews OR active years with plans/data)
  const yearlyVaultItems: VaultItem[] =
    !isVaultOpen || !caps.yearlyReview
      ? []
      : allKnownYears
    .map(yKey => {
      const yData = compileYearData(yKey);
      const hasActivity =
        !!yData.saved ||
        yData.weeks.length > 0 ||
        yData.days.length > 0 ||
        yData.gws.length > 0 ||
        yData.totalYearGoals > 0 ||
        yData.yearPlan.focusTheme.trim().length > 0;
      if (!hasActivity) return null;

      const structuredYearlyReview = [
        yData.saved?.headline?.trim() ? `Year Chapter: "${yData.saved.headline.trim()}"` : '',
        yData.saved?.effortVsOutcomeNote?.trim()
          ? `Effort vs. Outcome:\n${yData.saved.effortVsOutcomeNote.trim()}`
          : '',
        yData.saved?.assumptionsDisproved?.trim()
          ? `Capacity & Identity Shift:\n${yData.saved.assumptionsDisproved.trim()}`
          : '',
        yData.saved?.wins?.trim() ? `Biggest Wins & Shipped Goals:\n${yData.saved.wins.trim()}` : '',
        yData.saved?.blockers?.trim() ? `Annual Bottlenecks:\n${yData.saved.blockers.trim()}` : '',
        yData.saved?.courseCorrections?.trim()
          ? `Next Year Focus & Rules:\n${yData.saved.courseCorrections.trim()}`
          : ''
      ]
        .filter(Boolean)
        .join('\n\n');

      const autoRollupFallback = [
        yData.rolledUpWins.length > 0 ? `Year Rolled-Up Wins (${yData.rolledUpWins.length}):\n${yData.rolledUpWins.slice(0, 6).join('\n')}` : '',
        yData.rolledUpProblems.length > 0 ? `Year Rolled-Up Problems (${yData.rolledUpProblems.length}):\n${yData.rolledUpProblems.slice(0, 6).join('\n')}` : '',
        yData.rolledUpCorrections.length > 0 ? `Year Rolled-Up Corrections (${yData.rolledUpCorrections.length}):\n${yData.rolledUpCorrections.slice(0, 6).join('\n')}` : ''
      ]
        .filter(Boolean)
        .join('\n\n');

      return {
        id: `vault_yearly_${yKey}`,
        type: 'yearly' as const,
        dateOrPeriod: `${yData.info.label} (${yData.info.startDate} → ${yData.info.endDate})`,
        title: yData.saved?.headline?.trim()
          ? `${yData.info.label} — ${yData.saved.headline.trim()}`
          : yData.saved?.title || `${yData.info.label} — Yearly Executive Review`,
        scoreBadge:
          yData.saved?.score && yData.saved.score > 0
            ? `Year ${yData.saved.score}/10`
            : `${yData.completedYearGoals}/${yData.totalYearGoals} yearly goals`,
        scoreNumber: yData.saved?.score || yData.completedYearGoals,
        plannedOrContext: `Yearly Focus (${yData.info.yearKey}): ${yData.yearPlan.focusTheme || 'Not set'}\n• Yearly Goals: ${yData.completedYearGoals}/${yData.totalYearGoals} completed\n• Quarters: 4 (${yData.quartersData.filter(q => !!q.saved).length} reviewed) • Months: ${yData.monthsData.length} active\n• Weekly Points: ${yData.weeklyPointsAchieved}/${yData.weeklyPointsPossible} pts (${yData.weeks.length} wks) • Daily Avg: ${yData.avgDailyScore}/10 (${yData.days.length}d)\n• GWS Deep Work: ${yData.gwsHours}h (${yData.gws.length} sprints)`,
        reviewContent:
          structuredYearlyReview ||
          autoRollupFallback ||
          'Click "Inspect / Edit" to synthesize your Yearly Review from all Quarterly, Monthly, Weekly, Daily & GWS data.',
        secondaryContent: `Contains: ${yData.totalYearGoals} Yearly Goals • 4 Quarters • ${yData.monthsData.length} Months • ${yData.weeks.length} Weeks • ${yData.days.length} Days`,
        rawDate: yData.info.endDate,
        jumpTarget: () => {
          setSelectedYear(yKey);
          setReviewSubTab('yearly');
        }
      };
    })
    .filter(Boolean) as VaultItem[];

  // Combine and sort chronologically (most recent first)
  const allVaultItems: VaultItem[] = [
    ...yearlyVaultItems,
    ...quarterlyVaultItems,
    ...monthlyVaultItems,
    ...weeklyVaultItems,
    ...dailyVaultItems,
    ...gwsVaultItems
  ].sort((a, b) => b.rawDate.localeCompare(a.rawDate));

  // Filter vault items
  const filteredVaultItems = allVaultItems.filter(item => {
    if (vaultFilter !== 'all' && item.type !== vaultFilter) return false;
    if (!vaultSearch.trim()) return true;
    const q = vaultSearch.toLowerCase();
    return (
      item.title.toLowerCase().includes(q) ||
      item.reviewContent.toLowerCase().includes(q) ||
      item.dateOrPeriod.toLowerCase().includes(q) ||
      (item.plannedOrContext && item.plannedOrContext.toLowerCase().includes(q))
    );
  });

  const handleCopyReview = (item: VaultItem) => {
    const markdown = `# ${item.title}\n**Date/Period:** ${item.dateOrPeriod}\n${item.scoreBadge ? `**Score:** ${item.scoreBadge}\n` : ''}\n${item.plannedOrContext ? `## Context\n${item.plannedOrContext}\n\n` : ''}## Review & Reflexions\n${item.reviewContent}\n\n${item.secondaryContent ? `## Telemetry\n${item.secondaryContent}\n` : ''}`;
    navigator.clipboard.writeText(markdown);
    setCopiedReviewId(item.id);
    setTimeout(() => setCopiedReviewId(null), 2000);
  };

  // Create new week helper (uses exact week number calendar range, not selectedDate)
  const handleCreateNewWeekDirect = (e: React.FormEvent) => {
    e.preventDefault();
    const safeWeekNum = Math.max(1, modalNewWeekNum || 1);
    const newId = `week_${safeWeekNum}`;
    const targetRange = getWeekRangeForWeekNumber(safeWeekNum);
    const newPlan: WeeklyPlan = {
      id: newId,
      weekNumber: safeWeekNum,
      startDate: targetRange.startDate,
      endDate: targetRange.endDate,
      focusTheme: modalNewWeekFocus.trim(),
      notes: '',
      tasks: [],
      totalPossibleScore: 10,
      achievedScore: 0,
      rewards: [],
      updatedAt: new Date().toISOString()
    };

    saveWeeklyPlan(newPlan);
    setSelectedWeekId(newId);
    setReviewTargetWeekId(newId);
    setShowNewWeekForm(false);
    setModalNewWeekFocus('');
  };

  const commitDraftProblemIfPresent = (
    draft: string,
    date: string,
    sourceType: 'weekly' | 'daily' | 'gws',
    sourceRef?: string
  ) => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    const existing = problems.find(
      p => p.title.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (existing) {
      recordProblemRecurrence(existing.id, {
        date,
        sourceType,
        ...(sourceRef ? { sourceRef } : {})
      });
    } else {
      addProblem({
        title: trimmed,
        category: modalProblemCategory,
        tags: modalProblemTags,
        sourceType,
        date,
        ...(sourceRef ? { sourceRef } : {})
      });
    }
  };

  // Handlers for weekly save
  const handleSaveWeeklyReview = (e: React.FormEvent) => {
    e.preventDefault();
    const targetPlan = weeklyPlans[reviewTargetWeekId] || currentWeeklyPlan;
    if (blockersText.trim()) {
      commitDraftProblemIfPresent(blockersText, targetPlan.endDate, 'weekly', targetPlan.id);
      setBlockersText('');
      setModalProblemTags([]);
    }
    const weekProbsText = formatProblemsForReviewText(
      problems.filter(p => problemOccurredInRange(p, targetPlan.startDate, targetPlan.endDate))
    );

    const fullReviewNotes = [
      winsText.trim() ? `1. Wins & Shipped:\n${winsText.trim()}` : '',
      weekProbsText ? `2. Problems Logged:\n${weekProbsText}` : '',
      courseCorrectionsText.trim() ? `3. Course Corrections:\n${courseCorrectionsText.trim()}` : ''
    ]
      .filter(Boolean)
      .join('\n\n');

    saveReview({
      id: `rev_${Date.now()}`,
      title: reviewTitle.trim() || `Week ${targetPlan.weekNumber} Retrospective`,
      periodType: 'weekly',
      startDate: targetPlan.startDate,
      endDate: targetPlan.endDate,
      wins: winsText.trim(),
      blockers: weekProbsText,
      courseCorrections: courseCorrectionsText.trim(),
      ratings: {
        clarity: clarityRating,
        consistency: consistencyRating,
        overall: overallRating
      },
      createdAt: new Date().toISOString()
    });

    saveWeeklyPlan({
      ...targetPlan,
      winsNotes: winsText.trim(),
      problemsEncountered: weekProbsText,
      courseCorrectionNotes: courseCorrectionsText.trim(),
      reviewNotes: fullReviewNotes.trim()
    });

    alert(`Week ${targetPlan.weekNumber} Retrospective saved to the Review Vault!`);
    setShowCreateReviewModal(false);
    setReviewSubTab('vault');
  };

  // Handlers for daily save in modal
  const handleSaveDailyReviewModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (modalDailyProblems.trim()) {
      commitDraftProblemIfPresent(modalDailyProblems, modalDailyDate, 'daily', modalDailyDate);
      setModalDailyProblems('');
      setModalProblemTags([]);
    }
    saveDailyEntry(modalDailyDate, {
      executionScore: modalDailyScore,
      reviewNotes: modalDailyNotes.trim()
    });
    alert(`Daily review for ${modalDailyDate} saved to the Review Vault!`);
    setShowCreateReviewModal(false);
    setReviewSubTab('vault');
  };

  // Handlers for GWS save in modal
  const handleSaveGwsModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalGwsTask.trim()) return;
    if (modalGwsHeldBack.trim()) {
      commitDraftProblemIfPresent(modalGwsHeldBack, selectedDate, 'gws', modalGwsTask.trim());
    }

    addGWSSession({
      date: selectedDate,
      taskName: modalGwsTask.trim(),
      plannedMinutes: modalGwsPlanned,
      actualMinutes: modalGwsActual,
      ratings: {
        focus: modalGwsFocus,
        execution: modalGwsExecution,
        output: modalGwsOutput,
        total: modalGwsFocus + modalGwsExecution + modalGwsOutput
      },
      reflexions: {
        accomplished: modalGwsAccomplished.trim(),
        heldBack: modalGwsHeldBack.trim(),
        improveNext: modalGwsImproveNext.trim()
      }
    });

    alert('GWS Session and Reflexions recorded in the Review Vault!');
    setShowCreateReviewModal(false);
    setModalGwsTask('');
    setModalGwsHeldBack('');
    setModalProblemTags([]);
    setReviewSubTab('vault');
  };

  return (
    <div className="space-y-6">
      
      {/* Top Unified Review Window Switcher Bar (Cleanly separated: Reviews by Scale vs. Ledgers) */}
      <div className="w-full max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-8 pt-5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 p-2.5 sm:px-3.5 rounded-3xl bg-slate-900/90 border border-slate-800 backdrop-blur-md shadow-xl">

          <div className="flex items-center space-x-2.5 px-1.5 shrink-0">
            <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20 shrink-0">
              <BookOpen className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-extrabold uppercase tracking-widest text-amber-400">
                Review Hub
              </div>
              <div className="text-sm font-extrabold text-slate-100 whitespace-nowrap">
                {reviewSubTab === 'vault' && 'Review Vault'}
                {reviewSubTab === 'problems' && (caps.problemsConstraintEngine ? 'Problem Log' : 'Friction Inbox')}
                {reviewSubTab === 'playbook' && 'What Works Playbook'}
                {reviewSubTab === 'gws' && 'GWS Review'}
                {reviewSubTab === 'daily' && 'Daily Review'}
                {reviewSubTab === 'weekly' && 'Weekly Review'}
                {reviewSubTab === 'monthly' && 'Monthly Review'}
                {reviewSubTab === 'quarterly' && 'Quarterly Review'}
                {reviewSubTab === 'yearly' && 'Yearly Review'}
              </div>
            </div>
          </div>

          {/* Static Wrapping Controls: Group 1 (Reviews by Time Scale) + Group 2 (Ledgers) + Action */}
          <div className="flex flex-wrap items-center gap-2 min-w-0">

            {/* Group 1: Time-Scale Reviews (Smallest -> Largest) */}
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-2xl bg-slate-950 border border-slate-800/80">
              {systemLevel >= 2 && (
                <button
                  type="button"
                  onClick={() => setReviewSubTab('gws')}
                  className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                    reviewSubTab === 'gws'
                      ? 'bg-amber-500 text-slate-950 shadow-sm shadow-amber-500/20'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                  }`}
                >
                  <Timer className="w-3.5 h-3.5" />
                  <span>GWS</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setReviewSubTab('daily')}
                className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                  reviewSubTab === 'daily'
                    ? 'bg-amber-500 text-slate-950 shadow-sm shadow-amber-500/20'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                }`}
              >
                <CalendarIcon className="w-3.5 h-3.5" />
                <span>Daily</span>
              </button>

              {systemLevel >= 3 && (
                <button
                  type="button"
                  onClick={() => setReviewSubTab('weekly')}
                  className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                    reviewSubTab === 'weekly'
                      ? 'bg-amber-500 text-slate-950 shadow-sm shadow-amber-500/20'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                  }`}
                >
                  <Target className="w-3.5 h-3.5" />
                  <span>Weekly</span>
                </button>
              )}

              {systemLevel >= 4 && (
                <button
                  type="button"
                  onClick={() => setReviewSubTab('monthly')}
                  className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                    reviewSubTab === 'monthly'
                      ? 'bg-amber-500 text-slate-950 shadow-sm shadow-amber-500/20'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Monthly</span>
                </button>
              )}

              {systemLevel >= 4 && (
                <button
                  type="button"
                  onClick={() => setReviewSubTab('quarterly')}
                  onMouseEnter={() => prefetchReviewSubTab('quarterly')}
                  onFocus={() => prefetchReviewSubTab('quarterly')}
                  className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                    reviewSubTab === 'quarterly'
                      ? 'bg-amber-500 text-slate-950 shadow-sm shadow-amber-500/20'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                  }`}
                >
                  <Award className="w-3.5 h-3.5" />
                  <span>Quarterly</span>
                </button>
              )}

              {systemLevel >= 5 && (
                <button
                  type="button"
                  onClick={() => setReviewSubTab('yearly')}
                  onMouseEnter={() => prefetchReviewSubTab('yearly')}
                  onFocus={() => prefetchReviewSubTab('yearly')}
                  className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                    reviewSubTab === 'yearly'
                      ? 'bg-amber-500 text-slate-950 shadow-sm shadow-amber-500/20'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                  }`}
                >
                  <Compass className="w-3.5 h-3.5" />
                  <span>Yearly</span>
                </button>
              )}
            </div>

            {/* Group 2: Cross-Cutting Ledgers (What Works LVL 2+, Vault LVL 3+; Problems lives exclusively on Dashboard) */}
            {(caps.whatWorksPlaybook || caps.vault) && (
              <div className="flex items-center gap-1 p-1 rounded-2xl bg-slate-950 border border-slate-800/80">
                {caps.whatWorksPlaybook && (
                  <button
                    type="button"
                    onClick={() => setReviewSubTab('playbook')}
                    onMouseEnter={() => prefetchReviewSubTab('playbook')}
                    onFocus={() => prefetchReviewSubTab('playbook')}
                    className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                      reviewSubTab === 'playbook'
                        ? 'bg-emerald-500 text-slate-950 shadow-sm shadow-emerald-500/20'
                        : 'text-slate-300 hover:text-emerald-300 hover:bg-slate-900'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>What Works</span>
                  </button>
                )}

                {caps.vault && (
                  <button
                    type="button"
                    onClick={() => setReviewSubTab('vault')}
                    className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                      reviewSubTab === 'vault'
                        ? 'bg-amber-500 text-slate-950 shadow-sm shadow-amber-500/20'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                    }`}
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>Vault{isVaultOpen ? ` (${allVaultItems.length})` : ''}</span>
                  </button>
                )}
              </div>
            )}

            {/* Contextual Review → Plan Bridge (keeps exact selectedDate / selectedWeekId) */}
            {(reviewSubTab === 'daily' ||
              reviewSubTab === 'weekly' ||
              reviewSubTab === 'monthly' ||
              reviewSubTab === 'quarterly' ||
              reviewSubTab === 'yearly') && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab('planning');
                  setPlanningSubTab(reviewSubTab);
                }}
                title={`Jump back to ${reviewSubTab.charAt(0).toUpperCase() + reviewSubTab.slice(1)} Plan (keeps current date/week)`}
                className="flex items-center space-x-1.5 px-3 py-2 rounded-2xl bg-amber-500/12 hover:bg-amber-500/22 text-amber-300 border border-amber-500/35 font-bold text-xs transition-all whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>
                  {reviewSubTab === 'daily' && 'Daily Plan'}
                  {reviewSubTab === 'weekly' && 'Weekly Plan'}
                  {reviewSubTab === 'monthly' && 'Monthly Plan'}
                  {reviewSubTab === 'quarterly' && 'Quarterly Plan'}
                  {reviewSubTab === 'yearly' && 'Yearly Plan'}
                </span>
              </button>
            )}

            {/* Compact Single-Plus Action Button */}
            <button
              type="button"
              onClick={() => {
                setCreateReviewType(
                  reviewSubTab === 'yearly' && caps.yearlyReview
                    ? 'yearly'
                    : reviewSubTab === 'quarterly' && caps.quarterlyReview
                    ? 'quarterly'
                    : reviewSubTab === 'monthly' && caps.monthlyReview
                    ? 'monthly'
                    : reviewSubTab === 'weekly' && caps.weeklyReview
                    ? 'weekly'
                    : reviewSubTab === 'gws' && caps.gwsReview
                    ? 'gws'
                    : reviewSubTab === 'daily'
                    ? 'daily'
                    : caps.weeklyReview
                    ? 'weekly'
                    : 'daily'
                );
                setShowCreateReviewModal(true);
              }}
              className="flex items-center space-x-1 px-3 py-2 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-extrabold text-xs uppercase tracking-wider shadow-md shadow-amber-500/20 transition-all active:scale-95 shrink-0"
              title="Quick-create a review entry"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New</span>
            </button>

          </div>

        </div>
      </div>

      {/* Same-Week Missed Reviews & Plans Banner (strictly scoped to the current week) */}
      {missingPlanAlerts.length > 0 && (
        <div className="w-full max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-8 pt-2">
          <div className="p-3.5 rounded-2xl bg-cyan-500/10 border border-cyan-500/30 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 shadow-lg">
            <div className="flex items-start sm:items-center space-x-2.5">
              <AlertTriangle className="w-4 h-4 text-cyan-300 shrink-0 mt-0.5 sm:mt-0" />
              <div className="space-y-0.5">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-cyan-300">
                  Flagged This Week ({missingPlanAlerts.length})
                </div>
                <div className="text-xs text-slate-300">
                  {missingPlanAlerts.map(a => a.title).join(' • ')}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {missingPlanAlerts.map(alert => (
                <button
                  key={alert.id}
                  type="button"
                  onClick={() => {
                    if (alert.targetDate) setSelectedDate(alert.targetDate);
                    if (alert.targetWeekId) {
                      setSelectedWeekId(alert.targetWeekId);
                      setReviewTargetWeekId(alert.targetWeekId);
                    }
                    setActiveTab(alert.targetMainTab);
                    if (alert.targetMainTab === 'review') {
                      setReviewSubTab(alert.targetSubTab);
                    } else {
                      setPlanningSubTab(alert.targetSubTab);
                    }
                  }}
                  className={`px-2.5 py-1 rounded-xl text-xs font-bold transition-colors ${
                    alert.kind === 'review'
                      ? 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
                      : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                  }`}
                >
                  {alert.actionLabel}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 0.6: WHAT WORKS PLAYBOOK (PRINCIPLES, ROUTINES & CATALYSTS)       */}
      {/* ========================================================================= */}
      {reviewSubTab === 'playbook' && caps.whatWorksPlaybook && (
        <div className="w-full max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-8 py-2">
          <Suspense fallback={<ReviewSubViewFallback />}>
            <WhatWorksPlaybookView />
          </Suspense>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 0: ALL REVIEWS VAULT (WHERE ALL REVIEWS LIVE)                     */}
      {/* ========================================================================= */}
      {reviewSubTab === 'vault' && (
        <div className="w-full max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-8 py-2 space-y-6">
          
          {/* Header Banner & Filter Strip */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-xl space-y-6">
            
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-widest px-3 py-1 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20">
                  Master Review Archive
                </span>
                <h1 className="text-2xl font-extrabold text-slate-100 mt-2">
                  The Review Vault
                </h1>
                <p className="text-xs text-slate-400 mt-1">
                  The centralized archive where all your Daily Reviews, GWS Sprint Reflexions, and Weekly Retrospectives live.
                </p>
              </div>

              {/* Action + Total Counts Ticker */}
              <div className="flex items-center space-x-3">
                <button
                  onClick={() => {
                    setCreateReviewType('weekly');
                    setShowCreateReviewModal(true);
                  }}
                  className="px-4 py-2.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs uppercase tracking-wider shadow-md shadow-amber-500/20 flex items-center space-x-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>+ New Review</span>
                </button>

                <div className="flex items-center space-x-2 text-xs font-mono">
                  <div className="px-3 py-2 rounded-2xl bg-slate-950 border border-slate-800 text-center">
                    <span className="text-slate-500 block text-[9px]">TOTAL</span>
                    <strong className="text-base text-amber-400 font-extrabold">{allVaultItems.length}</strong>
                  </div>
                  <div className="px-3 py-2 rounded-2xl bg-slate-950 border border-slate-800 text-center">
                    <span className="text-slate-500 block text-[9px]">YEARLY</span>
                    <strong className="text-base text-rose-400 font-extrabold">{yearlyVaultItems.length}</strong>
                  </div>
                  <div className="px-3 py-2 rounded-2xl bg-slate-950 border border-slate-800 text-center">
                    <span className="text-slate-500 block text-[9px]">QUARTERLY</span>
                    <strong className="text-base text-cyan-400 font-extrabold">{quarterlyVaultItems.length}</strong>
                  </div>
                  <div className="px-3 py-2 rounded-2xl bg-slate-950 border border-slate-800 text-center">
                    <span className="text-slate-500 block text-[9px]">MONTHLY</span>
                    <strong className="text-base text-purple-400 font-extrabold">{monthlyVaultItems.length}</strong>
                  </div>
                  <div className="px-3 py-2 rounded-2xl bg-slate-950 border border-slate-800 text-center">
                    <span className="text-slate-500 block text-[9px]">WEEKLY</span>
                    <strong className="text-base text-slate-200 font-extrabold">{weeklyVaultItems.length}</strong>
                  </div>
                  <div className="px-3 py-2 rounded-2xl bg-slate-950 border border-slate-800 text-center">
                    <span className="text-slate-500 block text-[9px]">DAILY</span>
                    <strong className="text-base text-slate-200 font-extrabold">{dailyVaultItems.length}</strong>
                  </div>
                  <div className="px-3 py-2 rounded-2xl bg-slate-950 border border-slate-800 text-center">
                    <span className="text-slate-500 block text-[9px]">GWS</span>
                    <strong className="text-base text-slate-200 font-extrabold">{gwsVaultItems.length}</strong>
                  </div>
                </div>
              </div>
            </div>

            {/* Filter Pills + Search Bar */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-4 border-t border-slate-800">
              
              {/* Type Filter Chips */}
              <div className="flex items-center space-x-2 w-full sm:w-auto overflow-x-auto">
                <button
                  onClick={() => setVaultFilter('all')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                    vaultFilter === 'all'
                      ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                      : 'bg-slate-950 hover:bg-slate-800 text-slate-400 border border-slate-800'
                  }`}
                >
                  All ({allVaultItems.length})
                </button>

                <button
                  onClick={() => setVaultFilter('yearly')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                    vaultFilter === 'yearly'
                      ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                      : 'bg-slate-950 hover:bg-slate-800 text-slate-400 border border-slate-800'
                  }`}
                >
                  Yearly ({yearlyVaultItems.length})
                </button>

                <button
                  onClick={() => setVaultFilter('quarterly')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                    vaultFilter === 'quarterly'
                      ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                      : 'bg-slate-950 hover:bg-slate-800 text-slate-400 border border-slate-800'
                  }`}
                >
                  🏆 Quarterly ({quarterlyVaultItems.length})
                </button>

                <button
                  onClick={() => setVaultFilter('monthly')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                    vaultFilter === 'monthly'
                      ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                      : 'bg-slate-950 hover:bg-slate-800 text-slate-400 border border-slate-800'
                  }`}
                >
                  📊 Monthly ({monthlyVaultItems.length})
                </button>

                <button
                  onClick={() => setVaultFilter('weekly')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                    vaultFilter === 'weekly'
                      ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                      : 'bg-slate-950 hover:bg-slate-800 text-slate-400 border border-slate-800'
                  }`}
                >
                  🎯 Weekly ({weeklyVaultItems.length})
                </button>

                <button
                  onClick={() => setVaultFilter('daily')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                    vaultFilter === 'daily'
                      ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                      : 'bg-slate-950 hover:bg-slate-800 text-slate-400 border border-slate-800'
                  }`}
                >
                  📅 Daily ({dailyVaultItems.length})
                </button>

                <button
                  onClick={() => setVaultFilter('gws')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                    vaultFilter === 'gws'
                      ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                      : 'bg-slate-950 hover:bg-slate-800 text-slate-400 border border-slate-800'
                  }`}
                >
                  ⏱️ GWS ({gwsVaultItems.length})
                </button>
              </div>

              {/* Keyword Search */}
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 absolute left-3.5 top-2.5 text-slate-500" />
                <input
                  type="text"
                  value={vaultSearch}
                  onChange={(e) => setVaultSearch(e.target.value)}
                  placeholder="Search all reviews, dates, blockers..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-4 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-amber-500/50"
                />
              </div>

            </div>

          </div>

          {/* Reviews Stream Feed */}
          <div className="space-y-4">
            {filteredVaultItems.length === 0 ? (
              <div className="p-12 text-center rounded-3xl bg-slate-900/60 border border-slate-800 text-slate-500 text-xs">
                No reviews found matching your search. Click "+ Create Review" above to write a review!
              </div>
            ) : (
              filteredVaultItems.map((item) => {
                const isCopied = copiedReviewId === item.id;

                const getTypeStyle = () => {
                  if (item.type === 'yearly') return {
                    label: 'Yearly Macro Review',
                    color: 'bg-rose-500/10 text-rose-400 border-rose-500/20',
                    icon: Compass
                  };
                  if (item.type === 'quarterly') return {
                    label: 'Quarterly Strategic Review',
                    color: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20',
                    icon: Award
                  };
                  if (item.type === 'monthly') return {
                    label: 'Monthly Macro Review',
                    color: 'bg-purple-500/10 text-purple-400 border-purple-500/20',
                    icon: Layers
                  };
                  if (item.type === 'daily') return {
                    label: 'Daily Review',
                    color: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
                    icon: CalendarIcon
                  };
                  if (item.type === 'weekly') return {
                    label: 'Weekly Retrospective',
                    color: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
                    icon: Target
                  };
                  return {
                    label: 'GWS Sprint Reflexion',
                    color: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
                    icon: Timer
                  };
                };

                const typeStyle = getTypeStyle();
                const Icon = typeStyle.icon;

                return (
                  <div
                    key={item.id}
                    className="bg-slate-900/90 border border-slate-800 hover:border-slate-700 rounded-3xl p-6 sm:p-7 shadow-xl transition-all space-y-4"
                  >
                    {/* Top Row: Type, Title, Score, and Actions */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      
                      <div className="flex items-center space-x-3">
                        <span className={`flex items-center space-x-1.5 px-3 py-1 rounded-full text-xs font-bold border ${typeStyle.color}`}>
                          <Icon className="w-3.5 h-3.5" />
                          <span>{typeStyle.label}</span>
                        </span>
                        
                        <span className="text-xs font-mono font-bold text-slate-400">
                          {item.dateOrPeriod}
                        </span>
                      </div>

                      <div className="flex items-center space-x-3 self-end sm:self-center">
                        {item.scoreBadge && (
                          <span className="text-xs font-mono font-extrabold px-2.5 py-1 rounded-xl bg-slate-950 border border-slate-800 text-amber-400">
                            {item.scoreBadge}
                          </span>
                        )}

                        <button
                          onClick={() => handleCopyReview(item)}
                          className="flex items-center space-x-1 p-2 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-400 hover:text-slate-200 border border-slate-800 text-xs transition-colors"
                          title="Copy Review as Markdown"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">{isCopied ? 'Copied!' : 'Copy'}</span>
                        </button>

                        {item.jumpTarget && (
                          <button
                            onClick={item.jumpTarget}
                            className="flex items-center space-x-1 p-2 rounded-xl bg-slate-950 hover:bg-slate-800 text-amber-400 hover:text-amber-300 border border-slate-800 text-xs transition-colors"
                            title="Jump to edit this review"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">Inspect / Edit</span>
                          </button>
                        )}
                      </div>

                    </div>

                    <h3 className="text-base font-bold text-slate-100">
                      {item.title}
                    </h3>

                    {/* Context / Plan snippet if available */}
                    {item.plannedOrContext && (
                      <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 text-xs font-mono text-slate-400 whitespace-pre-wrap leading-relaxed">
                        {item.plannedOrContext}
                      </div>
                    )}

                    {/* Main Review Content Box */}
                    <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800/80 text-xs text-slate-200 whitespace-pre-wrap leading-relaxed space-y-2">
                      <span className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500 block">
                        Recorded Reflexions & Course Correction:
                      </span>
                      <p>{item.reviewContent}</p>
                    </div>

                    {/* Secondary Telemetry Details */}
                    {item.secondaryContent && (
                      <div className="text-[11px] text-slate-500 font-mono pt-2 border-t border-slate-800/80">
                        {item.secondaryContent}
                      </div>
                    )}

                  </div>
                );
              })
            )}
          </div>

        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 1: DAILY REVIEW                                                  */}
      {/* ========================================================================= */}
      {reviewSubTab === 'daily' && (
        <div className="w-full max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-8 py-2 space-y-8">
          
          {/* Day Navigation Bar */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-4 rounded-3xl bg-slate-900/90 border border-slate-800 shadow-xl">
            <div className="flex items-center space-x-3">
              <button
                onClick={goToPreviousDay}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <div className="text-center sm:text-left">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Reviewing Record for:</span>
                <div className="text-lg font-extrabold text-amber-400 font-mono">{selectedDate}</div>
              </div>
              <button
                onClick={goToNextDay}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>

            {/* Quick Metrics + Fast/Full Review Mode Toggle */}
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              {!caps.fastReviewOnly && (
                <button
                  type="button"
                  onClick={() => setPreferFastDailyReview(v => !v)}
                  className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl border text-xs font-extrabold transition-all ${
                    preferFastDailyReview
                      ? 'bg-teal-500 text-slate-950 border-teal-400 shadow-sm'
                      : 'bg-slate-950 hover:bg-slate-800 text-teal-300 border-teal-500/30'
                  }`}
                  title="Switch between 60-Second Fast Review and Full Review"
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>{preferFastDailyReview ? 'Fast Review On' : 'Fast Review'}</span>
                </button>
              )}
              <div className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs">
                <span className="text-slate-500">Tasks: </span>
                <strong className="text-slate-200 font-mono">{currentDailyEntry.mainTasksCompleted}/{currentDailyEntry.mainTasksTotal}</strong>
              </div>
              <div className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs">
                <span className="text-slate-500">Discipline: </span>
                <strong className="text-amber-400 font-mono">{currentDailyEntry.executionScore}/10</strong>
              </div>
              <div className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs">
                <span className="text-slate-500">Habits: </span>
                <strong className={currentDailyEntry.automaticTasksCompleted ? 'text-emerald-400' : 'text-slate-500'}>
                  {currentDailyEntry.automaticTasksCompleted ? 'Locked' : 'Pending'}
                </strong>
              </div>
            </div>
          </div>

          {caps.fastReviewOnly || preferFastDailyReview ? (
            <FastDailyReviewCard
              selectedDate={selectedDate}
              entry={currentDailyEntry}
              isLowEnergyLevel={caps.fastReviewOnly}
              onSwitchToFullReview={
                !caps.fastReviewOnly ? () => setPreferFastDailyReview(false) : undefined
              }
            />
          ) : (
            <>
              {/* Fast Data I/O Bar (Copy Plan / Copy Review separately) */}
          <QuickCopyPasteBar
            currentEntry={currentDailyEntry}
            gwsSessions={gwsSessions}
            onApplyParsedPlan={(tasksText) => {
              const existing = currentDailyEntry.planNotes ? `${currentDailyEntry.planNotes}\n` : '';
              saveDailyEntry(selectedDate, { planNotes: `${existing}${tasksText}` });
            }}
          />

          {/* Daily Review & Course Correction Editor */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            
            {/* Left 5 cols: Telemetry & Day Plan Recap */}
            <div className="lg:col-span-5 space-y-6">
              
              {/* Daily Execution Score (1-10) Interactive Card */}
              {(() => {
                const todayGwsForScore = gwsSessions.filter(s => s.date === selectedDate);
                const todayGwsMinutesForScore = todayGwsForScore.reduce((acc, s) => acc + (s.actualMinutes || 0), 0);
                const tasksPart =
                  (currentDailyEntry.mainTasksCompleted / Math.max(1, currentDailyEntry.mainTasksTotal)) * 6;
                const habitsPart = currentDailyEntry.automaticTasksCompleted ? 2 : 0;
                const gwsPart =
                  todayGwsForScore.length > 0 ? (todayGwsMinutesForScore >= 45 ? 2 : 1) : 0;
                const suggestedDailyScore = Math.max(
                  1,
                  Math.min(10, Math.round(tasksPart + habitsPart + gwsPart))
                );

                return (
                  <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center space-x-2">
                        <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
                          <Flame className="w-4 h-4" />
                        </div>
                        <span className="text-xs font-bold uppercase tracking-wider text-slate-100">
                          Execution Discipline Score (1–10)
                        </span>
                      </div>
                      <div className="flex items-center space-x-2">
                        <button
                          type="button"
                          onClick={() => saveDailyEntry(selectedDate, { executionScore: suggestedDailyScore })}
                          className="text-[11px] font-mono font-bold text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 px-2.5 py-0.5 rounded-lg border border-emerald-500/30 transition-colors"
                          title={`Click to apply objective baseline from Tasks (${currentDailyEntry.mainTasksCompleted}/${currentDailyEntry.mainTasksTotal}), Auto Habits (${currentDailyEntry.automaticTasksCompleted ? 'Done' : 'No'}), and GWS (${todayGwsMinutesForScore}m)`}
                        >
                          Suggested from data: {suggestedDailyScore}/10
                        </button>
                        <span className="text-xs font-extrabold font-mono text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                          {currentDailyEntry.executionScore > 0 ? `${currentDailyEntry.executionScore}/10` : 'Not Rated'}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-10 gap-1 pt-1">
                      {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((score) => (
                        <button
                          key={score}
                          type="button"
                          onClick={() => saveDailyEntry(selectedDate, { executionScore: score })}
                          className={`py-2 rounded-xl text-xs font-bold font-mono transition-all ${
                            currentDailyEntry.executionScore === score
                              ? 'bg-amber-500 text-slate-950 ring-2 ring-amber-400 font-extrabold shadow-md shadow-amber-500/20'
                              : 'bg-slate-950 hover:bg-slate-800 text-slate-400 border border-slate-800'
                          }`}
                        >
                          {score}
                        </button>
                      ))}
                    </div>

                    <div className="flex justify-between text-[10px] text-slate-500 font-mono px-1">
                      <span>1: Low Discipline</span>
                      <span>6: Solid Baseline</span>
                      <span>10: Flawless Beast</span>
                    </div>
                  </div>
                );
              })()}

              {/* Goal Measurability Score (1-10) Interactive Card */}
              <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center space-x-2">
                    <div className="p-2 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
                      <Target className="w-4 h-4" />
                    </div>
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-100">
                      Goal Measurability Score (1–10)
                    </span>
                  </div>
                  <span className="text-xs font-extrabold font-mono text-cyan-400 bg-cyan-500/10 px-2 py-0.5 rounded border border-cyan-500/20">
                    {currentDailyEntry.goalMeasurabilityScore && currentDailyEntry.goalMeasurabilityScore > 0
                      ? `${currentDailyEntry.goalMeasurabilityScore}/10`
                      : 'Not Rated'}
                  </span>
                </div>

                <div className="grid grid-cols-10 gap-1 pt-1">
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((score) => (
                    <button
                      key={score}
                      type="button"
                      onClick={() =>
                        saveDailyEntry(selectedDate, {
                          goalMeasurabilityScore:
                            currentDailyEntry.goalMeasurabilityScore === score ? 0 : score
                        })
                      }
                      className={`py-2 rounded-xl text-xs font-bold font-mono transition-all ${
                        currentDailyEntry.goalMeasurabilityScore === score
                          ? 'bg-cyan-500 text-slate-950 ring-2 ring-cyan-400 font-extrabold shadow-md shadow-cyan-500/20'
                          : 'bg-slate-950 hover:bg-slate-800 text-slate-400 border border-slate-800'
                      }`}
                    >
                      {score}
                    </button>
                  ))}
                </div>

                <div className="flex justify-between text-[10px] text-slate-500 font-mono px-1">
                  <span>1: Vague / Fuzzy</span>
                  <span>6: Clear Enough</span>
                  <span>10: Binary &amp; Measurable</span>
                </div>
              </div>

              {/* Daily Alignment Check (Did I follow the plan — or make a Better Pivot vs. Unwise Drift?) */}
              <AlignmentVerdictSelector
                title="Plan Alignment & Judgment"
                subtitle="Did you execute what you planned — or if you pivoted, was it a Better Pivot or Unwise Drift?"
                verdict={currentDailyEntry.alignmentVerdict}
                note={currentDailyEntry.alignmentNote}
                onChangeVerdict={next =>
                  saveDailyEntry(selectedDate, { alignmentVerdict: next })
                }
                onChangeNote={note =>
                  saveDailyEntry(selectedDate, { alignmentNote: note })
                }
                compact
              />

              {/* Daily Energy (Wake-Up / Midday / Night) & Nervous System Report */}
              <DailyEnergyReportCard
                selectedDate={selectedDate}
                entry={currentDailyEntry}
                dailyEntries={dailyEntries}
                onChangeEnergyCheck={patch =>
                  saveDailyEntry(selectedDate, {
                    energyCheck: {
                      ...(currentDailyEntry.energyCheck || {}),
                      ...patch
                    }
                  })
                }
                onEnterLowEnergyMode={systemLevel > 0 ? () => setSystemLevel(0) : undefined}
              />

              {/* Automatic Habits / Daily Checklist Card (Single Source of Truth) */}
              {(() => {
                const dailyChecklist = getActiveDailyChecklistItemsForDate(
                  selectedDate,
                  checklistItems,
                  dailyEntries,
                  todayDate
                );
                const activeIds = new Set(dailyChecklist.map(i => i.id));
                const dailyDoneCount = dailyChecklist.filter(i =>
                  (i.completedPeriods || []).includes(selectedDate)
                ).length;
                const allDailyChecklistDone =
                  dailyChecklist.length > 0 && dailyDoneCount === dailyChecklist.length;

                const toggleDailyChecklistItem = (itemId: string) => {
                  const updated = checklistItems.map(item => {
                    if (item.id !== itemId) return item;
                    const periods = item.completedPeriods || [];
                    const nextPeriods = periods.includes(selectedDate)
                      ? periods.filter(p => p !== selectedDate)
                      : [...periods, selectedDate];
                    return { ...item, completedPeriods: nextPeriods };
                  });
                  saveChecklistItems(updated);
                };

                const toggleAllDailyChecklistItems = () => {
                  const markDone = !allDailyChecklistDone;
                  const updated = checklistItems.map(item => {
                    if (!activeIds.has(item.id)) return item;
                    const periods = item.completedPeriods || [];
                    const hasDate = periods.includes(selectedDate);
                    if (markDone && !hasDate) {
                      return { ...item, completedPeriods: [...periods, selectedDate] };
                    }
                    if (!markDone && hasDate) {
                      return { ...item, completedPeriods: periods.filter(p => p !== selectedDate) };
                    }
                    return item;
                  });
                  saveChecklistItems(updated);
                };

                if (dailyChecklist.length === 0) {
                  return (
                    <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-xl flex items-center justify-between gap-3">
                      <div>
                        <span className="text-xs font-bold uppercase tracking-wider text-slate-100 block">
                          Daily Checklist ({selectedDate})
                        </span>
                        <span className="text-[11px] text-slate-400">
                          No daily checklist items were active on {selectedDate} (won&apos;t count as missed).
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          saveDailyEntry(selectedDate, {
                            automaticTasksCompleted: !currentDailyEntry.automaticTasksCompleted
                          })
                        }
                        className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-all shrink-0 ${
                          currentDailyEntry.automaticTasksCompleted
                            ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
                            : 'bg-slate-800 text-slate-400 border-slate-700'
                        }`}
                      >
                        {currentDailyEntry.automaticTasksCompleted ? 'Done' : 'Not Tracked'}
                      </button>
                    </div>
                  );
                }

                return (
                  <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center space-x-2">
                          <span
                            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                              allDailyChecklistDone
                                ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]'
                                : 'bg-rose-500 shadow-[0_0_6px_rgba(244,63,94,0.5)]'
                            }`}
                          />
                          <span className="text-xs font-bold uppercase tracking-wider text-slate-100">
                            Daily Checklist ({selectedDate})
                          </span>
                        </div>
                        <span className="text-[11px] text-slate-400 block mt-0.5">
                          Synced live with Checklist consistency &amp; Weeks Matrix dot
                        </span>
                      </div>

                      <div className="flex items-center space-x-2 shrink-0">
                        <span
                          className={`text-xs font-mono font-bold ${
                            allDailyChecklistDone ? 'text-emerald-400' : 'text-slate-300'
                          }`}
                        >
                          {dailyDoneCount}/{dailyChecklist.length}
                        </span>
                        <button
                          type="button"
                          onClick={toggleAllDailyChecklistItems}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-all ${
                            allDailyChecklistDone
                              ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40 hover:bg-emerald-500/30'
                              : 'bg-slate-800 text-slate-300 border-slate-700 hover:border-emerald-500/40 hover:text-emerald-300'
                          }`}
                        >
                          {allDailyChecklistDone ? 'All Locked In' : 'Lock All'}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      {dailyChecklist.map(item => {
                        const checked = (item.completedPeriods || []).includes(selectedDate);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => toggleDailyChecklistItem(item.id)}
                            className={`w-full flex items-center space-x-2.5 px-3 py-2 rounded-xl border text-left text-xs transition-all ${
                              checked
                                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                                : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-700'
                            }`}
                          >
                            {checked ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                            ) : (
                              <Circle className="w-4 h-4 text-slate-500 shrink-0" />
                            )}
                            <span className={checked ? 'line-through text-slate-400' : 'font-medium'}>
                              {item.text}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => setActiveTab('checklist')}
                        className="text-[11px] font-bold text-slate-400 hover:text-amber-400 transition-colors"
                      >
                        Edit routines in Checklist →
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* Interactive Day Plan Recap + Not-Done Push & Miss Diagnosis */}
              {(() => {
                const dayPrios = getPriorityItemsForEntry(currentDailyEntry);
                const notDoneCount = dayPrios.filter(p => !p.completed).length;
                const nextDateStr = shiftDateString(selectedDate, 1);

                const handleUpdateDailyPrioAudit = (
                  prioId: string,
                  patch: Partial<OutcomeAuditEntry>
                ) => {
                  const prevAudits = currentDailyEntry.priorityAudits || {};
                  saveDailyEntry(selectedDate, {
                    priorityAudits: {
                      ...prevAudits,
                      [prioId]: { ...(prevAudits[prioId] || {}), ...patch }
                    }
                  });
                };

                const handlePushDailyPrioFromReview = (prio: typeof dayPrios[number]) => {
                  const cleanText = prio.text.trim();
                  if (!cleanText) return;
                  const nextEntry = getEntryForDate(nextDateStr);
                  const nextExisting = getPriorityItemsForEntry(nextEntry);
                  const alreadyInNext = nextExisting.some(
                    p =>
                      (prio.subTaskId && p.subTaskId === prio.subTaskId) ||
                      (prio.weeklyTaskId && !prio.subTaskId && p.weeklyTaskId === prio.weeklyTaskId && !p.subTaskId) ||
                      (prio.checklistItemId && p.checklistItemId === prio.checklistItemId) ||
                      p.text.trim().toLowerCase() === cleanText.toLowerCase()
                  );
                  if (!alreadyInNext) {
                    const nextItems = [
                      ...nextExisting,
                      {
                        id: `prio_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                        text: cleanText,
                        completed: false,
                        ...(prio.weeklyTaskId ? { weeklyTaskId: prio.weeklyTaskId } : {}),
                        ...(prio.subTaskId ? { subTaskId: prio.subTaskId } : {}),
                        ...(prio.checklistItemId ? { checklistItemId: prio.checklistItemId } : {}),
                        pushedFromDate: selectedDate
                      }
                    ];
                    saveDailyEntry(nextDateStr, {
                      planNotes: formatPriorityItemsToPlanNotes(nextItems),
                      priorityItems: nextItems,
                      mainTasksCompleted: nextItems.filter(i => i.completed).length,
                      mainTasksTotal: Math.max(3, nextItems.length)
                    });
                  }
                  const updatedToday = dayPrios.map(item =>
                    item.id === prio.id
                      ? { ...item, completed: false, pushedToDate: nextDateStr }
                      : item
                  );
                  saveDailyEntry(selectedDate, {
                    planNotes: formatPriorityItemsToPlanNotes(updatedToday),
                    priorityItems: updatedToday,
                    mainTasksCompleted: updatedToday.filter(i => i.completed).length,
                    mainTasksTotal: Math.max(3, updatedToday.length)
                  });
                };

                return (
                  <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-bold uppercase tracking-wider text-amber-400 block">
                          What Was Planned for {selectedDate}
                        </span>
                        {notDoneCount > 0 && (
                          <span className="text-[11px] text-slate-400">
                            Diagnose every Not Done or pushed item — what did you lack (time, skill, energy...)?
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {notDoneCount > 0 && (
                          <span className="px-2 py-0.5 rounded-lg bg-rose-500/15 text-rose-300 border border-rose-500/35 text-[11px] font-mono font-bold">
                            {notDoneCount} Not Done
                          </span>
                        )}
                        <span className="text-xs font-mono font-bold text-slate-300">
                          {currentDailyEntry.mainTasksCompleted} / {currentDailyEntry.mainTasksTotal} Done
                        </span>
                      </div>
                    </div>

                    {currentDailyEntry.daySpirit?.trim() && (
                      <div className="p-3 rounded-2xl bg-slate-950 border border-amber-500/25 space-y-1">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
                          Goal / Spirit of the Day
                        </div>
                        <p className="text-xs sm:text-sm text-slate-200 whitespace-pre-wrap leading-relaxed">
                          {currentDailyEntry.daySpirit.trim()}
                        </p>
                      </div>
                    )}

                    {dayPrios.length > 0 ? (
                      <div className="space-y-2.5">
                        {dayPrios.map((prio, idx) => {
                          const audit = currentDailyEntry.priorityAudits?.[prio.id] || {};
                          return (
                            <div
                              key={prio.id || idx}
                              className={`p-3 rounded-2xl border space-y-2 transition-all ${
                                prio.completed
                                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                                  : 'bg-slate-950 border-rose-500/25 text-slate-200'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const updatedItems = dayPrios.map((item, i) =>
                                      i === idx
                                        ? {
                                            ...item,
                                            completed: !item.completed,
                                            ...(!item.completed ? { pushedToDate: undefined } : {})
                                          }
                                        : item
                                    );
                                    saveDailyEntry(selectedDate, {
                                      planNotes: formatPriorityItemsToPlanNotes(updatedItems),
                                      priorityItems: updatedItems,
                                      mainTasksCompleted: updatedItems.filter(i => i.completed).length,
                                      mainTasksTotal: Math.max(3, updatedItems.length)
                                    });
                                  }}
                                  className="flex items-center space-x-2.5 text-left text-xs min-w-0 flex-1"
                                >
                                  {prio.completed ? (
                                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                                  ) : (
                                    <Circle className="w-4 h-4 text-rose-400/80 shrink-0" />
                                  )}
                                  <span className="font-mono font-bold text-amber-400 shrink-0">#{idx + 1}</span>
                                  <span className={prio.completed ? 'line-through text-slate-400' : 'font-medium'}>
                                    {prio.text}
                                  </span>
                                </button>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  {!prio.completed && (
                                    prio.pushedToDate ? (
                                      <span className="px-2 py-0.5 rounded-lg bg-rose-500/15 text-rose-300 border border-rose-500/35 text-[10px] font-bold">
                                        Not Done · → {prio.pushedToDate.slice(5)}
                                      </span>
                                    ) : (
                                      <>
                                        <span className="px-1.5 py-0.5 rounded-md bg-rose-500/10 text-rose-300 border border-rose-500/25 text-[10px] font-bold">
                                          Not Done
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => handlePushDailyPrioFromReview(prio)}
                                          className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-slate-900 hover:bg-rose-500/15 text-slate-400 hover:text-rose-300 border border-slate-800 hover:border-rose-500/35 text-[10px] font-bold transition-colors"
                                          title={`Push to ${nextDateStr} & keep marked Not Done today`}
                                        >
                                          <span>Next Day</span>
                                          <ArrowRight className="w-2.5 h-2.5" />
                                        </button>
                                      </>
                                    )
                                  )}
                                </div>
                              </div>

                              {/* Miss Diagnosis Row for every Not Done task */}
                              {!prio.completed && (
                                <div className="pl-6 pt-1.5 border-t border-slate-800/70 flex flex-col sm:flex-row sm:items-center gap-2">
                                  <select
                                    value={audit.rootCause || ''}
                                    onChange={e =>
                                      handleUpdateDailyPrioAudit(prio.id, {
                                        rootCause: (e.target.value || undefined) as OutcomeRootCause | undefined
                                      })
                                    }
                                    className={`rounded-lg px-2 py-1 text-[11px] font-bold border focus:outline-none shrink-0 ${
                                      audit.rootCause
                                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                                        : 'bg-slate-900 text-rose-300 border-rose-500/30'
                                    }`}
                                    title="Why didn't this happen? What did you lack?"
                                  >
                                    <option value="">Why didn&apos;t it happen? (Lacked...)</option>
                                    {MISS_CAUSE_OPTIONS.map(c => (
                                      <option key={c.id} value={c.id}>
                                        {c.label}
                                      </option>
                                    ))}
                                  </select>
                                  <input
                                    type="text"
                                    value={audit.note || ''}
                                    onChange={e => handleUpdateDailyPrioAudit(prio.id, { note: e.target.value })}
                                    placeholder="What did you lack (skill, time, energy...) or what broke?"
                                    className="flex-1 min-w-0 bg-slate-900/80 border border-slate-800 focus:border-amber-500/40 rounded-lg px-2.5 py-1 text-[11px] text-slate-200 placeholder-slate-600 focus:outline-none"
                                  />
                                  {(audit.rootCause || audit.note?.trim()) && (
                                    trackedMissIds[`d_${prio.id}`] ? (
                                      <span className="px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 text-[10px] font-bold shrink-0">
                                        ✓ In Problems
                                      </span>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const noteTrim = (audit.note || '').trim();
                                          const causeMeta = audit.rootCause ? getMissCauseMeta(audit.rootCause) : undefined;
                                          const candidateTitle =
                                            noteTrim.length >= 4
                                              ? noteTrim
                                              : `Missed: ${prio.text.trim()}${causeMeta ? ` (${causeMeta.shortLabel})` : ''}`;
                                          const existing = problems.find(
                                            p => p.title.trim().toLowerCase() === candidateTitle.toLowerCase()
                                          );
                                          const ctx = resolveDailyPriorityContext(prio, weeklyPlans, strategyPlans, selectedWeekId);
                                          const clueText = `Missed "${prio.text.trim()}" — ${causeMeta?.label || 'Unfinished'}${noteTrim ? `: ${noteTrim}` : ''}`;
                                          if (existing) {
                                            recordProblemRecurrence(existing.id, {
                                              date: selectedDate,
                                              sourceType: 'daily',
                                              sourceRef: selectedDate,
                                              note: clueText
                                            });
                                          } else {
                                            addProblem({
                                              title: candidateTitle,
                                              category: missCauseToProblemCategory(audit.rootCause),
                                              classified: false,
                                              scale: 'friction',
                                              severity: 2,
                                              ...(ctx.roadmapPlan?.id ? { roadmapPlanId: ctx.roadmapPlan.id } : {}),
                                              sourceType: 'daily',
                                              date: selectedDate,
                                              sourceRef: selectedDate,
                                              note: clueText
                                            });
                                          }
                                          setTrackedMissIds(prev => ({ ...prev, [`d_${prio.id}`]: candidateTitle }));
                                        }}
                                        className="px-2 py-1 rounded-lg bg-orange-500/15 hover:bg-orange-500/25 text-orange-300 border border-orange-500/35 text-[10px] font-bold shrink-0 transition-colors"
                                        title="Turn this miss diagnosis into a tracked Problem (inherits Roadmap & keeps your diagnosis as the first clue)"
                                      >
                                        + Track as Problem
                                      </button>
                                    )
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="p-4 bg-slate-950 rounded-2xl border border-slate-800 text-xs font-mono text-slate-500">
                        No specific mission priorities logged for this date.
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* GWS Sprints Logged Today (Data to Reflect On — LVL 2+) */}
              {caps.gwsStudio && (() => {
                const todayGwsList = gwsSessions.filter(s => s.date === selectedDate);
                const todayGwsMinutes = todayGwsList.reduce((acc, s) => acc + (s.actualMinutes || 0), 0);
                return (
                  <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-2">
                        <Timer className="w-4 h-4 text-emerald-400" />
                        <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                          GWS Sprints Data to Reflect On ({todayGwsList.length})
                        </span>
                      </div>
                      {todayGwsList.length > 0 && (
                        <span className="text-xs font-mono font-bold text-amber-400">
                          {todayGwsMinutes}m total
                        </span>
                      )}
                    </div>

                    {todayGwsList.length === 0 ? (
                      <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-xs text-slate-500">
                        No GWS sessions logged on {selectedDate}.
                      </div>
                    ) : (
                      <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                        {todayGwsList.map((s) => (
                          <div key={s.id} className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-slate-100 truncate">{s.taskName}</span>
                              <span className="px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-400 border border-amber-500/30 font-mono font-bold shrink-0">
                                {s.actualMinutes}m • {s.ratings.total}/15
                              </span>
                            </div>
                            <div className="flex items-center space-x-3 text-[11px] font-mono text-slate-400">
                              <span>Focus: <strong className="text-slate-200">{s.ratings.focus}/5</strong></span>
                              <span>Exec: <strong className="text-slate-200">{s.ratings.execution}/5</strong></span>
                              <span>Output: <strong className="text-slate-200">{s.ratings.output}/5</strong></span>
                            </div>
                            {s.reflexions.accomplished && (
                              <div className="text-[11px] text-slate-300">
                                <strong className="text-emerald-400">Done:</strong> {s.reflexions.accomplished}
                              </div>
                            )}
                            {s.reflexions.heldBack && (
                              <div className="text-[11px] text-slate-300">
                                <strong className="text-orange-400">Problem / Held Back:</strong> {s.reflexions.heldBack}
                              </div>
                            )}
                            {s.reflexions.improveNext && (
                              <div className="text-[11px] text-slate-300">
                                <strong className="text-amber-400">Improve Next:</strong> {s.reflexions.improveNext}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}

            </div>

            {/* Right 7 cols: Structured Problems Logger + Daily Reflexion & Course Correction */}
            <div className="lg:col-span-7 space-y-6">
              {/* Section 1: Structured Problem Log & Feedback Loop */}
              <ProblemLoggerPanel
                mode="review"
                title="1. Problems Encountered & Bottlenecks"
                subtitle={`Log problems for ${selectedDate} (GWS sprint problems appear automatically) or tap +1 if an existing bottleneck recurred.`}
                sourceType="daily"
                date={selectedDate}
                sourceRef={selectedDate}
                targetWeekId={selectedWeekId}
                showAuditStrip={true}
              />

              {/* Section 2: Daily Reflexion & Course Correction */}
              <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-xl space-y-4">
                <div className="flex items-center space-x-2 text-xs font-extrabold uppercase tracking-wider text-emerald-400">
                  <Sparkles className="w-4 h-4" />
                  <span>2. Daily Reflexion & Course Correction Note</span>
                </div>
                <p className="text-xs text-slate-400">
                  Specify concrete solutions and adjustments for tomorrow's work blocks (automatically surfaced on tomorrow's Daily Plan):
                </p>

                <textarea
                  value={currentDailyEntry.reviewNotes || ''}
                  onChange={(e) => saveDailyEntry(selectedDate, { reviewNotes: e.target.value })}
                  rows={5}
                  placeholder="Reflect on today's execution: What moved the needle? How will you solve today's problems tomorrow?"
                  className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500/50 rounded-2xl p-4 text-sm text-slate-200 placeholder-slate-600 focus:outline-none transition-colors resize-y leading-relaxed"
                />

                <div className="flex justify-between items-center text-xs text-slate-500 pt-2 border-t border-slate-800">
                  <span>Autosaved to Review Vault & Tomorrow's Plan Carry-Over</span>
                  <span className="text-amber-400 font-mono">Updated</span>
                </div>
              </div>
            </div>

          </div>
            </>
          )}

        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 2: GWS SPRINT REVIEW                                             */}
      {/* ========================================================================= */}
      {reviewSubTab === 'gws' && (
        <div className="w-full max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-8 py-2 space-y-8">
          
          {/* Key Sprint Stats Banner */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-lg">
              <span className="text-xs text-slate-400 font-medium">Total Deep Work</span>
              <div className="text-3xl font-extrabold text-amber-400 font-mono mt-1">
                {totalGwsHours} <span className="text-xs text-slate-500">hours</span>
              </div>
              <span className="text-[11px] text-slate-500 mt-1 block">From {gwsSessions.length} sprints</span>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-lg">
              <span className="text-xs text-slate-400 font-medium">Avg Sprint Score</span>
              <div className="text-3xl font-extrabold text-emerald-400 font-mono mt-1">
                {avgGwsScore} <span className="text-xs text-slate-500">/ 15</span>
              </div>
              <span className="text-[11px] text-slate-500 mt-1 block">Performance index</span>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-lg">
              <span className="text-xs text-slate-400 font-medium">Score Breakdown</span>
              <div className="text-xs text-slate-200 mt-2 space-y-1 font-mono">
                <div className="flex justify-between">
                  <span className="text-slate-400">Focus:</span>
                  <span className="text-amber-400 font-bold">{avgFocus} / 5</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Execution:</span>
                  <span className="text-amber-400 font-bold">{avgExecution} / 5</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Output:</span>
                  <span className="text-amber-400 font-bold">{avgOutput} / 5</span>
                </div>
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-lg">
              <span className="text-xs text-slate-400 font-medium">Logged Sprints</span>
              <div className="text-3xl font-extrabold text-sky-400 font-mono mt-1">
                {gwsSessions.length}
              </div>
              <span className="text-[11px] text-slate-500 mt-1 block">Recorded in database</span>
            </div>
          </div>

          {/* Deep Aggregators: Structured GWS Problem Log vs Improvement Commitments */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            
            {/* What held me back? (Structured GWS Problem Logger) */}
            <ProblemLoggerPanel
              mode="review"
              title='GWS Bottlenecks ("What held me back?")'
              subtitle="All structured problems logged during GWS sprints — assign fixes, push actions, or verify solved."
              sourceType="gws"
              filterSourceType="gws"
              date={selectedDate}
              sourceRef="GWS Review"
              targetWeekId={selectedWeekId}
            />

            {/* What will I improve next session? */}
            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-xl space-y-4">
              <div className="flex items-center space-x-2 text-xs font-extrabold uppercase tracking-wider text-amber-400">
                <Sparkles className="w-4 h-4" />
                <span>Actionable Commitments ("What will I improve next?")</span>
              </div>
              <p className="text-xs text-slate-400">
                Review whether you held yourself accountable to these pledged adjustments:
              </p>

              <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
                {allImprovements.length === 0 ? (
                  <p className="text-xs text-slate-500 p-4 rounded-2xl bg-slate-950 border border-slate-800">
                    No improvement commitments recorded yet.
                  </p>
                ) : (
                  allImprovements.map((imp, idx) => (
                    <div key={idx} className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800/80 space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono">
                        <span className="text-amber-400">{imp.date}</span>
                        <span className="truncate max-w-[200px]">{imp.task}</span>
                      </div>
                      <p className="text-xs text-slate-200 leading-relaxed">{imp.text}</p>
                    </div>
                  ))
                )}
              </div>
            </div>

          </div>

          {/* Full GWS Sessions Search & Review List */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-xl space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-100">
                  Sprint Session History ({filteredGwsSessions.length})
                </h3>
                <p className="text-xs text-slate-400">Click to expand full reflexions and metrics</p>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-500" />
                <input
                  type="text"
                  value={gwsSearchQuery}
                  onChange={(e) => setGwsSearchQuery(e.target.value)}
                  placeholder="Search task, date, or reflexion..."
                  className="bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-4 py-2 text-xs text-slate-200 focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-3 pt-2">
              {filteredGwsSessions.map((session) => {
                const isExpanded = expandedSessionId === session.id;

                return (
                  <div
                    key={session.id}
                    className="bg-slate-950 border border-slate-800 hover:border-slate-700 rounded-2xl p-4 transition-all"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 cursor-pointer" onClick={() => setExpandedSessionId(isExpanded ? null : session.id)}>
                        <div className="flex items-center space-x-2 text-[11px] font-mono">
                          <span className="text-amber-400 font-bold">{session.date}</span>
                          <span className="text-slate-600">•</span>
                          <span className="text-slate-400">{session.actualMinutes}m actual</span>
                        </div>
                        <h4 className="text-sm font-bold text-slate-100 mt-1">{session.taskName}</h4>
                      </div>

                      <div className="flex items-center space-x-2">
                        <span className="text-xs font-bold font-mono px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-400 border border-amber-500/20">
                          {session.ratings.total}/15
                        </span>
                        <button
                          onClick={() => setExpandedSessionId(isExpanded ? null : session.id)}
                          className="p-1 text-slate-400 hover:text-slate-200"
                        >
                          {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </button>
                        <button
                          onClick={() => {
                            if (confirm(`Delete GWS session: "${session.taskName}"?`)) {
                              deleteGWSSession(session.id);
                            }
                          }}
                          className="p-1 text-slate-600 hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="mt-3 pt-3 border-t border-slate-800 space-y-2 text-xs">
                        <div className="flex items-center justify-between text-slate-400 pb-2 border-b border-slate-800/80 font-mono">
                          <span>Focus: <strong className="text-slate-100">{session.ratings.focus}/5</strong></span>
                          <span>Execution: <strong className="text-slate-100">{session.ratings.execution}/5</strong></span>
                          <span>Output: <strong className="text-slate-100">{session.ratings.output}/5</strong></span>
                        </div>
                        {session.reflexions.accomplished && (
                          <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                            <span className="font-semibold text-emerald-400 block mb-0.5">1. Accomplished:</span>
                            <p className="text-slate-300">{session.reflexions.accomplished}</p>
                          </div>
                        )}
                        {session.reflexions.heldBack && (
                          <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                            <span className="font-semibold text-orange-400 block mb-0.5">2. Held Back:</span>
                            <p className="text-slate-300">{session.reflexions.heldBack}</p>
                          </div>
                        )}
                        {session.reflexions.improveNext && (
                          <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                            <span className="font-semibold text-amber-400 block mb-0.5">3. Improve Next:</span>
                            <p className="text-slate-300">{session.reflexions.improveNext}</p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 3: WEEKLY REVIEW                                                 */}
      {/* ========================================================================= */}
      {reviewSubTab === 'weekly' && (
        <div className="w-full max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-8 py-2 space-y-8">
          
          {/* Week Selector Bar with Clear "+ Create New Week to Review" button */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-4 rounded-3xl bg-slate-900/90 border border-slate-800 shadow-xl">
            <div className="flex items-center space-x-3">
              <div className="p-2.5 rounded-2xl bg-amber-500 text-slate-950 font-bold">
                <Target className="w-5 h-5" />
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Reviewing Cycle</span>
                <div className="text-lg font-extrabold text-slate-100">Week {targetPlanForReview.weekNumber}: {targetPlanForReview.focusTheme}</div>
              </div>
            </div>

            <div className="flex items-center space-x-1.5 flex-wrap gap-y-1.5">
              {Object.values(weeklyPlans)
                .sort((a, b) => a.weekNumber - b.weekNumber)
                .map((p) => {
                  const isEmpty = p.tasks.length === 0 && !p.focusTheme.trim();
                  return (
                    <button
                      key={p.id}
                      onClick={() => {
                        setSelectedWeekId(p.id);
                        setReviewTargetWeekId(p.id);
                      }}
                      title={`Week ${p.weekNumber}: ${p.startDate} → ${p.endDate}`}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold font-mono transition-all flex items-center space-x-1 ${
                        p.id === targetPlanForReview.id
                          ? 'bg-amber-500 text-slate-950 ring-2 ring-amber-400 shadow-md shadow-amber-500/20'
                          : isEmpty
                          ? 'bg-slate-950/60 text-slate-500 border border-dashed border-slate-800 hover:text-slate-300'
                          : 'bg-slate-950 text-slate-300 border border-slate-800 hover:bg-slate-800'
                      }`}
                    >
                      <span>Week {p.weekNumber}</span>
                      {isEmpty && p.id !== targetPlanForReview.id && (
                        <span className="text-[9px] uppercase text-slate-600 font-normal">Empty</span>
                      )}
                    </button>
                  );
                })}

              <button
                onClick={() => setShowNewWeekForm(true)}
                className="flex items-center space-x-1 px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-400 border border-amber-500/30 text-xs font-bold transition-colors"
                title="Create a new week to review"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ New Week</span>
              </button>
            </div>
          </div>

          {/* Inline Create New Week Form if open */}
          {showNewWeekForm && (
            <form onSubmit={handleCreateNewWeekDirect} className="p-6 rounded-3xl bg-slate-900 border border-amber-500/40 shadow-2xl space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-100 flex items-center space-x-2">
                  <Plus className="w-4 h-4 text-amber-400" />
                  <span>Create Week {modalNewWeekNum} for Planning & Review</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setShowNewWeekForm(false)}
                  className="text-slate-400 hover:text-slate-100"
                >
                  ✕
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">Week Number</label>
                  <input
                    type="number"
                    min={1}
                    value={modalNewWeekNum}
                    onChange={(e) => setModalNewWeekNum(parseInt(e.target.value) || 1)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-sm font-mono font-bold text-amber-400 focus:outline-none"
                    required
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">Weekly Focus Theme</label>
                  <input
                    type="text"
                    value={modalNewWeekFocus}
                    onChange={(e) => setModalNewWeekFocus(e.target.value)}
                    placeholder="e.g. Scaling cohort & Miro trading roadmap"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-sm text-slate-100 focus:outline-none"
                    required
                  />
                </div>
              </div>

              <div className="flex justify-end space-x-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewWeekForm(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-bold bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20"
                >
                  Create & Select Week {modalNewWeekNum}
                </button>
              </div>
            </form>
          )}

          {/* Promise vs. Proof Check on Previous Week's Course Correction */}
          {(() => {
            const prevWeekPlan =
              targetPlanForReview.weekNumber > 1
                ? weeklyPlans[`week_${targetPlanForReview.weekNumber - 1}`]
                : undefined;
            const prevCorrection = (
              prevWeekPlan?.courseCorrectionNotes ||
              prevWeekPlan?.reviewNotes ||
              ''
            ).trim();
            if (!prevCorrection) return null;
            const verdicts: Array<{ id: PromiseVerdict; label: string; activeCls: string }> = [
              { id: 'executed', label: 'Followed Through', activeCls: 'bg-emerald-500 text-slate-950 border-emerald-400' },
              { id: 'partial', label: 'Partially', activeCls: 'bg-amber-500 text-slate-950 border-amber-400' },
              { id: 'repeated', label: 'Repeated Old Loop', activeCls: 'bg-rose-500 text-slate-950 border-rose-400' }
            ];
            return (
              <div className="p-4 sm:p-5 rounded-3xl bg-slate-900/90 border border-amber-500/30 shadow-xl space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-amber-400 flex items-center space-x-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Promise vs. Proof · Your Week {targetPlanForReview.weekNumber - 1} Course Correction</span>
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {verdicts.map(v => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() =>
                          saveWeeklyPlan({ ...targetPlanForReview, prevPromiseVerdict: v.id })
                        }
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                          targetPlanForReview.prevPromiseVerdict === v.id
                            ? v.activeCls
                            : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                        }`}
                      >
                        {v.label}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-wrap pl-3 border-l-2 border-amber-500/40">
                  &ldquo;{prevCorrection}&rdquo;
                </p>
                <input
                  type="text"
                  value={targetPlanForReview.prevPromiseNote || ''}
                  onChange={e =>
                    saveWeeklyPlan({ ...targetPlanForReview, prevPromiseNote: e.target.value })
                  }
                  placeholder="Honest check: did you actually apply last week's correction?"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 placeholder-slate-600 focus:outline-none focus:border-amber-500/40"
                />
              </div>
            );
          })()}

          {/* Weekly Energy/NS Telemetry & Automatic < 6 Score Warning Flags */}
          {(() => {
            const weekDays = Object.values(dailyEntries).filter(
              d => d.date >= targetPlanForReview.startDate && d.date <= targetPlanForReview.endDate
            );
            const scoredDays = weekDays.filter(d => d.executionScore > 0);
            const avgDaily =
              scoredDays.length > 0
                ? Math.round((scoredDays.reduce((s, d) => s + d.executionScore, 0) / scoredDays.length) * 10) / 10
                : null;
            const weekEnergySummary = computePeriodEnergySummary(weekDays);
            const weekAlignmentSummary = computePeriodAlignmentSummary(weekDays);
            const weekAlignmentScore = alignmentVerdictToScore(targetPlanForReview.alignmentVerdict);
            const liveWkScore = computeWeeklyAchievedScore(targetPlanForReview.tasks);
            const isWeekFinished = targetPlanForReview.endDate < todayDate;
            const weekFlags = collectLowScoreWarnings([
              {
                label: `Week ${targetPlanForReview.weekNumber} Points`,
                value: isWeekFinished && targetPlanForReview.tasks.length > 0 ? liveWkScore : null,
                max: targetPlanForReview.totalPossibleScore || 10,
                allowZero: isWeekFinished
              },
              { label: 'Daily Discipline Avg', value: avgDaily },
              { label: 'Week Alignment', value: weekAlignmentScore },
              { label: 'Daily Alignment Avg', value: weekAlignmentSummary.avgScore },
              { label: 'Daily Energy Avg', value: weekEnergySummary.avgEnergy },
              { label: 'Nervous System Avg', value: weekEnergySummary.avgNervousSystem }
            ]);
            return (
              <>
                <LowScoreFlagsBanner
                  periodLabel={`Week ${targetPlanForReview.weekNumber}`}
                  flags={weekFlags}
                />
                <PeriodEnergySummaryStrip
                  summary={weekEnergySummary}
                  periodLabel={`Week ${targetPlanForReview.weekNumber}`}
                />
                <PeriodAlignmentSummaryStrip
                  summary={weekAlignmentSummary}
                  periodLabel={`Week ${targetPlanForReview.weekNumber}`}
                />
                <AlignmentVerdictSelector
                  title={`Week ${targetPlanForReview.weekNumber} Overall Alignment`}
                  subtitle="Step back: did the whole week serve what truly mattered, or did you drift from your priorities?"
                  verdict={targetPlanForReview.alignmentVerdict}
                  note={targetPlanForReview.alignmentNote}
                  onChangeVerdict={next =>
                    saveWeeklyPlan({ ...targetPlanForReview, alignmentVerdict: next })
                  }
                  onChangeNote={note =>
                    saveWeeklyPlan({ ...targetPlanForReview, alignmentNote: note })
                  }
                  compact
                />

                {/* Weekly Goal Measurability Score (1-10) */}
                <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-xl space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center space-x-2">
                      <div className="p-1.5 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
                        <Target className="w-4 h-4" />
                      </div>
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-100">
                        Week {targetPlanForReview.weekNumber} Goal Measurability (1–10)
                      </span>
                    </div>
                    <span className="text-xs font-extrabold font-mono text-cyan-400 bg-cyan-500/10 px-2 py-0.5 rounded border border-cyan-500/20">
                      {targetPlanForReview.goalMeasurabilityScore && targetPlanForReview.goalMeasurabilityScore > 0
                        ? `${targetPlanForReview.goalMeasurabilityScore}/10`
                        : 'Not Rated'}
                    </span>
                  </div>
                  <div className="grid grid-cols-10 gap-1">
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(sc => (
                      <button
                        key={sc}
                        type="button"
                        onClick={() =>
                          saveWeeklyPlan({
                            ...targetPlanForReview,
                            goalMeasurabilityScore:
                              targetPlanForReview.goalMeasurabilityScore === sc ? 0 : sc
                          })
                        }
                        className={`py-1.5 rounded-xl text-xs font-bold font-mono transition-all ${
                          targetPlanForReview.goalMeasurabilityScore === sc
                            ? 'bg-cyan-500 text-slate-950 ring-2 ring-cyan-400 font-extrabold shadow-md shadow-cyan-500/20'
                            : 'bg-slate-950 hover:bg-slate-800 text-slate-400 border border-slate-800'
                        }`}
                      >
                        {sc}
                      </button>
                    ))}
                  </div>
                  <div className="flex justify-between text-[10px] text-slate-500 font-mono px-1">
                    <span>1: Vague / Fuzzy</span>
                    <span>6: Clear Enough</span>
                    <span>10: Binary &amp; Measurable</span>
                  </div>
                </div>

                {/* End-of-Week Hibernation Days Audit (Necessary Rest vs. Coping Mechanism, Trigger & Repeat Risk) */}
                {(() => {
                  const weekHibernationDays = Object.values(dailyEntries)
                    .filter(
                      d =>
                        d.isHibernationDay &&
                        d.date >= targetPlanForReview.startDate &&
                        d.date <= targetPlanForReview.endDate
                    )
                    .sort((a, b) => a.date.localeCompare(b.date));

                  if (weekHibernationDays.length === 0) return null;

                  const copingCount = weekHibernationDays.filter(
                    d => d.hibernationAudit?.verdict === 'coping'
                  ).length;

                  const updateHibernationAudit = (
                    dayDate: string,
                    existingAudit: HibernationAudit | undefined,
                    patch: Partial<HibernationAudit>
                  ) => {
                    saveDailyEntry(dayDate, {
                      hibernationAudit: { ...(existingAudit || {}), ...patch }
                    });
                  };

                  return (
                    <div className="bg-slate-900/90 border border-indigo-500/35 rounded-3xl p-5 sm:p-6 shadow-xl space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center space-x-2.5">
                          <div className="p-2 rounded-xl bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                            <Moon className="w-4 h-4" />
                          </div>
                          <div>
                            <h3 className="text-xs font-extrabold uppercase tracking-wider text-indigo-300">
                              Hibernation Days Audit ({weekHibernationDays.length} this week)
                            </h3>
                            <p className="text-[11px] text-slate-400">
                              Honest check: was each hibernation day genuinely needed rest, or a coping mechanism?
                            </p>
                          </div>
                        </div>
                        {copingCount > 0 && (
                          <span className="px-2.5 py-1 rounded-full bg-rose-500/15 border border-rose-500/35 text-[11px] font-bold text-rose-300">
                            {copingCount} Coping Flag{copingCount === 1 ? '' : 's'}
                          </span>
                        )}
                      </div>

                      <div className="space-y-3">
                        {weekHibernationDays.map(day => {
                          const audit = day.hibernationAudit || {};
                          const dayLabel = new Date(`${day.date}T12:00:00`).toLocaleDateString('en-US', {
                            weekday: 'short',
                            month: 'short',
                            day: 'numeric'
                          });
                          const needsGuardrail =
                            audit.verdict === 'coping' ||
                            audit.verdict === 'mixed' ||
                            audit.repeatRisk === 'likely_repeat' ||
                            audit.repeatRisk === 'preventable_now';

                          return (
                            <div
                              key={day.date}
                              className={`rounded-2xl border p-4 space-y-3 ${
                                audit.verdict === 'coping'
                                  ? 'bg-rose-950/15 border-rose-500/35'
                                  : audit.verdict === 'necessary'
                                  ? 'bg-slate-950/80 border-emerald-500/30'
                                  : 'bg-slate-950/80 border-slate-800'
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-xs font-extrabold text-indigo-300">
                                    {day.date}
                                  </span>
                                  <span className="text-xs text-slate-400">({dayLabel})</span>
                                  {day.hibernationNote?.trim() && (
                                    <span className="text-xs text-slate-300 italic">
                                      &ldquo;{day.hibernationNote.trim()}&rdquo;
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* 1. Necessary or Coping? */}
                              <div className="space-y-1.5">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                                  1. Was it necessary?
                                </span>
                                <div className="flex flex-wrap gap-1.5">
                                  {(
                                    [
                                      {
                                        id: 'necessary',
                                        label: 'Necessary Rest',
                                        activeCls: 'bg-emerald-500 text-slate-950 border-emerald-400'
                                      },
                                      {
                                        id: 'mixed',
                                        label: 'Mixed',
                                        activeCls: 'bg-amber-500 text-slate-950 border-amber-400'
                                      },
                                      {
                                        id: 'coping',
                                        label: 'Coping Mechanism',
                                        activeCls: 'bg-rose-500 text-slate-950 border-rose-400'
                                      }
                                    ] as const
                                  ).map(opt => (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      onClick={() =>
                                        updateHibernationAudit(day.date, audit, { verdict: opt.id })
                                      }
                                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                                        audit.verdict === opt.id
                                          ? opt.activeCls
                                          : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
                                      }`}
                                    >
                                      {opt.label}
                                    </button>
                                  ))}
                                </div>
                              </div>

                              {/* 2. What triggered it? */}
                              <div className="space-y-1">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                                  2. What triggered it?
                                </span>
                                <input
                                  type="text"
                                  value={audit.trigger || ''}
                                  onChange={e =>
                                    updateHibernationAudit(day.date, audit, { trigger: e.target.value })
                                  }
                                  placeholder="e.g. nervous system crash, bad sleep, overwhelm, avoiding a hard task..."
                                  className="w-full bg-slate-900 border border-slate-800 focus:border-indigo-400/50 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder-slate-600 focus:outline-none"
                                />
                              </div>

                              {/* 3. Will it repeat? */}
                              <div className="space-y-1.5">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                                  3. Will it repeat?
                                </span>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {(
                                    [
                                      {
                                        id: 'one_off',
                                        label: 'One-off (Unlikely)',
                                        activeCls: 'bg-emerald-500 text-slate-950 border-emerald-400'
                                      },
                                      {
                                        id: 'preventable_now',
                                        label: 'Preventable Now',
                                        activeCls: 'bg-amber-500 text-slate-950 border-amber-400'
                                      },
                                      {
                                        id: 'likely_repeat',
                                        label: 'Likely to Repeat',
                                        activeCls: 'bg-rose-500 text-slate-950 border-rose-400'
                                      }
                                    ] as const
                                  ).map(opt => (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      onClick={() =>
                                        updateHibernationAudit(day.date, audit, { repeatRisk: opt.id })
                                      }
                                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                                        audit.repeatRisk === opt.id
                                          ? opt.activeCls
                                          : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
                                      }`}
                                    >
                                      {opt.label}
                                    </button>
                                  ))}
                                </div>
                              </div>

                              {/* 4. Guardrail + Optional Log as Problem when coping or repeat risk */}
                              {needsGuardrail && (
                                <div className="pt-2 border-t border-slate-800/80 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                                  <input
                                    type="text"
                                    value={audit.preventionNote || ''}
                                    onChange={e =>
                                      updateHibernationAudit(day.date, audit, {
                                        preventionNote: e.target.value
                                      })
                                    }
                                    placeholder="Guardrail: how to prevent this from becoming a coping pattern..."
                                    className="flex-1 bg-slate-900 border border-slate-800 focus:border-amber-400/50 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder-slate-600 focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const title =
                                        audit.trigger?.trim()
                                          ? `Hibernation trigger: ${audit.trigger.trim()}`
                                          : `Coping hibernation on ${day.date}`;
                                      addProblem({
                                        title,
                                        category: 'mindset',
                                        classified: false,
                                        scale: 'friction',
                                        severity: audit.verdict === 'coping' ? 3 : 2,
                                        sourceType: 'weekly',
                                        date: day.date,
                                        sourceRef: targetPlanForReview.id,
                                        note: [
                                          audit.verdict ? `Verdict: ${audit.verdict}` : '',
                                          audit.repeatRisk ? `Repeat risk: ${audit.repeatRisk}` : '',
                                          audit.preventionNote?.trim()
                                            ? `Guardrail: ${audit.preventionNote.trim()}`
                                            : ''
                                        ]
                                          .filter(Boolean)
                                          .join(' · ')
                                      });
                                    }}
                                    className="shrink-0 px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-[11px] font-bold text-rose-300 transition-colors"
                                    title="Send this trigger to your Problems Dashboard so you can design a real fix"
                                  >
                                    + Log as Problem
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}
              </>
            );
          })()}

          {/* End-of-Week One-Off Tasks Review & Priority Triage (Urgency × Importance) */}
          <WeeklyOneOffReviewCard
            weekNumber={targetPlanForReview.weekNumber}
            weekStartDate={targetPlanForReview.startDate}
            weekEndDate={targetPlanForReview.endDate}
          />

          {/* Goal Fulfillment & Unlocked Rewards Summary */}
          {(() => {
            const liveWeekAchieved = computeWeeklyAchievedScore(targetPlanForReview.tasks);
            const nextWeekNumRev = targetPlanForReview.weekNumber + 1;
            const nextWeekIdRev = `week_${nextWeekNumRev}`;
            const notDoneWeekTasks = targetPlanForReview.tasks.filter(t => !t.completed);

            const handleToggleWeekGoalInReview = (taskId: string) => {
              const nextTasks = targetPlanForReview.tasks.map(t =>
                t.id === taskId
                  ? { ...t, completed: !t.completed, ...(!t.completed ? { pushedToPeriod: undefined } : {}) }
                  : t
              );
              saveWeeklyPlan({
                ...targetPlanForReview,
                tasks: nextTasks,
                achievedScore: computeWeeklyAchievedScore(nextTasks)
              });
            };
            const handleUpdateWeekGoalAudit = (
              taskId: string,
              patch: Partial<OutcomeAuditEntry>
            ) => {
              const prevAudits = targetPlanForReview.outcomeAudits || {};
              saveWeeklyPlan({
                ...targetPlanForReview,
                outcomeAudits: {
                  ...prevAudits,
                  [taskId]: { ...(prevAudits[taskId] || {}), ...patch }
                }
              });
            };
            const handlePushWeekGoalFromReview = (task: TaskItem) => {
              const cleanText = task.text.trim();
              if (!cleanText) return;
              const nextRangeRev = getWeekRangeForWeekNumber(
                nextWeekNumRev,
                getEffectiveEpochMonday(weeklyPlans)
              );
              const existingNextRev = weeklyPlans[nextWeekIdRev] || {
                id: nextWeekIdRev,
                weekNumber: nextWeekNumRev,
                startDate: nextRangeRev.startDate,
                endDate: nextRangeRev.endDate,
                focusTheme: '',
                notes: '',
                tasks: [],
                totalPossibleScore: 10,
                achievedScore: 0,
                rewards: targetPlanForReview.rewards.map(r => ({ ...r })),
                updatedAt: new Date().toISOString()
              };
              const alreadyInNext = existingNextRev.tasks.some(
                nt => nt.text.trim().toLowerCase() === cleanText.toLowerCase()
              );
              if (!alreadyInNext) {
                const originAudit = targetPlanForReview.outcomeAudits?.[task.id];
                const unfinishedSubs = (task.subTasks || [])
                  .filter(s => !s.completed)
                  .map(s => ({
                    id: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                    text: s.text,
                    completed: false,
                    ...(s.strategyPlanId ? { strategyPlanId: s.strategyPlanId } : {}),
                    ...(s.strategyStageId ? { strategyStageId: s.strategyStageId } : {}),
                    ...(s.strategyGoalId ? { strategyGoalId: s.strategyGoalId } : {}),
                    ...(s.problemId ? { problemId: s.problemId } : {})
                  }));
                const nextWeekTasks: TaskItem[] = [
                  ...existingNextRev.tasks,
                  {
                    id: `goal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                    text: cleanText,
                    score: task.score || 2,
                    completed: false,
                    pushedFromPeriod: `W${targetPlanForReview.weekNumber}`,
                    ...(originAudit?.rootCause ? { carriedDiagnosisCause: originAudit.rootCause } : {}),
                    ...(originAudit?.note?.trim() ? { carriedDiagnosisNote: originAudit.note.trim() } : {}),
                    ...(unfinishedSubs.length > 0 ? { subTasks: unfinishedSubs } : {}),
                    ...(task.kpiTarget ? { kpiTarget: task.kpiTarget } : {}),
                    ...(task.parentLinkMode ? { parentLinkMode: task.parentLinkMode } : {}),
                    ...(task.monthlyTaskId ? { monthlyTaskId: task.monthlyTaskId } : {}),
                    ...(task.quarterlyTaskId ? { quarterlyTaskId: task.quarterlyTaskId } : {}),
                    ...(task.yearlyTaskId ? { yearlyTaskId: task.yearlyTaskId } : {}),
                    ...(task.strategyPlanId ? { strategyPlanId: task.strategyPlanId } : {}),
                    ...(task.strategyStageId ? { strategyStageId: task.strategyStageId } : {}),
                    ...(task.strategyGoalId ? { strategyGoalId: task.strategyGoalId } : {}),
                    ...(task.problemId ? { problemId: task.problemId } : {}),
                    ...(task.sourceLabel ? { sourceLabel: task.sourceLabel } : {})
                  }
                ];
                saveWeeklyPlan({
                  ...existingNextRev,
                  tasks: nextWeekTasks,
                  achievedScore: computeWeeklyAchievedScore(nextWeekTasks)
                });
              }
              const updatedCurrent = targetPlanForReview.tasks.map(t =>
                t.id === task.id
                  ? { ...t, completed: false, pushedToPeriod: `W${nextWeekNumRev}` }
                  : t
              );
              saveWeeklyPlan({
                ...targetPlanForReview,
                tasks: updatedCurrent,
                achievedScore: computeWeeklyAchievedScore(updatedCurrent)
              });
            };

            const weekDaysEntries = Object.values(dailyEntries).filter(
              d => d.date >= targetPlanForReview.startDate && d.date <= targetPlanForReview.endDate
            );
            const weekMissRollup = summarizeMissCauses([
              ...notDoneWeekTasks.map(t => targetPlanForReview.outcomeAudits?.[t.id]),
              ...weekDaysEntries.flatMap(d =>
                getPriorityItemsForEntry(d)
                  .filter(p => !p.completed)
                  .map(p => d.priorityAudits?.[p.id])
              )
            ]);

            return (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            
            {/* Points Scored */}
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
                    Points Fulfilled
                  </span>
                  {notDoneWeekTasks.length > 0 && (
                    <span className="px-2 py-0.5 rounded-lg bg-rose-500/15 text-rose-300 border border-rose-500/35 font-mono text-[10px] font-bold">
                      {notDoneWeekTasks.length} Not Done
                    </span>
                  )}
                </div>
                <span className="text-2xl font-extrabold text-amber-400 font-mono">
                  {liveWeekAchieved} <span className="text-slate-500 text-sm">/ {targetPlanForReview.totalPossibleScore} pts</span>
                </span>
              </div>

              <div className="w-full bg-slate-950 h-3 rounded-full overflow-hidden p-0.5 border border-slate-800">
                <div
                  className="h-full bg-gradient-to-r from-amber-500 to-amber-400 rounded-full"
                  style={{
                    width: `${Math.min(100, Math.round((liveWeekAchieved / Math.max(1, targetPlanForReview.totalPossibleScore)) * 100))}%`
                  }}
                />
              </div>

              <div className="space-y-2.5 pt-2">
                {targetPlanForReview.tasks.length === 0 ? (
                  <p className="text-xs text-slate-500">No weekly deliverables logged for this week.</p>
                ) : (
                  targetPlanForReview.tasks.map((t) => {
                    const audit = targetPlanForReview.outcomeAudits?.[t.id] || {};
                    return (
                    <div
                      key={t.id}
                      className={`p-2.5 rounded-2xl border space-y-2 ${
                        t.completed
                          ? 'bg-emerald-500/5 border-emerald-500/20'
                          : 'bg-slate-950/90 border-rose-500/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-300">
                        <button
                          type="button"
                          onClick={() => handleToggleWeekGoalInReview(t.id)}
                          className="flex items-center space-x-2 min-w-0 text-left hover:text-amber-300 transition-colors"
                          title="Click to check/uncheck deliverable"
                        >
                          {t.completed ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          ) : (
                            <Circle className="w-3.5 h-3.5 text-rose-400/80 shrink-0" />
                          )}
                          <span className={t.completed ? 'line-through text-slate-500' : 'font-medium'}>
                            {t.text}
                          </span>
                        </button>
                        <div className="flex items-center space-x-1.5 shrink-0">
                          {!t.completed && (
                            t.pushedToPeriod ? (
                              <span className="px-1.5 py-0.5 rounded-md bg-rose-500/15 text-rose-300 border border-rose-500/35 text-[10px] font-bold">
                                Not Done · → {t.pushedToPeriod}
                              </span>
                            ) : (
                              <>
                                <span className="px-1.5 py-0.5 rounded-md bg-rose-500/10 text-rose-300 border border-rose-500/25 text-[10px] font-bold">
                                  Not Done
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handlePushWeekGoalFromReview(t)}
                                  className="inline-flex items-center space-x-0.5 px-1.5 py-0.5 rounded-md bg-slate-900 hover:bg-rose-500/15 text-slate-400 hover:text-rose-300 border border-slate-800 hover:border-rose-500/35 text-[10px] font-bold transition-colors"
                                  title={`Push to Week ${nextWeekNumRev} & keep marked Not Done here`}
                                >
                                  <span>W{nextWeekNumRev}</span>
                                  <ArrowRight className="w-2.5 h-2.5" />
                                </button>
                              </>
                            )
                          )}
                          <span className="font-mono text-amber-400">{t.score} pts</span>
                        </div>
                      </div>

                      {!t.completed && (
                        <div className="pl-5 pt-1.5 border-t border-slate-800/70 flex flex-col sm:flex-row sm:items-center gap-1.5">
                          <select
                            value={audit.rootCause || ''}
                            onChange={e =>
                              handleUpdateWeekGoalAudit(t.id, {
                                rootCause: (e.target.value || undefined) as OutcomeRootCause | undefined
                              })
                            }
                            className={`rounded-lg px-2 py-1 text-[10px] font-bold border focus:outline-none shrink-0 ${
                              audit.rootCause
                                ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                                : 'bg-slate-900 text-rose-300 border-rose-500/30'
                            }`}
                            title="Why wasn't this done? What did you lack?"
                          >
                            <option value="">Why? (Lacked...)</option>
                            {MISS_CAUSE_OPTIONS.map(c => (
                              <option key={c.id} value={c.id}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            value={audit.note || ''}
                            onChange={e => handleUpdateWeekGoalAudit(t.id, { note: e.target.value })}
                            placeholder="Diagnose what was missing (skill, time, energy...)..."
                            className="flex-1 min-w-0 bg-slate-900/80 border border-slate-800 focus:border-amber-500/40 rounded-lg px-2 py-1 text-[11px] text-slate-200 placeholder-slate-600 focus:outline-none"
                          />
                          {(audit.rootCause || audit.note?.trim()) && (
                            trackedMissIds[`w_${t.id}`] ? (
                              <span className="px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 text-[10px] font-bold shrink-0">
                                ✓ In Problems
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  const noteTrim = (audit.note || '').trim();
                                  const causeMeta = audit.rootCause ? getMissCauseMeta(audit.rootCause) : undefined;
                                  const candidateTitle =
                                    noteTrim.length >= 4
                                      ? noteTrim
                                      : `Missed: ${t.text.trim()}${causeMeta ? ` (${causeMeta.shortLabel})` : ''}`;
                                  const existing = problems.find(
                                    p => p.title.trim().toLowerCase() === candidateTitle.toLowerCase()
                                  );
                                  const clueText = `Missed weekly goal "${t.text.trim()}" — ${causeMeta?.label || 'Unfinished'}${noteTrim ? `: ${noteTrim}` : ''}`;
                                  if (existing) {
                                    recordProblemRecurrence(existing.id, {
                                      date: targetPlanForReview.endDate,
                                      sourceType: 'weekly',
                                      sourceRef: targetPlanForReview.id,
                                      note: clueText
                                    });
                                  } else {
                                    addProblem({
                                      title: candidateTitle,
                                      category: missCauseToProblemCategory(audit.rootCause),
                                      classified: false,
                                      scale: 'friction',
                                      severity: 3,
                                      ...(t.strategyPlanId ? { roadmapPlanId: t.strategyPlanId } : {}),
                                      sourceType: 'weekly',
                                      date: targetPlanForReview.endDate,
                                      sourceRef: targetPlanForReview.id,
                                      note: clueText
                                    });
                                  }
                                  setTrackedMissIds(prev => ({ ...prev, [`w_${t.id}`]: candidateTitle }));
                                }}
                                className="px-2 py-1 rounded-lg bg-orange-500/15 hover:bg-orange-500/25 text-orange-300 border border-orange-500/35 text-[10px] font-bold shrink-0 transition-colors"
                                title="Turn this miss diagnosis into a tracked Problem"
                              >
                                + Track as Problem
                              </button>
                            )
                          )}
                        </div>
                      )}

                      {t.subTasks && t.subTasks.length > 0 && (
                        <div className="pl-5 space-y-0.5">
                          {t.subTasks.map((sub) => (
                            <div key={sub.id} className="text-[11px] text-slate-400 flex items-center space-x-1.5">
                              <span>{sub.completed ? '☑' : '☐'}</span>
                              <span className={sub.completed ? 'line-through text-slate-500' : ''}>{sub.text}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                  })
                )}
              </div>

              {weekMissRollup.length > 0 && (
                <div className="pt-2.5 border-t border-slate-800/80 space-y-1.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-rose-300 block">
                    Why Plans Slipped This Week (Weekly + Daily Diagnoses)
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {weekMissRollup.map(item => (
                      <span
                        key={item.id}
                        className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold ${item.badgeCls}`}
                      >
                        {item.count}× {item.label}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Unlocked Reward Tiers */}
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-2 text-xs font-extrabold uppercase tracking-wider text-sky-400">
                  <Gift className="w-4 h-4" />
                  <span>Custom Weekly Rewards ({targetPlanForReview.rewards.length})</span>
                </div>
              </div>

              {targetPlanForReview.rewards.length === 0 ? (
                <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800 text-xs text-slate-500 text-center">
                  No custom rewards configured for this week.
                </div>
              ) : (
                <div className="space-y-2">
                  {targetPlanForReview.rewards.map((r) => {
                    const unlocked = liveWeekAchieved >= r.minScore;
                    return (
                      <div
                        key={r.id}
                        className={`flex items-center justify-between p-3 rounded-2xl border text-xs ${
                          unlocked
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200 font-medium'
                            : 'bg-slate-950/60 border-slate-800 text-slate-500'
                        }`}
                      >
                        <span>{r.minScore}+ Points: {r.reward || 'Unnamed reward'}</span>
                        <span className="font-bold uppercase text-[10px]">
                          {unlocked ? 'Unlocked 🎖️' : `${Math.round((r.minScore - liveWeekAchieved) * 10) / 10} pts needed`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

          </div>
            );
          })()}

          {/* Week GWS Sprints & Daily Problems (Data to Reflect On) */}
          {(() => {
            const weekGwsList = gwsSessions.filter(
              s => s.date >= targetPlanForReview.startDate && s.date <= targetPlanForReview.endDate
            );
            const weekGwsMinutes = weekGwsList.reduce((acc, s) => acc + (s.actualMinutes || 0), 0);
            const weekMonthFocuses = getMonthlyPlan(targetPlanForReview.startDate.slice(0, 7)).topFocuses;
            const weekGwsAllocation = computeGwsAllocationInRange(
              gwsSessions,
              strategyPlans,
              lifePillars,
              targetPlanForReview.startDate,
              targetPlanForReview.endDate,
              weekMonthFocuses,
              weeklyPlans,
              dailyEntries
            );

            return (
              <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2 text-xs font-extrabold uppercase tracking-wider text-emerald-400">
                    <Timer className="w-4 h-4" />
                    <span>Week GWS Sprints ({weekGwsList.length})</span>
                  </div>
                  <span className="text-xs font-mono font-bold text-amber-400">
                    {(weekGwsMinutes / 60).toFixed(1)}h deep work
                  </span>
                </div>

                {caps.gwsFocusAndRoadmapTagging &&
                  (weekGwsAllocation.totalSessions > 0 || weekGwsAllocation.neglectedFocuses.length > 0) && (
                  <GwsAllocationCard
                    compact
                    allocation={weekGwsAllocation}
                    title={`Week ${targetPlanForReview.weekNumber} Time Allocation vs. Monthly Focuses`}
                  />
                )}
                {weekGwsList.length === 0 ? (
                  <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-xs text-slate-500">
                    No GWS sprints logged between {targetPlanForReview.startDate} and {targetPlanForReview.endDate}.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-56 overflow-y-auto pr-1">
                    {weekGwsList.map((s) => (
                      <div key={s.id} className="p-3 rounded-2xl bg-slate-950 border border-slate-800 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-200 truncate">{s.taskName}</span>
                          <span className="font-mono text-amber-400 shrink-0">{s.date.slice(5)} • {s.actualMinutes}m • {s.ratings.total}/15</span>
                        </div>
                        {s.reflexions.accomplished && (
                          <p className="text-[11px] text-slate-400 truncate">Done: {s.reflexions.accomplished}</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Write Weekly Course Correction Form */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-xl space-y-6">
            <div>
              <span className="text-[10px] font-extrabold uppercase tracking-widest px-3 py-1 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20">
                Weekly Retrospective & Course Correction
              </span>
              <h2 className="text-xl font-extrabold text-slate-100 mt-2">
                Review Week {targetPlanForReview.weekNumber}{targetPlanForReview.focusTheme ? `: ${targetPlanForReview.focusTheme}` : ''}
              </h2>
            </div>

            <form onSubmit={handleSaveWeeklyReview} className="space-y-4">
              <div className="space-y-1">
                <label className="text-xs font-bold uppercase tracking-wider text-emerald-400">1. What went well & what shipped?</label>
                <textarea
                  value={winsText}
                  onChange={(e) => {
                    setWinsText(e.target.value);
                    saveWeeklyPlan({ ...targetPlanForReview, winsNotes: e.target.value });
                  }}
                  placeholder="Completed milestones, systems built, breakthrough insights..."
                  rows={2}
                  className="w-full bg-slate-950 border border-slate-800 focus:border-emerald-500/50 rounded-xl p-3 text-xs text-slate-200 focus:outline-none resize-none"
                />
              </div>

              <ProblemLoggerPanel
                mode="review"
                title={`2. Week ${targetPlanForReview.weekNumber} Problems & Active Fixes`}
                subtitle={`Automatically rolls up every GWS, Daily, and Weekly problem from ${targetPlanForReview.startDate} to ${targetPlanForReview.endDate}. Assign fixes or verify whether active fixes held.`}
                sourceType="weekly"
                date={targetPlanForReview.endDate}
                sourceRef={targetPlanForReview.id}
                dateRange={{
                  startDate: targetPlanForReview.startDate,
                  endDate: targetPlanForReview.endDate
                }}
                targetWeekId={targetPlanForReview.id}
                showAuditStrip={true}
              />

              <div className="space-y-1">
                <label className="text-xs font-bold uppercase tracking-wider text-amber-400">3. Course corrections for next week</label>
                <textarea
                  value={courseCorrectionsText}
                  onChange={(e) => {
                    setCourseCorrectionsText(e.target.value);
                    saveWeeklyPlan({ ...targetPlanForReview, courseCorrectionNotes: e.target.value });
                  }}
                  placeholder="What needs to happen? What needs to be learned? What systems now and what to buy?"
                  rows={3}
                  className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500/50 rounded-2xl p-4 text-xs text-slate-100 focus:outline-none resize-none leading-relaxed"
                />
              </div>

              <button
                type="submit"
                className="w-full py-3.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-xs uppercase tracking-wider transition-all shadow-md shadow-amber-500/20"
              >
                Save Week {targetPlanForReview.weekNumber} Retrospective & Send to Vault
              </button>
            </form>

            {/* Direct Close-the-Loop Write -> Next Week Plan */}
            {(() => {
              const nextWeekNum = targetPlanForReview.weekNumber + 1;
              const nextWeekId = `week_${nextWeekNum}`;
              const nextRange = getWeekRangeForWeekNumber(
                nextWeekNum,
                getEffectiveEpochMonday(weeklyPlans)
              );
              const existingNext = weeklyPlans[nextWeekId];
              const nextWeekPlan: WeeklyPlan = existingNext || {
                id: nextWeekId,
                weekNumber: nextWeekNum,
                startDate: nextRange.startDate,
                endDate: nextRange.endDate,
                focusTheme: '',
                notes: '',
                tasks: [],
                totalPossibleScore: 10,
                achievedScore: 0,
                rewards: targetPlanForReview.rewards.map(r => ({ ...r })),
                updatedAt: new Date().toISOString()
              };
              const unfinished = targetPlanForReview.tasks.filter(
                t =>
                  !t.completed &&
                  !nextWeekPlan.tasks.some(
                    nt => nt.text.trim().toLowerCase() === t.text.trim().toLowerCase()
                  )
              );

              const handleCarryGoal = (task: typeof unfinished[number]) => {
                const nextTasks = [
                  ...nextWeekPlan.tasks,
                  {
                    id: `goal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                    text: task.text,
                    score: task.score || 2,
                    completed: false,
                    pushedFromPeriod: `W${targetPlanForReview.weekNumber}`,
                    ...(task.monthlyTaskId ? { monthlyTaskId: task.monthlyTaskId } : {}),
                    ...(task.quarterlyTaskId ? { quarterlyTaskId: task.quarterlyTaskId } : {}),
                    ...(task.yearlyTaskId ? { yearlyTaskId: task.yearlyTaskId } : {}),
                    ...(task.strategyPlanId ? { strategyPlanId: task.strategyPlanId } : {}),
                    ...(task.strategyStageId ? { strategyStageId: task.strategyStageId } : {}),
                    ...(task.strategyGoalId ? { strategyGoalId: task.strategyGoalId } : {}),
                    ...(task.sourceLabel ? { sourceLabel: task.sourceLabel } : {})
                  }
                ];
                saveWeeklyPlan({
                  ...nextWeekPlan,
                  tasks: nextTasks,
                  achievedScore: computeWeeklyAchievedScore(nextTasks)
                });
                const updatedOrigin = targetPlanForReview.tasks.map(t =>
                  t.id === task.id
                    ? { ...t, completed: false, pushedToPeriod: `W${nextWeekNum}` }
                    : t
                );
                saveWeeklyPlan({
                  ...targetPlanForReview,
                  tasks: updatedOrigin,
                  achievedScore: computeWeeklyAchievedScore(updatedOrigin)
                });
              };

              const handleCommitNextWeekGoal = (e: React.FormEvent) => {
                e.preventDefault();
                const trimmed = nextWeekGoalDraft.trim();
                if (!trimmed) return;
                const nextTasks = [
                  ...nextWeekPlan.tasks,
                  {
                    id: `goal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                    text: trimmed,
                    score: 2,
                    completed: false
                  }
                ];
                saveWeeklyPlan({
                  ...nextWeekPlan,
                  tasks: nextTasks,
                  achievedScore: computeWeeklyAchievedScore(nextTasks)
                });
                setNextWeekGoalDraft('');
              };

              return (
                <div className="pt-5 border-t border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-amber-400">
                      Close the Loop → Direct Write to Week {nextWeekNum} ({nextRange.startDate.slice(5)} → {nextRange.endDate.slice(5)})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedWeekId(nextWeekId);
                        setActiveTab('planning');
                        setPlanningSubTab('weekly');
                      }}
                      className="text-[11px] font-bold text-slate-400 hover:text-amber-300"
                    >
                      Open Week {nextWeekNum} Plan →
                    </button>
                  </div>

                  <input
                    type="text"
                    value={nextWeekPlan.focusTheme}
                    onChange={e => saveWeeklyPlan({ ...nextWeekPlan, focusTheme: e.target.value })}
                    placeholder={`Set Week ${nextWeekNum} Focus Theme...`}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-amber-300 placeholder-slate-600 focus:outline-none focus:border-amber-500/40"
                  />

                  {unfinished.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mr-1">
                        Carry Unfinished to Week {nextWeekNum}:
                      </span>
                      {unfinished.map(t => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => handleCarryGoal(t)}
                          className="px-2.5 py-1 rounded-xl bg-slate-950 hover:bg-amber-500/15 text-slate-300 hover:text-amber-300 border border-slate-800 hover:border-amber-500/35 font-medium transition-colors"
                        >
                          + {t.text}
                        </button>
                      ))}
                    </div>
                  )}

                  {nextWeekPlan.tasks.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {nextWeekPlan.tasks.map(nt => (
                        <span
                          key={nt.id}
                          className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-xl bg-emerald-500/10 text-emerald-200 border border-emerald-500/25 text-[11px] font-semibold"
                        >
                          <span>✓ {nt.text}</span>
                        </span>
                      ))}
                    </div>
                  )}

                  <form onSubmit={handleCommitNextWeekGoal} className="flex gap-2">
                    <input
                      type="text"
                      value={nextWeekGoalDraft}
                      onChange={e => setNextWeekGoalDraft(e.target.value)}
                      placeholder={`Add a deliverable directly into Week ${nextWeekNum}...`}
                      className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder-slate-600 focus:outline-none focus:border-amber-500/40"
                    />
                    <button
                      type="submit"
                      disabled={!nextWeekGoalDraft.trim()}
                      className="px-3.5 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-40 text-amber-300 border border-amber-500/30 text-xs font-bold"
                    >
                      + Week {nextWeekNum}
                    </button>
                  </form>
                </div>
              );
            })()}
          </div>

        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 4: MONTHLY REVIEW (CONTAINS ALL WEEKLY, DAILY & GWS DATA)         */}
      {/* ========================================================================= */}
      {reviewSubTab === 'monthly' && (() => {
        const mData = compileMonthData(selectedMonth);
        const monthScore = mData.saved?.score || 0;
        const monthWins = mData.saved?.wins || '';
        const monthProblems = mData.saved?.blockers || '';
        const monthCorrections = mData.saved?.courseCorrections || '';

        const monthOutcomeAudits = mData.saved?.outcomeAudits || {};
        const nextMonthKeyRev = shiftMonthKey(selectedMonth, 1);

        const handleToggleMonthlyGoalInReview = (goalId: string) => {
          const updatedTasks = mData.monthGoals.map(g =>
            g.id === goalId
              ? { ...g, completed: !g.completed, ...(!g.completed ? { pushedToPeriod: undefined } : {}) }
              : g
          );
          saveMonthlyPlan({ ...mData.monthPlan, tasks: updatedTasks });
        };

        const handleUpdateMonthlyGoalAudit = (
          goalId: string,
          patch: Partial<OutcomeAuditEntry>
        ) => {
          upsertMonthlyReview(selectedMonth, {
            outcomeAudits: {
              ...monthOutcomeAudits,
              [goalId]: { ...(monthOutcomeAudits[goalId] || {}), ...patch }
            }
          });
        };

        const handlePushMonthlyGoalFromReview = (goal: TaskItem) => {
          const cleanText = goal.text.trim();
          if (!cleanText) return;
          const nextMonth = getMonthlyPlan(nextMonthKeyRev);
          const alreadyInNext = nextMonth.tasks.some(
            t => t.text.trim().toLowerCase() === cleanText.toLowerCase()
          );
          if (!alreadyInNext) {
            const pushedCopy: TaskItem = {
              id: `mgoal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              text: cleanText,
              completed: false,
              pushedFromPeriod: selectedMonth,
              ...(goal.kpiTarget ? { kpiTarget: goal.kpiTarget } : {}),
              ...(goal.parentLinkMode ? { parentLinkMode: goal.parentLinkMode } : {}),
              ...(goal.quarterlyTaskId ? { quarterlyTaskId: goal.quarterlyTaskId } : {}),
              ...(goal.yearlyTaskId ? { yearlyTaskId: goal.yearlyTaskId } : {}),
              ...(goal.strategyPlanId ? { strategyPlanId: goal.strategyPlanId } : {}),
              ...(goal.strategyStageId ? { strategyStageId: goal.strategyStageId } : {}),
              ...(goal.sourceLabel ? { sourceLabel: goal.sourceLabel } : {})
            };
            saveMonthlyPlan({ ...nextMonth, tasks: [...nextMonth.tasks, pushedCopy] });
          }
          saveMonthlyPlan({
            ...mData.monthPlan,
            tasks: mData.monthGoals.map(g =>
              g.id === goal.id
                ? { ...g, completed: false, pushedToPeriod: nextMonthKeyRev }
                : g
            )
          });
        };

        const monthMissRollup = summarizeMissCauses([
          ...mData.monthGoals
            .filter(g => !g.completed && g.status !== 'parked')
            .map(g => monthOutcomeAudits[g.id]),
          ...mData.weeks.flatMap(w =>
            w.tasks.filter(t => !t.completed).map(t => w.outcomeAudits?.[t.id])
          ),
          ...mData.days.flatMap(d =>
            getPriorityItemsForEntry(d)
              .filter(p => !p.completed)
              .map(p => d.priorityAudits?.[p.id])
          )
        ]);

        const handleUpdateMonthlyGoalKpiActual = (goalId: string, kpiActual: string) => {
          const updatedTasks = mData.monthGoals.map(g =>
            g.id === goalId ? { ...g, kpiActual } : g
          );
          saveMonthlyPlan({ ...mData.monthPlan, tasks: updatedTasks });
        };

        const handleCopyMonthlyPlain = () => {
          let text = `${mData.info.label} (${mData.info.monthKey}) — Monthly Review\n\n`;
          text += `Monthly Focus: ${mData.monthPlan.focusTheme || 'Not set'}\n`;
          text += `Monthly Goals: ${mData.completedMonthGoals}/${mData.totalMonthGoals} completed\n`;
          text += `Monthly Score: ${monthScore > 0 ? `${monthScore}/10` : 'Unscored'}\n`;
          text += `Weekly Points: ${mData.weeklyPointsAchieved}/${mData.weeklyPointsPossible} pts across ${mData.weeks.length} weeks (Avg ${mData.avgWeeklyScore}/10)\n`;
          text += `Daily Execution: ${mData.days.length} days logged • Avg Discipline ${mData.avgDailyScore}/10 • Tasks ${mData.dailyTasksDone}/${mData.dailyTasksTotal} • Habits ${mData.habitRatePct}%\n`;
          text += `GWS Deep Work: ${mData.gwsHours}h across ${mData.gws.length} sprints (Avg ${mData.avgGwsTotal}/15)\n`;

          const mEnergy = computePeriodEnergySummary(mData.days);
          const mAlign = computePeriodAlignmentSummary(mData.days);
          const mAlignScore = alignmentVerdictToScore(mData.saved?.alignmentVerdict);
          const mAlignMeta = ALIGNMENT_VERDICTS.find(v => v.id === mData.saved?.alignmentVerdict);
          if (mAlignMeta || mAlign.daysLogged > 0) {
            text += `Alignment & Judgment: ${
              mAlignMeta ? `Month ${mAlignMeta.label} (${mAlignMeta.score}/10)` : 'Month Unrated'
            }${
              mAlign.daysLogged > 0
                ? ` • Daily Avg ${mAlign.avgScore}/10 (Plan Fit ${mAlign.planFitPct}% · ${mAlign.onPlanCount} On Plan, ${mAlign.betterPivotCount} Better Pivot, ${mAlign.mixedCount} Mixed, ${mAlign.unwiseDriftCount} Drift)`
                : ''
            }${mData.saved?.alignmentNote?.trim() ? ` — ${mData.saved.alignmentNote.trim()}` : ''}\n`;
          }
          if (mEnergy.daysLogged > 0) {
            text += `Energy & Nervous System (${mEnergy.daysLogged}d): Energy ${
              mEnergy.avgEnergy ?? '—'
            }/10 (Wake ${mEnergy.avgWakeUp ?? '—'} · Mid ${mEnergy.avgMidday ?? '—'} · Night ${
              mEnergy.avgNight ?? '—'
            }) • Nervous System ${mEnergy.avgNervousSystem ?? '—'}/10\n`;
          }
          const mFlags = collectLowScoreWarnings([
            { label: 'Monthly Score', value: monthScore > 0 ? monthScore : null },
            { label: 'Weekly Avg', value: mData.weeks.length > 0 ? parseFloat(String(mData.avgWeeklyScore)) || null : null },
            { label: 'Daily Avg', value: mData.days.length > 0 ? parseFloat(String(mData.avgDailyScore)) || null : null },
            { label: 'Monthly Alignment', value: mAlignScore },
            { label: 'Daily Alignment Avg', value: mAlign.avgScore },
            { label: 'Energy Avg', value: mEnergy.avgEnergy },
            { label: 'Nervous System Avg', value: mEnergy.avgNervousSystem }
          ]);
          if (mFlags.length > 0) {
            text += `⚠ FLAGGED BELOW 6: ${mFlags.map(f => `${f.label} ${f.value}/${f.max}`).join(' · ')}\n`;
          }

          if (mData.monthGoals.length > 0) {
            text += `\nMonthly Deliverables:\n`;
            mData.monthGoals.forEach(g => {
              const audit = monthOutcomeAudits[g.id];
              const causeMeta = getMissCauseMeta(audit?.rootCause);
              const statusTag =
                g.status === 'parked'
                  ? '[PARKED]'
                  : g.completed
                  ? '[DONE]'
                  : g.pushedToPeriod
                  ? `[NOT DONE · Pushed → ${g.pushedToPeriod}]`
                  : '[NOT DONE]';
              const kpiSuffix =
                g.kpiTarget?.trim() || g.kpiActual?.trim()
                  ? ` [KPI: ${g.kpiTarget?.trim() || '—'} → ${g.kpiActual?.trim() || '—'}]`
                  : '';
              const diagSuffix =
                !g.completed && g.status !== 'parked' && (causeMeta || audit?.note?.trim())
                  ? ` — Why: ${causeMeta ? causeMeta.label : ''}${causeMeta && audit?.note?.trim() ? ': ' : ''}${audit?.note?.trim() || ''}`
                  : '';
              text += `  • ${statusTag} ${g.text}${kpiSuffix}${diagSuffix}\n`;
            });
          }

          if ((mData.monthPlan.scoreboard || []).length > 0) {
            text += `\nMonthly KPIs Proof Check:\n`;
            (mData.monthPlan.scoreboard || []).forEach(m => {
              text += `  • ${m.name}${m.domain ? ` (${m.domain})` : ''}: Start ${m.startValue || '—'} → Target ${m.targetValue || '—'} → Actual ${m.actualValue || '—'}\n`;
            });
          }

          if (monthWins.trim()) {
            text += `\n1. Monthly Wins & Shipped:\n${monthWins.trim()}\n`;
          }
          const monthStructuredProblems = formatProblemsForReviewText(
            problems.filter(p => problemOccurredInRange(p, mData.info.startDate, mData.info.endDate))
          );
          if (monthStructuredProblems) {
            text += `\n2. Problems Encountered & Bottlenecks:\n${monthStructuredProblems}\n`;
          } else if (monthProblems.trim()) {
            text += `\n2. Problems Encountered & Bottlenecks:\n${monthProblems.trim()}\n`;
          }
          if (monthCorrections.trim()) {
            text += `\n3. Monthly Course Corrections:\n${monthCorrections.trim()}\n`;
          }

          navigator.clipboard.writeText(text.trim());
          setCopiedMacroType('monthly');
          setTimeout(() => setCopiedMacroType(null), 2500);
        };

        const prevMonthKey = shiftMonthKey(selectedMonth, -1);
        const prevMonthCorrection = getSavedMonthlyReview(prevMonthKey)?.courseCorrections?.trim();

        return (
          <div className="w-full max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-8 py-2 space-y-8">
            {/* Month Navigation & Quick Switcher Bar */}
            <div className="flex flex-col lg:flex-row items-center justify-between gap-4 p-4 sm:p-5 rounded-3xl bg-slate-900/90 border border-slate-800 shadow-xl">
              <div className="flex items-center space-x-3">
                <button
                  type="button"
                  onClick={() => setSelectedMonth(shiftMonthKey(selectedMonth, -1))}
                  className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300"
                  title="Previous Month"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <div>
                  <span className="text-[10px] font-extrabold uppercase tracking-widest text-purple-400 block">
                    Monthly Multi-Scale Review ({mData.info.startDate} → {mData.info.endDate})
                  </span>
                  <div className="text-xl font-extrabold text-slate-100">{mData.info.label}</div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedMonth(shiftMonthKey(selectedMonth, 1))}
                  className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300"
                  title="Next Month"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 justify-end">
                {allKnownMonths.map(mKey => (
                  <button
                    key={mKey}
                    type="button"
                    onClick={() => setSelectedMonth(mKey)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold font-mono transition-all ${
                      mKey === selectedMonth
                        ? 'bg-purple-500 text-slate-950 shadow-md shadow-purple-500/20'
                        : 'bg-slate-950 text-slate-400 border border-slate-800 hover:text-slate-200'
                    }`}
                  >
                    {mKey}
                  </button>
                ))}

                <button
                  type="button"
                  onClick={handleCopyMonthlyPlain}
                  className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold shadow-sm transition-all"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedMacroType === 'monthly' ? 'Copied Monthly Review!' : 'Copy Monthly Review'}</span>
                </button>
              </div>
            </div>

            {prevMonthCorrection && (
              <div className="p-4 sm:p-5 rounded-3xl bg-slate-900/90 border border-purple-500/30 shadow-xl space-y-3 text-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="font-extrabold uppercase tracking-wider text-[11px] text-purple-400 flex items-center space-x-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Promise vs. Proof · Last Month ({prevMonthKey}) Course Correction</span>
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'executed', label: 'Followed Through', activeCls: 'bg-emerald-500 text-slate-950 border-emerald-400' },
                        { id: 'partial', label: 'Partially', activeCls: 'bg-amber-500 text-slate-950 border-amber-400' },
                        { id: 'repeated', label: 'Repeated Old Loop', activeCls: 'bg-rose-500 text-slate-950 border-rose-400' }
                      ] as Array<{ id: PromiseVerdict; label: string; activeCls: string }>
                    ).map(v => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => upsertMonthlyReview(selectedMonth, { prevPromiseVerdict: v.id })}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                          mData.saved?.prevPromiseVerdict === v.id
                            ? v.activeCls
                            : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                        }`}
                      >
                        {v.label}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-wrap pl-3 border-l-2 border-purple-500/40">
                  &ldquo;{prevMonthCorrection}&rdquo;
                </p>
                <input
                  type="text"
                  value={mData.saved?.prevPromiseNote || ''}
                  onChange={e => upsertMonthlyReview(selectedMonth, { prevPromiseNote: e.target.value })}
                  placeholder="Honest check: what actually happened with last month's commitment?"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 placeholder-slate-600 focus:outline-none focus:border-purple-500/40"
                />
              </div>
            )}

            {/* Monthly Energy/NS/Alignment Telemetry & Automatic < 6 Score Warning Flags */}
            {(() => {
              const monthEnergySummary = computePeriodEnergySummary(mData.days);
              const monthAlignmentSummary = computePeriodAlignmentSummary(mData.days);
              const monthAlignScore = alignmentVerdictToScore(mData.saved?.alignmentVerdict);
              const avgWkNum = parseFloat(String(mData.avgWeeklyScore)) || 0;
              const avgDayNum = parseFloat(String(mData.avgDailyScore)) || 0;
              const monthFlags = collectLowScoreWarnings([
                { label: 'Monthly Score', value: monthScore > 0 ? monthScore : null },
                { label: 'Weekly Avg', value: mData.weeks.length > 0 && avgWkNum > 0 ? avgWkNum : null },
                { label: 'Daily Discipline Avg', value: mData.days.length > 0 && avgDayNum > 0 ? avgDayNum : null },
                { label: 'Monthly Alignment', value: monthAlignScore },
                { label: 'Daily Alignment Avg', value: monthAlignmentSummary.avgScore },
                { label: 'Daily Energy Avg', value: monthEnergySummary.avgEnergy },
                { label: 'Nervous System Avg', value: monthEnergySummary.avgNervousSystem }
              ]);
              return (
                <>
                  <LowScoreFlagsBanner periodLabel={mData.info.label} flags={monthFlags} />
                  <PeriodEnergySummaryStrip summary={monthEnergySummary} periodLabel={mData.info.label} />
                  <PeriodAlignmentSummaryStrip summary={monthAlignmentSummary} periodLabel={mData.info.label} />
                  <AlignmentVerdictSelector
                    title={`${mData.info.label} Overall Alignment`}
                    subtitle="Did this month stay aligned with your Quarterly priorities, make a Better Pivot, or drift?"
                    verdict={mData.saved?.alignmentVerdict}
                    note={mData.saved?.alignmentNote}
                    onChangeVerdict={next => upsertMonthlyReview(selectedMonth, { alignmentVerdict: next })}
                    onChangeNote={note => upsertMonthlyReview(selectedMonth, { alignmentNote: note })}
                    compact
                  />
                </>
              );
            })()}

            {/* Top 4 Aggregated Telemetry Cards from Smaller Scales */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-lg space-y-1">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-amber-400">
                  Weekly Reviews in Month ({mData.weeks.length})
                </span>
                <div className="text-2xl font-extrabold font-mono text-slate-100">
                  {mData.weeklyPointsAchieved} <span className="text-xs text-slate-500">/ {mData.weeklyPointsPossible} pts</span>
                </div>
                <p className="text-[11px] text-slate-400 font-mono">
                  Avg {mData.avgWeeklyScore}/10 • {mData.weeklyTasksDone}/{mData.weeklyTasksTotal} weekly goals done
                </p>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-lg space-y-1">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-blue-400">
                  Daily Reviews in Month ({mData.days.length})
                </span>
                <div className="text-2xl font-extrabold font-mono text-slate-100">
                  {mData.avgDailyScore} <span className="text-xs text-slate-500">/ 10 avg score</span>
                </div>
                <p className="text-[11px] text-slate-400 font-mono">
                  Tasks: {mData.dailyTasksDone}/{mData.dailyTasksTotal} • Habits: {mData.habitRatePct}% locked
                </p>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-lg space-y-1">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-400">
                  GWS Sprints in Month ({mData.gws.length})
                </span>
                <div className="text-2xl font-extrabold font-mono text-slate-100">
                  {mData.gwsHours} <span className="text-xs text-slate-500">hours deep work</span>
                </div>
                <p className="text-[11px] text-slate-400 font-mono">
                  Avg Sprint Score: {mData.avgGwsTotal} / 15
                </p>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-lg space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-purple-400">
                    Monthly Score (1–10)
                  </span>
                  <span className="text-xs font-mono font-bold text-purple-300">
                    {monthScore > 0 ? `${monthScore}/10` : 'Unscored'}
                  </span>
                </div>
                <div className="grid grid-cols-10 gap-1">
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(sc => (
                    <button
                      key={sc}
                      type="button"
                      onClick={() => upsertMonthlyReview(selectedMonth, { score: sc })}
                      className={`py-1.5 rounded-lg text-[11px] font-bold font-mono transition-all ${
                        monthScore === sc
                          ? 'bg-purple-500 text-slate-950 font-extrabold shadow'
                          : 'bg-slate-950 text-slate-400 border border-slate-800 hover:bg-slate-800'
                      }`}
                    >
                      {sc}
                    </button>
                  ))}
                </div>

                {/* Monthly Goal Measurability (1-10) */}
                <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-cyan-400">
                      Goal Measurability (1–10)
                    </span>
                    <span className="text-[11px] font-mono font-bold text-cyan-300">
                      {mData.saved?.goalMeasurabilityScore && mData.saved.goalMeasurabilityScore > 0
                        ? `${mData.saved.goalMeasurabilityScore}/10`
                        : 'Unscored'}
                    </span>
                  </div>
                  <div className="grid grid-cols-10 gap-1">
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(sc => (
                      <button
                        key={sc}
                        type="button"
                        onClick={() =>
                          upsertMonthlyReview(selectedMonth, {
                            goalMeasurabilityScore:
                              mData.saved?.goalMeasurabilityScore === sc ? 0 : sc
                          })
                        }
                        className={`py-1 rounded-lg text-[11px] font-bold font-mono transition-all ${
                          mData.saved?.goalMeasurabilityScore === sc
                            ? 'bg-cyan-500 text-slate-950 font-extrabold shadow'
                            : 'bg-slate-950 text-slate-400 border border-slate-800 hover:bg-slate-800'
                        }`}
                      >
                        {sc}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Week-by-Week Trajectory Table (W1 → W2 → W3 → W4/W5) */}
            {(() => {
              const monthWeeksAll = Object.values(weeklyPlans)
                .filter(w => w.startDate >= mData.info.startDate && w.startDate <= mData.info.endDate)
                .sort((a, b) => a.weekNumber - b.weekNumber);

              const weekTrajRows = monthWeeksAll.map((w, idx) => {
                // Scope week days & GWS to the selected month so weekly columns sum coherently into Month Total / Avg
                const wDays = mData.days.filter(d => d.date >= w.startDate && d.date <= w.endDate);
                const wScoredDays = wDays.filter(d => d.executionScore > 0);
                const wAvgDaily =
                  wScoredDays.length > 0
                    ? (
                        wScoredDays.reduce((acc, d) => acc + d.executionScore, 0) / wScoredDays.length
                      ).toFixed(1)
                    : null;
                const wHabits = computeLiveHabitStatsForDays(wDays);
                const wGws = mData.gws.filter(s => s.date >= w.startDate && s.date <= w.endDate);
                const wGwsHours = (wGws.reduce((acc, s) => acc + (s.actualMinutes || 0), 0) / 60).toFixed(1);
                const wAchieved = Math.round(computeWeeklyAchievedScore(w.tasks) * 10) / 10;
                const wPossible = w.totalPossibleScore || 10;
                const wGoalsDone = w.tasks.filter(t => t.completed).length;
                const wGoalsTotal = w.tasks.length;
                const wTasksDone = wDays.reduce((acc, d) => acc + (d.mainTasksCompleted || 0), 0);
                const wTasksTotal = wDays.reduce((acc, d) => acc + (d.mainTasksTotal || 0), 0);

                return {
                  week: w,
                  shortSlot: `W${idx + 1}`,
                  daysCount: wDays.length,
                  scoredDaysCount: wScoredDays.length,
                  avgDaily: wAvgDaily,
                  habitRatePct: wHabits.habitRatePct,
                  gwsCount: wGws.length,
                  gwsHours: wGwsHours,
                  achieved: wAchieved,
                  possible: wPossible,
                  goalsDone: wGoalsDone,
                  goalsTotal: wGoalsTotal,
                  tasksDone: wTasksDone,
                  tasksTotal: wTasksTotal
                };
              });

              const weeklyPointSeries = weekTrajRows
                .filter(r => r.goalsTotal > 0)
                .map(r => (r.possible > 0 ? (r.achieved / r.possible) * 10 : r.achieved));
              const dailyScoreSeries = weekTrajRows
                .filter(r => r.avgDaily !== null)
                .map(r => parseFloat(r.avgDaily!));
              const trendSeries = weeklyPointSeries.length >= 2 ? weeklyPointSeries : dailyScoreSeries;
              const trajTrend: 'up' | 'down' | 'flat' | 'none' =
                trendSeries.length < 2
                  ? 'none'
                  : trendSeries[trendSeries.length - 1] - trendSeries[0] >= 0.5
                  ? 'up'
                  : trendSeries[trendSeries.length - 1] - trendSeries[0] <= -0.5
                  ? 'down'
                  : 'flat';

              const slotHeading =
                weekTrajRows.length > 0
                  ? `Week-by-Week Trajectory (${weekTrajRows.map(r => r.shortSlot).join(' → ')})`
                  : 'Week-by-Week Trajectory';

              return (
                <section className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-xl space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
                    <div>
                      <span className="text-[10px] font-extrabold uppercase tracking-widest px-3 py-1 rounded-full bg-purple-500/10 text-purple-300 border border-purple-500/20">
                        Inputs &amp; Trajectory
                      </span>
                      <h2 className="text-xl font-extrabold text-slate-100 mt-2">{slotHeading}</h2>
                    </div>

                    {trajTrend !== 'none' && (
                      <span
                        className={`self-start sm:self-center inline-flex items-center space-x-1.5 px-3 py-1 rounded-full text-xs font-bold border ${
                          trajTrend === 'up'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : trajTrend === 'down'
                            ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                            : 'bg-slate-800 text-slate-300 border-slate-700'
                        }`}
                      >
                        {trajTrend === 'up' && <TrendingUp className="w-3.5 h-3.5" />}
                        {trajTrend === 'down' && <TrendingDown className="w-3.5 h-3.5" />}
                        {trajTrend === 'flat' && <Minus className="w-3.5 h-3.5" />}
                        <span>
                          {trajTrend === 'up'
                            ? 'Accelerating'
                            : trajTrend === 'down'
                            ? 'Slipping'
                            : 'Steady'}
                        </span>
                      </span>
                    )}
                  </div>

                  {weekTrajRows.length === 0 ? (
                    <div className="rounded-2xl bg-slate-950 border border-dashed border-slate-800 p-5 text-center text-xs text-slate-500">
                      No weeks recorded for {mData.info.label} yet.
                    </div>
                  ) : (
                    <div className="rounded-2xl bg-slate-950 border border-slate-800 overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-slate-800 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                            <th className="py-3 px-4">Metric</th>
                            {weekTrajRows.map(r => (
                              <th key={r.week.id} className="py-3 px-4">
                                <div className="flex items-center justify-between gap-2">
                                  <div>
                                    <span className="text-purple-300">Week {r.week.weekNumber}</span>
                                    <div className="text-[9px] font-mono font-normal text-slate-500 normal-case">
                                      {r.week.startDate.slice(5)} – {r.week.endDate.slice(5)}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      selectWeekGlobal(r.week.id);
                                      setReviewSubTab('weekly');
                                    }}
                                    className="p-1 rounded bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-slate-100"
                                    title={`Open Week ${r.week.weekNumber} Review`}
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                  </button>
                                </div>
                              </th>
                            ))}
                            <th className="py-3 px-4 text-cyan-400 bg-slate-900/60">Month Total / Avg</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70 font-mono">
                          <tr>
                            <td className="py-2.5 px-4 font-sans font-semibold text-slate-300">
                              Weekly Score (Points)
                            </td>
                            {weekTrajRows.map(r => (
                              <td key={r.week.id} className="py-2.5 px-4 text-amber-300 font-bold">
                                {r.goalsTotal > 0 ? `${r.achieved}/${r.possible} pts` : '—'}
                              </td>
                            ))}
                            <td className="py-2.5 px-4 text-amber-300 font-bold bg-slate-900/60">
                              {mData.weeks.length > 0
                                ? `${mData.avgWeeklyScore}/10 (${mData.weeklyPointsAchieved}/${mData.weeklyPointsPossible} pts)`
                                : '—'}
                            </td>
                          </tr>
                          <tr>
                            <td className="py-2.5 px-4 font-sans font-semibold text-slate-300">
                              Weekly Plan Goals
                            </td>
                            {weekTrajRows.map(r => (
                              <td key={r.week.id} className="py-2.5 px-4 text-purple-300">
                                {r.goalsTotal > 0 ? `${r.goalsDone}/${r.goalsTotal}` : '—'}
                              </td>
                            ))}
                            <td className="py-2.5 px-4 text-purple-300 font-bold bg-slate-900/60">
                              {mData.weeklyTasksTotal > 0
                                ? `${mData.weeklyTasksDone}/${mData.weeklyTasksTotal}`
                                : '—'}
                            </td>
                          </tr>
                          <tr>
                            <td className="py-2.5 px-4 font-sans font-semibold text-slate-300">
                              Daily Discipline
                            </td>
                            {weekTrajRows.map(r => (
                              <td key={r.week.id} className="py-2.5 px-4 text-blue-300">
                                {r.avgDaily !== null ? `${r.avgDaily}/10 (${r.scoredDaysCount}d)` : '—'}
                              </td>
                            ))}
                            <td className="py-2.5 px-4 text-blue-300 font-bold bg-slate-900/60">
                              {(() => {
                                const scoredCount = mData.days.filter(d => d.executionScore > 0).length;
                                return scoredCount > 0 ? `${mData.avgDailyScore}/10 (${scoredCount}d)` : '—';
                              })()}
                            </td>
                          </tr>
                          <tr>
                            <td className="py-2.5 px-4 font-sans font-semibold text-slate-300">
                              Daily Habits Locked
                            </td>
                            {weekTrajRows.map(r => (
                              <td key={r.week.id} className="py-2.5 px-4 text-slate-200">
                                {r.daysCount > 0 ? `${r.habitRatePct}%` : '—'}
                              </td>
                            ))}
                            <td className="py-2.5 px-4 text-slate-100 font-bold bg-slate-900/60">
                              {mData.days.length > 0 ? `${mData.habitRatePct}%` : '—'}
                            </td>
                          </tr>
                          <tr>
                            <td className="py-2.5 px-4 font-sans font-semibold text-slate-300">
                              GWS Deep Work
                            </td>
                            {weekTrajRows.map(r => (
                              <td key={r.week.id} className="py-2.5 px-4 text-emerald-300">
                                {r.gwsCount > 0 ? `${r.gwsHours}h (${r.gwsCount})` : '—'}
                              </td>
                            ))}
                            <td className="py-2.5 px-4 text-emerald-300 font-bold bg-slate-900/60">
                              {mData.gws.length > 0
                                ? `${mData.gwsHours}h (${mData.gws.length} sprints · ${mData.avgGwsTotal}/15)`
                                : '—'}
                            </td>
                          </tr>
                          <tr>
                            <td className="py-2.5 px-4 font-sans font-semibold text-slate-300">
                              Daily Priorities Done
                            </td>
                            {weekTrajRows.map(r => (
                              <td key={r.week.id} className="py-2.5 px-4 text-slate-300">
                                {r.tasksTotal > 0 ? `${r.tasksDone}/${r.tasksTotal}` : '—'}
                              </td>
                            ))}
                            <td className="py-2.5 px-4 text-slate-200 font-bold bg-slate-900/60">
                              {mData.dailyTasksTotal > 0
                                ? `${mData.dailyTasksDone}/${mData.dailyTasksTotal}`
                                : '—'}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              );
            })()}

            {/* Monthly Plan Alignment Card */}
            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-xl space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
                <div>
                  <span className="text-[10px] font-extrabold uppercase tracking-widest px-3 py-1 rounded-full bg-purple-500/10 text-purple-300 border border-purple-500/20">
                    Monthly Plan Alignment ({mData.info.label})
                  </span>
                  <h2 className="text-xl font-extrabold text-slate-100 mt-2">
                    Monthly Focus, Notes & Deliverables Audit
                  </h2>
                </div>
                <div className="flex items-center space-x-3">
                  <span className="text-xs font-mono text-purple-300 font-bold">
                    {mData.completedMonthGoals} / {mData.totalMonthGoals} goals done
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('planning');
                      setPlanningSubTab('monthly');
                    }}
                    className="px-3 py-1.5 rounded-xl bg-slate-950 hover:bg-slate-800 text-purple-300 border border-slate-800 text-xs font-bold transition-colors"
                  >
                    Open Monthly Plan →
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-1.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-purple-400 block">
                    Monthly Focus & Main Outcome
                  </span>
                  <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-wrap">
                    {mData.monthPlan.focusTheme || 'Define your Monthly Focus in Planning Hub → Monthly Plan.'}
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-1.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-cyan-400 block">
                    Monthly Strategy & Notes
                  </span>
                  <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-wrap">
                    {mData.monthPlan.notes || 'Define your Monthly Notes in Planning Hub → Monthly Plan.'}
                  </p>
                </div>
              </div>

              {(mData.monthPlan.topFocuses || []).some(f => f.trim()) && (
                <div className="space-y-2">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-purple-400 block">
                    Top 3 Focuses • {mData.info.label}
                  </span>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    {(mData.monthPlan.topFocuses || [])
                      .map((f, idx) => ({ text: f.trim(), idx }))
                      .filter(item => item.text)
                      .map(item => (
                        <div
                          key={item.idx}
                          className="flex items-start space-x-2.5 p-3 rounded-2xl bg-slate-950 border border-purple-500/25"
                        >
                          <span className="w-5 h-5 rounded-md bg-purple-500/15 text-purple-300 border border-purple-500/30 flex items-center justify-center font-mono text-[11px] font-extrabold shrink-0">
                            {item.idx + 1}
                          </span>
                          <span className="text-xs font-semibold text-slate-100 leading-snug">
                            {item.text}
                          </span>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              {mData.monthGoals.length === 0 ? (
                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-xs text-slate-500">
                  No Monthly goals logged for {mData.info.label} yet. Add them in Planning Hub → Monthly Plan.
                </div>
              ) : (
                <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {mData.monthGoals.map(goal => {
                    const isParked = goal.status === 'parked';
                    const hasKpi = Boolean(goal.kpiTarget?.trim() || goal.kpiActual?.trim());
                    const audit = monthOutcomeAudits[goal.id] || {};
                    const isNotDone = !goal.completed && !isParked;
                    return (
                      <div
                        key={goal.id}
                        className={`w-full p-3 rounded-2xl border text-left text-xs space-y-2 transition-colors ${
                          isParked
                            ? 'bg-slate-950/60 border-slate-800/70 text-slate-400 opacity-75'
                            : goal.completed
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                            : 'bg-slate-950 border-rose-500/25 text-slate-200 hover:border-purple-500/40'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => handleToggleMonthlyGoalInReview(goal.id)}
                            className="flex-1 min-w-0 flex items-start space-x-2.5 text-left"
                          >
                            {goal.completed ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                            ) : (
                              <Circle className="w-4 h-4 text-rose-400/80 shrink-0 mt-0.5" />
                            )}
                            <span className="flex-1 flex flex-wrap items-center gap-1.5">
                              <span className={goal.completed ? 'line-through text-slate-400' : ''}>
                                {goal.text}
                              </span>
                              {isParked && (
                                <span className="px-1.5 py-0.5 rounded-md bg-slate-800 text-slate-400 border border-slate-700 text-[10px] font-bold uppercase tracking-wider">
                                  Parked
                                </span>
                              )}
                            </span>
                          </button>

                          {isNotDone && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              {goal.pushedToPeriod ? (
                                <span className="px-1.5 py-0.5 rounded-md bg-rose-500/15 text-rose-300 border border-rose-500/35 text-[10px] font-bold">
                                  Not Done · → {goal.pushedToPeriod}
                                </span>
                              ) : (
                                <>
                                  <span className="px-1.5 py-0.5 rounded-md bg-rose-500/10 text-rose-300 border border-rose-500/25 text-[10px] font-bold">
                                    Not Done
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handlePushMonthlyGoalFromReview(goal)}
                                    className="inline-flex items-center space-x-0.5 px-1.5 py-0.5 rounded-md bg-slate-900 hover:bg-rose-500/15 text-slate-400 hover:text-rose-300 border border-slate-800 hover:border-rose-500/35 text-[10px] font-bold transition-colors"
                                    title={`Push to ${nextMonthKeyRev} & keep marked Not Done in ${selectedMonth}`}
                                  >
                                    <span>{nextMonthKeyRev}</span>
                                    <ArrowRight className="w-2.5 h-2.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>

                        {hasKpi && (
                          <div className="pl-6 flex flex-wrap items-center gap-2 text-[11px]">
                            <span className="text-slate-400">
                              KPI Target:{' '}
                              <span className="font-mono font-semibold text-amber-300">
                                {goal.kpiTarget?.trim() || '—'}
                              </span>
                            </span>
                            <span className="text-slate-600">→</span>
                            <label className="inline-flex items-center space-x-1.5 flex-1 min-w-[140px]">
                              <span className="text-emerald-400 font-bold uppercase text-[10px] tracking-wider shrink-0">
                                Actual:
                              </span>
                              <input
                                type="text"
                                value={goal.kpiActual || ''}
                                onChange={e => handleUpdateMonthlyGoalKpiActual(goal.id, e.target.value)}
                                placeholder="Did we hit it?"
                                className="flex-1 min-w-0 bg-emerald-500/5 border border-emerald-500/30 rounded-lg px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-200 placeholder-slate-600 focus:outline-none focus:border-emerald-400"
                              />
                            </label>
                          </div>
                        )}

                        {isNotDone && (
                          <div className="pl-6 pt-1.5 border-t border-slate-800/70 flex flex-col sm:flex-row sm:items-center gap-1.5">
                            <select
                              value={audit.rootCause || ''}
                              onChange={e =>
                                handleUpdateMonthlyGoalAudit(goal.id, {
                                  rootCause: (e.target.value || undefined) as OutcomeRootCause | undefined
                                })
                              }
                              className={`rounded-lg px-2 py-1 text-[10px] font-bold border focus:outline-none shrink-0 ${
                                audit.rootCause
                                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                                  : 'bg-slate-900 text-rose-300 border-rose-500/30'
                              }`}
                              title="Why wasn't this monthly goal completed?"
                            >
                              <option value="">Why? (Lacked...)</option>
                              {MISS_CAUSE_OPTIONS.map(c => (
                                <option key={c.id} value={c.id}>
                                  {c.label}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              value={audit.note || ''}
                              onChange={e => handleUpdateMonthlyGoalAudit(goal.id, { note: e.target.value })}
                              placeholder="What was missing (skill, time, energy...)?"
                              className="flex-1 min-w-0 bg-slate-900/80 border border-slate-800 focus:border-amber-500/40 rounded-lg px-2 py-1 text-[11px] text-slate-200 placeholder-slate-600 focus:outline-none"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {monthMissRollup.length > 0 && (
                  <div className="p-3.5 rounded-2xl bg-slate-950 border border-rose-500/20 space-y-1.5">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-rose-300 block">
                      Why Plans Didn&apos;t Happen in {mData.info.label} (Monthly + Weekly + Daily Diagnoses)
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {monthMissRollup.map(item => (
                        <span
                          key={item.id}
                          className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold ${item.badgeCls}`}
                        >
                          {item.count}× {item.label}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                </div>
              )}

              {(mData.monthPlan.scoreboard || []).length > 0 && (
                <div className="pt-4 border-t border-slate-800/80">
                  <ScoreboardEditor
                    metrics={mData.monthPlan.scoreboard || []}
                    onChange={next => saveMonthlyPlan({ ...mData.monthPlan, scoreboard: next })}
                    showActual={true}
                    accent="purple"
                    title={`Monthly KPIs Proof Check (${mData.info.label})`}
                    subtitle="Check Actuals once at month-end — did we actually hit the targets?"
                  />
                </div>
              )}
            </div>

            {/* Smaller Time-Scale Reviews Container (Weekly + Daily + GWS) */}
            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-xl space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
                <div>
                  <span className="text-[10px] font-extrabold uppercase tracking-widest text-purple-400">
                    All Contained Smaller-Scale Reviews ({mData.info.label})
                  </span>
                  <h2 className="text-lg font-extrabold text-slate-100 mt-0.5">
                    Weekly Retrospectives, Daily Reviews & GWS Sprints in {mData.info.label}
                  </h2>
                </div>

                <div className="flex items-center space-x-1.5 p-1 rounded-2xl bg-slate-950 border border-slate-800 overflow-x-auto">
                  {(
                    [
                      { id: 'all', label: `All Scales (${mData.weeks.length + mData.days.length + mData.gws.length})` },
                      { id: 'weekly', label: `Weekly (${mData.weeks.length})` },
                      { id: 'daily', label: `Daily (${mData.days.length})` },
                      { id: 'gws', label: `GWS (${mData.gws.length})` }
                    ] as const
                  ).map(tab => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setMonthlyScaleFilter(tab.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                        monthlyScaleFilter === tab.id
                          ? 'bg-purple-500 text-slate-950'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 1. Weekly Reviews in this Month */}
              {(monthlyScaleFilter === 'all' || monthlyScaleFilter === 'weekly') && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-amber-400 flex items-center space-x-1.5">
                      <Target className="w-4 h-4" />
                      <span>1. Weekly Plans & Retrospectives in {mData.info.label} ({mData.weeks.length})</span>
                    </span>
                  </div>

                  {mData.weeks.length === 0 ? (
                    <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-xs text-slate-500">
                      No weekly plans or retrospectives recorded during {mData.info.label}.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {mData.weeks.map(w => (
                        <div key={w.id} className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <span className="font-extrabold text-amber-400 font-mono">
                                Week {w.weekNumber} ({w.startDate} → {w.endDate})
                              </span>
                              <div className="font-bold text-slate-100 mt-0.5">{w.focusTheme || 'No theme set'}</div>
                            </div>
                            <div className="flex items-center space-x-2">
                              <span className="px-2.5 py-1 rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/30 font-mono font-bold">
                                {w.achievedScore}/{w.totalPossibleScore} pts
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  selectWeekGlobal(w.id);
                                  setReviewSubTab('weekly');
                                }}
                                className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800"
                                title="Inspect Week Review"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {w.tasks.length > 0 && (
                            <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800/80 space-y-1">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                                Weekly Deliverables ({w.tasks.filter(t => t.completed).length}/{w.tasks.length} Done):
                              </span>
                              {w.tasks.map(t => {
                                const wAudit = w.outcomeAudits?.[t.id];
                                const wCause = getMissCauseMeta(wAudit?.rootCause);
                                return (
                                  <div key={t.id} className="text-[11px] flex items-center justify-between gap-2 text-slate-300">
                                    <span className={`min-w-0 truncate ${t.completed ? 'line-through text-slate-500' : ''}`}>
                                      {t.completed ? '[x]' : '[ ]'} {t.text}
                                      {!t.completed && t.pushedToPeriod && (
                                        <span className="ml-1.5 text-[10px] font-bold text-rose-300">
                                          (Not Done · → {t.pushedToPeriod})
                                        </span>
                                      )}
                                      {!t.completed && wCause && (
                                        <span className="ml-1.5 text-[10px] font-bold text-amber-300">
                                          [{wCause.shortLabel}]
                                        </span>
                                      )}
                                    </span>
                                    <span className="font-mono text-amber-400 shrink-0">{t.score}pts</span>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {w.winsNotes?.trim() && (
                            <div className="text-[11px] text-slate-300">
                              <strong className="text-emerald-400">Wins & Shipped:</strong> {w.winsNotes.trim()}
                            </div>
                          )}
                          {w.problemsEncountered?.trim() && (
                            <div className="text-[11px] text-slate-300">
                              <strong className="text-orange-400">Problems Encountered:</strong> {w.problemsEncountered.trim()}
                            </div>
                          )}
                          {(w.courseCorrectionNotes || w.reviewNotes)?.trim() && (
                            <div className="text-[11px] text-slate-300">
                              <strong className="text-amber-400">Course Correction:</strong>{' '}
                              {(w.courseCorrectionNotes || w.reviewNotes)!.trim()}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 2. Daily Reviews in this Month */}
              {(monthlyScaleFilter === 'all' || monthlyScaleFilter === 'daily') && (
                <div className="space-y-3 pt-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-blue-400 flex items-center space-x-1.5">
                    <CalendarIcon className="w-4 h-4" />
                    <span>2. Daily Plans & Reviews in {mData.info.label} ({mData.days.length})</span>
                  </span>

                  {mData.days.length === 0 ? (
                    <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-xs text-slate-500">
                      No daily entries or reviews recorded during {mData.info.label}.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-96 overflow-y-auto pr-1">
                      {mData.days.map(d => (
                        <div key={d.date} className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-2 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-mono font-extrabold text-blue-400">{d.date}</span>
                            <div className="flex items-center space-x-2">
                              <span className="font-mono text-[11px] text-slate-300">
                                Tasks: {d.mainTasksCompleted}/{d.mainTasksTotal}
                              </span>
                              <span className="px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-400 border border-amber-500/30 font-mono font-bold text-[11px]">
                                {d.executionScore > 0 ? `${d.executionScore}/10` : 'Unscored'}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  selectDateGlobal(d.date);
                                  setReviewSubTab('daily');
                                }}
                                className="p-1 rounded bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-slate-200"
                                title="Inspect Daily Review"
                              >
                                <ExternalLink className="w-3 h-3" />
                              </button>
                            </div>
                          </div>

                          {d.planNotes?.trim() && (
                            <div className="p-2 rounded-xl bg-slate-900/80 border border-slate-800/80 font-mono text-[11px] text-slate-400 whitespace-pre-wrap">
                              {d.planNotes.trim()}
                            </div>
                          )}
                          {d.problemsEncountered?.trim() && (
                            <div className="text-[11px] text-slate-300">
                              <strong className="text-orange-400">Problems:</strong> {d.problemsEncountered.trim()}
                            </div>
                          )}
                          {d.reviewNotes?.trim() && (
                            <div className="text-[11px] text-slate-300">
                              <strong className="text-emerald-400">Reflexion:</strong> {d.reviewNotes.trim()}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 3. GWS Sprints in this Month */}
              {(monthlyScaleFilter === 'all' || monthlyScaleFilter === 'gws') && (() => {
                const monthGwsAllocation = computeGwsAllocationInRange(
                  gwsSessions,
                  strategyPlans,
                  lifePillars,
                  mData.info.startDate,
                  mData.info.endDate,
                  mData.monthPlan.topFocuses,
                  weeklyPlans,
                  dailyEntries
                );
                return (
                <div className="space-y-3 pt-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-400 flex items-center space-x-1.5">
                    <Timer className="w-4 h-4" />
                    <span>3. GWS Deep Work Sprints in {mData.info.label} ({mData.gws.length})</span>
                  </span>

                  {(monthGwsAllocation.totalSessions > 0 || monthGwsAllocation.neglectedFocuses.length > 0) && (
                    <GwsAllocationCard
                      compact
                      allocation={monthGwsAllocation}
                      title={`${mData.info.label} Deep Work Allocation vs. Top 3 Focuses`}
                    />
                  )}

                  {mData.gws.length === 0 ? (
                    <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-xs text-slate-500">
                      No GWS deep work sprints logged during {mData.info.label}.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-80 overflow-y-auto pr-1">
                      {mData.gws.map(s => (
                        <div key={s.id} className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-100 truncate">{s.taskName}</span>
                            <span className="font-mono text-[11px] text-amber-400 shrink-0">
                              {s.date} • {s.actualMinutes}m • {s.ratings.total}/15
                            </span>
                          </div>
                          {s.reflexions.accomplished && (
                            <p className="text-[11px] text-slate-300">
                              <strong className="text-emerald-400">Done:</strong> {s.reflexions.accomplished}
                            </p>
                          )}
                          {s.reflexions.heldBack && (
                            <p className="text-[11px] text-slate-300">
                              <strong className="text-orange-400">Held Back:</strong> {s.reflexions.heldBack}
                            </p>
                          )}
                          {s.reflexions.improveNext && (
                            <p className="text-[11px] text-slate-300">
                              <strong className="text-amber-400">Improve Next:</strong> {s.reflexions.improveNext}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                );
              })()}
            </div>

            {/* Monthly Synthesis & Course Correction Editor */}
            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-xl space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <span className="text-[10px] font-extrabold uppercase tracking-widest px-3 py-1 rounded-full bg-purple-500/10 text-purple-400 border border-purple-500/20">
                    Monthly Retrospective & Course Correction
                  </span>
                  <h2 className="text-xl font-extrabold text-slate-100 mt-2">
                    Synthesize {mData.info.label}
                  </h2>
                </div>

                {(mData.rolledUpWins.length > 0 || mData.rolledUpCorrections.length > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      upsertMonthlyReview(selectedMonth, {
                        wins: mergeUniqueLines(monthWins, mData.rolledUpWins),
                        courseCorrections: mergeUniqueLines(monthCorrections, mData.rolledUpCorrections)
                      });
                    }}
                    className="px-4 py-2 rounded-2xl bg-purple-500/20 hover:bg-purple-500/30 text-purple-300 border border-purple-500/30 text-xs font-bold transition-all"
                  >
                    + Pull Weekly Wins & Corrections
                  </button>
                )}
              </div>

              <div className="space-y-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                      1. Monthly Wins, Shipped Systems & Major Milestones
                    </label>
                    {mData.rolledUpWins.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          upsertMonthlyReview(selectedMonth, {
                            wins: mergeUniqueLines(monthWins, mData.rolledUpWins)
                          })
                        }
                        className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300"
                      >
                        + Pull Weekly & GWS Wins ({mData.rolledUpWins.length})
                      </button>
                    )}
                  </div>
                  <textarea
                    value={monthWins}
                    onChange={e => upsertMonthlyReview(selectedMonth, { wins: e.target.value })}
                    rows={4}
                    placeholder="What major deliverables, habits, and breakthroughs shipped this month?"
                    className="w-full bg-slate-950 border border-slate-800 focus:border-emerald-500/50 rounded-2xl p-4 text-xs text-slate-200 focus:outline-none leading-relaxed"
                  />
                </div>

                <ProblemLoggerPanel
                  mode="review"
                  title="2. Problems Encountered & Systemic Bottlenecks"
                  subtitle={`All problems logged across GWS, Daily, Weekly, and Monthly reviews during ${mData.info.label} (${mData.info.startDate} → ${mData.info.endDate}).`}
                  sourceType="monthly"
                  date={mData.info.endDate}
                  sourceRef={selectedMonth}
                  dateRange={{ startDate: mData.info.startDate, endDate: mData.info.endDate }}
                  targetWeekId={selectedWeekId}
                />

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold uppercase tracking-wider text-amber-400">
                      3. Monthly Course Correction & Next Month Focus
                    </label>
                    {mData.rolledUpCorrections.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          upsertMonthlyReview(selectedMonth, {
                            courseCorrections: mergeUniqueLines(monthCorrections, mData.rolledUpCorrections)
                          })
                        }
                        className="text-[11px] font-bold text-amber-400 hover:text-amber-300"
                      >
                        + Pull Weekly & Daily Course Corrections ({mData.rolledUpCorrections.length})
                      </button>
                    )}
                  </div>
                  <textarea
                    value={monthCorrections}
                    onChange={e => upsertMonthlyReview(selectedMonth, { courseCorrections: e.target.value })}
                    rows={4}
                    placeholder="What structural adjustments, systems, or rule changes will you lock in for next month?"
                    className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500/50 rounded-2xl p-4 text-xs text-slate-200 focus:outline-none leading-relaxed"
                  />
                </div>

                {/* Direct Close-the-Loop Write -> Next Month Plan */}
                {(() => {
                  const nextMonthKey = shiftMonthKey(selectedMonth, 1);
                  const nextMonthInfo = getMonthInfo(nextMonthKey);
                  const nextMonthPlan = getMonthlyPlan(nextMonthKey);
                  const unfinishedMonthGoals = mData.monthGoals.filter(
                    g =>
                      !g.completed &&
                      !nextMonthPlan.tasks.some(
                        nt => nt.text.trim().toLowerCase() === g.text.trim().toLowerCase()
                      )
                  );

                  const handleCarryMonthGoal = (goal: typeof unfinishedMonthGoals[number]) => {
                    saveMonthlyPlan({
                      ...nextMonthPlan,
                      tasks: [
                        ...nextMonthPlan.tasks,
                        {
                          id: `mgoal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                          text: goal.text,
                          completed: false,
                          ...(goal.quarterlyTaskId ? { quarterlyTaskId: goal.quarterlyTaskId } : {}),
                          ...(goal.yearlyTaskId ? { yearlyTaskId: goal.yearlyTaskId } : {}),
                          ...(goal.strategyPlanId ? { strategyPlanId: goal.strategyPlanId } : {}),
                          ...(goal.strategyStageId ? { strategyStageId: goal.strategyStageId } : {}),
                          ...(goal.strategyGoalId ? { strategyGoalId: goal.strategyGoalId } : {}),
                          ...(goal.sourceLabel ? { sourceLabel: goal.sourceLabel } : {})
                        }
                      ]
                    });
                  };

                  const handleAddNextMonthGoal = (e: React.FormEvent) => {
                    e.preventDefault();
                    const trimmed = nextMonthGoalDraft.trim();
                    if (!trimmed) return;
                    saveMonthlyPlan({
                      ...nextMonthPlan,
                      tasks: [
                        ...nextMonthPlan.tasks,
                        {
                          id: `mgoal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                          text: trimmed,
                          completed: false
                        }
                      ]
                    });
                    setNextMonthGoalDraft('');
                  };

                  return (
                    <div className="p-4 sm:p-5 rounded-2xl bg-slate-950 border border-purple-500/25 space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-extrabold uppercase tracking-wider text-purple-400">
                          Close the Loop → Direct Write to {nextMonthInfo.label} Plan
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTab('planning');
                            setPlanningSubTab('monthly');
                          }}
                          className="text-[11px] font-bold text-slate-400 hover:text-purple-300"
                        >
                          Open Monthly Plan →
                        </button>
                      </div>

                      <input
                        type="text"
                        value={nextMonthPlan.focusTheme}
                        onChange={e =>
                          saveMonthlyPlan({ ...nextMonthPlan, focusTheme: e.target.value })
                        }
                        placeholder={`Set ${nextMonthInfo.label} Singular Outcome / Focus Theme...`}
                        className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs font-semibold text-amber-300 placeholder-slate-600 focus:outline-none focus:border-purple-500/40"
                      />

                      <TopFocusesEditor
                        compact
                        focuses={nextMonthPlan.topFocuses}
                        onChange={next => saveMonthlyPlan({ ...nextMonthPlan, topFocuses: next })}
                        accent="purple"
                        title={`Top 3 Focuses • ${nextMonthInfo.label}`}
                      />

                      {unfinishedMonthGoals.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mr-1">
                            Carry Unfinished to {nextMonthInfo.monthKey}:
                          </span>
                          {unfinishedMonthGoals.map(g => (
                            <button
                              key={g.id}
                              type="button"
                              onClick={() => handleCarryMonthGoal(g)}
                              className="px-2.5 py-1 rounded-xl bg-slate-900 hover:bg-purple-500/15 text-slate-300 hover:text-purple-200 border border-slate-800 hover:border-purple-500/35 font-medium transition-colors"
                            >
                              + {g.text}
                            </button>
                          ))}
                        </div>
                      )}

                      {nextMonthPlan.tasks.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {nextMonthPlan.tasks.map(nt => (
                            <span
                              key={nt.id}
                              className="px-2.5 py-1 rounded-xl bg-emerald-500/10 text-emerald-200 border border-emerald-500/25 text-[11px] font-semibold"
                            >
                              ✓ {nt.text}
                            </span>
                          ))}
                        </div>
                      )}

                      <form onSubmit={handleAddNextMonthGoal} className="flex gap-2">
                        <input
                          type="text"
                          value={nextMonthGoalDraft}
                          onChange={e => setNextMonthGoalDraft(e.target.value)}
                          placeholder={`Commit a goal directly into ${nextMonthInfo.label}...`}
                          className="flex-1 bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder-slate-600 focus:outline-none focus:border-purple-500/40"
                        />
                        <button
                          type="submit"
                          disabled={!nextMonthGoalDraft.trim()}
                          className="px-3.5 py-2 rounded-xl bg-purple-500/20 hover:bg-purple-500/30 disabled:opacity-40 text-purple-200 border border-purple-500/30 text-xs font-bold"
                        >
                          + {nextMonthInfo.monthKey}
                        </button>
                      </form>
                    </div>
                  );
                })()}

                <div className="flex items-center justify-between pt-2 border-t border-slate-800 text-xs text-slate-400">
                  <span>Autosaved to Review Vault & included in {mData.info.quarterKey} Quarterly Review</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedQuarter(mData.info.quarterKey);
                      setReviewSubTab('quarterly');
                    }}
                    className="text-cyan-400 hover:text-cyan-300 font-bold"
                  >
                    View in {mData.info.quarterKey} Quarterly Review →
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* SUB-TAB 5: QUARTERLY REVIEW (5-STAGE 90-DAY STRATEGIC CONTROL LOOP)       */}
      {/* ========================================================================= */}
      {reviewSubTab === 'quarterly' && (
        <Suspense fallback={<ReviewSubViewFallback />}>
          <MacroReviewView
            mode="quarterly"
            periodKey={selectedQuarter}
            setPeriodKey={setSelectedQuarter}
            allKnownPeriods={allKnownQuarters}
            quarterData={compileQuarterData(selectedQuarter)}
            prevSavedReview={getSavedQuarterlyReview(shiftQuarterKey(selectedQuarter, -1))}
            onUpsertReview={upsertQuarterlyReview}
            onOpenMonth={mKey => {
              setSelectedMonth(mKey);
              setReviewSubTab('monthly');
            }}
            onOpenQuarter={qKey => {
              setSelectedQuarter(qKey);
              setReviewSubTab('quarterly');
            }}
            onOpenWeek={weekId => {
              selectWeekGlobal(weekId);
              setReviewSubTab('weekly');
            }}
            onOpenVault={() => setReviewSubTab('vault')}
          />
        </Suspense>
      )}

      {/* ========================================================================= */}
      {/* SUB-TAB 6: YEARLY REVIEW (5-STAGE 12-MONTH EXECUTIVE CONTROL LOOP)        */}
      {/* ========================================================================= */}
      {reviewSubTab === 'yearly' && (
        <Suspense fallback={<ReviewSubViewFallback />}>
          <MacroReviewView
            mode="yearly"
            periodKey={selectedYear}
            setPeriodKey={setSelectedYear}
            allKnownPeriods={allKnownYears}
            yearData={compileYearData(selectedYear)}
            prevSavedReview={getSavedYearlyReview(shiftYearKey(selectedYear, -1))}
            onUpsertReview={upsertYearlyReview}
            onOpenMonth={mKey => {
              setSelectedMonth(mKey);
              setReviewSubTab('monthly');
            }}
            onOpenQuarter={qKey => {
              setSelectedQuarter(qKey);
              setReviewSubTab('quarterly');
            }}
            onOpenWeek={weekId => {
              selectWeekGlobal(weekId);
              setReviewSubTab('weekly');
            }}
            onOpenVault={() => setReviewSubTab('vault')}
          />
        </Suspense>
      )}

      {/* ========================================================================= */}
      {/* GLOBAL CREATE REVIEW MODAL (Unambiguous, Prominent Creation Center)        */}
      {/* ========================================================================= */}
      {showCreateReviewModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/80 backdrop-blur-md p-3 sm:p-6 flex justify-center items-start">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-xl p-6 sm:p-8 shadow-2xl space-y-6 relative my-4 sm:my-8 max-h-[92vh] overflow-y-auto">
            
            <button
              onClick={() => setShowCreateReviewModal(false)}
              className="absolute top-6 right-6 p-2 rounded-xl bg-slate-950 text-slate-400 hover:text-slate-100"
            >
              <X className="w-5 h-5" />
            </button>

            <div>
              <div className="flex items-center space-x-2 text-xs font-bold uppercase tracking-wider text-amber-400">
                <FilePlus className="w-4 h-4" />
                <span>Create New Review</span>
              </div>
              <h2 className="text-xl font-extrabold text-slate-100 mt-1">
                What review would you like to create?
              </h2>
            </div>

            {/* Type selector (filtered by systemLevel) */}
            <div className="flex flex-wrap gap-1.5 p-1 rounded-2xl bg-slate-950 border border-slate-800">
              {caps.yearlyReview && (
                <button
                  type="button"
                  onClick={() => setCreateReviewType('yearly')}
                  className={`flex-1 min-w-[70px] py-2 rounded-xl text-[11px] font-bold transition-all ${
                    createReviewType === 'yearly'
                      ? 'bg-rose-500 text-slate-950 shadow-md shadow-rose-500/20'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Yearly
                </button>
              )}
              {caps.quarterlyReview && (
                <button
                  type="button"
                  onClick={() => setCreateReviewType('quarterly')}
                  className={`flex-1 min-w-[70px] py-2 rounded-xl text-[11px] font-bold transition-all ${
                    createReviewType === 'quarterly'
                      ? 'bg-cyan-500 text-slate-950 shadow-md shadow-cyan-500/20'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Quarterly
                </button>
              )}
              {caps.monthlyReview && (
                <button
                  type="button"
                  onClick={() => setCreateReviewType('monthly')}
                  className={`flex-1 min-w-[70px] py-2 rounded-xl text-[11px] font-bold transition-all ${
                    createReviewType === 'monthly'
                      ? 'bg-purple-500 text-slate-950 shadow-md shadow-purple-500/20'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Monthly
                </button>
              )}
              {caps.weeklyReview && (
                <button
                  type="button"
                  onClick={() => setCreateReviewType('weekly')}
                  className={`flex-1 min-w-[70px] py-2 rounded-xl text-[11px] font-bold transition-all ${
                    createReviewType === 'weekly'
                      ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Weekly
                </button>
              )}
              <button
                type="button"
                onClick={() => setCreateReviewType('daily')}
                className={`flex-1 min-w-[70px] py-2 rounded-xl text-[11px] font-bold transition-all ${
                  createReviewType === 'daily'
                    ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Daily
              </button>
              {caps.gwsReview && (
                <button
                  type="button"
                  onClick={() => setCreateReviewType('gws')}
                  className={`flex-1 min-w-[70px] py-2 rounded-xl text-[11px] font-bold transition-all ${
                    createReviewType === 'gws'
                      ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  GWS
                </button>
              )}
            </div>

            {/* FORM 00: YEARLY REVIEW CREATION */}
            {createReviewType === 'yearly' && (
              <div className="space-y-4">
                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-400">Select Year</label>
                  <select
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-slate-200 focus:outline-none"
                  >
                    {allKnownYears.map(yKey => (
                      <option key={yKey} value={yKey}>
                        {getYearInfo(yKey).label}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="text-xs text-slate-400">
                  Opens the 5-stage Yearly Executive Control Loop: Annual Reality Scoreboard, Q1–Q4 Trajectory, Habit Durability, Roadmaps Portfolio, Custom Life Pillars, and Next Year Plan architecture for {getYearInfo(selectedYear).label}.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setShowCreateReviewModal(false);
                    setReviewSubTab('yearly');
                  }}
                  className="w-full py-3.5 rounded-xl bg-gradient-to-r from-rose-500 to-rose-600 hover:from-rose-400 hover:to-rose-500 text-slate-950 font-bold text-sm tracking-wide shadow-lg shadow-rose-500/20"
                >
                  Open {getYearInfo(selectedYear).label} Yearly Review →
                </button>
              </div>
            )}

            {/* FORM 0A: QUARTERLY REVIEW CREATION */}
            {createReviewType === 'quarterly' && (
              <div className="space-y-4">
                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-400">Select Quarter</label>
                  <select
                    value={selectedQuarter}
                    onChange={(e) => setSelectedQuarter(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-slate-200 focus:outline-none"
                  >
                    {allKnownQuarters.map(qKey => (
                      <option key={qKey} value={qKey}>
                        {getQuarterInfo(qKey).label}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="text-xs text-slate-400">
                  Opens the 5-stage 90-Day Strategic Control Loop: Contract Audit &amp; Real-World Scoreboard, Month-by-Month Trajectory, Habit Durability, Roadmaps Audit, Custom Life Pillars, and Next Quarter Plan design for {getQuarterInfo(selectedQuarter).label}.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setShowCreateReviewModal(false);
                    setReviewSubTab('quarterly');
                  }}
                  className="w-full py-3.5 rounded-xl bg-gradient-to-r from-cyan-500 to-cyan-600 hover:from-cyan-400 hover:to-cyan-500 text-slate-950 font-bold text-sm tracking-wide shadow-lg shadow-cyan-500/20"
                >
                  Open {getQuarterInfo(selectedQuarter).label} Quarterly Review →
                </button>
              </div>
            )}

            {/* FORM 0B: MONTHLY REVIEW CREATION */}
            {createReviewType === 'monthly' && (
              <div className="space-y-4">
                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-400">Select Month</label>
                  <select
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-slate-200 focus:outline-none"
                  >
                    {allKnownMonths.map(mKey => (
                      <option key={mKey} value={mKey}>
                        {getMonthInfo(mKey).label} ({mKey})
                      </option>
                    ))}
                  </select>
                </div>
                <p className="text-xs text-slate-400">
                  Opens the full Monthly Multi-Scale Review containing all Weekly, Daily, and GWS data for {getMonthInfo(selectedMonth).label}.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setShowCreateReviewModal(false);
                    setReviewSubTab('monthly');
                  }}
                  className="w-full py-3.5 rounded-xl bg-gradient-to-r from-purple-500 to-purple-600 hover:from-purple-400 hover:to-purple-500 text-slate-950 font-bold text-sm tracking-wide shadow-lg shadow-purple-500/20"
                >
                  Open {getMonthInfo(selectedMonth).label} Review & Rollup →
                </button>
              </div>
            )}

            {/* FORM 1: WEEKLY REVIEW CREATION */}
            {createReviewType === 'weekly' && (
              <form onSubmit={handleSaveWeeklyReview} className="space-y-4">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold uppercase tracking-wider text-slate-400">Select Week to Review</label>
                    <button
                      type="button"
                      onClick={() => setShowNewWeekForm(true)}
                      className="text-amber-400 hover:text-amber-300 text-xs font-semibold"
                    >
                      + Create Brand New Week
                    </button>
                  </div>
                  <select
                    value={reviewTargetWeekId}
                    onChange={(e) => setReviewTargetWeekId(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-slate-200 focus:outline-none"
                  >
                    {Object.values(weeklyPlans).map(p => (
                      <option key={p.id} value={p.id}>
                        Week {p.weekNumber}: {p.focusTheme} ({p.achievedScore}/{p.totalPossibleScore} pts)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-400">Review Title</label>
                  <input
                    type="text"
                    value={reviewTitle}
                    onChange={(e) => setReviewTitle(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-slate-100 focus:outline-none"
                    required
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase tracking-wider text-emerald-400">1. Wins & What Shipped</label>
                  <textarea
                    value={winsText}
                    onChange={(e) => setWinsText(e.target.value)}
                    placeholder="Milestones achieved, systems shipped..."
                    rows={2}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-slate-200 focus:outline-none resize-none"
                  />
                </div>

                <ProblemLoggerPanel
                  mode="compact"
                  title="2. Problems Encountered & Bottlenecks"
                  sourceType="weekly"
                  date={targetPlanForReview.endDate}
                  sourceRef={targetPlanForReview.id}
                  dateRange={{
                    startDate: targetPlanForReview.startDate,
                    endDate: targetPlanForReview.endDate
                  }}
                  targetWeekId={targetPlanForReview.id}
                  draftText={blockersText}
                  onDraftTextChange={setBlockersText}
                  draftCategory={modalProblemCategory}
                  onDraftCategoryChange={setModalProblemCategory}
                  draftTags={modalProblemTags}
                  onDraftTagsChange={setModalProblemTags}
                />

                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase tracking-wider text-amber-400">3. Specific Course Corrections</label>
                  <textarea
                    value={courseCorrectionsText}
                    onChange={(e) => setCourseCorrectionsText(e.target.value)}
                    placeholder="What needs to happen? What to learn? What systems/tools to buy?"
                    rows={3}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-slate-200 focus:outline-none resize-none"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full py-3.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-sm tracking-wide shadow-lg shadow-amber-500/20"
                >
                  Save Weekly Review to Vault
                </button>
              </form>
            )}

            {/* FORM 2: DAILY REVIEW CREATION */}
            {createReviewType === 'daily' && (
              <form onSubmit={handleSaveDailyReviewModal} className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-bold uppercase tracking-wider text-slate-400">Target Date</label>
                    <input
                      type="date"
                      value={modalDailyDate}
                      onChange={(e) => setModalDailyDate(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs text-slate-200 focus:outline-none"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold uppercase tracking-wider text-slate-400">Execution Score (1–10)</label>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={modalDailyScore}
                      onChange={(e) => setModalDailyScore(parseInt(e.target.value) || 1)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs text-amber-400 font-bold focus:outline-none font-mono"
                      required
                    />
                  </div>
                </div>

                <ProblemLoggerPanel
                  mode="compact"
                  title="1. Problems Encountered & Bottlenecks"
                  sourceType="daily"
                  date={modalDailyDate}
                  sourceRef={modalDailyDate}
                  targetWeekId={selectedWeekId}
                  draftText={modalDailyProblems}
                  onDraftTextChange={setModalDailyProblems}
                  draftCategory={modalProblemCategory}
                  onDraftCategoryChange={setModalProblemCategory}
                  draftTags={modalProblemTags}
                  onDraftTagsChange={setModalProblemTags}
                />

                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase tracking-wider text-emerald-400">2. Daily Reflexions & Course Correction</label>
                  <textarea
                    value={modalDailyNotes}
                    onChange={(e) => setModalDailyNotes(e.target.value)}
                    placeholder="Reflect on how today unfolded. What will you adjust tomorrow?"
                    rows={3}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-slate-200 focus:outline-none resize-none"
                    required
                  />
                </div>

                <button
                  type="submit"
                  className="w-full py-3.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-sm tracking-wide shadow-lg shadow-amber-500/20"
                >
                  Save Daily Review to Vault
                </button>
              </form>
            )}

            {/* FORM 3: GWS SPRINT REFLEXION CREATION */}
            {createReviewType === 'gws' && (
              <form onSubmit={handleSaveGwsModal} className="space-y-4">
                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-400">Sprint Task Name</label>
                  <input
                    type="text"
                    value={modalGwsTask}
                    onChange={(e) => setModalGwsTask(e.target.value)}
                    placeholder="e.g. Discord onboarding test run"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs text-slate-100 focus:outline-none"
                    required
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400 font-medium">Planned Time (min)</label>
                    <input
                      type="number"
                      value={modalGwsPlanned}
                      onChange={(e) => setModalGwsPlanned(parseInt(e.target.value) || 0)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2 text-xs text-slate-200 focus:outline-none font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400 font-medium">Actual Time (min)</label>
                    <input
                      type="number"
                      value={modalGwsActual}
                      onChange={(e) => setModalGwsActual(parseInt(e.target.value) || 0)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2 text-xs text-slate-200 focus:outline-none font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <span className="text-[11px] text-slate-400 block">Focus (1-5)</span>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={modalGwsFocus}
                      onChange={(e) => setModalGwsFocus(parseInt(e.target.value) || 1)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl p-1.5 text-center text-xs font-bold text-amber-400"
                    />
                  </div>
                  <div className="space-y-1">
                    <span className="text-[11px] text-slate-400 block">Execution (1-5)</span>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={modalGwsExecution}
                      onChange={(e) => setModalGwsExecution(parseInt(e.target.value) || 1)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl p-1.5 text-center text-xs font-bold text-amber-400"
                    />
                  </div>
                  <div className="space-y-1">
                    <span className="text-[11px] text-slate-400 block">Output (1-5)</span>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={modalGwsOutput}
                      onChange={(e) => setModalGwsOutput(parseInt(e.target.value) || 1)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl p-1.5 text-center text-xs font-bold text-amber-400"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs text-slate-400 font-medium">1. What did I accomplish?</label>
                  <input
                    type="text"
                    value={modalGwsAccomplished}
                    onChange={(e) => setModalGwsAccomplished(e.target.value)}
                    placeholder="Milestones or code shipped..."
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2 text-xs text-slate-200 focus:outline-none"
                  />
                </div>

                <ProblemLoggerPanel
                  mode="compact"
                  title="2. What held me back? (Log Problem)"
                  sourceType="gws"
                  date={selectedDate}
                  sourceRef={modalGwsTask.trim() || 'GWS Sprint'}
                  targetWeekId={selectedWeekId}
                  draftText={modalGwsHeldBack}
                  onDraftTextChange={setModalGwsHeldBack}
                  draftCategory={modalProblemCategory}
                  onDraftCategoryChange={setModalProblemCategory}
                  draftTags={modalProblemTags}
                  onDraftTagsChange={setModalProblemTags}
                />

                <div className="space-y-1">
                  <label className="text-xs text-slate-400 font-medium">3. What will I improve next session?</label>
                  <input
                    type="text"
                    value={modalGwsImproveNext}
                    onChange={(e) => setModalGwsImproveNext(e.target.value)}
                    placeholder="Actionable correction..."
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2 text-xs text-slate-200 focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full py-3.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-sm tracking-wide shadow-lg shadow-amber-500/20"
                >
                  Record Sprint Reflexion to Vault
                </button>
              </form>
            )}

          </div>
        </div>
      )}

    </div>
  );
};
