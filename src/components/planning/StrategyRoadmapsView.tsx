import React, { useState, useEffect, useRef } from 'react';
import {
  useStorage,
  findBestWeeklyPlanForDate,
  computeWeeklyAchievedScore
} from '../../context/StorageContext';
import {
  ParkReasonTag,
  StrategyPlan,
  StrategyPlanPriority,
  StrategyProximalGoal,
  StrategySectionMode,
  StrategyStage,
  StrategyStepBranch
} from '../../types/schema';
import { getQuarterKeyForDate } from '../../lib/macroAnalytics';
import {
  STRATEGY_PRIORITIES,
  STRATEGY_PRIORITY_META,
  getActiveStageForPlan,
  getWeeklyGoalsAssignedToRoadmap,
  isActiveStrategyPlan,
  isPossibleStrategyPlan,
  isRoadmapItemInTaskList,
  isRoadmapItemInWeeklyPlan,
  pullRoadmapItemIntoTaskList,
  pullRoadmapItemIntoWeeklyPlan,
  sortStrategyPlansByPriority
} from '../../lib/planHierarchy';
import { PARK_REASON_META } from '../../lib/energyAnalytics';
import { ProblemLoggerPanel } from '../problems/ProblemLoggerPanel';
import { DictateButton, ReadAloudButton, VoiceLangToggle } from '../common/VoiceControls';
import {
  BookOpen,
  Plus,
  Trash2,
  Copy,
  Check,
  CheckCircle2,
  Circle,
  ArrowUp,
  ArrowDown,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ArrowDownToLine,
  FileText,
  Flag,
  GitBranch,
  GitMerge,
  List,
  ListOrdered,
  PenTool,
  Sparkles,
  ArrowUpRight,
  Zap,
  Ban,
  Archive,
  CornerDownRight
} from 'lucide-react';

const POSSIBLE_BOARD_ID = '__possible_roadmaps__';

const BRANCH_ACCENTS = [
  {
    border: 'border-l-cyan-400/80',
    badge: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35',
    num: 'bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35'
  },
  {
    border: 'border-l-violet-400/80',
    badge: 'bg-violet-500/15 text-violet-300 border-violet-500/35',
    num: 'bg-violet-500/15 hover:bg-violet-500/25 text-violet-300 border border-violet-500/35'
  },
  {
    border: 'border-l-amber-400/80',
    badge: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
    num: 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35'
  },
  {
    border: 'border-l-emerald-400/80',
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
    num: 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35'
  },
  {
    border: 'border-l-sky-400/80',
    badge: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
    num: 'bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/35'
  }
];

const resolveSectionMode = (stage: StrategyStage): StrategySectionMode => {
  if (stage.mode) return stage.mode;
  if (stage.notesBody?.trim() && stage.proximalGoals.length === 0) return 'notes';
  // Legacy Stage 0/1/2 plans with gate criteria default to chronological steps; otherwise unordered actions
  if (/^stage\s+\d+/i.test(stage.title) || stage.gateCriterion?.trim()) return 'steps';
  return 'actions';
};

const isGoalEffectivelyDone = (goal: StrategyProximalGoal): boolean => {
  if (goal.completed) return true;
  const branches = goal.branches || [];
  if (branches.length === 0) return false;
  const totalBranchItems = branches.reduce((acc, b) => acc + (b.items || []).length, 0);
  if (totalBranchItems === 0) return false;
  const doneBranchItems = branches.reduce(
    (acc, b) => acc + (b.items || []).filter(i => i.completed).length,
    0
  );
  return doneBranchItems === totalBranchItems;
};

const getStageProgress = (stage: StrategyStage): { done: number; total: number } => {
  let done = 0;
  let total = 0;
  stage.proximalGoals.forEach(g => {
    const branches = g.branches || [];
    const branchItems = branches.flatMap(b => b.items || []);
    if (branchItems.length > 0) {
      total += branchItems.length;
      done += branchItems.filter(i => i.completed).length;
    } else {
      total += 1;
      if (g.completed) done += 1;
    }
  });
  return { done, total };
};

const getPlanProgress = (plan: StrategyPlan): { done: number; total: number; pct: number } => {
  let done = 0;
  let total = 0;
  plan.stages.forEach(st => {
    if (resolveSectionMode(st) === 'notes') return;
    const p = getStageProgress(st);
    done += p.done;
    total += p.total;
  });
  return { done, total, pct: total > 0 ? Math.round((done / total) * 100) : 0 };
};

const countPlanPaperItems = (plan: StrategyPlan): number => {
  let count = 0;
  plan.stages.forEach(st => {
    if (resolveSectionMode(st) === 'notes') count += 1;
    st.proximalGoals.forEach(g => {
      if (g.needsPaper) count += 1;
      (g.subSteps || []).forEach(sub => {
        if (sub.needsPaper) count += 1;
      });
      (g.branches || []).forEach(br => {
        if (br.needsPaper) count += 1;
        (br.items || []).forEach(it => {
          if (it.needsPaper) count += 1;
        });
      });
    });
  });
  return count;
};

const createEmptySection = (mode: StrategySectionMode, count: number): StrategyStage => ({
  id: `stg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  title:
    mode === 'actions'
      ? count === 0
        ? 'Actions Toward Outcome'
        : `Action Cluster ${count + 1}`
      : mode === 'steps'
      ? count === 0
        ? 'Chronological Steps'
        : `Step Sequence ${count + 1}`
      : 'Must Brainstorm on Paper',
  mode,
  notesBody: '',
  systemState: '',
  proximalGoals: [],
  whatItLooksLike: '',
  notPossibleUntil: '',
  dayInALife: '',
  gateCriterion: '',
  gatePassed: false
});

const createDefaultStages = (base: number): StrategyStage[] => [
  {
    id: `stg_${base}_0`,
    title: 'Actions Toward Outcome',
    mode: 'actions',
    notesBody: '',
    systemState: '',
    proximalGoals: [],
    whatItLooksLike: '',
    notPossibleUntil: '',
    dayInALife: '',
    gateCriterion: '',
    gatePassed: false
  }
];

const createNewPlanTemplate = (count: number): StrategyPlan => {
  const now = new Date().toISOString();
  const base = Date.now();
  return {
    id: `plan_${base}_${Math.random().toString(36).slice(2, 6)}`,
    title: count === 0 ? 'Master Project Plan' : `New Project Plan ${count + 1}`,
    targetOutcome: '',
    description: '',
    priority: count === 0 ? 1 : 2,
    status: 'active',
    createdAt: now,
    updatedAt: now,
    stages: createDefaultStages(base)
  };
};

export const StrategyRoadmapsView: React.FC = () => {
  const {
    strategyPlans,
    saveStrategyPlan,
    deleteStrategyPlan,
    todayDate,
    selectedDate,
    weeklyPlans,
    selectedWeekId,
    saveWeeklyPlan,
    setSelectedWeekId,
    getMonthlyPlan,
    saveMonthlyPlan,
    getQuarterlyPlan,
    saveQuarterlyPlan,
    setPlanningSubTab
  } = useStorage();

  const activePlans = sortStrategyPlansByPriority(strategyPlans.filter(isActiveStrategyPlan));
  const possiblePlans = sortStrategyPlansByPriority(strategyPlans.filter(isPossibleStrategyPlan));
  const promotablePlans = possiblePlans.filter(p => p.status === 'possible');
  const shelvedPlans = possiblePlans.filter(p => p.status === 'not_pursuing');

  const [selectedPlanId, setSelectedPlanId] = useState<string>(() => {
    const firstActive = sortStrategyPlansByPriority(strategyPlans.filter(isActiveStrategyPlan))[0];
    if (firstActive) return firstActive.id;
    if (strategyPlans.some(isPossibleStrategyPlan)) return POSSIBLE_BOARD_ID;
    return '';
  });
  const [possibleFilter, setPossibleFilter] = useState<'all' | 'possible' | 'not_pursuing'>('all');
  const [newPossibleTitle, setNewPossibleTitle] = useState('');
  const [newPossibleStatus, setNewPossibleStatus] = useState<'possible' | 'not_pursuing'>('possible');
  const [newPossiblePriority, setNewPossiblePriority] = useState<StrategyPlanPriority>(2);
  const [newPossibleActivation, setNewPossibleActivation] = useState('');
  const [newPossibleDescription, setNewPossibleDescription] = useState('');
  const [highlightedPossibleId, setHighlightedPossibleId] = useState<string | null>(null);
  const [copiedPossibleMd, setCopiedPossibleMd] = useState(false);
  const [editingActiveParam, setEditingActiveParam] = useState(false);
  const newPossibleInputRef = useRef<HTMLInputElement | null>(null);

  const [collapsedStageIds, setCollapsedStageIds] = useState<Record<string, boolean>>({});
  const [openDetailsStageIds, setOpenDetailsStageIds] = useState<Record<string, boolean>>({});
  const [collapsedGoalIds, setCollapsedGoalIds] = useState<Record<string, boolean>>({});
  const [collapsedBranchIds, setCollapsedBranchIds] = useState<Record<string, boolean>>({});
  const [goalDrafts, setGoalDrafts] = useState<Record<string, string>>({});
  const [subGoalDrafts, setSubGoalDrafts] = useState<Record<string, string>>({});
  const [branchItemDrafts, setBranchItemDrafts] = useState<Record<string, string>>({});
  const [openSubDraftKey, setOpenSubDraftKey] = useState<Record<string, boolean>>({});
  const [openPaperNoteIds, setOpenPaperNoteIds] = useState<Record<string, boolean>>({});
  const [copiedPaperList, setCopiedPaperList] = useState(false);
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);
  const [pullTargetWeekId, setPullTargetWeekId] = useState<string>('');
  const [pullTargetGoalByWeekPlan, setPullTargetGoalByWeekPlan] = useState<Record<string, string>>({});
  const [pullNotice, setPullNotice] = useState<string | null>(null);
  const [showPivotDrawer, setShowPivotDrawer] = useState(false);
  const [pivotTag, setPivotTag] = useState<ParkReasonTag>('reality_shift');
  const [pivotNote, setPivotNote] = useState('');
  const [pivotPauseStatus, setPivotPauseStatus] = useState(false);

  const isViewingPossibleBoard = selectedPlanId === POSSIBLE_BOARD_ID;

  useEffect(() => {
    if (selectedPlanId === POSSIBLE_BOARD_ID) return;
    if (activePlans.length === 0) {
      if (possiblePlans.length > 0) {
        setSelectedPlanId(POSSIBLE_BOARD_ID);
      } else {
        setSelectedPlanId('');
      }
    } else if (!activePlans.some(p => p.id === selectedPlanId)) {
      setSelectedPlanId(activePlans[0].id);
    }
  }, [strategyPlans, selectedPlanId]);

  const activePlan = isViewingPossibleBoard
    ? null
    : activePlans.find(p => p.id === selectedPlanId) || activePlans[0] || null;
  const sortedWeeklyPlans = Object.values(weeklyPlans).sort((a, b) => a.weekNumber - b.weekNumber);
  const defaultWeeklyPlan =
    findBestWeeklyPlanForDate(selectedDate, weeklyPlans, selectedWeekId) ||
    weeklyPlans[selectedWeekId] ||
    sortedWeeklyPlans[sortedWeeklyPlans.length - 1];
  const activeWeeklyPlan =
    (pullTargetWeekId && weeklyPlans[pullTargetWeekId]) || defaultWeeklyPlan;
  const activeMonthKey = selectedDate.slice(0, 7);
  const activeQuarterKey = getQuarterKeyForDate(selectedDate);
  const activeMonthPlan = getMonthlyPlan(activeMonthKey);
  const activeQuarterPlan = getQuarterlyPlan(activeQuarterKey);

  const handleCreatePlan = () => {
    const newPlan = createNewPlanTemplate(activePlans.length);
    saveStrategyPlan(newPlan);
    setSelectedPlanId(newPlan.id);
  };

  const handleOpenPossibleBoard = (focusInput = false, presetStatus?: 'possible' | 'not_pursuing') => {
    setSelectedPlanId(POSSIBLE_BOARD_ID);
    if (presetStatus) setNewPossibleStatus(presetStatus);
    if (focusInput) {
      setTimeout(() => {
        newPossibleInputRef.current?.focus();
      }, 40);
    }
  };

  const handleJumpToPossibleCard = (planId: string) => {
    setSelectedPlanId(POSSIBLE_BOARD_ID);
    setPossibleFilter('all');
    setHighlightedPossibleId(planId);
    setTimeout(() => {
      document.getElementById(`possible_roadmap_${planId}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center'
      });
    }, 60);
    setTimeout(() => {
      setHighlightedPossibleId(prev => (prev === planId ? null : prev));
    }, 2200);
  };

  const handleAddPossiblePlan = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newPossibleTitle.trim();
    if (!title) return;
    const now = new Date().toISOString();
    const newPlan: StrategyPlan = {
      id: `plan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title,
      description: newPossibleDescription.trim(),
      activationCondition: newPossibleActivation.trim(),
      priority: newPossiblePriority,
      status: newPossibleStatus,
      stages: [],
      createdAt: now,
      updatedAt: now
    };
    saveStrategyPlan(newPlan);
    setNewPossibleTitle('');
    setNewPossibleActivation('');
    setNewPossibleDescription('');
    setSelectedPlanId(POSSIBLE_BOARD_ID);
    setHighlightedPossibleId(newPlan.id);
    setTimeout(() => {
      setHighlightedPossibleId(prev => (prev === newPlan.id ? null : prev));
    }, 2000);
  };

  const handlePromoteToActive = (plan: StrategyPlan) => {
    const now = new Date().toISOString();
    const promoted: StrategyPlan = {
      ...plan,
      status: 'active',
      stages: plan.stages.length > 0 ? plan.stages : createDefaultStages(Date.now()),
      updatedAt: now
    };
    saveStrategyPlan(promoted);
    setSelectedPlanId(promoted.id);
    setPullNotice(`Promoted "${promoted.title || 'Untitled Roadmap'}" to Active Roadmaps`);
    setTimeout(() => setPullNotice(null), 2800);
  };

  const handleDemoteActivePlan = (targetStatus: 'possible' | 'not_pursuing' = 'possible') => {
    if (!activePlan) return;
    saveStrategyPlan({
      ...activePlan,
      status: targetStatus,
      updatedAt: new Date().toISOString()
    });
    handleJumpToPossibleCard(activePlan.id);
  };

  const updatePlanById = (planId: string, patch: Partial<StrategyPlan>) => {
    const target = strategyPlans.find(p => p.id === planId);
    if (!target) return;
    saveStrategyPlan({ ...target, ...patch });
  };

  const handleDeletePlanById = (plan: StrategyPlan) => {
    if (!confirm(`Delete roadmap "${plan.title || 'Untitled Roadmap'}"? This cannot be undone.`)) {
      return;
    }
    deleteStrategyPlan(plan.id);
  };

  const handleCopyPossibleMarkdown = () => {
    const lines: string[] = ['# Possible Roadmaps', ''];
    if (promotablePlans.length > 0) {
      lines.push('## Can Promote to Active');
      promotablePlans.forEach(p => {
        const pTag = p.priority ? `[${STRATEGY_PRIORITY_META[p.priority].code}] ` : '';
        lines.push(`- ${pTag}**${p.title || 'Untitled'}**`);
        if (p.activationCondition?.trim()) {
          lines.push(`  - Activation Parameter: ${p.activationCondition.trim()}`);
        }
        if (p.description?.trim()) {
          lines.push(`  - Description: ${p.description.trim()}`);
        }
      });
      lines.push('');
    }
    if (shelvedPlans.length > 0) {
      lines.push("## Won't Activate (Shelved)");
      shelvedPlans.forEach(p => {
        const pTag = p.priority ? `[${STRATEGY_PRIORITY_META[p.priority].code}] ` : '';
        lines.push(`- ${pTag}**${p.title || 'Untitled'}**`);
        if (p.activationCondition?.trim()) {
          lines.push(`  - Activation Parameter: ${p.activationCondition.trim()}`);
        }
        if (p.description?.trim()) {
          lines.push(`  - Description: ${p.description.trim()}`);
        }
      });
      lines.push('');
    }
    navigator.clipboard.writeText(lines.join('\n').trim());
    setCopiedPossibleMd(true);
    setTimeout(() => setCopiedPossibleMd(false), 2200);
  };

  const handleDuplicatePlan = () => {
    if (!activePlan) return;
    const now = new Date().toISOString();
    const base = Date.now();
    const copy: StrategyPlan = {
      ...activePlan,
      id: `plan_${base}_${Math.random().toString(36).slice(2, 6)}`,
      title: `${activePlan.title} (Copy)`,
      createdAt: now,
      updatedAt: now,
      stages: activePlan.stages.map((s, idx) => ({
        ...s,
        id: `stg_${base}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        proximalGoals: s.proximalGoals.map((g, gi) => ({
          ...g,
          id: `pg_${base}_${idx}_${gi}`,
          ...(g.subSteps
            ? {
                subSteps: g.subSteps.map((sub, si) => ({
                  ...sub,
                  id: `pgs_${base}_${idx}_${gi}_${si}`
                }))
              }
            : {}),
          ...(g.branches
            ? {
                branches: g.branches.map((br, bi) => ({
                  ...br,
                  id: `br_${base}_${idx}_${gi}_${bi}`,
                  items: (br.items || []).map((item, ii) => ({
                    ...item,
                    id: `pgb_${base}_${idx}_${gi}_${bi}_${ii}`
                  }))
                }))
              }
            : {})
        }))
      }))
    };
    saveStrategyPlan(copy);
    setSelectedPlanId(copy.id);
  };

  const handleDeletePlan = () => {
    if (!activePlan) return;
    if (!confirm(`Delete written plan "${activePlan.title}"? This cannot be undone.`)) return;
    const fallback = activePlans.find(p => p.id !== activePlan.id);
    deleteStrategyPlan(activePlan.id);
    setSelectedPlanId(fallback?.id || (possiblePlans.length > 0 ? POSSIBLE_BOARD_ID : ''));
  };

  const updateActivePlan = (patch: Partial<StrategyPlan>) => {
    if (!activePlan) return;
    saveStrategyPlan({ ...activePlan, ...patch });
  };

  const updateStage = (stageId: string, patch: Partial<StrategyStage>) => {
    if (!activePlan) return;
    updateActivePlan({
      stages: activePlan.stages.map(s => (s.id === stageId ? { ...s, ...patch } : s))
    });
  };

  const handleAddSection = (mode: StrategySectionMode) => {
    if (!activePlan) return;
    const nextSection = createEmptySection(mode, activePlan.stages.length);
    updateActivePlan({
      stages: [...activePlan.stages, nextSection]
    });
    setTimeout(() => {
      document.getElementById(`strategy_stage_${nextSection.id}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center'
      });
    }, 60);
  };

  const handleMoveStage = (index: number, delta: -1 | 1) => {
    if (!activePlan) return;
    const target = index + delta;
    if (target < 0 || target >= activePlan.stages.length) return;
    const next = [...activePlan.stages];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    updateActivePlan({ stages: next });
  };

  const handleDeleteStage = (stageId: string) => {
    if (!activePlan) return;
    if (activePlan.stages.length <= 1) {
      alert('A plan needs at least 1 section.');
      return;
    }
    if (!confirm('Delete this section from the plan?')) return;
    updateActivePlan({
      stages: activePlan.stages.filter(s => s.id !== stageId)
    });
  };

  const parseBulkLines = (raw: string): string[] =>
    raw
      .split(/\r?\n/)
      .map(line =>
        line
          .replace(/^\s*([•\-–—*]|\d+[\.\)\:])\s*/, '')
          .replace(/^\s*\[[ xX]?\]\s*/, '')
          .trim()
      )
      .filter(line => line.length > 0);

  const addGoalLinesToStage = (stageId: string, rawText: string) => {
    if (!activePlan) return;
    const items = parseBulkLines(rawText);
    if (items.length === 0) return;
    const stage = activePlan.stages.find(s => s.id === stageId);
    if (!stage) return;
    const now = Date.now();
    const additions: StrategyProximalGoal[] = items.map((text, idx) => ({
      id: `pg_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      text,
      completed: false
    }));
    updateStage(stageId, {
      proximalGoals: [...stage.proximalGoals, ...additions]
    });
  };

  const handleAddProximalGoal = (stageId: string, e: React.FormEvent) => {
    e.preventDefault();
    const raw = goalDrafts[stageId] || '';
    if (!raw.trim()) return;
    addGoalLinesToStage(stageId, raw);
    setGoalDrafts(prev => ({ ...prev, [stageId]: '' }));
  };

  const handleMoveGoalInStage = (stageId: string, goalIdx: number, delta: -1 | 1) => {
    if (!activePlan) return;
    const stage = activePlan.stages.find(s => s.id === stageId);
    if (!stage) return;
    const target = goalIdx + delta;
    if (target < 0 || target >= stage.proximalGoals.length) return;
    const next = [...stage.proximalGoals];
    const [moved] = next.splice(goalIdx, 1);
    next.splice(target, 0, moved);
    updateStage(stageId, { proximalGoals: next });
  };

  const handleMoveGoalToSection = (fromStageId: string, goalId: string, toStageId: string) => {
    if (!activePlan || fromStageId === toStageId) return;
    const fromStage = activePlan.stages.find(s => s.id === fromStageId);
    const goal = fromStage?.proximalGoals.find(g => g.id === goalId);
    if (!fromStage || !goal) return;
    updateActivePlan({
      stages: activePlan.stages.map(s => {
        if (s.id === fromStageId) {
          return { ...s, proximalGoals: s.proximalGoals.filter(g => g.id !== goalId) };
        }
        if (s.id === toStageId) {
          return { ...s, proximalGoals: [...s.proximalGoals, goal] };
        }
        return s;
      })
    });
  };

  const handleAddSubStep = (stageId: string, goalId: string, e: React.FormEvent) => {
    e.preventDefault();
    if (!activePlan) return;
    const key = `${stageId}:${goalId}`;
    const items = parseBulkLines(subGoalDrafts[key] || '');
    if (items.length === 0) return;
    const stage = activePlan.stages.find(s => s.id === stageId);
    if (!stage) return;
    const now = Date.now();
    const additions: StrategyProximalGoal[] = items.map((text, idx) => ({
      id: `pgs_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      text,
      completed: false
    }));
    updateStage(stageId, {
      proximalGoals: stage.proximalGoals.map(g =>
        g.id === goalId ? { ...g, subSteps: [...(g.subSteps || []), ...additions] } : g
      )
    });
    setCollapsedGoalIds(prev => ({ ...prev, [goalId]: false }));
    setSubGoalDrafts(prev => ({ ...prev, [key]: '' }));
  };

  const handleAddParallelStep = (stageId: string) => {
    if (!activePlan) return;
    const stage = activePlan.stages.find(s => s.id === stageId);
    if (!stage) return;
    const now = Date.now();
    const draftTitle = (goalDrafts[stageId] || '').trim();
    const newGoalId = `pg_${now}_${Math.random().toString(36).slice(2, 6)}`;
    const newGoal: StrategyProximalGoal = {
      id: newGoalId,
      text: draftTitle || 'Parallel Workstreams',
      completed: false,
      branches: [
        {
          id: `br_${now}_0_${Math.random().toString(36).slice(2, 5)}`,
          title: 'Branch 1',
          mode: 'steps',
          items: []
        },
        {
          id: `br_${now}_1_${Math.random().toString(36).slice(2, 5)}`,
          title: 'Branch 2',
          mode: 'steps',
          items: []
        }
      ]
    };
    updateStage(stageId, {
      proximalGoals: [...stage.proximalGoals, newGoal]
    });
    setCollapsedGoalIds(prev => ({ ...prev, [newGoalId]: false }));
    if (draftTitle) {
      setGoalDrafts(prev => ({ ...prev, [stageId]: '' }));
    }
  };

  const handleAddBranchToGoal = (stageId: string, goalId: string) => {
    if (!activePlan) return;
    const stage = activePlan.stages.find(s => s.id === stageId);
    if (!stage) return;
    const now = Date.now();
    updateStage(stageId, {
      proximalGoals: stage.proximalGoals.map(g => {
        if (g.id !== goalId) return g;
        const existing = g.branches || [];
        if (existing.length === 0) {
          const carriedItems = g.subSteps || [];
          const nextBranches: StrategyStepBranch[] = [
            {
              id: `br_${now}_0_${Math.random().toString(36).slice(2, 5)}`,
              title: carriedItems.length > 0 ? 'Main Track' : 'Branch 1',
              mode: 'steps',
              items: carriedItems
            },
            {
              id: `br_${now}_1_${Math.random().toString(36).slice(2, 5)}`,
              title: 'Branch 2',
              mode: 'steps',
              items: []
            }
          ];
          return {
            ...g,
            subSteps: undefined,
            branches: nextBranches
          };
        }
        return {
          ...g,
          branches: [
            ...existing,
            {
              id: `br_${now}_${existing.length}_${Math.random().toString(36).slice(2, 5)}`,
              title: `Branch ${existing.length + 1}`,
              mode: 'steps',
              items: []
            }
          ]
        };
      })
    });
    setCollapsedGoalIds(prev => ({ ...prev, [goalId]: false }));
  };

  const handleUpdateBranch = (
    stageId: string,
    goalId: string,
    branchId: string,
    patch: Partial<StrategyStepBranch>
  ) => {
    if (!activePlan) return;
    const stage = activePlan.stages.find(s => s.id === stageId);
    if (!stage) return;
    updateStage(stageId, {
      proximalGoals: stage.proximalGoals.map(g =>
        g.id === goalId
          ? {
              ...g,
              branches: (g.branches || []).map(br => (br.id === branchId ? { ...br, ...patch } : br))
            }
          : g
      )
    });
  };

  const handleMoveBranch = (stageId: string, goalId: string, branchIdx: number, delta: -1 | 1) => {
    if (!activePlan) return;
    const stage = activePlan.stages.find(s => s.id === stageId);
    const goal = stage?.proximalGoals.find(g => g.id === goalId);
    if (!stage || !goal?.branches) return;
    const target = branchIdx + delta;
    if (target < 0 || target >= goal.branches.length) return;
    const nextBranches = [...goal.branches];
    const [moved] = nextBranches.splice(branchIdx, 1);
    nextBranches.splice(target, 0, moved);
    updateStage(stageId, {
      proximalGoals: stage.proximalGoals.map(g =>
        g.id === goalId ? { ...g, branches: nextBranches } : g
      )
    });
  };

  const handleDeleteBranch = (stageId: string, goalId: string, branchId: string) => {
    if (!activePlan) return;
    const stage = activePlan.stages.find(s => s.id === stageId);
    if (!stage) return;
    updateStage(stageId, {
      proximalGoals: stage.proximalGoals.map(g => {
        if (g.id !== goalId) return g;
        const remaining = (g.branches || []).filter(br => br.id !== branchId);
        return {
          ...g,
          branches: remaining.length > 0 ? remaining : undefined
        };
      })
    });
  };

  const handleAddItemsToBranch = (
    stageId: string,
    goalId: string,
    branchId: string,
    rawText: string
  ) => {
    if (!activePlan) return;
    const lines = parseBulkLines(rawText);
    if (lines.length === 0) return;
    const stage = activePlan.stages.find(s => s.id === stageId);
    if (!stage) return;
    const now = Date.now();
    const additions: StrategyProximalGoal[] = lines.map((text, idx) => ({
      id: `pgb_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      text,
      completed: false
    }));
    updateStage(stageId, {
      proximalGoals: stage.proximalGoals.map(g =>
        g.id === goalId
          ? {
              ...g,
              branches: (g.branches || []).map(br =>
                br.id === branchId ? { ...br, items: [...(br.items || []), ...additions] } : br
              )
            }
          : g
      )
    });
    setCollapsedBranchIds(prev => ({ ...prev, [branchId]: false }));
  };

  const handleMoveBranchItem = (
    stageId: string,
    goalId: string,
    branchId: string,
    itemIdx: number,
    delta: -1 | 1
  ) => {
    if (!activePlan) return;
    const stage = activePlan.stages.find(s => s.id === stageId);
    const goal = stage?.proximalGoals.find(g => g.id === goalId);
    const branch = goal?.branches?.find(b => b.id === branchId);
    if (!stage || !branch) return;
    const target = itemIdx + delta;
    if (target < 0 || target >= branch.items.length) return;
    const nextItems = [...branch.items];
    const [moved] = nextItems.splice(itemIdx, 1);
    nextItems.splice(target, 0, moved);
    handleUpdateBranch(stageId, goalId, branchId, { items: nextItems });
  };

  const handleMoveBranchItemToSibling = (
    stageId: string,
    goalId: string,
    fromBranchId: string,
    itemId: string,
    toBranchId: string
  ) => {
    if (!activePlan || fromBranchId === toBranchId) return;
    const stage = activePlan.stages.find(s => s.id === stageId);
    const goal = stage?.proximalGoals.find(g => g.id === goalId);
    const fromBr = goal?.branches?.find(b => b.id === fromBranchId);
    const item = fromBr?.items.find(i => i.id === itemId);
    if (!stage || !goal?.branches || !item) return;
    updateStage(stageId, {
      proximalGoals: stage.proximalGoals.map(g =>
        g.id === goalId
          ? {
              ...g,
              branches: (g.branches || []).map(br => {
                if (br.id === fromBranchId) {
                  return { ...br, items: br.items.filter(i => i.id !== itemId) };
                }
                if (br.id === toBranchId) {
                  return { ...br, items: [...br.items, item] };
                }
                return br;
              })
            }
          : g
      )
    });
  };

  const handleConvertNotesToItems = (stageId: string, targetMode: 'actions' | 'steps') => {
    if (!activePlan) return;
    const stage = activePlan.stages.find(s => s.id === stageId);
    if (!stage) return;
    const lines = parseBulkLines(stage.notesBody || '');
    const now = Date.now();
    const additions: StrategyProximalGoal[] = lines.map((text, idx) => ({
      id: `pg_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      text,
      completed: false
    }));
    updateStage(stageId, {
      mode: targetMode,
      proximalGoals: [...stage.proximalGoals, ...additions]
    });
  };

  const parseLookLines = (raw?: string): string[] =>
    (raw || '')
      .split('\n')
      .map(line => line.replace(/^[•\-\*\d\.\)\s]+/, '').trim())
      .filter(line => line.length >= 2);

  const isGoalInActiveWeek = (text: string, strategyGoalId?: string): boolean => {
    return isRoadmapItemInWeeklyPlan(activeWeeklyPlan, text, strategyGoalId);
  };

  const isGoalInActiveMonth = (text: string, strategyGoalId?: string): boolean => {
    return isRoadmapItemInTaskList(activeMonthPlan.tasks, text, strategyGoalId);
  };

  const isGoalInActiveQuarter = (text: string, strategyGoalId?: string): boolean => {
    return isRoadmapItemInTaskList(activeQuarterPlan.tasks, text, strategyGoalId);
  };

  const handlePullGoalToMonth = (
    text: string,
    links?: {
      strategyPlanId?: string;
      strategyStageId?: string;
      strategyGoalId?: string;
      sourceLabel?: string;
      completed?: boolean;
    }
  ) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (isGoalInActiveMonth(trimmed, links?.strategyGoalId)) {
      setPlanningSubTab('monthly');
      return;
    }
    const { nextTasks, landedInsideTask } = pullRoadmapItemIntoTaskList(activeMonthPlan.tasks, {
      idPrefix: 'mgoal',
      text: trimmed,
      completed: links?.completed,
      sourceLabel: links?.sourceLabel,
      strategyPlanId: links?.strategyPlanId,
      strategyStageId: links?.strategyStageId,
      strategyGoalId: links?.strategyGoalId
    });
    saveMonthlyPlan({
      ...activeMonthPlan,
      tasks: nextTasks
    });
    setPullNotice(
      landedInsideTask
        ? `Added "${trimmed.slice(0, 28)}${trimmed.length > 28 ? '…' : ''}" inside "${landedInsideTask.text.slice(0, 26)}${landedInsideTask.text.length > 26 ? '…' : ''}" (${activeMonthKey})`
        : `Sent "${trimmed.slice(0, 32)}${trimmed.length > 32 ? '…' : ''}" to ${activeMonthKey} Monthly Plan`
    );
    setTimeout(() => setPullNotice(null), 2600);
  };

  const handlePullGoalToQuarter = (
    text: string,
    links?: {
      strategyPlanId?: string;
      strategyStageId?: string;
      strategyGoalId?: string;
      sourceLabel?: string;
      completed?: boolean;
    }
  ) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (isGoalInActiveQuarter(trimmed, links?.strategyGoalId)) {
      setPlanningSubTab('quarterly');
      return;
    }
    const { nextTasks, landedInsideTask } = pullRoadmapItemIntoTaskList(activeQuarterPlan.tasks, {
      idPrefix: 'qgoal',
      text: trimmed,
      completed: links?.completed,
      sourceLabel: links?.sourceLabel,
      strategyPlanId: links?.strategyPlanId,
      strategyStageId: links?.strategyStageId,
      strategyGoalId: links?.strategyGoalId
    });
    saveQuarterlyPlan({
      ...activeQuarterPlan,
      tasks: nextTasks
    });
    setPullNotice(
      landedInsideTask
        ? `Added "${trimmed.slice(0, 28)}${trimmed.length > 28 ? '…' : ''}" inside "${landedInsideTask.text.slice(0, 26)}${landedInsideTask.text.length > 26 ? '…' : ''}" (${activeQuarterKey})`
        : `Sent "${trimmed.slice(0, 32)}${trimmed.length > 32 ? '…' : ''}" to ${activeQuarterKey} Quarterly Plan`
    );
    setTimeout(() => setPullNotice(null), 2600);
  };

  const resolveTargetWeeklyGoalId = (planId?: string, stageId?: string): string | '__new__' | undefined => {
    if (!activeWeeklyPlan || !planId) return undefined;
    const key = `${activeWeeklyPlan.id}:${planId}`;
    const explicit = pullTargetGoalByWeekPlan[key];
    if (explicit === '__new__') return '__new__';
    if (explicit && activeWeeklyPlan.tasks.some(t => t.id === explicit)) return explicit;
    const assigned = getWeeklyGoalsAssignedToRoadmap(activeWeeklyPlan, planId, stageId);
    return assigned[0]?.id;
  };

  const handlePullGoalToWeek = (
    text: string,
    links?: {
      strategyPlanId?: string;
      strategyStageId?: string;
      strategyGoalId?: string;
      sourceLabel?: string;
      completed?: boolean;
    }
  ) => {
    if (!activeWeeklyPlan) return;
    const trimmed = text.trim();
    if (!trimmed) return;
    if (isGoalInActiveWeek(trimmed, links?.strategyGoalId)) {
      setSelectedWeekId(activeWeeklyPlan.id);
      setPlanningSubTab('weekly');
      return;
    }
    const targetWeeklyTaskId = resolveTargetWeeklyGoalId(
      links?.strategyPlanId,
      links?.strategyStageId
    );
    const { nextTasks, landedInsideTask } = pullRoadmapItemIntoWeeklyPlan(activeWeeklyPlan, {
      text: trimmed,
      completed: links?.completed,
      sourceLabel: links?.sourceLabel,
      strategyPlanId: links?.strategyPlanId,
      strategyStageId: links?.strategyStageId,
      strategyGoalId: links?.strategyGoalId,
      targetWeeklyTaskId
    });
    saveWeeklyPlan({
      ...activeWeeklyPlan,
      tasks: nextTasks,
      achievedScore: computeWeeklyAchievedScore(nextTasks)
    });
    setPullNotice(
      landedInsideTask
        ? `Added "${trimmed.slice(0, 28)}${trimmed.length > 28 ? '…' : ''}" inside "${landedInsideTask.text.slice(0, 26)}${landedInsideTask.text.length > 26 ? '…' : ''}" (Week ${activeWeeklyPlan.weekNumber})`
        : `Sent "${trimmed.slice(0, 32)}${trimmed.length > 32 ? '…' : ''}" to Week ${activeWeeklyPlan.weekNumber}`
    );
    setTimeout(() => setPullNotice(null), 2800);
  };

  const toggleGoalPaperFlag = (stageId: string, goalId: string) => {
    if (!activePlan) return;
    const stage = activePlan.stages.find(s => s.id === stageId);
    if (!stage) return;
    updateStage(stageId, {
      proximalGoals: stage.proximalGoals.map(g => {
        if (g.id !== goalId) return g;
        const nextFlag = !g.needsPaper;
        return {
          ...g,
          needsPaper: nextFlag || undefined,
          paperFlaggedAt: nextFlag ? todayDate : undefined,
          ...(nextFlag ? {} : { paperFlagNote: undefined })
        };
      })
    });
  };

  const updateGoalPaperNote = (stageId: string, goalId: string, note: string) => {
    if (!activePlan) return;
    const stage = activePlan.stages.find(s => s.id === stageId);
    if (!stage) return;
    updateStage(stageId, {
      proximalGoals: stage.proximalGoals.map(g =>
        g.id === goalId ? { ...g, paperFlagNote: note } : g
      )
    });
  };

  const toggleSubPaperFlag = (stageId: string, goalId: string, subId: string) => {
    if (!activePlan) return;
    const stage = activePlan.stages.find(s => s.id === stageId);
    if (!stage) return;
    updateStage(stageId, {
      proximalGoals: stage.proximalGoals.map(g =>
        g.id === goalId
          ? {
              ...g,
              subSteps: (g.subSteps || []).map(sub => {
                if (sub.id !== subId) return sub;
                const nextFlag = !sub.needsPaper;
                return {
                  ...sub,
                  needsPaper: nextFlag || undefined,
                  paperFlaggedAt: nextFlag ? todayDate : undefined,
                  ...(nextFlag ? {} : { paperFlagNote: undefined })
                };
              })
            }
          : g
      )
    });
  };

  const toggleBranchPaperFlag = (stageId: string, goalId: string, branchId: string) => {
    if (!activePlan) return;
    const stage = activePlan.stages.find(s => s.id === stageId);
    const goal = stage?.proximalGoals.find(g => g.id === goalId);
    const branch = goal?.branches?.find(b => b.id === branchId);
    if (!branch) return;
    const nextFlag = !branch.needsPaper;
    handleUpdateBranch(stageId, goalId, branchId, {
      needsPaper: nextFlag || undefined,
      paperFlaggedAt: nextFlag ? todayDate : undefined,
      ...(nextFlag ? {} : { paperFlagNote: undefined })
    });
  };

  const toggleBranchItemPaperFlag = (
    stageId: string,
    goalId: string,
    branchId: string,
    itemId: string
  ) => {
    if (!activePlan) return;
    const stage = activePlan.stages.find(s => s.id === stageId);
    const goal = stage?.proximalGoals.find(g => g.id === goalId);
    const branch = goal?.branches?.find(b => b.id === branchId);
    if (!branch) return;
    handleUpdateBranch(stageId, goalId, branchId, {
      items: (branch.items || []).map(it => {
        if (it.id !== itemId) return it;
        const nextFlag = !it.needsPaper;
        return {
          ...it,
          needsPaper: nextFlag || undefined,
          paperFlaggedAt: nextFlag ? todayDate : undefined,
          ...(nextFlag ? {} : { paperFlagNote: undefined })
        };
      })
    });
  };

  type PaperQueueItem = {
    key: string;
    kind: 'section' | 'step' | 'sub' | 'branch' | 'branch_item';
    stageId: string;
    goalId?: string;
    branchId?: string;
    itemId?: string;
    label: string;
    context: string;
    note?: string;
  };

  const paperQueueItems: PaperQueueItem[] = (() => {
    if (!activePlan) return [];
    const list: PaperQueueItem[] = [];
    activePlan.stages.forEach(st => {
      const stMode = resolveSectionMode(st);
      if (stMode === 'notes') {
        list.push({
          key: `sec:${st.id}`,
          kind: 'section',
          stageId: st.id,
          label: st.title || 'Untitled Paper Stage',
          context: 'Paper Stage (must brainstorm on paper)',
          note: st.notesBody?.trim() ? st.notesBody.trim().split('\n')[0] : undefined
        });
      }
      st.proximalGoals.forEach((g, gi) => {
        if (g.needsPaper) {
          list.push({
            key: `goal:${g.id}`,
            kind: 'step',
            stageId: st.id,
            goalId: g.id,
            label: g.text || `Step #${gi + 1}`,
            context: `${st.title}${stMode === 'steps' ? ` · Step ${gi + 1}` : ''}`,
            note: g.paperFlagNote
          });
        }
        (g.subSteps || []).forEach(sub => {
          if (sub.needsPaper) {
            list.push({
              key: `sub:${sub.id}`,
              kind: 'sub',
              stageId: st.id,
              goalId: g.id,
              itemId: sub.id,
              label: sub.text || 'Untitled sub-step',
              context: `${st.title} → ${g.text || `Step ${gi + 1}`}`,
              note: sub.paperFlagNote
            });
          }
        });
        (g.branches || []).forEach((br, bi) => {
          if (br.needsPaper) {
            list.push({
              key: `br:${br.id}`,
              kind: 'branch',
              stageId: st.id,
              goalId: g.id,
              branchId: br.id,
              label: br.title || `Branch ${String.fromCharCode(65 + (bi % 26))}`,
              context: `${st.title} → ${g.text || `Step ${gi + 1}`} (Parallel Branch)`,
              note: br.paperFlagNote
            });
          }
          (br.items || []).forEach(it => {
            if (it.needsPaper) {
              list.push({
                key: `brit:${it.id}`,
                kind: 'branch_item',
                stageId: st.id,
                goalId: g.id,
                branchId: br.id,
                itemId: it.id,
                label: it.text || 'Untitled branch step',
                context: `${st.title} → ${br.title || `Branch ${String.fromCharCode(65 + (bi % 26))}`}`,
                note: it.paperFlagNote
              });
            }
          });
        });
      });
    });
    return list;
  })();

  const handleCopyPaperQueue = () => {
    if (!activePlan || paperQueueItems.length === 0) return;
    const lines: string[] = [
      `# Paper Brainstorm & Breakdown List — ${activePlan.title}`,
      ''
    ];
    paperQueueItems.forEach((item, i) => {
      lines.push(
        `${i + 1}. [ ] **${item.label}** _(${item.context})_${
          item.note?.trim() ? ` — ${item.note.trim()}` : ''
        }`
      );
    });
    navigator.clipboard.writeText(lines.join('\n'));
    setCopiedPaperList(true);
    setTimeout(() => setCopiedPaperList(false), 2200);
  };

  const buildActivePlanSpeechText = (): string => {
    if (!activePlan) return '';
    const parts: string[] = [];
    parts.push(`Plan: ${activePlan.title || 'Untitled plan'}.`);
    if (activePlan.targetOutcome?.trim()) {
      parts.push(`Target outcome: ${activePlan.targetOutcome.trim()}.`);
    }
    if (paperQueueItems.length > 0) {
      parts.push(
        `${paperQueueItems.length} item${paperQueueItems.length === 1 ? '' : 's'} flagged to break down on paper: ${paperQueueItems
          .map(p => p.label)
          .join(', ')}.`
      );
    }
    activePlan.stages.forEach(stage => {
      const m = resolveSectionMode(stage);
      if (m === 'notes') {
        parts.push(`Paper brainstorm stage: ${stage.title}.`);
        if (stage.notesBody?.trim()) parts.push(stage.notesBody.trim());
        return;
      }
      parts.push(
        `${m === 'steps' ? 'Chronological steps' : 'Action cluster'}: ${stage.title}.`
      );
      stage.proximalGoals.forEach((g, gi) => {
        if (!g.text.trim()) return;
        const prefix = m === 'steps' ? `Step ${gi + 1}: ` : '';
        parts.push(
          `${prefix}${g.text}${g.completed ? ' (done)' : ''}${
            g.needsPaper ? ' (flagged for paper)' : ''
          }.`
        );
        (g.branches || []).forEach(br => {
          parts.push(`Parallel branch ${br.title || ''}:`);
          (br.items || []).forEach((it, ii) => {
            if (it.text.trim()) {
              parts.push(`${(br.mode || 'steps') === 'steps' ? `${ii + 1}. ` : ''}${it.text}.`);
            }
          });
        });
      });
    });
    return parts.join(' ');
  };

  const handleCopyMarkdown = () => {
    if (!activePlan) return;
    const lines: string[] = [];
    const pTag = activePlan.priority
      ? `[${STRATEGY_PRIORITY_META[activePlan.priority].code} ${STRATEGY_PRIORITY_META[activePlan.priority].label}] `
      : '';
    lines.push(`# ${pTag}${activePlan.title}`);
    if (activePlan.targetOutcome?.trim()) {
      lines.push(`Target Outcome: ${activePlan.targetOutcome.trim()}`);
    }
    if (activePlan.description?.trim()) {
      lines.push(activePlan.description.trim());
    }
    if (activePlan.activationCondition?.trim()) {
      lines.push(`Activation Parameter: ${activePlan.activationCondition.trim()}`);
    }
    lines.push('');

    activePlan.stages.forEach((stage) => {
      const mode = resolveSectionMode(stage);
      const modeTag =
        mode === 'steps'
          ? 'Chronological Steps'
          : mode === 'notes'
          ? 'Must Brainstorm on Paper'
          : 'Actions';
      lines.push(`## ${stage.title} (${modeTag})`);
      lines.push('');
      if (mode === 'notes' && stage.notesBody?.trim()) {
        lines.push(stage.notesBody.trim());
        lines.push('');
      }
      if (stage.proximalGoals.length > 0) {
        stage.proximalGoals.forEach((g, gi) => {
          const prefix = mode === 'steps' ? `${gi + 1}.` : '-';
          const branches = g.branches || [];
          const paperTag = g.needsPaper
            ? ` [NEEDS PAPER${g.paperFlagNote?.trim() ? `: ${g.paperFlagNote.trim()}` : ''}]`
            : '';
          lines.push(
            `${prefix} [${g.completed ? 'x' : ' '}] ${g.text}${paperTag}${
              branches.length > 0 ? ` (${branches.length} parallel branches)` : ''
            }`
          );
          (g.subSteps || []).forEach(sub => {
            const subPaper = sub.needsPaper
              ? ` [NEEDS PAPER${sub.paperFlagNote?.trim() ? `: ${sub.paperFlagNote.trim()}` : ''}]`
              : '';
            lines.push(`  - [${sub.completed ? 'x' : ' '}] ${sub.text}${subPaper}`);
          });
          if (branches.length > 0) {
            branches.forEach((br, bi) => {
              const letter = String.fromCharCode(65 + (bi % 26));
              const brMode = br.mode || 'steps';
              const brPaper = br.needsPaper
                ? ` [NEEDS PAPER${br.paperFlagNote?.trim() ? `: ${br.paperFlagNote.trim()}` : ''}]`
                : '';
              lines.push(
                `  - Branch ${letter}: ${br.title || 'Untitled Branch'} (${
                  brMode === 'steps' ? 'Steps' : 'Actions'
                })${brPaper}`
              );
              (br.items || []).forEach((item, ii) => {
                const itemPrefix = brMode === 'steps' ? `${ii + 1}.` : '-';
                const itemPaper = item.needsPaper
                  ? ` [NEEDS PAPER${item.paperFlagNote?.trim() ? `: ${item.paperFlagNote.trim()}` : ''}]`
                  : '';
                lines.push(`    ${itemPrefix} [${item.completed ? 'x' : ' '}] ${item.text}${itemPaper}`);
              });
            });
            const nextStep = stage.proximalGoals[gi + 1];
            lines.push(
              `  - ↳ Converges → ${
                nextStep ? `Step ${gi + 2}: ${nextStep.text}` : activePlan.targetOutcome?.trim() || 'Section Complete'
              }`
            );
          }
        });
        lines.push('');
      }
      if (stage.gateCriterion.trim()) {
        lines.push(`Done Criterion: ${stage.gateCriterion.trim()}`);
        lines.push('');
      }
      if (stage.notPossibleUntil.trim()) {
        lines.push(`Boundary: ${stage.notPossibleUntil.trim()}`);
        lines.push('');
      }
      lines.push('---');
      lines.push('');
    });

    navigator.clipboard.writeText(lines.join('\n').trim());
    setCopiedMarkdown(true);
    setTimeout(() => setCopiedMarkdown(false), 2200);
  };

  const allCollapsed =
    activePlan !== null &&
    activePlan.stages.length > 0 &&
    activePlan.stages.every(s => Boolean(collapsedStageIds[s.id]));

  const toggleCollapseAll = () => {
    if (!activePlan) return;
    if (allCollapsed) {
      setCollapsedStageIds({});
    } else {
      const map: Record<string, boolean> = {};
      activePlan.stages.forEach(s => {
        map[s.id] = true;
      });
      setCollapsedStageIds(map);
    }
  };

  const renderPossibleRoadmapCard = (plan: StrategyPlan) => {
    const isPromotable = plan.status === 'possible';
    const isHighlighted = highlightedPossibleId === plan.id;

    return (
      <div
        key={plan.id}
        id={`possible_roadmap_${plan.id}`}
        className={`rounded-2xl border p-4 sm:p-5 space-y-3.5 transition-all ${
          isHighlighted
            ? 'border-cyan-400/70 bg-cyan-500/10 ring-1 ring-cyan-400/30 shadow-lg'
            : isPromotable
            ? 'bg-slate-950/90 border-cyan-500/25 hover:border-cyan-500/45'
            : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
        }`}
      >
        {/* Top Row: Name + Status Switcher + Delete */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex-1 min-w-0 flex items-center gap-2">
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                isPromotable ? 'bg-cyan-400 shadow-sm shadow-cyan-400/50' : 'bg-slate-500'
              }`}
            />
            <input
              type="text"
              value={plan.title}
              onChange={e => updatePlanById(plan.id, { title: e.target.value })}
              placeholder="Roadmap name..."
              className="flex-1 min-w-0 bg-transparent hover:bg-slate-900/70 focus:bg-slate-900 text-base sm:text-lg font-extrabold text-slate-100 rounded-xl px-2 py-1 -mx-2 focus:outline-none focus:ring-1 focus:ring-cyan-500/40 transition-colors"
            />
            {plan.stages.length > 0 && (
              <span
                className="shrink-0 px-2 py-0.5 rounded-lg bg-slate-900 border border-slate-800 text-[10px] font-mono font-bold text-slate-400"
                title="Previously written sections are preserved if you promote this back to Active"
              >
                {plan.stages.length} sections saved
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <div
              className="inline-flex items-center p-0.5 rounded-xl bg-slate-900 border border-slate-800"
              title="Set priority level (P1 Primary → P4 Low)"
            >
              {STRATEGY_PRIORITIES.map(lvl => {
                const meta = STRATEGY_PRIORITY_META[lvl];
                const selected = plan.priority === lvl;
                return (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() =>
                      updatePlanById(plan.id, { priority: selected ? undefined : lvl })
                    }
                    title={`${meta.code} · ${meta.label}${selected ? ' (click to clear)' : ''}`}
                    className={`px-2 py-1 rounded-lg font-mono text-[10px] font-extrabold border transition-colors ${
                      selected
                        ? meta.activeCls
                        : 'text-slate-500 hover:text-slate-200 border-transparent'
                    }`}
                  >
                    {meta.code}
                  </button>
                );
              })}
            </div>

            <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-900 border border-slate-800">
              <button
                type="button"
                onClick={() => updatePlanById(plan.id, { status: 'possible' })}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                  isPromotable
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/35'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                Can Promote
              </button>
              <button
                type="button"
                onClick={() => updatePlanById(plan.id, { status: 'not_pursuing' })}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                  !isPromotable
                    ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                Won&apos;t Activate
              </button>
            </div>

            <button
              type="button"
              onClick={() => handleDeletePlanById(plan)}
              title="Delete roadmap"
              className="p-1.5 rounded-xl bg-slate-900 hover:bg-rose-500/20 text-slate-500 hover:text-rose-400 border border-slate-800 hover:border-rose-500/30 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Activation Parameter */}
        <div className="space-y-1">
          <label className="flex items-center space-x-1.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-400">
            <Zap className="w-3 h-3" />
            <span>
              Activation Parameter{' '}
              <span className="font-normal normal-case text-slate-500">
                (exact condition required before activating)
              </span>
            </span>
          </label>
          <input
            type="text"
            value={plan.activationCondition || ''}
            onChange={e => updatePlanById(plan.id, { activationCondition: e.target.value })}
            placeholder="e.g. Only activate when main roadmap hits its target outcome & monthly cash reserve > $10k..."
            className="w-full bg-slate-900/90 border border-slate-800 focus:border-amber-500/50 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder-slate-600 focus:outline-none transition-colors"
          />
        </div>

        {/* Description Text Box */}
        <div className="space-y-1">
          <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
            Description
          </label>
          <textarea
            rows={isPromotable ? 2 : 3}
            value={plan.description || ''}
            onChange={e => updatePlanById(plan.id, { description: e.target.value })}
            placeholder={
              isPromotable
                ? 'Describe this candidate roadmap, its upside, and why it is worth keeping on deck...'
                : 'Describe this roadmap and why you are NOT activating it right now...'
            }
            className="w-full bg-slate-900/90 border border-slate-800 focus:border-slate-600 rounded-xl px-3 py-2 text-xs text-slate-200 placeholder-slate-600 focus:outline-none resize-y transition-colors leading-relaxed"
          />
        </div>

        {/* Footer Action Row */}
        <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70">
          {isPromotable ? (
            <>
              <span className="text-[11px] text-slate-500">
                Hidden from Active Plans, Weekly Puller &amp; Quarterly Gates until promoted.
              </span>
              <button
                type="button"
                onClick={() => handlePromoteToActive(plan)}
                className="inline-flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold shadow-sm transition-colors"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                <span>Promote to Active</span>
              </button>
            </>
          ) : (
            <>
              <span className="inline-flex items-center space-x-1.5 text-[11px] text-rose-300/80">
                <Ban className="w-3.5 h-3.5 shrink-0" />
                <span>Won&apos;t activate right now — stays out of active execution</span>
              </span>
              <button
                type="button"
                onClick={() => updatePlanById(plan.id, { status: 'possible' })}
                className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-xl bg-slate-900 hover:bg-cyan-500/15 text-slate-400 hover:text-cyan-300 border border-slate-800 hover:border-cyan-500/35 text-[11px] font-bold transition-colors"
              >
                <Sparkles className="w-3 h-3" />
                <span>Move to Can Promote</span>
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="w-full max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-8 py-2">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">

        {/* LEFT SIDEBAR: ACTIVE ROADMAPS + POSSIBLE ROADMAPS */}
        <aside className="lg:col-span-3 space-y-3 lg:sticky lg:top-20">
          {/* ACTIVE ROADMAPS CARD */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-4 shadow-xl space-y-3">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
              <div className="flex items-center space-x-2">
                <BookOpen className="w-4 h-4 text-amber-400" />
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-100">
                  Active Roadmaps ({activePlans.length})
                </h2>
              </div>
              <button
                type="button"
                onClick={handleCreatePlan}
                className="flex items-center space-x-1 px-2.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-extrabold shadow-sm transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Plan</span>
              </button>
            </div>

            {activePlans.length === 0 ? (
              <div className="p-4 rounded-2xl border border-dashed border-slate-800 text-center space-y-2">
                <p className="text-xs text-slate-400">No active roadmaps yet.</p>
                <button
                  type="button"
                  onClick={handleCreatePlan}
                  className="px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-xs font-bold"
                >
                  Create Active Plan
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {activePlans.map(plan => {
                  const isSelected = !isViewingPossibleBoard && activePlan?.id === plan.id;
                  const prog = getPlanProgress(plan);
                  const paperCount = countPlanPaperItems(plan);
                  const outcomeLine = (plan.targetOutcome ?? plan.description ?? '').trim();

                  return (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => {
                        setSelectedPlanId(plan.id);
                      }}
                      className={`w-full text-left p-3.5 rounded-2xl border transition-all space-y-2 ${
                        isSelected
                          ? 'bg-amber-500/10 border-amber-500/40 shadow-md shadow-amber-500/5'
                          : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {plan.priority && (
                            <span
                              className={`shrink-0 font-mono text-[9px] font-extrabold px-1.5 py-0.5 rounded border ${STRATEGY_PRIORITY_META[plan.priority].badgeCls}`}
                              title={`${STRATEGY_PRIORITY_META[plan.priority].code} · ${STRATEGY_PRIORITY_META[plan.priority].label}`}
                            >
                              {STRATEGY_PRIORITY_META[plan.priority].code}
                            </span>
                          )}
                          <span
                            className={`text-sm font-extrabold truncate ${
                              isSelected ? 'text-amber-300' : 'text-slate-100'
                            }`}
                          >
                            {plan.title || 'Untitled Plan'}
                          </span>
                        </div>
                        <span
                          className={`shrink-0 font-mono text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                            prog.total > 0 && prog.done === prog.total
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                              : 'bg-slate-900 text-slate-400 border-slate-800'
                          }`}
                        >
                          {prog.total > 0 ? `${prog.done}/${prog.total}` : `${plan.stages.length} sec`}
                        </span>
                      </div>

                      <div className="text-[11px] text-slate-400 truncate flex items-center gap-1.5">
                        {plan.status === 'paused' && (
                          <span className="shrink-0 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[9px] font-extrabold uppercase">
                            Paused
                          </span>
                        )}
                        {paperCount > 0 && (
                          <span className="shrink-0 inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30 text-[9px] font-extrabold">
                            <PenTool className="w-2.5 h-2.5" />
                            <span>{paperCount}</span>
                          </span>
                        )}
                        <span className="truncate">
                          {outcomeLine ? (
                            <span className="text-slate-300">{outcomeLine}</span>
                          ) : (
                            <span className="text-slate-500 italic">No target outcome set</span>
                          )}
                        </span>
                      </div>

                      <div className="h-1.5 w-full rounded-full bg-slate-900 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-amber-500 to-emerald-400 transition-all duration-300"
                          style={{ width: `${prog.pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {activePlan && !isViewingPossibleBoard && (
              <div className="pt-2 border-t border-slate-800/80 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={handleCopyMarkdown}
                  className="flex items-center justify-center space-x-1 py-1.5 px-2 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-800 text-[11px] font-bold transition-colors"
                  title="Copy full written plan as Markdown"
                >
                  {copiedMarkdown ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <FileText className="w-3.5 h-3.5 text-amber-400" />
                  )}
                  <span>{copiedMarkdown ? 'Copied!' : 'Copy Text'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDuplicatePlan}
                  className="flex items-center justify-center space-x-1 py-1.5 px-2 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-800 text-[11px] font-bold transition-colors"
                  title="Duplicate plan"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Duplicate</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDemoteActivePlan('possible')}
                  className="col-span-2 flex items-center justify-center space-x-1 py-1.5 px-2 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/25 text-[11px] font-bold transition-colors"
                  title="Move this roadmap out of Active into Possible Roadmaps (all stages are safely kept)"
                >
                  <Archive className="w-3.5 h-3.5" />
                  <span>Move to Possible List</span>
                </button>
                <button
                  type="button"
                  onClick={handleDeletePlan}
                  className="col-span-2 flex items-center justify-center space-x-1 py-1.5 px-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/25 text-[11px] font-bold transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Plan</span>
                </button>
              </div>
            )}
          </div>

          {/* POSSIBLE ROADMAPS SIDEBAR CARD */}
          <div
            className={`bg-slate-900/90 border rounded-3xl p-4 shadow-xl space-y-3 transition-colors ${
              isViewingPossibleBoard ? 'border-cyan-500/50 ring-1 ring-cyan-500/20' : 'border-slate-800'
            }`}
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
              <button
                type="button"
                onClick={() => handleOpenPossibleBoard(false)}
                className="flex items-center space-x-2 text-left group min-w-0"
              >
                <Sparkles className="w-4 h-4 text-cyan-400 shrink-0" />
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-100 group-hover:text-cyan-300 transition-colors truncate">
                  Possible ({possiblePlans.length})
                </h2>
              </button>
              <button
                type="button"
                onClick={() => handleOpenPossibleBoard(true)}
                className="flex items-center space-x-1 px-2.5 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35 text-[11px] font-extrabold transition-colors shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
              <span className="px-2 py-0.5 rounded-lg bg-cyan-500/10 text-cyan-300 border border-cyan-500/25">
                {promotablePlans.length} Can Promote
              </span>
              <span className="px-2 py-0.5 rounded-lg bg-slate-950 text-slate-400 border border-slate-800">
                {shelvedPlans.length} Won&apos;t Activate
              </span>
            </div>

            {possiblePlans.length === 0 ? (
              <button
                type="button"
                onClick={() => handleOpenPossibleBoard(true)}
                className="w-full p-3 rounded-2xl border border-dashed border-slate-800 hover:border-cyan-500/35 text-center space-y-1 transition-colors"
              >
                <p className="text-[11px] text-slate-400">
                  Capture possible &amp; parked roadmaps with activation parameters.
                </p>
                <span className="inline-block text-[11px] font-bold text-cyan-400">
                  Open Possible List →
                </span>
              </button>
            ) : (
              <div className="space-y-1.5">
                {possiblePlans.map(plan => {
                  const isPromotable = plan.status === 'possible';
                  return (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => handleJumpToPossibleCard(plan.id)}
                      className={`w-full text-left p-2.5 rounded-xl border transition-all space-y-1 ${
                        isViewingPossibleBoard && highlightedPossibleId === plan.id
                          ? 'bg-cyan-500/15 border-cyan-500/45'
                          : 'bg-slate-950/70 border-slate-800/90 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center space-x-1.5 min-w-0">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              isPromotable ? 'bg-cyan-400' : 'bg-slate-500'
                            }`}
                          />
                          {plan.priority && (
                            <span
                              className={`shrink-0 font-mono text-[9px] font-extrabold px-1 py-0.5 rounded border ${STRATEGY_PRIORITY_META[plan.priority].badgeCls}`}
                            >
                              {STRATEGY_PRIORITY_META[plan.priority].code}
                            </span>
                          )}
                          <span className="text-xs font-bold text-slate-200 truncate">
                            {plan.title || 'Untitled Roadmap'}
                          </span>
                        </span>
                        <span
                          className={`shrink-0 text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded ${
                            isPromotable
                              ? 'bg-cyan-500/15 text-cyan-300'
                              : 'bg-slate-900 text-slate-500'
                          }`}
                        >
                          {isPromotable ? 'Promote' : "Won't"}
                        </span>
                      </div>
                      {plan.activationCondition?.trim() && (
                        <div className="flex items-center space-x-1 text-[10px] text-amber-300/80 truncate">
                          <Zap className="w-2.5 h-2.5 shrink-0" />
                          <span className="truncate">{plan.activationCondition}</span>
                        </div>
                      )}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => handleOpenPossibleBoard(false)}
                  className={`w-full py-1.5 px-2 rounded-xl text-[11px] font-bold border transition-colors ${
                    isViewingPossibleBoard
                      ? 'bg-cyan-500/20 text-cyan-200 border-cyan-500/40'
                      : 'bg-slate-950 hover:bg-slate-800 text-cyan-300 border-slate-800'
                  }`}
                >
                  {isViewingPossibleBoard ? 'Viewing Possible List' : 'Manage All Possible →'}
                </button>
              </div>
            )}
          </div>
        </aside>

        {/* RIGHT MAIN AREA: POSSIBLE ROADMAPS BOARD OR ACTIVE WRITTEN STAGE-GATE DOCUMENT */}
        <section className="lg:col-span-9 space-y-5">
          {isViewingPossibleBoard ? (
            <div className="space-y-5">
              {/* Possible Roadmaps Header */}
              <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 sm:p-6 shadow-xl space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-1">
                    <span className="inline-flex items-center space-x-1.5 text-[10px] font-extrabold uppercase tracking-widest text-cyan-400">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Roadmap Pipeline &amp; Anti-Distraction Filter</span>
                    </span>
                    <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-100">
                      Possible Roadmaps
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-400 max-w-2xl">
                      List candidate roadmaps you might promote to Active, alongside ideas you intentionally won&apos;t activate right now — each with its Name, Description, and exact Activation Parameter.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {possiblePlans.length > 0 && (
                      <button
                        type="button"
                        onClick={handleCopyPossibleMarkdown}
                        className="flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-800 text-xs font-bold transition-colors"
                      >
                        {copiedPossibleMd ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <FileText className="w-3.5 h-3.5 text-cyan-400" />
                        )}
                        <span>{copiedPossibleMd ? 'Copied!' : 'Copy List'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Add New Possible / Won't Activate Roadmap Form */}
                <form
                  onSubmit={handleAddPossiblePlan}
                  className="p-4 rounded-2xl bg-slate-950/90 border border-slate-800 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                      Add Possible Roadmap
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-900 border border-slate-800">
                        <span className="px-2 text-[10px] font-bold text-slate-500">Priority:</span>
                        {STRATEGY_PRIORITIES.map(lvl => {
                          const meta = STRATEGY_PRIORITY_META[lvl];
                          const selected = newPossiblePriority === lvl;
                          return (
                            <button
                              key={lvl}
                              type="button"
                              onClick={() => setNewPossiblePriority(lvl)}
                              title={`${meta.code} · ${meta.label}`}
                              className={`px-2 py-1 rounded-lg font-mono text-[10px] font-extrabold border transition-colors ${
                                selected
                                  ? meta.activeCls
                                  : 'text-slate-500 hover:text-slate-200 border-transparent'
                              }`}
                            >
                              {meta.code}
                            </button>
                          );
                        })}
                      </div>

                      <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-900 border border-slate-800">
                        <button
                          type="button"
                          onClick={() => setNewPossibleStatus('possible')}
                          className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                            newPossibleStatus === 'possible'
                              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/35'
                              : 'text-slate-400 hover:text-slate-200 border border-transparent'
                          }`}
                        >
                          Can Promote to Active
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewPossibleStatus('not_pursuing')}
                          className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                            newPossibleStatus === 'not_pursuing'
                              ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                              : 'text-slate-400 hover:text-slate-200 border border-transparent'
                          }`}
                        >
                          Won&apos;t Activate
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                        Roadmap Name *
                      </label>
                      <input
                        ref={newPossibleInputRef}
                        type="text"
                        value={newPossibleTitle}
                        onChange={e => setNewPossibleTitle(e.target.value)}
                        placeholder="e.g. YouTube Content Engine, Prop Firm Scaling..."
                        className="w-full bg-slate-900 border border-slate-800 focus:border-cyan-500/50 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder-slate-600 focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="flex items-center space-x-1 text-[10px] font-extrabold uppercase tracking-wider text-amber-400">
                        <Zap className="w-3 h-3" />
                        <span>Activation Parameter</span>
                      </label>
                      <input
                        type="text"
                        value={newPossibleActivation}
                        onChange={e => setNewPossibleActivation(e.target.value)}
                        placeholder="e.g. Only activate after Trading Stage 2 + 6 months runway..."
                        className="w-full bg-slate-900 border border-slate-800 focus:border-amber-500/50 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder-slate-600 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                      Description
                    </label>
                    <textarea
                      rows={2}
                      value={newPossibleDescription}
                      onChange={e => setNewPossibleDescription(e.target.value)}
                      placeholder={
                        newPossibleStatus === 'possible'
                          ? 'Describe this roadmap and why it is a strong candidate to promote later...'
                          : 'Describe this roadmap and why you are choosing NOT to activate it right now...'
                      }
                      className="w-full bg-slate-900 border border-slate-800 focus:border-slate-600 rounded-xl px-3 py-2 text-xs text-slate-200 placeholder-slate-600 focus:outline-none resize-y"
                    />
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={!newPossibleTitle.trim()}
                      className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 text-xs font-extrabold shadow-sm transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>
                        {newPossibleStatus === 'possible'
                          ? 'Add to Can Promote'
                          : "Add to Won't Activate"}
                      </span>
                    </button>
                  </div>
                </form>

                {/* Filter Pills */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {(
                    [
                      { key: 'all', label: `All (${possiblePlans.length})` },
                      { key: 'possible', label: `Can Promote (${promotablePlans.length})` },
                      { key: 'not_pursuing', label: `Won't Activate (${shelvedPlans.length})` }
                    ] as const
                  ).map(tab => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setPossibleFilter(tab.key)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                        possibleFilter === tab.key
                          ? 'bg-cyan-500/20 text-cyan-200 border-cyan-500/40'
                          : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Possible Roadmaps Lists */}
              {possiblePlans.length === 0 ? (
                <div className="bg-slate-900/80 border border-dashed border-slate-800 rounded-3xl p-10 text-center space-y-2">
                  <Sparkles className="w-8 h-8 text-cyan-400/70 mx-auto" />
                  <h3 className="text-sm font-extrabold text-slate-200">
                    No possible roadmaps logged yet
                  </h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Use the form above to park future roadmap ideas or explicitly log ones you won&apos;t activate — along with the exact activation parameter required before touching them.
                  </p>
                </div>
              ) : (
                <div className="space-y-6">
                  {(possibleFilter === 'all' || possibleFilter === 'possible') && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between px-1">
                        <h3 className="text-xs font-extrabold uppercase tracking-wider text-cyan-300 flex items-center space-x-2">
                          <span className="w-2 h-2 rounded-full bg-cyan-400" />
                          <span>Can Promote to Active ({promotablePlans.length})</span>
                        </h3>
                      </div>
                      {promotablePlans.length === 0 ? (
                        <div className="p-4 rounded-2xl bg-slate-900/50 border border-dashed border-slate-800 text-xs text-slate-500">
                          No promotable roadmaps in queue right now.
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {promotablePlans.map(renderPossibleRoadmapCard)}
                        </div>
                      )}
                    </div>
                  )}

                  {(possibleFilter === 'all' || possibleFilter === 'not_pursuing') && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between px-1">
                        <h3 className="text-xs font-extrabold uppercase tracking-wider text-rose-300/90 flex items-center space-x-2">
                          <Ban className="w-3.5 h-3.5 text-rose-400" />
                          <span>Won&apos;t Activate — Shelved ({shelvedPlans.length})</span>
                        </h3>
                      </div>
                      {shelvedPlans.length === 0 ? (
                        <div className="p-4 rounded-2xl bg-slate-900/50 border border-dashed border-slate-800 text-xs text-slate-500">
                          No shelved (&quot;Won&apos;t Activate&quot;) roadmaps logged yet.
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {shelvedPlans.map(renderPossibleRoadmapCard)}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : !activePlan ? (
            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-12 text-center space-y-4 shadow-xl">
              <BookOpen className="w-10 h-10 text-amber-400 mx-auto" />
              <h2 className="text-xl font-extrabold text-slate-100">Create a Living Roadmap</h2>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Define the Target Outcome, capture Unordered Actions, sharpen them into Chronological Steps with Parallel Branches, flag anything fuzzy for Paper brainstorming, and pull steps into Week / Month / Quarter when ready — or park Possible Roadmaps with activation parameters.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={handleCreatePlan}
                  className="inline-flex items-center space-x-1.5 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold shadow-md"
                >
                  <Plus className="w-4 h-4" />
                  <span>Create Active Roadmap</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenPossibleBoard(true)}
                  className="inline-flex items-center space-x-1.5 px-5 py-2.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35 text-xs font-extrabold"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Add Possible Roadmap</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Plan Document Header + Linear Stage Table of Contents */}
              <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 sm:p-6 shadow-xl space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[10px] font-extrabold uppercase tracking-widest text-amber-400">
                        Active Living Roadmap
                      </span>
                      <div
                        className="inline-flex items-center p-0.5 rounded-xl bg-slate-950 border border-slate-800"
                        title="Roadmap priority level (P1 Primary → P4 Low)"
                      >
                        <span className="px-1.5 text-[10px] font-bold text-slate-500">Priority:</span>
                        {STRATEGY_PRIORITIES.map(lvl => {
                          const meta = STRATEGY_PRIORITY_META[lvl];
                          const selected = activePlan.priority === lvl;
                          return (
                            <button
                              key={lvl}
                              type="button"
                              onClick={() =>
                                updateActivePlan({ priority: selected ? undefined : lvl })
                              }
                              title={`${meta.code} · ${meta.label}${selected ? ' (click to clear)' : ''}`}
                              className={`px-2 py-0.5 rounded-lg font-mono text-[10px] font-extrabold border transition-colors ${
                                selected
                                  ? meta.activeCls
                                  : 'text-slate-500 hover:text-slate-200 border-transparent'
                              }`}
                            >
                              {selected ? `${meta.code} · ${meta.label}` : meta.code}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <input
                      type="text"
                      value={activePlan.title}
                      onChange={e => updateActivePlan({ title: e.target.value })}
                      placeholder="Project / plan title..."
                      className="w-full bg-transparent text-2xl sm:text-3xl font-extrabold text-slate-100 focus:outline-none focus:bg-slate-950/80 rounded-xl px-2 -mx-2 py-0.5 transition-colors"
                    />
                    <div className="flex items-start space-x-2 pt-1">
                      <span className="mt-1.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-400 shrink-0">
                        Outcome:
                      </span>
                      <input
                        type="text"
                        value={activePlan.targetOutcome ?? activePlan.description ?? ''}
                        onChange={e =>
                          updateActivePlan({
                            targetOutcome: e.target.value,
                            description: e.target.value
                          })
                        }
                        placeholder="What concrete outcome do all these actions & steps lead to?"
                        className="flex-1 min-w-0 bg-slate-950/70 border border-slate-800/80 focus:border-emerald-500/45 rounded-xl px-3 py-1.5 text-xs sm:text-sm text-slate-200 placeholder-slate-500 focus:outline-none transition-colors"
                      />
                      <DictateButton
                        size="xs"
                        title="Dictate Target Outcome with voice"
                        onTranscript={text => {
                          const prev = (activePlan.targetOutcome ?? activePlan.description ?? '').trim();
                          const combined = prev ? `${prev} ${text}` : text;
                          updateActivePlan({ targetOutcome: combined, description: combined });
                        }}
                      />
                    </div>
                    {(editingActiveParam || (activePlan.activationCondition && activePlan.activationCondition.trim() !== '')) && (
                      <div className="flex items-center space-x-1.5 pt-0.5 text-[11px] text-amber-300/90">
                        <Zap className="w-3 h-3 text-amber-400 shrink-0" />
                        <span className="font-bold text-slate-500 shrink-0">Activation Parameter:</span>
                        <input
                          type="text"
                          value={activePlan.activationCondition || ''}
                          onFocus={() => setEditingActiveParam(true)}
                          onBlur={() => setEditingActiveParam(false)}
                          onChange={e => updateActivePlan({ activationCondition: e.target.value })}
                          placeholder="Activation parameter..."
                          className="flex-1 min-w-0 bg-transparent focus:bg-slate-950/80 rounded px-1.5 py-0.5 text-amber-300 focus:outline-none"
                        />
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {activeWeeklyPlan && sortedWeeklyPlans.length > 0 && (() => {
                      const activeStageInfo = getActiveStageForPlan(activePlan);
                      const assignedWeeklyGoals = getWeeklyGoalsAssignedToRoadmap(
                        activeWeeklyPlan,
                        activePlan.id,
                        activeStageInfo?.stage.id
                      );
                      const targetKey = `${activeWeeklyPlan.id}:${activePlan.id}`;
                      const selectedGoalVal =
                        pullTargetGoalByWeekPlan[targetKey] &&
                        (pullTargetGoalByWeekPlan[targetKey] === '__new__' ||
                          assignedWeeklyGoals.some(wg => wg.id === pullTargetGoalByWeekPlan[targetKey]))
                          ? pullTargetGoalByWeekPlan[targetKey]
                          : assignedWeeklyGoals[0]?.id || '__new__';

                      return (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <div className="flex items-center space-x-1.5 px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs">
                            <ArrowDownToLine className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            <span className="text-[11px] text-slate-500 hidden sm:inline">Pull to:</span>
                            <select
                              value={activeWeeklyPlan.id}
                              onChange={e => setPullTargetWeekId(e.target.value)}
                              className="bg-transparent text-amber-300 font-bold text-xs focus:outline-none cursor-pointer"
                              title="Choose which Weekly Plan receives pulled items"
                            >
                              {sortedWeeklyPlans.map(wp => (
                                <option key={wp.id} value={wp.id} className="bg-slate-950 text-slate-200">
                                  Week {wp.weekNumber} ({wp.startDate.slice(5)})
                                </option>
                              ))}
                            </select>
                          </div>
                          {assignedWeeklyGoals.length > 0 && (
                            <div
                              className="flex items-center space-x-1.5 px-2.5 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs"
                              title="Pulled proximal goals automatically land inside this assigned Weekly Goal as sub-goals"
                            >
                              <span className="text-[11px] font-bold text-amber-400 shrink-0">↳ Goal:</span>
                              <select
                                value={selectedGoalVal}
                                onChange={e =>
                                  setPullTargetGoalByWeekPlan(prev => ({
                                    ...prev,
                                    [targetKey]: e.target.value
                                  }))
                                }
                                className="bg-transparent text-amber-200 font-bold text-xs focus:outline-none cursor-pointer max-w-[190px]"
                              >
                                {assignedWeeklyGoals.map(wg => (
                                  <option key={wg.id} value={wg.id} className="bg-slate-950 text-slate-200">
                                    {wg.text || 'Untitled weekly goal'}
                                  </option>
                                ))}
                                <option value="__new__" className="bg-slate-950 text-slate-400">
                                  + New standalone goal
                                </option>
                              </select>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                    <button
                      type="button"
                      onClick={() => {
                        setPivotPauseStatus(activePlan.status === 'paused');
                        setShowPivotDrawer(v => !v);
                      }}
                      className={`px-3 py-2 rounded-xl border text-xs font-bold transition-colors ${
                        activePlan.status === 'paused'
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                          : showPivotDrawer
                          ? 'bg-slate-800 text-amber-300 border-amber-500/40'
                          : 'bg-slate-950 hover:bg-slate-800 text-slate-300 border-slate-800'
                      }`}
                      title="Log a plan revision, pivot, or pause with a 1-line reason"
                    >
                      {activePlan.status === 'paused' ? 'Paused · Revisions' : 'Log Revision / Pivot'}
                    </button>
                    <div className="inline-flex items-center space-x-1">
                      <ReadAloudButton
                        getText={buildActivePlanSpeechText}
                        label="Listen"
                        title="Read this roadmap aloud (Text-to-Speech)"
                      />
                      <VoiceLangToggle />
                    </div>
                    <button
                      type="button"
                      onClick={toggleCollapseAll}
                      className="px-3 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-800 text-xs font-bold transition-colors"
                    >
                      {allCollapsed ? 'Expand All' : 'Collapse All'}
                    </button>
                  </div>
                </div>

                {/* Pivot / Pause Memory Drawer + Recent Pivot History */}
                {showPivotDrawer && (
                  <div className="p-3.5 rounded-2xl bg-slate-950 border border-amber-500/30 space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-300">
                        Pivot / Pause Memory (Why did direction change?)
                      </span>
                      <label className="inline-flex items-center space-x-1.5 text-[11px] text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={pivotPauseStatus}
                          onChange={e => setPivotPauseStatus(e.target.checked)}
                          className="rounded border-slate-700 bg-slate-900 text-amber-500"
                        />
                        <span>Mark Roadmap Paused</span>
                      </label>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(['reality_shift', 'disproved', 'deferred'] as ParkReasonTag[]).map(tag => {
                        const meta = PARK_REASON_META[tag];
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => setPivotTag(tag)}
                            title={meta.hint}
                            className={`px-2.5 py-1 rounded-xl border text-[11px] font-bold transition-colors ${
                              pivotTag === tag
                                ? meta.activeCls
                                : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
                            }`}
                          >
                            {meta.label}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={pivotNote}
                        onChange={e => setPivotNote(e.target.value)}
                        placeholder="1-line memory for future-you (e.g. 'Shifted from agency to SaaS after 3 client churns')..."
                        className="flex-1 min-w-[220px] bg-slate-900 border border-slate-800 focus:border-amber-500/50 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder-slate-600 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const entry = pivotNote.trim()
                            ? {
                                id: `piv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                                date: todayDate,
                                tag: pivotTag,
                                note: pivotNote.trim()
                              }
                            : null;
                          saveStrategyPlan({
                            ...activePlan,
                            status: pivotPauseStatus ? 'paused' : 'active',
                            pivotHistory: entry
                              ? [entry, ...(activePlan.pivotHistory || [])]
                              : activePlan.pivotHistory,
                            updatedAt: new Date().toISOString()
                          });
                          setPivotNote('');
                          setShowPivotDrawer(false);
                        }}
                        className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                )}

                {(activePlan.pivotHistory || []).length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 text-[11px] pt-1">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                      Pivot Memory:
                    </span>
                    {(activePlan.pivotHistory || []).slice(0, 3).map(ev => (
                      <span
                        key={ev.id}
                        className={`inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-xl border ${
                          PARK_REASON_META[ev.tag]?.badgeCls || 'bg-slate-950 text-slate-300 border-slate-800'
                        }`}
                      >
                        <span className="font-mono text-[10px] opacity-80">{ev.date}</span>
                        <span className="font-bold">{PARK_REASON_META[ev.tag]?.shortLabel}:</span>
                        <span className="truncate max-w-[260px]">{ev.note}</span>
                      </span>
                    ))}
                  </div>
                )}

                {/* Linear Written Stage Jump Strip */}
                {pullNotice && (
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-xs font-bold text-emerald-300">
                    <span>✓ {pullNotice}</span>
                    {activeWeeklyPlan && pullNotice.includes(`Week ${activeWeeklyPlan.weekNumber}`) && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedWeekId(activeWeeklyPlan.id);
                          setPlanningSubTab('weekly');
                        }}
                        className="underline hover:text-emerald-200 shrink-0"
                      >
                        Open Week {activeWeeklyPlan.weekNumber} →
                      </button>
                    )}
                  </div>
                )}
                <div className="flex items-center gap-2 overflow-x-auto pt-3 border-t border-slate-800/80 pb-1">
                  {activePlan.stages.map((stage) => {
                    const mode = resolveSectionMode(stage);
                    const { done, total } = getStageProgress(stage);
                    const allDone = mode !== 'notes' && total > 0 && done === total;
                    return (
                      <button
                        key={stage.id}
                        type="button"
                        onClick={() => {
                          setCollapsedStageIds(prev => ({ ...prev, [stage.id]: false }));
                          document.getElementById(`strategy_stage_${stage.id}`)?.scrollIntoView({
                            behavior: 'smooth',
                            block: 'start'
                          });
                        }}
                        className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 border transition-all ${
                          allDone
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                            : mode === 'steps'
                            ? 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30 hover:bg-cyan-500/20'
                            : mode === 'notes'
                            ? 'bg-violet-500/15 text-violet-300 border-violet-500/40 hover:bg-violet-500/25'
                            : 'bg-amber-500/10 text-amber-300 border-amber-500/30 hover:bg-amber-500/20'
                        }`}
                      >
                        {mode === 'steps' ? (
                          <ListOrdered className="w-3.5 h-3.5 shrink-0" />
                        ) : mode === 'notes' ? (
                          <PenTool className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <List className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span className="max-w-[180px] truncate">{stage.title}</span>
                        {mode === 'notes' ? (
                          <span className="text-[10px] uppercase tracking-wider opacity-85">
                            Paper
                          </span>
                        ) : total > 0 ? (
                          <span className="font-mono text-[10px] opacity-75">
                            {done}/{total}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Must Brainstorm / Break Down on Paper Queue (auto-shown when any step/branch/section is flagged for paper) */}
              {paperQueueItems.length > 0 && (
                <div className="rounded-3xl bg-violet-500/8 border border-violet-500/35 p-4 sm:p-5 space-y-3 shadow-lg">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center space-x-2">
                      <div className="w-7 h-7 rounded-xl bg-violet-500/20 border border-violet-500/40 flex items-center justify-center text-violet-300 shrink-0">
                        <PenTool className="w-3.5 h-3.5" />
                      </div>
                      <div>
                        <div className="text-xs font-extrabold uppercase tracking-wider text-violet-200">
                          Must Brainstorm / Break Down on Paper ({paperQueueItems.length})
                        </div>
                        <p className="text-[11px] text-violet-300/75">
                          Steps &amp; stages flagged as feeling off or needing pen-and-paper clarity
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <ReadAloudButton
                        size="xs"
                        label="Listen List"
                        getText={() =>
                          `Items to break down on paper for ${activePlan.title}: ${paperQueueItems
                            .map(
                              (it, i) =>
                                `${i + 1}. ${it.label}${it.note ? `. Note: ${it.note}` : ''}`
                            )
                            .join('. ')}`
                        }
                      />
                      <button
                        type="button"
                        onClick={handleCopyPaperQueue}
                        className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-xl bg-slate-950 hover:bg-slate-900 text-violet-200 border border-violet-500/35 text-[11px] font-bold transition-colors"
                      >
                        {copiedPaperList ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedPaperList ? 'Copied!' : 'Copy Paper List'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    {paperQueueItems.map(item => (
                      <div
                        key={item.key}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-950/85 border border-violet-500/25 hover:border-violet-400/45 transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setCollapsedStageIds(prev => ({ ...prev, [item.stageId]: false }));
                            if (item.goalId) {
                              setCollapsedGoalIds(prev => ({ ...prev, [item.goalId!]: false }));
                            }
                            if (item.branchId) {
                              setCollapsedBranchIds(prev => ({ ...prev, [item.branchId!]: false }));
                            }
                            document
                              .getElementById(
                                item.goalId
                                  ? `roadmap_goal_${item.goalId}`
                                  : `strategy_stage_${item.stageId}`
                              )
                              ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                          }}
                          className="flex-1 min-w-[180px] text-left space-y-0.5"
                        >
                          <div className="flex items-center gap-2 text-xs font-bold text-slate-100">
                            <span className="px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300 text-[9px] font-extrabold uppercase">
                              {item.kind === 'section' ? 'Paper Stage' : 'Break Down'}
                            </span>
                            <span className="truncate">{item.label}</span>
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {item.context}
                            {item.note?.trim() ? (
                              <span className="text-amber-300/90 ml-1.5">· &ldquo;{item.note.trim()}&rdquo;</span>
                            ) : null}
                          </div>
                        </button>

                        {item.kind !== 'section' && (
                          <button
                            type="button"
                            onClick={() => {
                              if (item.kind === 'step' && item.goalId) {
                                toggleGoalPaperFlag(item.stageId, item.goalId);
                              } else if (item.kind === 'sub' && item.goalId && item.itemId) {
                                toggleSubPaperFlag(item.stageId, item.goalId, item.itemId);
                              } else if (item.kind === 'branch' && item.goalId && item.branchId) {
                                toggleBranchPaperFlag(item.stageId, item.goalId, item.branchId);
                              } else if (
                                item.kind === 'branch_item' &&
                                item.goalId &&
                                item.branchId &&
                                item.itemId
                              ) {
                                toggleBranchItemPaperFlag(
                                  item.stageId,
                                  item.goalId,
                                  item.branchId,
                                  item.itemId
                                );
                              }
                            }}
                            title="Clear paper flag once broken down"
                            className="shrink-0 inline-flex items-center space-x-1 px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 text-[10px] font-bold"
                          >
                            <Check className="w-3 h-3" />
                            <span>Cleared</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Linked Plan Blockers (Problems bound by stable Roadmap ID + legacy tag fallback) */}
              <ProblemLoggerPanel
                key={`roadmap_probs_${activePlan.id}`}
                mode="roadmap"
                title={`Linked Problems (${activePlan.title || 'Plan'})`}
                subtitle="Problems linked to this roadmap survive renames and automatically route fixes into this roadmap's Weekly Goal."
                sourceType="roadmap"
                date={selectedDate}
                sourceRef={activePlan.title}
                filterTag={activePlan.title}
                roadmapPlanId={activePlan.id}
                targetWeekId={activeWeeklyPlan?.id || selectedWeekId}
                defaultCollapsed={true}
              />

              {/* Flexible Plan Sections (Unordered Actions ⇄ Chronological Steps ⇄ Paper Notes — Zero Timelines) */}
              <div className="space-y-5">
                {activePlan.stages.map((stage, idx) => {
                  const mode = resolveSectionMode(stage);
                  const isCollapsed = Boolean(collapsedStageIds[stage.id]);
                  const { done: completedGoals, total: totalGoals } = getStageProgress(stage);
                  const allDone = mode !== 'notes' && totalGoals > 0 && completedGoals === totalGoals;
                  const legacyFieldsCount = [
                    stage.gateCriterion,
                    stage.notPossibleUntil,
                    stage.whatItLooksLike,
                    stage.dayInALife
                  ].filter(v => Boolean(v && v.trim())).length;
                  const detailsOpen = Boolean(openDetailsStageIds[stage.id]);
                  const otherSections = activePlan.stages.filter(s => s.id !== stage.id);

                  return (
                    <article
                      id={`strategy_stage_${stage.id}`}
                      key={stage.id}
                      className={`rounded-3xl border shadow-xl overflow-hidden transition-all ${
                        allDone
                          ? 'bg-slate-900/85 border-emerald-500/30'
                          : mode === 'notes'
                          ? 'bg-slate-900/95 border-violet-500/40'
                          : mode === 'steps'
                          ? 'bg-slate-900/95 border-cyan-500/30'
                          : 'bg-slate-900/95 border-slate-800'
                      }`}
                    >
                      {/* Section Header */}
                      <div className="p-4 sm:p-5 bg-slate-950/70 border-b border-slate-800/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="flex-1 min-w-0 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            {/* 1-Click Mode Switcher: Unordered Actions ⇄ Chronological Steps ⇄ Paper Notes */}
                            <div
                              className="inline-flex items-center p-0.5 rounded-xl bg-slate-900 border border-slate-800"
                              title="Switch section format as your plan becomes clearer"
                            >
                              {(
                                [
                                  {
                                    id: 'actions' as const,
                                    label: 'Unordered Actions',
                                    icon: List,
                                    activeCls: 'bg-amber-500/20 text-amber-300 border-amber-500/35'
                                  },
                                  {
                                    id: 'steps' as const,
                                    label: 'Chronological Steps',
                                    icon: ListOrdered,
                                    activeCls: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/35'
                                  },
                                  {
                                    id: 'notes' as const,
                                    label: 'Needs Paper',
                                    icon: PenTool,
                                    activeCls: 'bg-violet-500/20 text-violet-200 border-violet-500/45'
                                  }
                                ]
                              ).map(opt => {
                                const Icon = opt.icon;
                                const active = mode === opt.id;
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => updateStage(stage.id, { mode: opt.id })}
                                    className={`inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                                      active
                                        ? opt.activeCls
                                        : 'text-slate-500 hover:text-slate-200 border-transparent'
                                    }`}
                                  >
                                    <Icon className="w-3 h-3" />
                                    <span>{opt.label}</span>
                                  </button>
                                );
                              })}
                            </div>

                            {mode !== 'notes' && (
                              <span className="font-mono text-[11px] font-bold text-slate-400">
                                {completedGoals}/{totalGoals} done
                              </span>
                            )}
                          </div>

                          <input
                            type="text"
                            value={stage.title}
                            onChange={e => updateStage(stage.id, { title: e.target.value })}
                            placeholder="Section title..."
                            className="w-full bg-transparent text-base sm:text-lg font-extrabold text-slate-100 focus:outline-none focus:bg-slate-900 rounded-lg px-2 -mx-2 py-0.5 transition-colors"
                          />
                        </div>

                        {/* Section Controls */}
                        <div className="flex items-center space-x-1.5 self-end lg:self-center shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setOpenDetailsStageIds(prev => ({ ...prev, [stage.id]: !detailsOpen }))
                            }
                            className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition-colors ${
                              detailsOpen || legacyFieldsCount > 0
                                ? 'bg-slate-900 text-amber-300 border-amber-500/30 hover:bg-slate-800'
                                : 'bg-slate-900 text-slate-400 hover:text-slate-200 border-slate-800'
                            }`}
                            title="Optional extra details (done criterion, boundaries, notes)"
                          >
                            {legacyFieldsCount > 0 ? `Details (${legacyFieldsCount})` : 'Details'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveStage(idx, -1)}
                            disabled={idx === 0}
                            title="Move section up"
                            className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-slate-200 border border-slate-800 disabled:opacity-30"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveStage(idx, 1)}
                            disabled={idx === activePlan.stages.length - 1}
                            title="Move section down"
                            className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-slate-200 border border-slate-800 disabled:opacity-30"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setCollapsedStageIds(prev => ({ ...prev, [stage.id]: !isCollapsed }))
                            }
                            title={isCollapsed ? 'Expand section' : 'Collapse section'}
                            className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-slate-200 border border-slate-800"
                          >
                            {isCollapsed ? (
                              <ChevronDown className="w-4 h-4" />
                            ) : (
                              <ChevronUp className="w-4 h-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteStage(stage.id)}
                            title="Delete section"
                            className="p-1.5 rounded-lg bg-slate-900 hover:bg-rose-500/20 text-slate-500 hover:text-rose-400 border border-slate-800"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Section Body */}
                      {!isCollapsed && (
                        <div className="p-4 sm:p-5 space-y-4">
                          {mode === 'notes' ? (
                            <div className="space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-violet-500/10 border border-violet-500/35">
                                <div className="flex items-center space-x-2 text-xs text-violet-200">
                                  <PenTool className="w-4 h-4 text-violet-300 shrink-0" />
                                  <span>
                                    <strong className="font-extrabold uppercase tracking-wider text-[11px] mr-1.5">
                                      Paper Stage:
                                    </strong>
                                    Must be brainstormed on paper first. Capture what&apos;s fuzzy, then transcribe or dictate your paper plan below.
                                  </span>
                                </div>
                                <DictateButton
                                  continuous
                                  size="xs"
                                  label="Dictate"
                                  title="Speak freely to dictate thoughts or transcribe paper notes"
                                  onTranscript={text => {
                                    const prev = stage.notesBody || '';
                                    updateStage(stage.id, {
                                      notesBody: prev.trim() ? `${prev.trim()}\n${text}` : text
                                    });
                                  }}
                                />
                              </div>
                              <textarea
                                rows={6}
                                value={stage.notesBody || ''}
                                onChange={e => updateStage(stage.id, { notesBody: e.target.value })}
                                placeholder="What needs to be brainstormed on paper here? Once you work it out on paper, transcribe or dictate the bullets here and convert them into Actions or Steps below..."
                                className="w-full bg-slate-950/90 border border-violet-500/30 focus:border-violet-400/60 rounded-2xl p-4 text-xs sm:text-sm text-slate-100 placeholder-slate-600 focus:outline-none leading-relaxed resize-y"
                              />
                              {stage.proximalGoals.length > 0 && (
                                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-slate-950/70 border border-slate-800 text-[11px] text-slate-400">
                                  <span>
                                    {stage.proximalGoals.length} existing item
                                    {stage.proximalGoals.length === 1 ? '' : 's'} preserved in this section.
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => updateStage(stage.id, { mode: 'steps' })}
                                    className="text-cyan-300 hover:text-cyan-200 font-bold"
                                  >
                                    Switch back to Steps →
                                  </button>
                                </div>
                              )}
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={!stage.notesBody?.trim()}
                                  onClick={() => handleConvertNotesToItems(stage.id, 'actions')}
                                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 text-xs font-bold disabled:opacity-40 transition-colors"
                                >
                                  <List className="w-3.5 h-3.5" />
                                  <span>Turn lines into Unordered Actions</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={!stage.notesBody?.trim()}
                                  onClick={() => handleConvertNotesToItems(stage.id, 'steps')}
                                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35 text-xs font-bold disabled:opacity-40 transition-colors"
                                >
                                  <ListOrdered className="w-3.5 h-3.5" />
                                  <span>Turn lines into Chronological Steps</span>
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-3">
                              <p className="text-[11px] text-slate-500">
                                {mode === 'steps'
                                  ? 'Logical sequence (1 → 2 → 3) — no dates or timelines here. Fork any step into Parallel Branches with collapsible dropdowns that converge at the next step.'
                                  : 'Unrelated actions leading to the same outcome — order does not matter. Flip to Chronological Steps anytime as the path gets clearer.'}
                              </p>

                              {stage.proximalGoals.length === 0 ? (
                                <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-950/50 p-4 text-center text-xs text-slate-500">
                                  No {mode === 'steps' ? 'steps' : 'actions'} yet — type one below or paste a multi-line list from paper.
                                </div>
                              ) : (
                                <div className={mode === 'steps' ? 'space-y-0' : 'space-y-2'}>
                                  {stage.proximalGoals.map((goal, gIdx) => {
                                    const inWeek = isGoalInActiveWeek(goal.text, goal.id);
                                    const inMonth = isGoalInActiveMonth(goal.text, goal.id);
                                    const inQuarter = isGoalInActiveQuarter(goal.text, goal.id);
                                    const goalLinks = {
                                      strategyPlanId: activePlan.id,
                                      strategyStageId: stage.id,
                                      strategyGoalId: goal.id,
                                      sourceLabel: `${activePlan.title} · ${stage.title}`,
                                      completed: goal.completed
                                    };
                                    const subKey = `${stage.id}:${goal.id}`;
                                    const subs = goal.subSteps || [];
                                    const branches = goal.branches || [];
                                    const hasBranches = branches.length > 0;
                                    const showSubInput = Boolean(openSubDraftKey[subKey]);
                                    const hasDropdownContent = hasBranches || subs.length > 0 || showSubInput;
                                    const isGoalCollapsed = Boolean(collapsedGoalIds[goal.id]);
                                    const nextGoal = stage.proximalGoals[gIdx + 1];

                                    const totalBranchItems = branches.reduce(
                                      (acc, br) => acc + (br.items || []).length,
                                      0
                                    );
                                    const doneBranchItems = branches.reduce(
                                      (acc, br) => acc + (br.items || []).filter(i => i.completed).length,
                                      0
                                    );
                                    const allBranchesDone =
                                      hasBranches && totalBranchItems > 0 && doneBranchItems === totalBranchItems;
                                    const doneSubs = subs.filter(s => s.completed).length;

                                    return (
                                      <React.Fragment key={goal.id}>
                                        <div
                                          id={`roadmap_goal_${goal.id}`}
                                          className={`rounded-2xl border transition-colors ${
                                            goal.needsPaper
                                              ? 'bg-violet-500/8 border-violet-400/50 shadow-sm shadow-violet-500/10'
                                              : goal.completed || allBranchesDone
                                              ? 'bg-emerald-500/5 border-emerald-500/25'
                                              : hasBranches
                                              ? 'bg-slate-950/90 border-cyan-500/35 hover:border-cyan-500/50'
                                              : 'bg-slate-950/85 border-slate-800 hover:border-slate-700'
                                          }`}
                                        >
                                          <div className="group/row flex flex-wrap items-center gap-2 px-3 py-2.5">
                                            {/* Step Number Badge (steps mode) or Checkbox (actions mode) */}
                                            {mode === 'steps' ? (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  updateStage(stage.id, {
                                                    proximalGoals: stage.proximalGoals.map(g =>
                                                      g.id === goal.id ? { ...g, completed: !g.completed } : g
                                                    )
                                                  })
                                                }
                                                title={goal.completed ? 'Mark step incomplete' : 'Mark step done'}
                                                className={`w-6 h-6 rounded-lg font-mono text-[11px] font-extrabold flex items-center justify-center shrink-0 transition-all ${
                                                  isGoalEffectivelyDone(goal)
                                                    ? 'bg-emerald-500 text-slate-950'
                                                    : hasBranches
                                                    ? 'bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-400/50'
                                                    : 'bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35'
                                                }`}
                                              >
                                                {isGoalEffectivelyDone(goal) ? (
                                                  <Check className="w-3.5 h-3.5" />
                                                ) : (
                                                  gIdx + 1
                                                )}
                                              </button>
                                            ) : (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  updateStage(stage.id, {
                                                    proximalGoals: stage.proximalGoals.map(g =>
                                                      g.id === goal.id ? { ...g, completed: !g.completed } : g
                                                    )
                                                  })
                                                }
                                                title={goal.completed ? 'Mark action incomplete' : 'Mark action done'}
                                                className="shrink-0"
                                              >
                                                {goal.completed ? (
                                                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                                                ) : (
                                                  <Circle className="w-4 h-4 text-slate-500 hover:text-amber-400" />
                                                )}
                                              </button>
                                            )}

                                            {/* Collapsible Dropdown Chevron when step has sub-steps or parallel branches */}
                                            {hasDropdownContent && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setCollapsedGoalIds(prev => ({
                                                    ...prev,
                                                    [goal.id]: !isGoalCollapsed
                                                  }))
                                                }
                                                title={
                                                  isGoalCollapsed
                                                    ? 'Expand step dropdown'
                                                    : 'Collapse step dropdown'
                                                }
                                                className="p-0.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800/80 transition-colors shrink-0"
                                              >
                                                {isGoalCollapsed ? (
                                                  <ChevronRight className="w-4 h-4" />
                                                ) : (
                                                  <ChevronDown className="w-4 h-4" />
                                                )}
                                              </button>
                                            )}

                                            <input
                                              type="text"
                                              value={goal.text}
                                              onChange={e =>
                                                updateStage(stage.id, {
                                                  proximalGoals: stage.proximalGoals.map(g =>
                                                    g.id === goal.id ? { ...g, text: e.target.value } : g
                                                  )
                                                })
                                              }
                                              placeholder={
                                                hasBranches
                                                  ? 'Parallel step title (e.g. Core V2 Upgrades)...'
                                                  : mode === 'steps'
                                                  ? `Step #${gIdx + 1}...`
                                                  : 'Action...'
                                              }
                                              className={`flex-1 min-w-[150px] bg-transparent text-xs sm:text-sm focus:outline-none ${
                                                goal.completed
                                                  ? 'line-through text-slate-500'
                                                  : 'text-slate-100 font-medium'
                                              }`}
                                            />

                                            {/* Inline Flagged-for-Paper badge when flagged */}
                                            {goal.needsPaper && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setOpenPaperNoteIds(prev => ({
                                                    ...prev,
                                                    [goal.id]: !prev[goal.id]
                                                  }))
                                                }
                                                title="Flagged to break down on paper — click to add/edit what feels wrong"
                                                className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-violet-500/20 text-violet-200 border border-violet-400/45 text-[10px] font-extrabold shrink-0 hover:bg-violet-500/30 transition-colors"
                                              >
                                                <PenTool className="w-2.5 h-2.5" />
                                                <span>Break down on paper</span>
                                              </button>
                                            )}

                                            {/* Inline Dropdown Summary Pill */}
                                            {hasBranches ? (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setCollapsedGoalIds(prev => ({
                                                    ...prev,
                                                    [goal.id]: !isGoalCollapsed
                                                  }))
                                                }
                                                className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border transition-colors shrink-0 ${
                                                  allBranchesDone
                                                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                                                    : 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30 hover:bg-cyan-500/20'
                                                }`}
                                                title="Toggle parallel branches dropdown"
                                              >
                                                <GitBranch className="w-3 h-3" />
                                                <span>
                                                  {branches.length} parallel
                                                  {totalBranchItems > 0
                                                    ? ` · ${doneBranchItems}/${totalBranchItems}`
                                                    : ''}
                                                </span>
                                              </button>
                                            ) : subs.length > 0 ? (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setCollapsedGoalIds(prev => ({
                                                    ...prev,
                                                    [goal.id]: !isGoalCollapsed
                                                  }))
                                                }
                                                className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border transition-colors shrink-0 ${
                                                  doneSubs === subs.length
                                                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                                                    : 'bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800'
                                                }`}
                                                title="Toggle sub-steps dropdown"
                                              >
                                                <span>
                                                  {doneSubs}/{subs.length} sub
                                                </span>
                                              </button>
                                            ) : null}

                                            <div className="flex flex-wrap items-center gap-1 shrink-0">
                                              {/* 1-Click Flag this step to break down on paper */}
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  if (!goal.needsPaper) {
                                                    setOpenPaperNoteIds(prev => ({ ...prev, [goal.id]: true }));
                                                  }
                                                  toggleGoalPaperFlag(stage.id, goal.id);
                                                }}
                                                title={
                                                  goal.needsPaper
                                                    ? 'Clear paper breakdown flag'
                                                    : 'Flag this step — feels wrong, break down on paper'
                                                }
                                                className={`inline-flex items-center space-x-1 px-1.5 py-0.5 rounded-md border text-[10px] font-bold transition-colors ${
                                                  goal.needsPaper
                                                    ? 'bg-violet-500/20 text-violet-200 border-violet-400/50'
                                                    : 'bg-slate-900 text-violet-300/80 border-slate-800 hover:text-violet-200 hover:border-violet-500/45 hover:bg-violet-500/10'
                                                }`}
                                              >
                                                <Flag className="w-2.5 h-2.5" />
                                                <span>{goal.needsPaper ? 'Flagged' : 'Flag'}</span>
                                              </button>

                                              {/* Reorder arrows (subtle until hover) */}
                                              <div className="inline-flex items-center opacity-50 group-hover/row:opacity-100 transition-opacity">
                                                <button
                                                  type="button"
                                                  onClick={() => handleMoveGoalInStage(stage.id, gIdx, -1)}
                                                  disabled={gIdx === 0}
                                                  title="Move up"
                                                  className="p-1 rounded text-slate-500 hover:text-slate-200 disabled:opacity-25"
                                                >
                                                  <ArrowUp className="w-3 h-3" />
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={() => handleMoveGoalInStage(stage.id, gIdx, 1)}
                                                  disabled={gIdx === stage.proximalGoals.length - 1}
                                                  title="Move down"
                                                  className="p-1 rounded text-slate-500 hover:text-slate-200 disabled:opacity-25"
                                                >
                                                  <ArrowDown className="w-3 h-3" />
                                                </button>
                                              </div>

                                              {/* Break down into simple sub-steps (when not using parallel branches) */}
                                              {!hasBranches && (
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    setCollapsedGoalIds(prev => ({ ...prev, [goal.id]: false }));
                                                    setOpenSubDraftKey(prev => ({
                                                      ...prev,
                                                      [subKey]: !prev[subKey]
                                                    }));
                                                  }}
                                                  title="Break this down into simple sub-actions / sub-steps"
                                                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold border transition-colors ${
                                                    showSubInput || subs.length > 0
                                                      ? 'bg-slate-800 text-slate-200 border-slate-700'
                                                      : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
                                                  }`}
                                                >
                                                  + Sub{subs.length > 0 ? ` (${subs.length})` : ''}
                                                </button>
                                              )}

                                              {/* Fork into Parallel Branches (only in Chronological Steps mode, or if already branched) */}
                                              {(mode === 'steps' || hasBranches) && (
                                                <button
                                                  type="button"
                                                  onClick={() => handleAddBranchToGoal(stage.id, goal.id)}
                                                  title={
                                                    hasBranches
                                                      ? 'Add another parallel branch to this step'
                                                      : 'Run parallel branches inside this step that converge at the next step'
                                                  }
                                                  className={`inline-flex items-center space-x-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold border transition-colors ${
                                                    hasBranches
                                                      ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35 hover:bg-cyan-500/25'
                                                      : 'bg-slate-900 text-cyan-400/90 border-slate-800 hover:border-cyan-500/40 hover:text-cyan-300'
                                                  }`}
                                                >
                                                  <GitBranch className="w-2.5 h-2.5" />
                                                  <span>{hasBranches ? '+ Branch' : '+ Parallel'}</span>
                                                </button>
                                              )}

                                              {/* Move to another section when 2+ sections exist */}
                                              {otherSections.length > 0 && (
                                                <select
                                                  value=""
                                                  onChange={e => {
                                                    if (e.target.value) {
                                                      handleMoveGoalToSection(stage.id, goal.id, e.target.value);
                                                    }
                                                  }}
                                                  title="Move item to another section (e.g. from Action Cluster to Chronological Steps)"
                                                  className="rounded-md bg-slate-900 border border-slate-800 text-[10px] font-semibold text-slate-400 hover:text-slate-200 px-1 py-0.5 focus:outline-none cursor-pointer max-w-[78px] opacity-65 group-hover/row:opacity-100 transition-opacity"
                                                >
                                                  <option value="">Move →</option>
                                                  {otherSections.map(os => (
                                                    <option key={os.id} value={os.id} className="bg-slate-950 text-slate-200">
                                                      {os.title}
                                                    </option>
                                                  ))}
                                                </select>
                                              )}

                                              {/* Unified Segmented Pull to Calendar Pill (Quarter | Month | Week) */}
                                              <div
                                                className="inline-flex items-center rounded-md border border-slate-800 bg-slate-900 overflow-hidden divide-x divide-slate-800"
                                                title="Pull this item into your Quarter, Month, or Week plan"
                                              >
                                                <button
                                                  type="button"
                                                  onClick={() => handlePullGoalToQuarter(goal.text, goalLinks)}
                                                  title={
                                                    inQuarter
                                                      ? `In ${activeQuarterKey} — open Quarterly Plan`
                                                      : `Pull into ${activeQuarterKey} Quarterly Plan`
                                                  }
                                                  className={`px-1.5 py-0.5 text-[10px] font-bold transition-colors ${
                                                    inQuarter
                                                      ? 'bg-cyan-500/20 text-cyan-300'
                                                      : 'text-cyan-400/80 hover:bg-slate-800 hover:text-cyan-300'
                                                  }`}
                                                >
                                                  {inQuarter ? `✓${activeQuarterKey.slice(5)}` : activeQuarterKey.slice(5)}
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={() => handlePullGoalToMonth(goal.text, goalLinks)}
                                                  title={
                                                    inMonth
                                                      ? `In ${activeMonthKey} — open Monthly Plan`
                                                      : `Pull into ${activeMonthKey} Monthly Plan`
                                                  }
                                                  className={`px-1.5 py-0.5 text-[10px] font-bold transition-colors ${
                                                    inMonth
                                                      ? 'bg-purple-500/20 text-purple-300'
                                                      : 'text-purple-400/80 hover:bg-slate-800 hover:text-purple-300'
                                                  }`}
                                                >
                                                  {inMonth ? '✓Mo' : 'Mo'}
                                                </button>
                                                {activeWeeklyPlan && (
                                                  <button
                                                    type="button"
                                                    onClick={() => handlePullGoalToWeek(goal.text, goalLinks)}
                                                    title={
                                                      inWeek
                                                        ? `In Week ${activeWeeklyPlan.weekNumber} — open Weekly Plan`
                                                        : `Pull into Week ${activeWeeklyPlan.weekNumber}`
                                                    }
                                                    className={`px-1.5 py-0.5 text-[10px] font-bold transition-colors ${
                                                      inWeek
                                                        ? 'bg-emerald-500/20 text-emerald-300'
                                                        : 'text-amber-300/90 hover:bg-slate-800 hover:text-amber-200'
                                                    }`}
                                                  >
                                                    {inWeek ? `✓W${activeWeeklyPlan.weekNumber}` : `W${activeWeeklyPlan.weekNumber}`}
                                                  </button>
                                                )}
                                              </div>

                                              <button
                                                type="button"
                                                onClick={() =>
                                                  updateStage(stage.id, {
                                                    proximalGoals: stage.proximalGoals.filter(g => g.id !== goal.id)
                                                  })
                                                }
                                                title="Remove item"
                                                className="p-1 rounded text-slate-500 hover:text-rose-400 opacity-50 group-hover/row:opacity-100 transition-all"
                                              >
                                                <Trash2 className="w-3.5 h-3.5" />
                                              </button>
                                            </div>
                                          </div>

                                          {/* Optional 1-line Paper Flag Note (shown when flagged & note exists or toggled open) */}
                                          {goal.needsPaper &&
                                            (Boolean(openPaperNoteIds[goal.id]) ||
                                              Boolean(goal.paperFlagNote?.trim())) && (
                                              <div className="px-3 pb-2.5 flex items-center gap-2">
                                                <PenTool className="w-3 h-3 text-violet-300 shrink-0" />
                                                <input
                                                  type="text"
                                                  value={goal.paperFlagNote || ''}
                                                  onChange={e =>
                                                    updateGoalPaperNote(stage.id, goal.id, e.target.value)
                                                  }
                                                  placeholder="Optional: what feels wrong about this step? (to break down on paper)..."
                                                  className="flex-1 bg-slate-900/90 border border-violet-500/35 focus:border-violet-400/60 rounded-lg px-2.5 py-1 text-[11px] text-violet-100 placeholder-slate-500 focus:outline-none"
                                                />
                                                <DictateButton
                                                  size="xs"
                                                  title="Dictate what feels wrong about this step"
                                                  onTranscript={text => {
                                                    const prev = (goal.paperFlagNote || '').trim();
                                                    updateGoalPaperNote(
                                                      stage.id,
                                                      goal.id,
                                                      prev ? `${prev} ${text}` : text
                                                    );
                                                  }}
                                                />
                                              </div>
                                            )}

                                          {/* Parallel Branches Dropdown Container */}
                                          {hasBranches && !isGoalCollapsed && (
                                            <div className="px-3 sm:px-4 pb-3.5 pt-2.5 border-t border-slate-800/70 bg-slate-950/60 space-y-2.5">
                                              <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div className="inline-flex items-center space-x-1.5 text-[10px] font-extrabold uppercase tracking-wider text-cyan-400">
                                                  <GitBranch className="w-3.5 h-3.5" />
                                                  <span>
                                                    Parallel Branches · {branches.length} running in parallel
                                                  </span>
                                                </div>
                                                <div className="flex items-center gap-1.5">
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      const allBrCollapsed = branches.every(
                                                        b => Boolean(collapsedBranchIds[b.id])
                                                      );
                                                      const patch: Record<string, boolean> = {};
                                                      branches.forEach(b => {
                                                        patch[b.id] = !allBrCollapsed;
                                                      });
                                                      setCollapsedBranchIds(prev => ({ ...prev, ...patch }));
                                                    }}
                                                    className="px-2 py-0.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-slate-200 border border-slate-800 text-[10px] font-bold"
                                                  >
                                                    {branches.every(b => Boolean(collapsedBranchIds[b.id]))
                                                      ? 'Expand all'
                                                      : 'Collapse all'}
                                                  </button>
                                                  <button
                                                    type="button"
                                                    onClick={() => handleAddBranchToGoal(stage.id, goal.id)}
                                                    className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35 text-[10px] font-bold"
                                                  >
                                                    <Plus className="w-3 h-3" />
                                                    <span>Add Branch</span>
                                                  </button>
                                                </div>
                                              </div>

                                              {/* Vertical Parallel Rail holding collapsible Branch Dropdowns */}
                                              <div className="pl-3 sm:pl-4 border-l-2 border-cyan-500/35 space-y-2">
                                                {branches.map((branch, bIdx) => {
                                                  const accent = BRANCH_ACCENTS[bIdx % BRANCH_ACCENTS.length];
                                                  const letter = String.fromCharCode(65 + (bIdx % 26));
                                                  const brMode = branch.mode || 'steps';
                                                  const brItems = branch.items || [];
                                                  const brDone = brItems.filter(i => i.completed).length;
                                                  const brAllDone = brItems.length > 0 && brDone === brItems.length;
                                                  const brCollapsed = Boolean(collapsedBranchIds[branch.id]);
                                                  const draftKey = `${stage.id}:${goal.id}:${branch.id}`;
                                                  const siblingBranches = branches.filter(
                                                    sb => sb.id !== branch.id
                                                  );

                                                  return (
                                                    <div
                                                      key={branch.id}
                                                      className={`rounded-xl border border-slate-800 border-l-4 ${accent.border} bg-slate-900/80 overflow-hidden`}
                                                    >
                                                      {/* Branch Dropdown Header */}
                                                      <div className="flex flex-wrap items-center gap-2 px-3 py-2 bg-slate-900/95">
                                                        <button
                                                          type="button"
                                                          onClick={() =>
                                                            setCollapsedBranchIds(prev => ({
                                                              ...prev,
                                                              [branch.id]: !brCollapsed
                                                            }))
                                                          }
                                                          title={
                                                            brCollapsed
                                                              ? 'Expand branch sub-steps'
                                                              : 'Collapse branch sub-steps'
                                                          }
                                                          className="p-0.5 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors shrink-0"
                                                        >
                                                          {brCollapsed ? (
                                                            <ChevronRight className="w-3.5 h-3.5" />
                                                          ) : (
                                                            <ChevronDown className="w-3.5 h-3.5" />
                                                          )}
                                                        </button>

                                                        <span
                                                          className={`px-1.5 py-0.5 rounded-md border font-mono text-[10px] font-extrabold shrink-0 ${
                                                            brAllDone
                                                              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                                                              : accent.badge
                                                          }`}
                                                        >
                                                          {letter}
                                                        </span>

                                                        <input
                                                          type="text"
                                                          value={branch.title}
                                                          onChange={e =>
                                                            handleUpdateBranch(stage.id, goal.id, branch.id, {
                                                              title: e.target.value
                                                            })
                                                          }
                                                          placeholder="Branch name (e.g. Enhancing onboarding, Classifying reactions)..."
                                                          className="flex-1 min-w-[140px] bg-transparent text-xs font-bold text-slate-100 placeholder-slate-600 focus:outline-none focus:bg-slate-950/70 rounded px-1.5 py-0.5"
                                                        />

                                                        {branch.needsPaper && (
                                                          <button
                                                            type="button"
                                                            onClick={() =>
                                                              setOpenPaperNoteIds(prev => ({
                                                                ...prev,
                                                                [branch.id]: !prev[branch.id]
                                                              }))
                                                            }
                                                            title="Flagged to break down on paper — click to add/edit note"
                                                            className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded-md bg-violet-500/20 text-violet-200 border border-violet-400/45 text-[10px] font-extrabold shrink-0 hover:bg-violet-500/30"
                                                          >
                                                            <PenTool className="w-2.5 h-2.5" />
                                                            <span>Paper</span>
                                                          </button>
                                                        )}

                                                        <span
                                                          className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-md shrink-0 ${
                                                            brAllDone
                                                              ? 'bg-emerald-500/15 text-emerald-300'
                                                              : 'bg-slate-950 text-slate-400'
                                                          }`}
                                                        >
                                                          {brDone}/{brItems.length}
                                                        </span>

                                                        {/* Per-Branch Mode Toggle: Steps ⇄ Actions */}
                                                        <button
                                                          type="button"
                                                          onClick={() =>
                                                            handleUpdateBranch(stage.id, goal.id, branch.id, {
                                                              mode: brMode === 'steps' ? 'actions' : 'steps'
                                                            })
                                                          }
                                                          title="Toggle this branch between chronological sub-steps (1→2→3) and unordered actions"
                                                          className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded-md border text-[10px] font-bold shrink-0 transition-colors ${
                                                            brMode === 'steps'
                                                              ? 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30 hover:bg-cyan-500/20'
                                                              : 'bg-amber-500/10 text-amber-300 border-amber-500/30 hover:bg-amber-500/20'
                                                          }`}
                                                        >
                                                          {brMode === 'steps' ? (
                                                            <ListOrdered className="w-2.5 h-2.5" />
                                                          ) : (
                                                            <List className="w-2.5 h-2.5" />
                                                          )}
                                                          <span>{brMode === 'steps' ? 'Steps' : 'Actions'}</span>
                                                        </button>

                                                        <div className="flex items-center gap-0.5 shrink-0">
                                                          <button
                                                            type="button"
                                                            onClick={() => {
                                                              if (!branch.needsPaper) {
                                                                setOpenPaperNoteIds(prev => ({
                                                                  ...prev,
                                                                  [branch.id]: true
                                                                }));
                                                              }
                                                              toggleBranchPaperFlag(
                                                                stage.id,
                                                                goal.id,
                                                                branch.id
                                                              );
                                                            }}
                                                            title={
                                                              branch.needsPaper
                                                                ? 'Clear paper breakdown flag on this branch'
                                                                : 'Flag this branch — feels wrong, break down on paper'
                                                            }
                                                            className={`inline-flex items-center space-x-1 px-1.5 py-0.5 rounded-md border text-[10px] font-bold transition-colors ${
                                                              branch.needsPaper
                                                                ? 'bg-violet-500/20 text-violet-200 border-violet-400/45'
                                                                : 'bg-slate-950/70 text-violet-300/80 border-slate-800 hover:text-violet-200 hover:border-violet-500/40'
                                                            }`}
                                                          >
                                                            <Flag className="w-2.5 h-2.5" />
                                                            <span>{branch.needsPaper ? 'Flagged' : 'Flag'}</span>
                                                          </button>
                                                          <button
                                                            type="button"
                                                            onClick={() =>
                                                              handleMoveBranch(stage.id, goal.id, bIdx, -1)
                                                            }
                                                            disabled={bIdx === 0}
                                                            title="Move branch up"
                                                            className="p-1 rounded text-slate-500 hover:text-slate-200 disabled:opacity-25"
                                                          >
                                                            <ArrowUp className="w-3 h-3" />
                                                          </button>
                                                          <button
                                                            type="button"
                                                            onClick={() =>
                                                              handleMoveBranch(stage.id, goal.id, bIdx, 1)
                                                            }
                                                            disabled={bIdx === branches.length - 1}
                                                            title="Move branch down"
                                                            className="p-1 rounded text-slate-500 hover:text-slate-200 disabled:opacity-25"
                                                          >
                                                            <ArrowDown className="w-3 h-3" />
                                                          </button>
                                                          <button
                                                            type="button"
                                                            onClick={() =>
                                                              handleDeleteBranch(stage.id, goal.id, branch.id)
                                                            }
                                                            title="Delete branch"
                                                            className="p-1 rounded text-slate-500 hover:text-rose-400"
                                                          >
                                                            <Trash2 className="w-3 h-3" />
                                                          </button>
                                                        </div>
                                                      </div>

                                                      {/* Optional 1-line Paper Flag Note on Branch */}
                                                      {branch.needsPaper &&
                                                        (Boolean(openPaperNoteIds[branch.id]) ||
                                                          Boolean(branch.paperFlagNote?.trim())) && (
                                                          <div className="px-3 py-1.5 border-t border-violet-500/25 bg-violet-500/5 flex items-center gap-1.5">
                                                            <PenTool className="w-3 h-3 text-violet-300 shrink-0" />
                                                            <input
                                                              type="text"
                                                              value={branch.paperFlagNote || ''}
                                                              onChange={e =>
                                                                handleUpdateBranch(stage.id, goal.id, branch.id, {
                                                                  paperFlagNote: e.target.value
                                                                })
                                                              }
                                                              placeholder="Optional: what feels wrong about this branch?"
                                                              className="flex-1 bg-slate-950/80 border border-violet-500/35 rounded-lg px-2 py-0.5 text-[11px] text-violet-100 placeholder-slate-500 focus:outline-none"
                                                            />
                                                            <DictateButton
                                                              size="xs"
                                                              title="Dictate what feels wrong about this branch"
                                                              onTranscript={text => {
                                                                const prev = (branch.paperFlagNote || '').trim();
                                                                handleUpdateBranch(stage.id, goal.id, branch.id, {
                                                                  paperFlagNote: prev ? `${prev} ${text}` : text
                                                                });
                                                              }}
                                                            />
                                                          </div>
                                                        )}

                                                      {/* Branch Dropdown Body */}
                                                      {!brCollapsed && (
                                                        <div className="px-3 pb-2.5 pt-2 border-t border-slate-800/70 space-y-1.5 bg-slate-950/45">
                                                          {brItems.length === 0 ? (
                                                            <div className="text-[11px] text-slate-500 italic py-1 px-1">
                                                              No {brMode === 'steps' ? 'sub-steps' : 'actions'} in this branch yet — add or paste lines below.
                                                            </div>
                                                          ) : (
                                                            brItems.map((bItem, biIdx) => {
                                                              const bInWeek = isGoalInActiveWeek(
                                                                bItem.text,
                                                                bItem.id
                                                              );
                                                              const bInMonth = isGoalInActiveMonth(
                                                                bItem.text,
                                                                bItem.id
                                                              );
                                                              const bInQuarter = isGoalInActiveQuarter(
                                                                bItem.text,
                                                                bItem.id
                                                              );
                                                              const bItemLinks = {
                                                                strategyPlanId: activePlan.id,
                                                                strategyStageId: stage.id,
                                                                strategyGoalId: bItem.id,
                                                                sourceLabel: `${activePlan.title} · ${
                                                                  branch.title || goal.text.slice(0, 20)
                                                                }`,
                                                                completed: bItem.completed
                                                              };

                                                              return (
                                                                <div
                                                                  key={bItem.id}
                                                                  className={`flex flex-wrap items-center gap-1.5 py-1 px-2 rounded-lg border text-xs ${
                                                                    bItem.needsPaper
                                                                      ? 'bg-violet-500/10 border-violet-400/45'
                                                                      : 'bg-slate-950/75 border-slate-800/70 hover:border-slate-700/80'
                                                                  }`}
                                                                >
                                                                  {brMode === 'steps' ? (
                                                                    <button
                                                                      type="button"
                                                                      onClick={() =>
                                                                        handleUpdateBranch(
                                                                          stage.id,
                                                                          goal.id,
                                                                          branch.id,
                                                                          {
                                                                            items: brItems.map(it =>
                                                                              it.id === bItem.id
                                                                                ? {
                                                                                    ...it,
                                                                                    completed: !it.completed
                                                                                  }
                                                                                : it
                                                                            )
                                                                          }
                                                                        )
                                                                      }
                                                                      className={`w-5 h-5 rounded-md font-mono text-[10px] font-extrabold flex items-center justify-center shrink-0 transition-all ${
                                                                        bItem.completed
                                                                          ? 'bg-emerald-500 text-slate-950'
                                                                          : accent.num
                                                                      }`}
                                                                    >
                                                                      {bItem.completed ? (
                                                                        <Check className="w-3 h-3" />
                                                                      ) : (
                                                                        biIdx + 1
                                                                      )}
                                                                    </button>
                                                                  ) : (
                                                                    <button
                                                                      type="button"
                                                                      onClick={() =>
                                                                        handleUpdateBranch(
                                                                          stage.id,
                                                                          goal.id,
                                                                          branch.id,
                                                                          {
                                                                            items: brItems.map(it =>
                                                                              it.id === bItem.id
                                                                                ? {
                                                                                    ...it,
                                                                                    completed: !it.completed
                                                                                  }
                                                                                : it
                                                                            )
                                                                          }
                                                                        )
                                                                      }
                                                                      className="shrink-0"
                                                                    >
                                                                      {bItem.completed ? (
                                                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                                                                      ) : (
                                                                        <Circle className="w-3.5 h-3.5 text-slate-500 hover:text-amber-400" />
                                                                      )}
                                                                    </button>
                                                                  )}

                                                                  <input
                                                                    type="text"
                                                                    value={bItem.text}
                                                                    onChange={e =>
                                                                      handleUpdateBranch(
                                                                        stage.id,
                                                                        goal.id,
                                                                        branch.id,
                                                                        {
                                                                          items: brItems.map(it =>
                                                                            it.id === bItem.id
                                                                              ? { ...it, text: e.target.value }
                                                                              : it
                                                                          )
                                                                        }
                                                                      )
                                                                    }
                                                                    className={`flex-1 min-w-[130px] bg-transparent text-xs focus:outline-none ${
                                                                      bItem.completed
                                                                        ? 'line-through text-slate-500'
                                                                        : 'text-slate-200'
                                                                    }`}
                                                                  />

                                                                  <div className="flex flex-wrap items-center gap-1 shrink-0">
                                                                    <button
                                                                      type="button"
                                                                      onClick={() =>
                                                                        toggleBranchItemPaperFlag(
                                                                          stage.id,
                                                                          goal.id,
                                                                          branch.id,
                                                                          bItem.id
                                                                        )
                                                                      }
                                                                      title={
                                                                        bItem.needsPaper
                                                                          ? 'Clear paper breakdown flag'
                                                                          : 'Flag this sub-step — feels wrong, break down on paper'
                                                                      }
                                                                      className={`p-0.5 rounded transition-colors ${
                                                                        bItem.needsPaper
                                                                          ? 'bg-violet-500/25 text-violet-200'
                                                                          : 'text-slate-500 hover:text-violet-300'
                                                                      }`}
                                                                    >
                                                                      <Flag className="w-3 h-3" />
                                                                    </button>
                                                                    <button
                                                                      type="button"
                                                                      onClick={() =>
                                                                        handleMoveBranchItem(
                                                                          stage.id,
                                                                          goal.id,
                                                                          branch.id,
                                                                          biIdx,
                                                                          -1
                                                                        )
                                                                      }
                                                                      disabled={biIdx === 0}
                                                                      title="Move up"
                                                                      className="p-0.5 text-slate-500 hover:text-slate-200 disabled:opacity-25"
                                                                    >
                                                                      <ArrowUp className="w-3 h-3" />
                                                                    </button>
                                                                    <button
                                                                      type="button"
                                                                      onClick={() =>
                                                                        handleMoveBranchItem(
                                                                          stage.id,
                                                                          goal.id,
                                                                          branch.id,
                                                                          biIdx,
                                                                          1
                                                                        )
                                                                      }
                                                                      disabled={biIdx === brItems.length - 1}
                                                                      title="Move down"
                                                                      className="p-0.5 text-slate-500 hover:text-slate-200 disabled:opacity-25"
                                                                    >
                                                                      <ArrowDown className="w-3 h-3" />
                                                                    </button>

                                                                    {siblingBranches.length > 0 && (
                                                                      <select
                                                                        value=""
                                                                        onChange={e => {
                                                                          if (e.target.value) {
                                                                            handleMoveBranchItemToSibling(
                                                                              stage.id,
                                                                              goal.id,
                                                                              branch.id,
                                                                              bItem.id,
                                                                              e.target.value
                                                                            );
                                                                          }
                                                                        }}
                                                                        title="Move to another parallel branch"
                                                                        className="rounded bg-slate-900 border border-slate-800 text-[10px] font-semibold text-slate-400 hover:text-slate-200 px-1 py-0.5 focus:outline-none cursor-pointer max-w-[74px]"
                                                                      >
                                                                        <option value="">Branch →</option>
                                                                        {siblingBranches.map(sb => (
                                                                          <option
                                                                            key={sb.id}
                                                                            value={sb.id}
                                                                            className="bg-slate-950 text-slate-200"
                                                                          >
                                                                            {sb.title || 'Untitled'}
                                                                          </option>
                                                                        ))}
                                                                      </select>
                                                                    )}

                                                                    <button
                                                                      type="button"
                                                                      onClick={() =>
                                                                        handlePullGoalToQuarter(
                                                                          bItem.text,
                                                                          bItemLinks
                                                                        )
                                                                      }
                                                                      className={`px-1 py-0.5 rounded text-[10px] font-bold border ${
                                                                        bInQuarter
                                                                          ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/35'
                                                                          : 'bg-slate-900 text-cyan-400 border-slate-800 hover:border-cyan-500/40'
                                                                      }`}
                                                                    >
                                                                      {bInQuarter
                                                                        ? `✓ ${activeQuarterKey.slice(5)}`
                                                                        : `+ ${activeQuarterKey.slice(5)}`}
                                                                    </button>
                                                                    <button
                                                                      type="button"
                                                                      onClick={() =>
                                                                        handlePullGoalToMonth(
                                                                          bItem.text,
                                                                          bItemLinks
                                                                        )
                                                                      }
                                                                      className={`px-1 py-0.5 rounded text-[10px] font-bold border ${
                                                                        bInMonth
                                                                          ? 'bg-purple-500/20 text-purple-300 border-purple-500/35'
                                                                          : 'bg-slate-900 text-purple-400 border-slate-800 hover:border-purple-500/40'
                                                                      }`}
                                                                    >
                                                                      {bInMonth ? '✓ Mo' : '+ Mo'}
                                                                    </button>
                                                                    {activeWeeklyPlan && (
                                                                      <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                          handlePullGoalToWeek(
                                                                            bItem.text,
                                                                            bItemLinks
                                                                          )
                                                                        }
                                                                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                                                          bInWeek
                                                                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35'
                                                                            : 'bg-slate-900 text-amber-300 border-slate-800 hover:border-amber-500/40'
                                                                        }`}
                                                                      >
                                                                        {bInWeek
                                                                          ? `✓ W${activeWeeklyPlan.weekNumber}`
                                                                          : `+ W${activeWeeklyPlan.weekNumber}`}
                                                                      </button>
                                                                    )}

                                                                    <button
                                                                      type="button"
                                                                      onClick={() =>
                                                                        handleUpdateBranch(
                                                                          stage.id,
                                                                          goal.id,
                                                                          branch.id,
                                                                          {
                                                                            items: brItems.filter(
                                                                              it => it.id !== bItem.id
                                                                            )
                                                                          }
                                                                        )
                                                                      }
                                                                      title="Remove sub-step"
                                                                      className="p-0.5 text-slate-600 hover:text-rose-400"
                                                                    >
                                                                      <Trash2 className="w-3 h-3" />
                                                                    </button>
                                                                  </div>
                                                                </div>
                                                              );
                                                            })
                                                          )}

                                                          {/* Quick-add inside branch (supports multi-line paste) */}
                                                          <form
                                                            onSubmit={e => {
                                                              e.preventDefault();
                                                              const raw = branchItemDrafts[draftKey] || '';
                                                              if (!raw.trim()) return;
                                                              handleAddItemsToBranch(
                                                                stage.id,
                                                                goal.id,
                                                                branch.id,
                                                                raw
                                                              );
                                                              setBranchItemDrafts(prev => ({
                                                                ...prev,
                                                                [draftKey]: ''
                                                              }));
                                                            }}
                                                            className="flex items-center gap-1.5 pt-1"
                                                          >
                                                            <input
                                                              type="text"
                                                              value={branchItemDrafts[draftKey] || ''}
                                                              onChange={e =>
                                                                setBranchItemDrafts(prev => ({
                                                                  ...prev,
                                                                  [draftKey]: e.target.value
                                                                }))
                                                              }
                                                              onPaste={e => {
                                                                const pasted = e.clipboardData.getData('text');
                                                                if (pasted.includes('\n')) {
                                                                  e.preventDefault();
                                                                  handleAddItemsToBranch(
                                                                    stage.id,
                                                                    goal.id,
                                                                    branch.id,
                                                                    pasted
                                                                  );
                                                                }
                                                              }}
                                                              placeholder={
                                                                brMode === 'steps'
                                                                  ? `Add sub-step #${brItems.length + 1} to "${
                                                                      branch.title || `Branch ${letter}`
                                                                    }" (or paste lines)...`
                                                                  : `Add action to "${
                                                                      branch.title || `Branch ${letter}`
                                                                    }" (or paste lines)...`
                                                              }
                                                              className="flex-1 bg-slate-900 border border-slate-800 focus:border-cyan-500/45 rounded-lg px-2.5 py-1 text-xs text-slate-200 placeholder-slate-600 focus:outline-none"
                                                            />
                                                            <DictateButton
                                                              size="xs"
                                                              title="Dictate sub-step into this branch"
                                                              onTranscript={text =>
                                                                setBranchItemDrafts(prev => ({
                                                                  ...prev,
                                                                  [draftKey]: prev[draftKey]?.trim()
                                                                    ? `${prev[draftKey].trim()} ${text}`
                                                                    : text
                                                                }))
                                                              }
                                                            />
                                                            <button
                                                              type="submit"
                                                              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold shrink-0"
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

                                              {/* Convergence Point Footer */}
                                              <div
                                                className={`flex items-center space-x-2 px-3 py-1.5 rounded-xl border text-[11px] font-bold ${
                                                  allBranchesDone
                                                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                                                    : 'bg-slate-900/90 border-slate-800 text-slate-400'
                                                }`}
                                              >
                                                <GitMerge className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
                                                <span className="truncate">
                                                  All {branches.length} parallel branches converge →{' '}
                                                  <span className="text-slate-200">
                                                    {nextGoal
                                                      ? `Step ${gIdx + 2}: ${nextGoal.text || 'Next step'}`
                                                      : activePlan.targetOutcome?.trim() || 'Section Complete'}
                                                  </span>
                                                </span>
                                              </div>
                                            </div>
                                          )}

                                          {/* Simple Nested Sub-Actions / Sub-Steps (collapsible dropdown) */}
                                          {!hasBranches && (subs.length > 0 || showSubInput) && !isGoalCollapsed && (
                                            <div className="pl-9 pr-3 pb-2.5 pt-1 border-t border-slate-800/60 space-y-1.5">
                                              {subs.map(sub => {
                                                const subInWeek = isGoalInActiveWeek(sub.text, sub.id);
                                                return (
                                                  <div
                                                    key={sub.id}
                                                    className={`flex items-center gap-2 py-0.5 px-1.5 rounded-lg text-xs ${
                                                      sub.needsPaper
                                                        ? 'bg-violet-500/10 border border-violet-400/40'
                                                        : ''
                                                    }`}
                                                  >
                                                    <CornerDownRight className="w-3 h-3 text-slate-600 shrink-0" />
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        updateStage(stage.id, {
                                                          proximalGoals: stage.proximalGoals.map(g =>
                                                            g.id === goal.id
                                                              ? {
                                                                  ...g,
                                                                  subSteps: (g.subSteps || []).map(s =>
                                                                    s.id === sub.id
                                                                      ? { ...s, completed: !s.completed }
                                                                      : s
                                                                  )
                                                                }
                                                              : g
                                                          )
                                                        })
                                                      }
                                                      className="shrink-0"
                                                    >
                                                      {sub.completed ? (
                                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                                                      ) : (
                                                        <Circle className="w-3.5 h-3.5 text-slate-500 hover:text-amber-400" />
                                                      )}
                                                    </button>
                                                    <input
                                                      type="text"
                                                      value={sub.text}
                                                      onChange={e =>
                                                        updateStage(stage.id, {
                                                          proximalGoals: stage.proximalGoals.map(g =>
                                                            g.id === goal.id
                                                              ? {
                                                                  ...g,
                                                                  subSteps: (g.subSteps || []).map(s =>
                                                                    s.id === sub.id
                                                                      ? { ...s, text: e.target.value }
                                                                      : s
                                                                  )
                                                                }
                                                              : g
                                                          )
                                                        })
                                                      }
                                                      className={`flex-1 min-w-0 bg-transparent text-xs focus:outline-none ${
                                                        sub.completed
                                                          ? 'line-through text-slate-500'
                                                          : 'text-slate-300'
                                                      }`}
                                                    />
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        toggleSubPaperFlag(stage.id, goal.id, sub.id)
                                                      }
                                                      title={
                                                        sub.needsPaper
                                                          ? 'Clear paper breakdown flag'
                                                          : 'Flag this sub-step — feels wrong, break down on paper'
                                                      }
                                                      className={`p-0.5 rounded shrink-0 transition-colors ${
                                                        sub.needsPaper
                                                          ? 'bg-violet-500/25 text-violet-200'
                                                          : 'text-slate-600 hover:text-violet-300'
                                                      }`}
                                                    >
                                                      <Flag className="w-3 h-3" />
                                                    </button>
                                                    {activeWeeklyPlan && (
                                                      <button
                                                        type="button"
                                                        onClick={() =>
                                                          handlePullGoalToWeek(sub.text, {
                                                            strategyPlanId: activePlan.id,
                                                            strategyStageId: stage.id,
                                                            strategyGoalId: sub.id,
                                                            sourceLabel: `${activePlan.title} · ${goal.text.slice(0, 24)}`,
                                                            completed: sub.completed
                                                          })
                                                        }
                                                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold border shrink-0 ${
                                                          subInWeek
                                                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35'
                                                            : 'bg-slate-900 text-amber-300 border-slate-800 hover:border-amber-500/40'
                                                        }`}
                                                      >
                                                        {subInWeek
                                                          ? `✓ W${activeWeeklyPlan.weekNumber}`
                                                          : `+ W${activeWeeklyPlan.weekNumber}`}
                                                      </button>
                                                    )}
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        updateStage(stage.id, {
                                                          proximalGoals: stage.proximalGoals.map(g =>
                                                            g.id === goal.id
                                                              ? {
                                                                  ...g,
                                                                  subSteps: (g.subSteps || []).filter(
                                                                    s => s.id !== sub.id
                                                                  )
                                                                }
                                                              : g
                                                          )
                                                        })
                                                      }
                                                      className="p-0.5 text-slate-600 hover:text-rose-400 shrink-0"
                                                      title="Remove sub-step"
                                                    >
                                                      <Trash2 className="w-3 h-3" />
                                                    </button>
                                                  </div>
                                                );
                                              })}

                                              {showSubInput && (
                                                <form
                                                  onSubmit={e => handleAddSubStep(stage.id, goal.id, e)}
                                                  className="flex items-center gap-1.5 pt-1"
                                                >
                                                  <input
                                                    type="text"
                                                    value={subGoalDrafts[subKey] || ''}
                                                    onChange={e =>
                                                      setSubGoalDrafts(prev => ({
                                                        ...prev,
                                                        [subKey]: e.target.value
                                                      }))
                                                    }
                                                    onPaste={e => {
                                                      const pasted = e.clipboardData.getData('text');
                                                      if (pasted.includes('\n')) {
                                                        e.preventDefault();
                                                        const items = parseBulkLines(pasted);
                                                        if (items.length > 0) {
                                                          const now = Date.now();
                                                          const additions = items.map((text, sIdx) => ({
                                                            id: `pgs_${now}_${sIdx}_${Math.random().toString(36).slice(2, 6)}`,
                                                            text,
                                                            completed: false
                                                          }));
                                                          updateStage(stage.id, {
                                                            proximalGoals: stage.proximalGoals.map(g =>
                                                              g.id === goal.id
                                                                ? { ...g, subSteps: [...(g.subSteps || []), ...additions] }
                                                                : g
                                                            )
                                                          });
                                                        }
                                                      }
                                                    }}
                                                    placeholder="Add sub-action / sub-step (Enter or paste multiple lines)..."
                                                    className="flex-1 bg-slate-900 border border-slate-800 focus:border-amber-500/45 rounded-lg px-2.5 py-1 text-xs text-slate-200 placeholder-slate-600 focus:outline-none"
                                                  />
                                                  <DictateButton
                                                    size="xs"
                                                    title="Dictate sub-step with voice"
                                                    onTranscript={text =>
                                                      setSubGoalDrafts(prev => ({
                                                        ...prev,
                                                        [subKey]: prev[subKey]?.trim()
                                                          ? `${prev[subKey].trim()} ${text}`
                                                          : text
                                                      }))
                                                    }
                                                  />
                                                  <button
                                                    type="submit"
                                                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold"
                                                  >
                                                    Add
                                                  </button>
                                                </form>
                                              )}
                                            </div>
                                          )}
                                        </div>

                                        {/* Chronological Flow Connector between steps */}
                                        {mode === 'steps' && gIdx < stage.proximalGoals.length - 1 && (
                                          <div className="flex items-center pl-5 py-1">
                                            <div className="flex flex-col items-center">
                                              <div className="w-0.5 h-2.5 bg-cyan-500/35" />
                                              <ArrowDown className="w-3 h-3 text-cyan-500/60 -mt-0.5" />
                                            </div>
                                          </div>
                                        )}
                                      </React.Fragment>
                                    );
                                  })}
                                </div>
                              )}

                              {/* Quick Add (Supports typing 1 item OR pasting multi-line paper list!) */}
                              <form
                                onSubmit={e => handleAddProximalGoal(stage.id, e)}
                                className="flex flex-wrap items-center gap-2 pt-1"
                              >
                                <input
                                  type="text"
                                  value={goalDrafts[stage.id] || ''}
                                  onChange={e =>
                                    setGoalDrafts(prev => ({ ...prev, [stage.id]: e.target.value }))
                                  }
                                  onPaste={e => {
                                    const pasted = e.clipboardData.getData('text');
                                    if (pasted.includes('\n')) {
                                      e.preventDefault();
                                      addGoalLinesToStage(stage.id, pasted);
                                    }
                                  }}
                                  placeholder={
                                    mode === 'steps'
                                      ? `Add Step #${stage.proximalGoals.length + 1} (or paste a multi-line list)...`
                                      : 'Add an action leading to the outcome (or paste a multi-line list)...'
                                  }
                                  className="flex-1 min-w-[200px] bg-slate-950 border border-slate-800 focus:border-amber-500/50 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-100 placeholder-slate-600 focus:outline-none"
                                />
                                <DictateButton
                                  title="Dictate step or action with voice"
                                  onTranscript={text =>
                                    setGoalDrafts(prev => ({
                                      ...prev,
                                      [stage.id]: prev[stage.id]?.trim()
                                        ? `${prev[stage.id].trim()} ${text}`
                                        : text
                                    }))
                                  }
                                />
                                <button
                                  type="submit"
                                  className="inline-flex items-center space-x-1 px-3.5 py-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 text-xs font-extrabold transition-colors shrink-0"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>{mode === 'steps' ? 'Add Step' : 'Add Action'}</span>
                                </button>
                                {mode === 'steps' && (
                                  <button
                                    type="button"
                                    onClick={() => handleAddParallelStep(stage.id)}
                                    title="Insert a chronological step containing parallel branches that all converge to the next step"
                                    className="inline-flex items-center space-x-1 px-3.5 py-2.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35 text-xs font-extrabold transition-colors shrink-0"
                                  >
                                    <GitBranch className="w-3.5 h-3.5" />
                                    <span>Parallel Step</span>
                                  </button>
                                )}
                              </form>
                            </div>
                          )}

                          {/* Optional Extra / Legacy Details Drawer (Hidden unless opened — preserves all legacy fields) */}
                          {detailsOpen && (
                            <div className="pt-4 border-t border-slate-800/80 grid grid-cols-1 md:grid-cols-2 gap-3">
                              <div className="rounded-2xl bg-slate-950/80 border border-slate-800 p-3.5 space-y-1.5">
                                <label className="text-[10px] font-extrabold uppercase tracking-wider text-amber-400 block">
                                  Done / Completion Criterion (Optional)
                                </label>
                                <textarea
                                  rows={2}
                                  value={stage.gateCriterion}
                                  onChange={e => updateStage(stage.id, { gateCriterion: e.target.value })}
                                  placeholder="How do you know this section is truly complete?"
                                  className="w-full bg-slate-900/70 border border-slate-800 rounded-xl p-2.5 text-xs text-slate-200 placeholder-slate-600 focus:outline-none resize-y"
                                />
                              </div>
                              <div className="rounded-2xl bg-slate-950/80 border border-slate-800 p-3.5 space-y-1.5">
                                <label className="text-[10px] font-extrabold uppercase tracking-wider text-orange-400 block">
                                  Boundary / Not Now (Optional)
                                </label>
                                <textarea
                                  rows={2}
                                  value={stage.notPossibleUntil}
                                  onChange={e => updateStage(stage.id, { notPossibleUntil: e.target.value })}
                                  placeholder="What is off-limits or deferred until this works?"
                                  className="w-full bg-slate-900/70 border border-slate-800 rounded-xl p-2.5 text-xs text-slate-200 placeholder-slate-600 focus:outline-none resize-y"
                                />
                              </div>
                              {(stage.whatItLooksLike.trim() || stage.dayInALife.trim()) && (
                                <>
                                  <div className="rounded-2xl bg-slate-950/80 border border-slate-800 p-3.5 space-y-1.5">
                                    <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block">
                                      Observable Reality Notes
                                    </label>
                                    <textarea
                                      rows={3}
                                      value={stage.whatItLooksLike}
                                      onChange={e => updateStage(stage.id, { whatItLooksLike: e.target.value })}
                                      className="w-full bg-slate-900/70 border border-slate-800 rounded-xl p-2.5 text-xs text-slate-200 focus:outline-none resize-y"
                                    />
                                  </div>
                                  <div className="rounded-2xl bg-slate-950/80 border border-slate-800 p-3.5 space-y-1.5">
                                    <label className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-400 block">
                                      Day in a Life (Legacy)
                                    </label>
                                    <textarea
                                      rows={3}
                                      value={stage.dayInALife}
                                      onChange={e => updateStage(stage.id, { dayInALife: e.target.value })}
                                      className="w-full bg-slate-900/70 border border-slate-800 rounded-xl p-2.5 text-xs text-slate-200 focus:outline-none resize-y"
                                    />
                                  </div>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>

              {/* Bottom Add Section Bar */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleAddSection('actions')}
                  className="py-3 rounded-2xl border border-dashed border-slate-800 hover:border-amber-500/40 bg-slate-900/40 hover:bg-slate-900/80 text-xs font-extrabold text-slate-400 hover:text-amber-300 flex items-center justify-center space-x-2 transition-all"
                >
                  <List className="w-4 h-4" />
                  <span>+ Action Cluster</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddSection('steps')}
                  className="py-3 rounded-2xl border border-dashed border-slate-800 hover:border-cyan-500/40 bg-slate-900/40 hover:bg-slate-900/80 text-xs font-extrabold text-slate-400 hover:text-cyan-300 flex items-center justify-center space-x-2 transition-all"
                >
                  <ListOrdered className="w-4 h-4" />
                  <span>+ Chronological Steps</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddSection('notes')}
                  className="py-3 rounded-2xl border border-dashed border-violet-500/35 hover:border-violet-400/60 bg-violet-500/5 hover:bg-violet-500/15 text-xs font-extrabold text-violet-300 hover:text-violet-200 flex items-center justify-center space-x-2 transition-all"
                >
                  <PenTool className="w-4 h-4" />
                  <span>+ Needs Paper</span>
                </button>
              </div>
            </>
          )}
        </section>

      </div>
    </div>
  );
};
