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
  StrategyStageStatus,
  StrategyStepBranch,
  StrategyStepResource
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
  CornerDownRight,
  MoreHorizontal,
  ArrowLeft,
  ArrowRight,
  CalendarPlus,
  FolderInput,
  History,
  SlidersHorizontal,
  Target,
  MapPin,
  StickyNote,
  AlertTriangle,
  Link2,
  ExternalLink,
  X,
  Crosshair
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

const isStageAutoDone = (stage: StrategyStage): boolean => {
  if (stage.gatePassed) return true;
  const mode = resolveSectionMode(stage);
  if (mode === 'notes') return false;
  const { done, total } = getStageProgress(stage);
  return total > 0 && done === total;
};

const resolveStageStatus = (
  stage: StrategyStage,
  allStages: StrategyStage[]
): StrategyStageStatus => {
  if (stage.stageStatus) return stage.stageStatus;
  if (isStageAutoDone(stage)) return 'done';
  // First non-done stage defaults to 'active' ("You are here")
  const firstOpen = allStages.find(
    s => s.stageStatus === 'active' || (!s.stageStatus && !isStageAutoDone(s))
  );
  return firstOpen?.id === stage.id ? 'active' : 'up_next';
};

const STAGE_STATUS_META: Record<
  StrategyStageStatus,
  { label: string; shortLabel: string; dotCls: string; pillCls: string; hint: string }
> = {
  active: {
    label: 'Active · You are here',
    shortLabel: 'Active',
    dotCls: 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.7)]',
    pillCls: 'bg-amber-500/15 text-amber-300 border-amber-500/40 hover:bg-amber-500/25',
    hint: 'Current stage in focus'
  },
  up_next: {
    label: 'Up Next',
    shortLabel: 'Up Next',
    dotCls: 'bg-slate-500',
    pillCls: 'bg-slate-900 text-slate-400 border-slate-700/80 hover:text-slate-200 hover:border-slate-600',
    hint: 'Planned ahead — not active yet'
  },
  done: {
    label: 'Done',
    shortLabel: 'Done',
    dotCls: 'bg-emerald-400',
    pillCls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/25',
    hint: 'Stage completed'
  }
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
    setPlanningSubTab,
    selectedRoadmapId,
    setSelectedRoadmapId
  } = useStorage();

  const activePlans = sortStrategyPlansByPriority(strategyPlans.filter(isActiveStrategyPlan));
  const possiblePlans = sortStrategyPlansByPriority(strategyPlans.filter(isPossibleStrategyPlan));
  const promotablePlans = possiblePlans.filter(p => p.status === 'possible');
  const shelvedPlans = possiblePlans.filter(p => p.status === 'not_pursuing');

  const [selectedPlanId, setSelectedPlanId] = useState<string>(() => {
    const active = sortStrategyPlansByPriority(strategyPlans.filter(isActiveStrategyPlan));
    if (selectedRoadmapId && active.some(p => p.id === selectedRoadmapId)) {
      return selectedRoadmapId;
    }
    if (active[0]) return active[0].id;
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
  const [openStageNotesIds, setOpenStageNotesIds] = useState<Record<string, boolean>>({});
  const [openStageFrameIds, setOpenStageFrameIds] = useState<Record<string, boolean>>({});
  const [openStageDoneIds, setOpenStageDoneIds] = useState<Record<string, boolean>>({});
  const [openStageBoundaryIds, setOpenStageBoundaryIds] = useState<Record<string, boolean>>({});
  const [openStepDetailIds, setOpenStepDetailIds] = useState<Record<string, boolean>>({});
  const [resourceDrafts, setResourceDrafts] = useState<Record<string, { label: string; url: string }>>({});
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

  // Unified popover menu state (only one dropdown/action menu open at a time)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [calendarSubmenuOpen, setCalendarSubmenuOpen] = useState(false);
  const [moveSubmenuOpen, setMoveSubmenuOpen] = useState(false);

  const closeMenus = () => {
    setOpenMenuId(null);
    setCalendarSubmenuOpen(false);
    setMoveSubmenuOpen(false);
  };

  const toggleMenu = (menuId: string) => {
    setOpenMenuId(prev => {
      const next = prev === menuId ? null : menuId;
      setCalendarSubmenuOpen(false);
      setMoveSubmenuOpen(false);
      return next;
    });
  };

  useEffect(() => {
    if (!openMenuId) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest('[data-roadmap-menu]')) return;
      closeMenus();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMenus();
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenuId]);

  // Honor external Roadmap jumps (from Quick-Jump Palette / Pinned Shortcuts)
  useEffect(() => {
    if (selectedRoadmapId && activePlans.some(p => p.id === selectedRoadmapId)) {
      setSelectedPlanId(selectedRoadmapId);
    }
  }, [selectedRoadmapId]);

  const selectActivePlan = (planId: string) => {
    setSelectedPlanId(planId);
    setSelectedRoadmapId(planId);
    closeMenus();
  };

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
    selectActivePlan(newPlan.id);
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
    selectActivePlan(promoted.id);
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
    selectActivePlan(copy.id);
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

  const updateGoalInStage = (
    stageId: string,
    goalId: string,
    patch: Partial<StrategyProximalGoal>
  ) => {
    if (!activePlan) return;
    const stage = activePlan.stages.find(s => s.id === stageId);
    if (!stage) return;
    updateStage(stageId, {
      proximalGoals: stage.proximalGoals.map(g => (g.id === goalId ? { ...g, ...patch } : g))
    });
  };

  const toggleGoalCurrentFocus = (stageId: string, goalId: string) => {
    if (!activePlan) return;
    const stage = activePlan.stages.find(s => s.id === stageId);
    if (!stage) return;
    const target = stage.proximalGoals.find(g => g.id === goalId);
    if (!target) return;
    const nextVal = !target.isCurrentFocus;
    updateStage(stageId, {
      proximalGoals: stage.proximalGoals.map(g => ({
        ...g,
        isCurrentFocus: g.id === goalId ? (nextVal ? true : undefined) : undefined
      }))
    });
  };

  const handleAddResourceToGoal = (stageId: string, goalId: string) => {
    if (!activePlan) return;
    const draft = resourceDrafts[goalId];
    const rawLabel = (draft?.label || '').trim();
    const rawUrl = (draft?.url || '').trim();
    if (!rawLabel && !rawUrl) return;
    const normalizedUrl =
      rawUrl && !/^https?:\/\//i.test(rawUrl) && rawUrl.includes('.') ? `https://${rawUrl}` : rawUrl;
    const stage = activePlan.stages.find(s => s.id === stageId);
    const goal = stage?.proximalGoals.find(g => g.id === goalId);
    if (!goal) return;
    const nextRes: StrategyStepResource = {
      id: `res_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      label: rawLabel || normalizedUrl.replace(/^https?:\/\//i, '').slice(0, 42),
      ...(normalizedUrl ? { url: normalizedUrl } : {})
    };
    updateGoalInStage(stageId, goalId, {
      resources: [...(goal.resources || []), nextRes]
    });
    setResourceDrafts(prev => ({ ...prev, [goalId]: { label: '', url: '' } }));
  };

  const handleRemoveResourceFromGoal = (stageId: string, goalId: string, resId: string) => {
    if (!activePlan) return;
    const stage = activePlan.stages.find(s => s.id === stageId);
    const goal = stage?.proximalGoals.find(g => g.id === goalId);
    if (!goal) return;
    const remaining = (goal.resources || []).filter(r => r.id !== resId);
    updateGoalInStage(stageId, goalId, {
      resources: remaining.length > 0 ? remaining : undefined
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
      if (stage.stageGoal?.trim()) {
        parts.push(`Goal for ${stage.title}: ${stage.stageGoal.trim()}.`);
      }
      if (m === 'notes') {
        parts.push(`Paper brainstorm stage: ${stage.title}.`);
        if (stage.notesBody?.trim()) parts.push(stage.notesBody.trim());
        return;
      }
      parts.push(
        `${m === 'steps' ? 'Chronological steps' : 'Action cluster'}: ${stage.title}.`
      );
      if (stage.stageNotes?.trim()) {
        parts.push(`Context: ${stage.stageNotes.trim()}.`);
      }
      stage.proximalGoals.forEach((g, gi) => {
        if (!g.text.trim()) return;
        const prefix = m === 'steps' ? `Step ${gi + 1}: ` : '';
        parts.push(
          `${prefix}${g.text}${g.completed ? ' (done)' : ''}${
            g.needsPaper ? ' (flagged for paper)' : ''
          }.`
        );
        if (g.note?.trim()) parts.push(g.note.trim());
        if (g.condition?.trim()) parts.push(`Condition: ${g.condition.trim()}.`);
        if (g.riskOrUnknown?.trim()) parts.push(`Risk or unknown: ${g.riskOrUnknown.trim()}.`);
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
      const stStatus = resolveStageStatus(stage, activePlan.stages);
      const modeTag =
        mode === 'steps'
          ? 'Chronological Steps'
          : mode === 'notes'
          ? 'Must Brainstorm on Paper'
          : 'Actions';
      lines.push(`## ${stage.title} (${STAGE_STATUS_META[stStatus].shortLabel} · ${modeTag})`);
      if (stage.stageGoal?.trim()) lines.push(`> Goal: ${stage.stageGoal.trim()}`);
      if (stage.startingState?.trim()) lines.push(`- **Now:** ${stage.startingState.trim()}`);
      if (stage.targetState?.trim()) lines.push(`- **After:** ${stage.targetState.trim()}`);
      lines.push('');
      if (stage.stageNotes?.trim()) {
        lines.push(`**Context & Notes:**`);
        lines.push(stage.stageNotes.trim());
        lines.push('');
      }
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
          if (g.note?.trim()) lines.push(`  - Note: ${g.note.trim().replace(/\n/g, ' ')}`);
          if (g.condition?.trim()) lines.push(`  - If/Then: ${g.condition.trim()}`);
          if (g.riskOrUnknown?.trim()) lines.push(`  - Risk / Unknown: ${g.riskOrUnknown.trim()}`);
          (g.resources || []).forEach(r => {
            lines.push(`  - Resource: ${r.url ? `[${r.label}](${r.url})` : r.label}`);
          });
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

  // Reusable inline "Send to calendar plan…" panel inside step / branch-item / sub-step ⋯ menus
  const renderCalendarSendPanel = (
    itemText: string,
    links: {
      strategyPlanId?: string;
      strategyStageId?: string;
      strategyGoalId?: string;
      sourceLabel?: string;
      completed?: boolean;
    },
    inWeek: boolean,
    inMonth: boolean,
    inQuarter: boolean
  ) => {
    const assignedWeeklyGoals =
      activeWeeklyPlan && activePlan
        ? getWeeklyGoalsAssignedToRoadmap(
            activeWeeklyPlan,
            activePlan.id,
            links.strategyStageId || getActiveStageForPlan(activePlan)?.stage.id
          )
        : [];
    const targetKey = activeWeeklyPlan && activePlan ? `${activeWeeklyPlan.id}:${activePlan.id}` : '';
    const selectedGoalVal =
      targetKey &&
      pullTargetGoalByWeekPlan[targetKey] &&
      (pullTargetGoalByWeekPlan[targetKey] === '__new__' ||
        assignedWeeklyGoals.some(wg => wg.id === pullTargetGoalByWeekPlan[targetKey]))
        ? pullTargetGoalByWeekPlan[targetKey]
        : assignedWeeklyGoals[0]?.id || '__new__';

    return (
      <div className="mx-1.5 my-1 p-2.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
        {activeWeeklyPlan && sortedWeeklyPlans.length > 0 && (
          <div className="space-y-1.5">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Target Week
            </label>
            <select
              value={activeWeeklyPlan.id}
              onChange={e => setPullTargetWeekId(e.target.value)}
              className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2 py-1.5 text-xs font-bold text-amber-300 focus:outline-none cursor-pointer"
            >
              {sortedWeeklyPlans.map(wp => (
                <option key={wp.id} value={wp.id} className="bg-slate-950 text-slate-200">
                  Week {wp.weekNumber} ({wp.startDate.slice(5)})
                </option>
              ))}
            </select>
            {assignedWeeklyGoals.length > 0 && targetKey && (
              <select
                value={selectedGoalVal}
                onChange={e =>
                  setPullTargetGoalByWeekPlan(prev => ({
                    ...prev,
                    [targetKey]: e.target.value
                  }))
                }
                className="w-full bg-slate-900 border border-amber-500/30 rounded-lg px-2 py-1.5 text-[11px] font-bold text-amber-200 focus:outline-none cursor-pointer"
                title="Choose which Weekly Goal receives this item"
              >
                {assignedWeeklyGoals.map(wg => (
                  <option key={wg.id} value={wg.id} className="bg-slate-950 text-slate-200">
                    Inside: {wg.text || 'Untitled weekly goal'}
                  </option>
                ))}
                <option value="__new__" className="bg-slate-950 text-slate-400">
                  + New standalone weekly goal
                </option>
              </select>
            )}
          </div>
        )}

        <div className="space-y-1">
          {activeWeeklyPlan && (
            <button
              type="button"
              onClick={() => {
                handlePullGoalToWeek(itemText, links);
                closeMenus();
              }}
              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                inWeek
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35 hover:bg-emerald-500/25'
                  : 'bg-amber-500/12 text-amber-300 border-amber-500/30 hover:bg-amber-500/22'
              }`}
            >
              <span>
                {inWeek
                  ? `Open Week ${activeWeeklyPlan.weekNumber}`
                  : `Send to Week ${activeWeeklyPlan.weekNumber}`}
              </span>
              <span className="text-[10px] opacity-80">{inWeek ? '✓ Added' : '→'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              handlePullGoalToMonth(itemText, links);
              closeMenus();
            }}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
              inMonth
                ? 'bg-purple-500/20 text-purple-200 border-purple-500/40 hover:bg-purple-500/30'
                : 'bg-slate-900 text-purple-300 border-slate-800 hover:border-purple-500/35 hover:bg-purple-500/10'
            }`}
          >
            <span>
              {inMonth ? `Open Month (${activeMonthKey})` : `Send to Month (${activeMonthKey})`}
            </span>
            <span className="text-[10px] opacity-80">{inMonth ? '✓ Added' : '→'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              handlePullGoalToQuarter(itemText, links);
              closeMenus();
            }}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
              inQuarter
                ? 'bg-cyan-500/20 text-cyan-200 border-cyan-500/40 hover:bg-cyan-500/30'
                : 'bg-slate-900 text-cyan-300 border-slate-800 hover:border-cyan-500/35 hover:bg-cyan-500/10'
            }`}
          >
            <span>
              {inQuarter
                ? `Open Quarter (${activeQuarterKey})`
                : `Send to Quarter (${activeQuarterKey})`}
            </span>
            <span className="text-[10px] opacity-80">{inQuarter ? '✓ Added' : '→'}</span>
          </button>
        </div>
      </div>
    );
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

  const activePlanProgress = activePlan ? getPlanProgress(activePlan) : null;

  return (
    <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 py-3 space-y-5">

      {/* COMPACT TOP PROJECT BAR: Active Project Dropdown + Possible & Shelved Button + Plan ⋯ Menu */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 bg-slate-900/90 border border-slate-800 rounded-2xl p-2.5 sm:px-3.5 shadow-lg">
        {/* Left: Active Project Switcher Dropdown OR Back to Active Plan */}
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {isViewingPossibleBoard ? (
            <button
              type="button"
              onClick={() => {
                if (activePlans[0]) {
                  selectActivePlan(activePlans[0].id);
                } else {
                  handleCreatePlan();
                }
              }}
              className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 text-xs font-extrabold transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{activePlans.length > 0 ? 'Back to Active Project' : 'Create First Active Project'}</span>
            </button>
          ) : (
            <div className="relative min-w-0 max-w-full sm:max-w-md" data-roadmap-menu>
              <button
                type="button"
                onClick={() => toggleMenu('project-switcher')}
                className="w-full flex items-center justify-between gap-2.5 px-3.5 py-2 rounded-xl bg-slate-950 hover:bg-slate-800/90 border border-slate-700/80 hover:border-amber-500/45 text-left transition-all"
                title="Switch active project or create a new one"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <BookOpen className="w-4 h-4 text-amber-400 shrink-0" />
                  {activePlan ? (
                    <>
                      {activePlan.priority && (
                        <span
                          className={`shrink-0 font-mono text-[10px] font-extrabold px-1.5 py-0.5 rounded border ${STRATEGY_PRIORITY_META[activePlan.priority].badgeCls}`}
                        >
                          {STRATEGY_PRIORITY_META[activePlan.priority].code}
                        </span>
                      )}
                      <span className="text-sm font-extrabold text-slate-100 truncate">
                        {activePlan.title || 'Untitled Project'}
                      </span>
                      {activePlanProgress && activePlanProgress.total > 0 && (
                        <span className="shrink-0 font-mono text-[11px] font-bold text-slate-400">
                          {activePlanProgress.done}/{activePlanProgress.total}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-sm font-bold text-slate-400">No Active Projects</span>
                  )}
                </div>
                <ChevronDown
                  className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                    openMenuId === 'project-switcher' ? 'rotate-180 text-amber-400' : ''
                  }`}
                />
              </button>

              {openMenuId === 'project-switcher' && (
                <div className="absolute left-0 mt-2 w-80 sm:w-96 max-w-[calc(100vw-2rem)] bg-slate-900 border border-slate-700 rounded-2xl p-2 shadow-2xl z-50 space-y-1.5">
                  <div className="px-2.5 py-1 flex items-center justify-between">
                    <span className="text-[10px] font-extrabold uppercase tracking-widest text-slate-400">
                      Active Projects ({activePlans.length})
                    </span>
                  </div>

                  {activePlans.length === 0 ? (
                    <div className="p-3 rounded-xl bg-slate-950/80 border border-dashed border-slate-800 text-center text-xs text-slate-400">
                      No active projects yet.
                    </div>
                  ) : (
                    <div className="max-h-72 overflow-y-auto space-y-1 pr-0.5">
                      {activePlans.map(plan => {
                        const isSelected = activePlan?.id === plan.id;
                        const prog = getPlanProgress(plan);
                        const paperCount = countPlanPaperItems(plan);
                        const outcomeLine = (plan.targetOutcome ?? plan.description ?? '').trim();
                        return (
                          <button
                            key={plan.id}
                            type="button"
                            onClick={() => selectActivePlan(plan.id)}
                            className={`w-full text-left p-2.5 rounded-xl border transition-all space-y-1.5 ${
                              isSelected
                                ? 'bg-amber-500/12 border-amber-500/45'
                                : 'bg-slate-950/70 border-slate-800/90 hover:border-slate-700 hover:bg-slate-800/60'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                {plan.priority && (
                                  <span
                                    className={`shrink-0 font-mono text-[9px] font-extrabold px-1.5 py-0.5 rounded border ${STRATEGY_PRIORITY_META[plan.priority].badgeCls}`}
                                  >
                                    {STRATEGY_PRIORITY_META[plan.priority].code}
                                  </span>
                                )}
                                <span
                                  className={`text-xs sm:text-sm font-extrabold truncate ${
                                    isSelected ? 'text-amber-300' : 'text-slate-100'
                                  }`}
                                >
                                  {plan.title || 'Untitled Project'}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {paperCount > 0 && (
                                  <span className="inline-flex items-center space-x-0.5 px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30 text-[9px] font-extrabold">
                                    <PenTool className="w-2.5 h-2.5" />
                                    <span>{paperCount}</span>
                                  </span>
                                )}
                                <span className="font-mono text-[10px] font-bold text-slate-400">
                                  {prog.total > 0 ? `${prog.done}/${prog.total}` : `${plan.stages.length} sec`}
                                </span>
                              </div>
                            </div>
                            {outcomeLine && (
                              <div className="text-[11px] text-slate-400 truncate">{outcomeLine}</div>
                            )}
                            <div className="h-1 w-full rounded-full bg-slate-900 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-amber-500 to-emerald-400"
                                style={{ width: `${prog.pct}%` }}
                              />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="pt-1.5 border-t border-slate-800">
                    <button
                      type="button"
                      onClick={handleCreatePlan}
                      className="w-full flex items-center justify-center space-x-1.5 py-2 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>New Active Project</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Non-Launched Projects Button (closed by default) + Active Plan ⋯ Menu */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              closeMenus();
              if (isViewingPossibleBoard && activePlans[0]) {
                selectActivePlan(activePlans[0].id);
              } else {
                handleOpenPossibleBoard(false);
              }
            }}
            className={`inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors whitespace-nowrap ${
              isViewingPossibleBoard
                ? 'bg-cyan-500/20 text-cyan-200 border-cyan-500/45'
                : 'bg-slate-950 hover:bg-slate-800 text-cyan-300 border-slate-800 hover:border-cyan-500/35'
            }`}
            title="View & manage non-launched projects (Can Promote & Shelved)"
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>Possible &amp; Shelved</span>
            <span className="px-1.5 py-0.5 rounded-md bg-cyan-500/15 text-cyan-200 font-mono text-[10px] font-extrabold">
              {possiblePlans.length}
            </span>
          </button>

          {activePlan && !isViewingPossibleBoard && (
            <div className="relative" data-roadmap-menu>
              <button
                type="button"
                onClick={() => toggleMenu('plan-menu')}
                title="Project options (Copy, Duplicate, Revision, Move to Possible, Delete)"
                className={`inline-flex items-center space-x-1 px-2.5 py-2 rounded-xl border text-xs font-bold transition-colors ${
                  openMenuId === 'plan-menu'
                    ? 'bg-slate-800 text-amber-300 border-amber-500/40'
                    : 'bg-slate-950 hover:bg-slate-800 text-slate-300 border-slate-800'
                }`}
              >
                <MoreHorizontal className="w-4 h-4" />
                <span className="hidden sm:inline">Plan</span>
              </button>

              {openMenuId === 'plan-menu' && (
                <div className="absolute right-0 mt-2 w-60 bg-slate-900 border border-slate-700 rounded-2xl p-1.5 shadow-2xl z-50 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      handleCopyMarkdown();
                      closeMenus();
                    }}
                    className="w-full flex items-center space-x-2.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-200 hover:bg-slate-800 transition-colors"
                  >
                    {copiedMarkdown ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <FileText className="w-3.5 h-3.5 text-amber-400" />
                    )}
                    <span>{copiedMarkdown ? 'Copied Markdown!' : 'Copy Plan as Markdown'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleDuplicatePlan();
                      closeMenus();
                    }}
                    className="w-full flex items-center space-x-2.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-200 hover:bg-slate-800 transition-colors"
                  >
                    <Copy className="w-3.5 h-3.5 text-slate-400" />
                    <span>Duplicate Project</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPivotPauseStatus(activePlan.status === 'paused');
                      setShowPivotDrawer(v => !v);
                      closeMenus();
                    }}
                    className="w-full flex items-center space-x-2.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-200 hover:bg-slate-800 transition-colors"
                  >
                    <History className="w-3.5 h-3.5 text-amber-400" />
                    <span>
                      {activePlan.status === 'paused' ? 'Paused · Log Revision' : 'Log Revision / Pivot'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleDemoteActivePlan('possible');
                      closeMenus();
                    }}
                    className="w-full flex items-center space-x-2.5 px-3 py-2 rounded-xl text-xs font-bold text-cyan-300 hover:bg-cyan-500/10 transition-colors"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    <span>Move to Possible &amp; Shelved</span>
                  </button>
                  <div className="my-1 border-t border-slate-800" />
                  <button
                    type="button"
                    onClick={() => {
                      closeMenus();
                      handleDeletePlan();
                    }}
                    className="w-full flex items-center space-x-2.5 px-3 py-2 rounded-xl text-xs font-bold text-rose-400 hover:bg-rose-500/10 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Project</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* MAIN FULL-WIDTH READING CANVAS: POSSIBLE ROADMAPS BOARD OR ACTIVE LIVING ROADMAP */}
      <section className="space-y-5">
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
                    {activePlan.status === 'paused' && (
                      <button
                        type="button"
                        onClick={() => {
                          setPivotPauseStatus(true);
                          setShowPivotDrawer(v => !v);
                        }}
                        className="px-2.5 py-1.5 rounded-xl bg-amber-500/20 text-amber-300 border border-amber-500/40 text-xs font-bold"
                      >
                        Paused
                      </button>
                    )}
                    <div className="inline-flex items-center space-x-1">
                      <ReadAloudButton
                        getText={buildActivePlanSpeechText}
                        label="Listen"
                        title="Read this roadmap aloud (Text-to-Speech)"
                      />
                      <VoiceLangToggle />
                    </div>
                    {activePlan.stages.length > 1 && (
                      <button
                        type="button"
                        onClick={toggleCollapseAll}
                        className="px-3 py-1.5 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-800 text-xs font-bold transition-colors"
                      >
                        {allCollapsed ? 'Expand All' : 'Collapse All'}
                      </button>
                    )}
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
                {/* Visual Stage Flow Map ("Where I am right now" across the entire plan) */}
                {activePlan.stages.length > 0 && (
                  <div className="pt-3 border-t border-slate-800/80 space-y-1.5">
                    <div className="flex items-center justify-between text-[10px] font-extrabold uppercase tracking-widest text-slate-500">
                      <span>Roadmap Flow · Where You Are</span>
                      {activePlanProgress && activePlanProgress.total > 0 && (
                        <span className="font-mono text-slate-400">
                          {activePlanProgress.done}/{activePlanProgress.total} ({activePlanProgress.pct}%)
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                      {activePlan.stages.map((stage, sIdx) => {
                        const mode = resolveSectionMode(stage);
                        const stStatus = resolveStageStatus(stage, activePlan.stages);
                        const { done, total } = getStageProgress(stage);
                        return (
                          <React.Fragment key={stage.id}>
                            <button
                              type="button"
                              onClick={() => {
                                setCollapsedStageIds(prev => ({ ...prev, [stage.id]: false }));
                                document.getElementById(`strategy_stage_${stage.id}`)?.scrollIntoView({
                                  behavior: 'smooth',
                                  block: 'start'
                                });
                              }}
                              className={`flex items-center space-x-2 px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 border transition-all ${
                                stStatus === 'done'
                                  ? 'bg-emerald-500/12 text-emerald-300 border-emerald-500/35 hover:bg-emerald-500/20'
                                  : stStatus === 'active'
                                  ? 'bg-amber-500/15 text-amber-200 border-amber-400/50 shadow-sm shadow-amber-500/15'
                                  : mode === 'notes'
                                  ? 'bg-violet-500/12 text-violet-300 border-violet-500/35 hover:bg-violet-500/20'
                                  : 'bg-slate-950/80 text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-700'
                              }`}
                            >
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${
                                  STAGE_STATUS_META[stStatus].dotCls
                                }`}
                              />
                              <span className="max-w-[190px] truncate">{stage.title}</span>
                              {stStatus === 'active' && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-200 text-[9px] font-extrabold uppercase tracking-wider">
                                  Now
                                </span>
                              )}
                              {mode === 'notes' ? (
                                <span className="text-[10px] uppercase tracking-wider text-violet-300/90">
                                  Paper
                                </span>
                              ) : total > 0 ? (
                                <span className="font-mono text-[10px] opacity-75">
                                  {done}/{total}
                                </span>
                              ) : null}
                            </button>
                            {sIdx < activePlan.stages.length - 1 && (
                              <ArrowRight className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                            )}
                          </React.Fragment>
                        );
                      })}
                    </div>
                  </div>
                )}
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
                  const stageStatus = resolveStageStatus(stage, activePlan.stages);
                  const isCollapsed = Boolean(collapsedStageIds[stage.id]);
                  const { done: completedGoals, total: totalGoals } = getStageProgress(stage);
                  const allDone = stageStatus === 'done' || (mode !== 'notes' && totalGoals > 0 && completedGoals === totalGoals);
                  const hasStageNotes = Boolean(stage.stageNotes?.trim());
                  const stageNotesOpen = Boolean(openStageNotesIds[stage.id]);
                  const hasFrame = Boolean(stage.startingState?.trim() || stage.targetState?.trim());
                  const frameOpen = Boolean(openStageFrameIds[stage.id]) || hasFrame;
                  const hasDoneCrit = Boolean(stage.gateCriterion?.trim());
                  const doneCritOpen = Boolean(openStageDoneIds[stage.id]) || hasDoneCrit;
                  const hasBoundary = Boolean(stage.notPossibleUntil?.trim());
                  const boundaryOpen = Boolean(openStageBoundaryIds[stage.id]) || hasBoundary;
                  const hasLegacyExtra = Boolean(stage.whatItLooksLike?.trim() || stage.dayInALife?.trim());
                  const detailsOpen = Boolean(openDetailsStageIds[stage.id]);
                  const otherSections = activePlan.stages.filter(s => s.id !== stage.id);

                  // Determine which step is "Current Focus" / "NEXT" inside this stage
                  const pinnedFocusGoal = stage.proximalGoals.find(
                    g => g.isCurrentFocus && !isGoalEffectivelyDone(g)
                  );
                  const autoNextGoal =
                    !pinnedFocusGoal && stageStatus === 'active'
                      ? stage.proximalGoals.find(g => !isGoalEffectivelyDone(g))
                      : undefined;
                  const activeFocusGoalId = pinnedFocusGoal?.id || autoNextGoal?.id || null;

                  return (
                    <article
                      id={`strategy_stage_${stage.id}`}
                      key={stage.id}
                      className={`rounded-3xl border shadow-xl overflow-visible transition-all ${
                        stageStatus === 'done'
                          ? 'bg-slate-900/80 border-emerald-500/35 border-l-4 border-l-emerald-400'
                          : stageStatus === 'active'
                          ? 'bg-slate-900/95 border-amber-500/35 border-l-4 border-l-amber-400 shadow-amber-500/5'
                          : mode === 'notes'
                          ? 'bg-slate-900/95 border-violet-500/40 border-l-4 border-l-violet-400'
                          : 'bg-slate-900/90 border-slate-800/90'
                      }`}
                    >
                      {/* Section Header */}
                      <div className="p-4 sm:p-5 bg-slate-950/70 rounded-t-3xl border-b border-slate-800/80 flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                        <div className="flex-1 min-w-0 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            {/* Clickable Stage Status Pill ("Where I am right now") */}
                            <div className="relative" data-roadmap-menu>
                              <button
                                type="button"
                                onClick={() => toggleMenu(`stage-status:${stage.id}`)}
                                title="Set stage status (Active · You are here, Up Next, or Done)"
                                className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-xl border text-[11px] font-extrabold transition-colors ${STAGE_STATUS_META[stageStatus].pillCls}`}
                              >
                                <span
                                  className={`w-2 h-2 rounded-full shrink-0 ${STAGE_STATUS_META[stageStatus].dotCls}`}
                                />
                                <span>{STAGE_STATUS_META[stageStatus].shortLabel}</span>
                                <ChevronDown className="w-3 h-3 opacity-70" />
                              </button>

                              {openMenuId === `stage-status:${stage.id}` && (
                                <div className="absolute left-0 mt-1.5 w-56 bg-slate-900 border border-slate-700 rounded-2xl p-1.5 shadow-2xl z-50 space-y-0.5">
                                  {(['active', 'up_next', 'done'] as StrategyStageStatus[]).map(st => {
                                    const meta = STAGE_STATUS_META[st];
                                    const selected = stageStatus === st;
                                    return (
                                      <button
                                        key={st}
                                        type="button"
                                        onClick={() => {
                                          updateStage(stage.id, {
                                            stageStatus: st,
                                            gatePassed: st === 'done',
                                            gatePassedAt: st === 'done' ? todayDate : undefined
                                          });
                                          closeMenus();
                                        }}
                                        className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold transition-colors ${
                                          selected
                                            ? 'bg-slate-800 text-slate-100'
                                            : 'text-slate-300 hover:bg-slate-800/70'
                                        }`}
                                      >
                                        <span className="flex items-center space-x-2">
                                          <span className={`w-2 h-2 rounded-full ${meta.dotCls}`} />
                                          <span>{meta.label}</span>
                                        </span>
                                        {selected && <Check className="w-3.5 h-3.5 text-amber-400" />}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>

                            {/* Plain-English Mode Switcher: Actions ⇄ Steps (1 → 2 → 3) ⇄ Brainstorm on Paper */}
                            <div
                              className="inline-flex items-center p-0.5 rounded-xl bg-slate-900 border border-slate-800"
                              title="Switch section format as your plan becomes clearer"
                            >
                              {(
                                [
                                  {
                                    id: 'actions' as const,
                                    label: 'Actions',
                                    icon: List,
                                    activeCls: 'bg-amber-500/20 text-amber-300 border-amber-500/35'
                                  },
                                  {
                                    id: 'steps' as const,
                                    label: 'Steps (1 → 2 → 3)',
                                    icon: ListOrdered,
                                    activeCls: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/35'
                                  },
                                  {
                                    id: 'notes' as const,
                                    label: 'Brainstorm on Paper',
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

                            {mode !== 'notes' && totalGoals > 0 && (
                              <span className="font-mono text-[11px] font-bold text-slate-400">
                                {completedGoals}/{totalGoals} done
                              </span>
                            )}
                          </div>

                          <div className="space-y-0.5">
                            <input
                              type="text"
                              value={stage.title}
                              onChange={e => updateStage(stage.id, { title: e.target.value })}
                              placeholder="Section title..."
                              className="w-full bg-transparent text-lg sm:text-xl font-extrabold text-slate-100 focus:outline-none focus:bg-slate-900 rounded-lg px-2 -mx-2 py-0.5 transition-colors"
                            />
                            <input
                              type="text"
                              value={stage.stageGoal || ''}
                              onChange={e => updateStage(stage.id, { stageGoal: e.target.value })}
                              placeholder="What does this stage achieve? (optional 1-line purpose)..."
                              className="w-full bg-transparent hover:bg-slate-900/50 focus:bg-slate-900 text-xs sm:text-sm text-slate-400 focus:text-slate-200 placeholder-slate-600 rounded-lg px-2 -mx-2 py-0.5 focus:outline-none transition-colors"
                            />
                          </div>
                        </div>

                        {/* Clean Section Controls: Persistent Notes Toggle + Collapse Chevron + ONE ⋯ Section Menu */}
                        <div className="flex items-center space-x-1.5 self-end lg:self-start shrink-0">
                          {mode !== 'notes' && (
                            <button
                              type="button"
                              onClick={() => {
                                setCollapsedStageIds(prev => ({ ...prev, [stage.id]: false }));
                                setOpenStageNotesIds(prev => ({ ...prev, [stage.id]: !stageNotesOpen }));
                              }}
                              title="Open stage thinking & context notes right alongside your steps"
                              className={`inline-flex items-center space-x-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-colors ${
                                stageNotesOpen
                                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                                  : hasStageNotes
                                  ? 'bg-slate-900 text-amber-300/90 border-amber-500/30 hover:bg-slate-800'
                                  : 'bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-slate-200 border-slate-800'
                              }`}
                            >
                              <StickyNote className="w-3.5 h-3.5" />
                              <span>Notes</span>
                              {hasStageNotes && !stageNotesOpen && (
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                              )}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              setCollapsedStageIds(prev => ({ ...prev, [stage.id]: !isCollapsed }))
                            }
                            title={isCollapsed ? 'Expand section' : 'Collapse section'}
                            className="p-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-slate-200 border border-slate-800 transition-colors"
                          >
                            {isCollapsed ? (
                              <ChevronDown className="w-4 h-4" />
                            ) : (
                              <ChevronUp className="w-4 h-4" />
                            )}
                          </button>

                          <div className="relative" data-roadmap-menu>
                            <button
                              type="button"
                              onClick={() => toggleMenu(`section:${stage.id}`)}
                              title="Section options"
                              className={`p-1.5 rounded-xl border transition-colors ${
                                openMenuId === `section:${stage.id}`
                                  ? 'bg-slate-800 text-amber-300 border-amber-500/40'
                                  : 'bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-slate-200 border-slate-800'
                              }`}
                            >
                              <MoreHorizontal className="w-4 h-4" />
                            </button>

                            {openMenuId === `section:${stage.id}` && (
                              <div className="absolute right-0 mt-1.5 w-60 bg-slate-900 border border-slate-700 rounded-2xl p-1.5 shadow-2xl z-50 space-y-0.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCollapsedStageIds(prev => ({ ...prev, [stage.id]: false }));
                                    setOpenStageFrameIds(prev => ({ ...prev, [stage.id]: !openStageFrameIds[stage.id] }));
                                    closeMenus();
                                  }}
                                  className="w-full flex items-center space-x-2 px-3 py-2 rounded-xl text-xs font-bold text-slate-200 hover:bg-slate-800 transition-colors"
                                >
                                  <MapPin className="w-3.5 h-3.5 text-cyan-400" />
                                  <span>Now → Target State</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCollapsedStageIds(prev => ({ ...prev, [stage.id]: false }));
                                    setOpenStageDoneIds(prev => ({ ...prev, [stage.id]: !openStageDoneIds[stage.id] }));
                                    closeMenus();
                                  }}
                                  className="w-full flex items-center space-x-2 px-3 py-2 rounded-xl text-xs font-bold text-slate-200 hover:bg-slate-800 transition-colors"
                                >
                                  <Target className="w-3.5 h-3.5 text-amber-400" />
                                  <span>Done Criterion</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCollapsedStageIds(prev => ({ ...prev, [stage.id]: false }));
                                    setOpenStageBoundaryIds(prev => ({ ...prev, [stage.id]: !openStageBoundaryIds[stage.id] }));
                                    closeMenus();
                                  }}
                                  className="w-full flex items-center space-x-2 px-3 py-2 rounded-xl text-xs font-bold text-slate-200 hover:bg-slate-800 transition-colors"
                                >
                                  <Ban className="w-3.5 h-3.5 text-orange-400" />
                                  <span>Boundary / Not Now</span>
                                </button>
                                {hasLegacyExtra && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenDetailsStageIds(prev => ({ ...prev, [stage.id]: !detailsOpen }));
                                      closeMenus();
                                    }}
                                    className="w-full flex items-center space-x-2 px-3 py-2 rounded-xl text-xs font-bold text-slate-300 hover:bg-slate-800 transition-colors"
                                  >
                                    <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
                                    <span>{detailsOpen ? 'Hide Legacy Notes' : 'Show Legacy Notes'}</span>
                                  </button>
                                )}
                                <div className="my-1 border-t border-slate-800" />
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => {
                                    handleMoveStage(idx, -1);
                                    closeMenus();
                                  }}
                                  className="w-full flex items-center space-x-2 px-3 py-2 rounded-xl text-xs font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-35 transition-colors"
                                >
                                  <ArrowUp className="w-3.5 h-3.5 text-slate-400" />
                                  <span>Move section up</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === activePlan.stages.length - 1}
                                  onClick={() => {
                                    handleMoveStage(idx, 1);
                                    closeMenus();
                                  }}
                                  className="w-full flex items-center space-x-2 px-3 py-2 rounded-xl text-xs font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-35 transition-colors"
                                >
                                  <ArrowDown className="w-3.5 h-3.5 text-slate-400" />
                                  <span>Move section down</span>
                                </button>
                                <div className="my-1 border-t border-slate-800" />
                                <button
                                  type="button"
                                  onClick={() => {
                                    closeMenus();
                                    handleDeleteStage(stage.id);
                                  }}
                                  className="w-full flex items-center space-x-2 px-3 py-2 rounded-xl text-xs font-bold text-rose-400 hover:bg-rose-500/10 transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Delete section</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Section Body */}
                      {!isCollapsed && (
                        <div className="p-4 sm:p-5 space-y-4">
                          {/* Optional Now → Target Framing Strip (Only visible when filled or toggled open) */}
                          {frameOpen && (
                            <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-stretch gap-2.5 p-3 rounded-2xl bg-slate-950/75 border border-slate-800/90">
                              <div className="space-y-1">
                                <div className="flex items-center justify-between">
                                  <span className="inline-flex items-center space-x-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                                    <MapPin className="w-3 h-3 text-slate-400" />
                                    <span>Starting Point (Now)</span>
                                  </span>
                                </div>
                                <textarea
                                  rows={2}
                                  value={stage.startingState || ''}
                                  onChange={e => updateStage(stage.id, { startingState: e.target.value })}
                                  placeholder="Where things stand entering this stage..."
                                  className="w-full bg-slate-900/70 border border-slate-800 focus:border-slate-600 rounded-xl px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-600 focus:outline-none resize-y leading-relaxed"
                                />
                              </div>
                              <div className="hidden md:flex items-center justify-center pt-4 text-slate-600">
                                <ArrowRight className="w-4 h-4" />
                              </div>
                              <div className="space-y-1">
                                <div className="flex items-center justify-between">
                                  <span className="inline-flex items-center space-x-1.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-400">
                                    <Target className="w-3 h-3 text-emerald-400" />
                                    <span>Target State (After)</span>
                                  </span>
                                  {!hasFrame && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setOpenStageFrameIds(prev => ({ ...prev, [stage.id]: false }))
                                      }
                                      className="text-slate-500 hover:text-slate-300"
                                      title="Hide empty Now → Target"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                                <textarea
                                  rows={2}
                                  value={stage.targetState || ''}
                                  onChange={e => updateStage(stage.id, { targetState: e.target.value })}
                                  placeholder="What reality looks like once this stage is done..."
                                  className="w-full bg-slate-900/70 border border-emerald-500/25 focus:border-emerald-500/50 rounded-xl px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-600 focus:outline-none resize-y leading-relaxed"
                                />
                              </div>
                            </div>
                          )}

                          {/* Persistent Stage Thinking / Context Notes (Available alongside Steps & Actions!) */}
                          {mode !== 'notes' && (stageNotesOpen ? (
                            <div className="p-3.5 rounded-2xl bg-amber-500/5 border border-amber-500/25 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center space-x-1.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-300">
                                  <StickyNote className="w-3.5 h-3.5" />
                                  <span>Stage Context &amp; Thinking Notes</span>
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <DictateButton
                                    continuous
                                    size="xs"
                                    label="Dictate"
                                    title="Dictate stage notes & thinking"
                                    onTranscript={text => {
                                      const prev = stage.stageNotes || '';
                                      updateStage(stage.id, {
                                        stageNotes: prev.trim() ? `${prev.trim()}\n${text}` : text
                                      });
                                    }}
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setOpenStageNotesIds(prev => ({ ...prev, [stage.id]: false }))
                                    }
                                    className="px-2 py-0.5 rounded-lg text-[11px] font-bold text-slate-400 hover:text-slate-200 hover:bg-slate-800"
                                  >
                                    Collapse
                                  </button>
                                </div>
                              </div>
                              <textarea
                                rows={3}
                                value={stage.stageNotes || ''}
                                onChange={e => updateStage(stage.id, { stageNotes: e.target.value })}
                                placeholder="Write context, principles, rough paper notes, or reasoning right alongside your steps..."
                                className="w-full bg-slate-950/85 border border-slate-800 focus:border-amber-500/45 rounded-xl p-3 text-xs sm:text-sm text-slate-200 placeholder-slate-600 focus:outline-none leading-relaxed resize-y"
                              />
                            </div>
                          ) : hasStageNotes ? (
                            <button
                              type="button"
                              onClick={() =>
                                setOpenStageNotesIds(prev => ({ ...prev, [stage.id]: true }))
                              }
                              className="w-full text-left flex items-start space-x-2.5 px-3.5 py-2.5 rounded-2xl bg-amber-500/5 hover:bg-amber-500/10 border border-amber-500/20 transition-colors"
                            >
                              <StickyNote className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                              <span className="text-xs text-slate-300 line-clamp-2 flex-1">
                                {stage.stageNotes}
                              </span>
                              <span className="text-[10px] font-bold text-amber-300 shrink-0">Edit</span>
                            </button>
                          ) : null)}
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
                              {stage.proximalGoals.length > 0 && (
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

                                    const isFocusedStep = activeFocusGoalId === goal.id;
                                    const hasRichNote = Boolean(goal.note?.trim());
                                    const hasCondition = Boolean(goal.condition?.trim());
                                    const hasRisk = Boolean(goal.riskOrUnknown?.trim());
                                    const stepResources = goal.resources || [];
                                    const hasStepDetails =
                                      hasRichNote || hasCondition || hasRisk || stepResources.length > 0;
                                    const stepDetailOpen = Boolean(openStepDetailIds[goal.id]);
                                    const resDraft = resourceDrafts[goal.id] || { label: '', url: '' };

                                    return (
                                      <React.Fragment key={goal.id}>
                                        <div
                                          id={`roadmap_goal_${goal.id}`}
                                          className={`rounded-2xl border transition-all ${
                                            goal.needsPaper
                                              ? 'bg-violet-500/8 border-violet-400/50 shadow-sm shadow-violet-500/10'
                                              : goal.completed || allBranchesDone
                                              ? 'bg-emerald-500/5 border-emerald-500/25'
                                              : isFocusedStep
                                              ? 'bg-amber-500/[0.06] border-amber-400/50 shadow-md shadow-amber-500/10'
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
                                                    : isFocusedStep
                                                    ? 'bg-amber-400 text-slate-950 shadow-sm shadow-amber-400/40'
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
                                              className={`flex-1 min-w-[160px] bg-transparent text-sm sm:text-[15px] leading-snug focus:outline-none ${
                                                goal.completed
                                                  ? 'line-through text-slate-500'
                                                  : 'text-slate-100 font-medium'
                                              }`}
                                            />

                                            {/* Active Status Pills ONLY when set (keeps every row calm & readable) */}
                                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                              {isFocusedStep && (
                                                <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-amber-500/20 text-amber-200 border border-amber-400/45 text-[10px] font-extrabold uppercase tracking-wider">
                                                  <Crosshair className="w-2.5 h-2.5" />
                                                  <span>{goal.isCurrentFocus ? 'Focus' : 'Next'}</span>
                                                </span>
                                              )}

                                              {/* Compact clickable richness indicators (only shown when filled!) */}
                                              {hasRichNote && (
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    setOpenStepDetailIds(prev => ({
                                                      ...prev,
                                                      [goal.id]: !stepDetailOpen
                                                    }))
                                                  }
                                                  title="View/edit step note"
                                                  className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-slate-900 text-slate-300 border border-slate-700 hover:border-amber-500/40 text-[11px] font-bold transition-colors"
                                                >
                                                  <StickyNote className="w-3 h-3 text-amber-400" />
                                                  <span>Note</span>
                                                </button>
                                              )}
                                              {hasCondition && (
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    setOpenStepDetailIds(prev => ({
                                                      ...prev,
                                                      [goal.id]: !stepDetailOpen
                                                    }))
                                                  }
                                                  title={`Condition: ${goal.condition}`}
                                                  className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-amber-500/12 text-amber-300 border border-amber-500/30 hover:bg-amber-500/20 text-[11px] font-bold transition-colors"
                                                >
                                                  <Zap className="w-3 h-3" />
                                                  <span>If/Then</span>
                                                </button>
                                              )}
                                              {hasRisk && (
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    setOpenStepDetailIds(prev => ({
                                                      ...prev,
                                                      [goal.id]: !stepDetailOpen
                                                    }))
                                                  }
                                                  title={`Risk / Unknown: ${goal.riskOrUnknown}`}
                                                  className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-rose-500/12 text-rose-300 border border-rose-500/30 hover:bg-rose-500/20 text-[11px] font-bold transition-colors"
                                                >
                                                  <AlertTriangle className="w-3 h-3" />
                                                  <span>Risk</span>
                                                </button>
                                              )}
                                              {stepResources.length > 0 && (
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    setOpenStepDetailIds(prev => ({
                                                      ...prev,
                                                      [goal.id]: !stepDetailOpen
                                                    }))
                                                  }
                                                  title="View/edit attached links & resources"
                                                  className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-sky-500/12 text-sky-300 border border-sky-500/30 hover:bg-sky-500/20 text-[11px] font-bold transition-colors"
                                                >
                                                  <Link2 className="w-3 h-3" />
                                                  <span>{stepResources.length}</span>
                                                </button>
                                              )}

                                              {goal.needsPaper && (
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    setOpenPaperNoteIds(prev => ({
                                                      ...prev,
                                                      [goal.id]: !prev[goal.id]
                                                    }))
                                                  }
                                                  title="Flagged for paper breakdown — click to add/edit note"
                                                  className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-violet-500/20 text-violet-200 border border-violet-400/45 text-[11px] font-bold hover:bg-violet-500/30 transition-colors"
                                                >
                                                  <PenTool className="w-3 h-3" />
                                                  <span>Paper</span>
                                                </button>
                                              )}

                                              {hasBranches ? (
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    setCollapsedGoalIds(prev => ({
                                                      ...prev,
                                                      [goal.id]: !isGoalCollapsed
                                                    }))
                                                  }
                                                  className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg text-[11px] font-bold border transition-colors ${
                                                    allBranchesDone
                                                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                                                      : 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30 hover:bg-cyan-500/20'
                                                  }`}
                                                  title="Toggle parallel branches dropdown"
                                                >
                                                  <GitBranch className="w-3 h-3" />
                                                  <span>
                                                    {branches.length} branches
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
                                                  className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg text-[11px] font-bold border transition-colors ${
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

                                              {inWeek && activeWeeklyPlan && (
                                                <button
                                                  type="button"
                                                  onClick={() => handlePullGoalToWeek(goal.text, goalLinks)}
                                                  title={`Scheduled in Week ${activeWeeklyPlan.weekNumber} — click to open`}
                                                  className="px-2 py-0.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 text-[11px] font-bold transition-colors"
                                                >
                                                  ✓ W{activeWeeklyPlan.weekNumber}
                                                </button>
                                              )}
                                              {inMonth && (
                                                <button
                                                  type="button"
                                                  onClick={() => handlePullGoalToMonth(goal.text, goalLinks)}
                                                  title={`Scheduled in ${activeMonthKey} — click to open`}
                                                  className="px-2 py-0.5 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 text-purple-300 border border-purple-500/35 text-[11px] font-bold transition-colors"
                                                >
                                                  ✓ Mo
                                                </button>
                                              )}
                                              {inQuarter && (
                                                <button
                                                  type="button"
                                                  onClick={() => handlePullGoalToQuarter(goal.text, goalLinks)}
                                                  title={`Scheduled in ${activeQuarterKey} — click to open`}
                                                  className="px-2 py-0.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35 text-[11px] font-bold transition-colors"
                                                >
                                                  ✓ {activeQuarterKey.slice(5)}
                                                </button>
                                              )}

                                              {/* ONE Plain-English ⋯ Action Menu */}
                                              <div className="relative" data-roadmap-menu>
                                                <button
                                                  type="button"
                                                  onClick={() => toggleMenu(`step:${goal.id}`)}
                                                  title="Step actions (Sub-steps, Parallel branches, Flag for paper, Send to calendar, Move, Delete)"
                                                  className={`p-1.5 rounded-lg border transition-colors ${
                                                    openMenuId === `step:${goal.id}`
                                                      ? 'bg-slate-800 text-amber-300 border-amber-500/40'
                                                      : 'bg-slate-900/70 hover:bg-slate-800 text-slate-400 hover:text-slate-100 border-slate-800/80'
                                                  }`}
                                                >
                                                  <MoreHorizontal className="w-4 h-4" />
                                                </button>

                                                {openMenuId === `step:${goal.id}` && (
                                                  <div className="absolute right-0 mt-1.5 w-64 bg-slate-900 border border-slate-700 rounded-2xl p-1.5 shadow-2xl z-50 space-y-0.5">
                                                    <button
                                                      type="button"
                                                      onClick={() => {
                                                        setOpenStepDetailIds(prev => ({
                                                          ...prev,
                                                          [goal.id]: !stepDetailOpen
                                                        }));
                                                        closeMenus();
                                                      }}
                                                      className="w-full flex items-center space-x-2.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-200 hover:bg-slate-800 transition-colors"
                                                    >
                                                      <StickyNote className="w-3.5 h-3.5 text-amber-400" />
                                                      <span>
                                                        {stepDetailOpen
                                                          ? 'Hide step notes & details'
                                                          : hasStepDetails
                                                          ? 'Edit notes, links, if/then, risk'
                                                          : 'Add note, links, if/then, risk'}
                                                      </span>
                                                    </button>

                                                    {!isGoalEffectivelyDone(goal) && (
                                                      <button
                                                        type="button"
                                                        onClick={() => {
                                                          toggleGoalCurrentFocus(stage.id, goal.id);
                                                          closeMenus();
                                                        }}
                                                        className="w-full flex items-center space-x-2.5 px-3 py-2 rounded-xl text-xs font-bold text-amber-300 hover:bg-amber-500/10 transition-colors"
                                                      >
                                                        <Crosshair className="w-3.5 h-3.5" />
                                                        <span>
                                                          {goal.isCurrentFocus
                                                            ? 'Unpin current focus'
                                                            : 'Pin as current focus'}
                                                        </span>
                                                      </button>
                                                    )}

                                                    {!hasBranches && (
                                                      <button
                                                        type="button"
                                                        onClick={() => {
                                                          setCollapsedGoalIds(prev => ({ ...prev, [goal.id]: false }));
                                                          setOpenSubDraftKey(prev => ({
                                                            ...prev,
                                                            [subKey]: true
                                                          }));
                                                          closeMenus();
                                                        }}
                                                        className="w-full flex items-center space-x-2.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-200 hover:bg-slate-800 transition-colors"
                                                      >
                                                        <Plus className="w-3.5 h-3.5 text-amber-400" />
                                                        <span>Add sub-steps</span>
                                                      </button>
                                                    )}

                                                    {(mode === 'steps' || hasBranches) && (
                                                      <button
                                                        type="button"
                                                        onClick={() => {
                                                          handleAddBranchToGoal(stage.id, goal.id);
                                                          closeMenus();
                                                        }}
                                                        className="w-full flex items-center space-x-2.5 px-3 py-2 rounded-xl text-xs font-bold text-cyan-300 hover:bg-cyan-500/10 transition-colors"
                                                      >
                                                        <GitBranch className="w-3.5 h-3.5" />
                                                        <span>
                                                          {hasBranches
                                                            ? 'Add another parallel branch'
                                                            : 'Split into parallel branches'}
                                                        </span>
                                                      </button>
                                                    )}

                                                    <button
                                                      type="button"
                                                      onClick={() => {
                                                        if (!goal.needsPaper) {
                                                          setOpenPaperNoteIds(prev => ({ ...prev, [goal.id]: true }));
                                                        }
                                                        toggleGoalPaperFlag(stage.id, goal.id);
                                                        closeMenus();
                                                      }}
                                                      className="w-full flex items-center space-x-2.5 px-3 py-2 rounded-xl text-xs font-bold text-violet-300 hover:bg-violet-500/10 transition-colors"
                                                    >
                                                      <PenTool className="w-3.5 h-3.5" />
                                                      <span>
                                                        {goal.needsPaper
                                                          ? 'Clear paper flag'
                                                          : 'Flag for paper breakdown'}
                                                      </span>
                                                    </button>

                                                    <button
                                                      type="button"
                                                      onClick={() => {
                                                        setCalendarSubmenuOpen(v => !v);
                                                        setMoveSubmenuOpen(false);
                                                      }}
                                                      className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold transition-colors ${
                                                        calendarSubmenuOpen
                                                          ? 'bg-amber-500/15 text-amber-300'
                                                          : 'text-amber-300 hover:bg-slate-800'
                                                      }`}
                                                    >
                                                      <span className="flex items-center space-x-2.5">
                                                        <CalendarPlus className="w-3.5 h-3.5" />
                                                        <span>Send to calendar plan…</span>
                                                      </span>
                                                      <ChevronDown
                                                        className={`w-3.5 h-3.5 transition-transform ${
                                                          calendarSubmenuOpen ? 'rotate-180' : ''
                                                        }`}
                                                      />
                                                    </button>

                                                    {calendarSubmenuOpen &&
                                                      renderCalendarSendPanel(
                                                        goal.text,
                                                        goalLinks,
                                                        inWeek,
                                                        inMonth,
                                                        inQuarter
                                                      )}

                                                    {otherSections.length > 0 && (
                                                      <>
                                                        <button
                                                          type="button"
                                                          onClick={() => {
                                                            setMoveSubmenuOpen(v => !v);
                                                            setCalendarSubmenuOpen(false);
                                                          }}
                                                          className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold transition-colors ${
                                                            moveSubmenuOpen
                                                              ? 'bg-slate-800 text-slate-100'
                                                              : 'text-slate-200 hover:bg-slate-800'
                                                          }`}
                                                        >
                                                          <span className="flex items-center space-x-2.5">
                                                            <FolderInput className="w-3.5 h-3.5 text-slate-400" />
                                                            <span>Move to another section…</span>
                                                          </span>
                                                          <ChevronDown
                                                            className={`w-3.5 h-3.5 transition-transform ${
                                                              moveSubmenuOpen ? 'rotate-180' : ''
                                                            }`}
                                                          />
                                                        </button>
                                                        {moveSubmenuOpen && (
                                                          <div className="mx-1.5 my-1 p-1.5 rounded-xl bg-slate-950 border border-slate-800 space-y-0.5">
                                                            {otherSections.map(os => (
                                                              <button
                                                                key={os.id}
                                                                type="button"
                                                                onClick={() => {
                                                                  handleMoveGoalToSection(stage.id, goal.id, os.id);
                                                                  closeMenus();
                                                                }}
                                                                className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-bold text-slate-300 hover:bg-slate-800 hover:text-amber-300 truncate transition-colors"
                                                              >
                                                                → {os.title || 'Untitled section'}
                                                              </button>
                                                            ))}
                                                          </div>
                                                        )}
                                                      </>
                                                    )}

                                                    <div className="my-1 border-t border-slate-800" />
                                                    <div className="grid grid-cols-2 gap-1 px-1">
                                                      <button
                                                        type="button"
                                                        disabled={gIdx === 0}
                                                        onClick={() => {
                                                          handleMoveGoalInStage(stage.id, gIdx, -1);
                                                          closeMenus();
                                                        }}
                                                        className="flex items-center justify-center space-x-1 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 text-slate-300 text-[11px] font-bold disabled:opacity-30 transition-colors"
                                                      >
                                                        <ArrowUp className="w-3 h-3" />
                                                        <span>Move up</span>
                                                      </button>
                                                      <button
                                                        type="button"
                                                        disabled={gIdx === stage.proximalGoals.length - 1}
                                                        onClick={() => {
                                                          handleMoveGoalInStage(stage.id, gIdx, 1);
                                                          closeMenus();
                                                        }}
                                                        className="flex items-center justify-center space-x-1 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 text-slate-300 text-[11px] font-bold disabled:opacity-30 transition-colors"
                                                      >
                                                        <ArrowDown className="w-3 h-3" />
                                                        <span>Move down</span>
                                                      </button>
                                                    </div>

                                                    <button
                                                      type="button"
                                                      onClick={() => {
                                                        updateStage(stage.id, {
                                                          proximalGoals: stage.proximalGoals.filter(g => g.id !== goal.id)
                                                        });
                                                        closeMenus();
                                                      }}
                                                      className="w-full flex items-center space-x-2.5 px-3 py-2 rounded-xl text-xs font-bold text-rose-400 hover:bg-rose-500/10 transition-colors"
                                                    >
                                                      <Trash2 className="w-3.5 h-3.5" />
                                                      <span>Delete</span>
                                                    </button>
                                                  </div>
                                                )}
                                              </div>
                                            </div>
                                          </div>

                                          {/* Expandable Step Detail Drawer (Notes, If/Then Condition, Risks/Unknowns, Links/Resources) */}
                                          {stepDetailOpen && (
                                            <div className="px-3.5 pb-3.5 pt-2.5 border-t border-slate-800/70 bg-slate-950/70 space-y-3 rounded-b-2xl">
                                              {/* Multi-line Thinking / Note */}
                                              <div className="space-y-1">
                                                <div className="flex items-center justify-between">
                                                  <label className="inline-flex items-center space-x-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                                                    <StickyNote className="w-3 h-3 text-amber-400" />
                                                    <span>Step Notes &amp; Thinking</span>
                                                  </label>
                                                  <div className="flex items-center gap-1.5">
                                                    <DictateButton
                                                      size="xs"
                                                      title="Dictate notes for this step"
                                                      onTranscript={text => {
                                                        const prev = (goal.note || '').trim();
                                                        updateGoalInStage(stage.id, goal.id, {
                                                          note: prev ? `${prev}\n${text}` : text
                                                        });
                                                      }}
                                                    />
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        setOpenStepDetailIds(prev => ({
                                                          ...prev,
                                                          [goal.id]: false
                                                        }))
                                                      }
                                                      className="text-[11px] font-bold text-slate-500 hover:text-slate-200 px-1.5 py-0.5 rounded hover:bg-slate-800"
                                                    >
                                                      Done
                                                    </button>
                                                  </div>
                                                </div>
                                                <textarea
                                                  rows={3}
                                                  value={goal.note || ''}
                                                  onChange={e =>
                                                    updateGoalInStage(stage.id, goal.id, {
                                                      note: e.target.value
                                                    })
                                                  }
                                                  placeholder="Write the reasoning, how-to details, or full explanation from paper..."
                                                  className="w-full bg-slate-900/90 border border-slate-800 focus:border-amber-500/45 rounded-xl p-2.5 text-xs text-slate-200 placeholder-slate-600 focus:outline-none leading-relaxed resize-y"
                                                />
                                              </div>

                                              {/* If/Then Condition + Risk/Unknown */}
                                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                                <div className="space-y-1">
                                                  <label className="inline-flex items-center space-x-1.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-400">
                                                    <Zap className="w-3 h-3" />
                                                    <span>If / Then or Condition</span>
                                                  </label>
                                                  <input
                                                    type="text"
                                                    value={goal.condition || ''}
                                                    onChange={e =>
                                                      updateGoalInStage(stage.id, goal.id, {
                                                        condition: e.target.value
                                                      })
                                                    }
                                                    placeholder="e.g. If conversion < 10%, rewrite offer before scaling..."
                                                    className="w-full bg-slate-900/90 border border-slate-800 focus:border-amber-500/45 rounded-xl px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-600 focus:outline-none"
                                                  />
                                                </div>
                                                <div className="space-y-1">
                                                  <label className="inline-flex items-center space-x-1.5 text-[10px] font-extrabold uppercase tracking-wider text-rose-400">
                                                    <AlertTriangle className="w-3 h-3" />
                                                    <span>Unknown / Risk</span>
                                                  </label>
                                                  <input
                                                    type="text"
                                                    value={goal.riskOrUnknown || ''}
                                                    onChange={e =>
                                                      updateGoalInStage(stage.id, goal.id, {
                                                        riskOrUnknown: e.target.value
                                                      })
                                                    }
                                                    placeholder="e.g. Not sure if API allows batch sync yet..."
                                                    className="w-full bg-slate-900/90 border border-slate-800 focus:border-rose-500/45 rounded-xl px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-600 focus:outline-none"
                                                  />
                                                </div>
                                              </div>

                                              {/* Links & Resources */}
                                              <div className="space-y-1.5">
                                                <label className="inline-flex items-center space-x-1.5 text-[10px] font-extrabold uppercase tracking-wider text-sky-400">
                                                  <Link2 className="w-3 h-3" />
                                                  <span>Links &amp; Resources</span>
                                                </label>
                                                {stepResources.length > 0 && (
                                                  <div className="flex flex-wrap gap-1.5">
                                                    {stepResources.map(res => (
                                                      <div
                                                        key={res.id}
                                                        className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-xl bg-sky-500/10 border border-sky-500/30 text-xs text-sky-200"
                                                      >
                                                        {res.url ? (
                                                          <a
                                                            href={res.url}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="inline-flex items-center space-x-1 hover:underline font-bold"
                                                          >
                                                            <span>{res.label}</span>
                                                            <ExternalLink className="w-3 h-3 opacity-75" />
                                                          </a>
                                                        ) : (
                                                          <span className="font-bold">{res.label}</span>
                                                        )}
                                                        <button
                                                          type="button"
                                                          onClick={() =>
                                                            handleRemoveResourceFromGoal(
                                                              stage.id,
                                                              goal.id,
                                                              res.id
                                                            )
                                                          }
                                                          className="text-sky-400/70 hover:text-rose-400"
                                                          title="Remove link"
                                                        >
                                                          <X className="w-3 h-3" />
                                                        </button>
                                                      </div>
                                                    ))}
                                                  </div>
                                                )}
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                  <input
                                                    type="text"
                                                    value={resDraft.label}
                                                    onChange={e =>
                                                      setResourceDrafts(prev => ({
                                                        ...prev,
                                                        [goal.id]: {
                                                          ...resDraft,
                                                          label: e.target.value
                                                        }
                                                      }))
                                                    }
                                                    onKeyDown={e => {
                                                      if (e.key === 'Enter') {
                                                        e.preventDefault();
                                                        handleAddResourceToGoal(stage.id, goal.id);
                                                      }
                                                    }}
                                                    placeholder="Label (e.g. Figma spec, Pricing sheet)..."
                                                    className="flex-1 min-w-[140px] bg-slate-900 border border-slate-800 focus:border-sky-500/45 rounded-lg px-2.5 py-1 text-xs text-slate-200 placeholder-slate-600 focus:outline-none"
                                                  />
                                                  <input
                                                    type="text"
                                                    value={resDraft.url}
                                                    onChange={e =>
                                                      setResourceDrafts(prev => ({
                                                        ...prev,
                                                        [goal.id]: {
                                                          ...resDraft,
                                                          url: e.target.value
                                                        }
                                                      }))
                                                    }
                                                    onKeyDown={e => {
                                                      if (e.key === 'Enter') {
                                                        e.preventDefault();
                                                        handleAddResourceToGoal(stage.id, goal.id);
                                                      }
                                                    }}
                                                    placeholder="https://... (optional)"
                                                    className="flex-1 min-w-[160px] bg-slate-900 border border-slate-800 focus:border-sky-500/45 rounded-lg px-2.5 py-1 text-xs text-slate-200 placeholder-slate-600 focus:outline-none"
                                                  />
                                                  <button
                                                    type="button"
                                                    onClick={() => handleAddResourceToGoal(stage.id, goal.id)}
                                                    className="px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/35 text-xs font-bold shrink-0"
                                                  >
                                                    + Link
                                                  </button>
                                                </div>
                                              </div>
                                            </div>
                                          )}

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
                                                      className={`rounded-xl border border-slate-800 border-l-4 ${accent.border} bg-slate-900/80 overflow-visible`}
                                                    >
                                                      {/* Clean Branch Dropdown Header */}
                                                      <div className="flex flex-wrap items-center gap-2 px-3 py-2 bg-slate-900/95 rounded-t-xl">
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
                                                          className="flex-1 min-w-[140px] bg-transparent text-xs sm:text-sm font-bold text-slate-100 placeholder-slate-600 focus:outline-none focus:bg-slate-950/70 rounded px-1.5 py-0.5"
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
                                                            title="Flagged for paper — click to add/edit note"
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

                                                        {/* ONE Plain-English Branch ⋯ Menu */}
                                                        <div className="relative shrink-0" data-roadmap-menu>
                                                          <button
                                                            type="button"
                                                            onClick={() => toggleMenu(`branch:${branch.id}`)}
                                                            title="Branch options"
                                                            className={`p-1 rounded-lg border transition-colors ${
                                                              openMenuId === `branch:${branch.id}`
                                                                ? 'bg-slate-800 text-amber-300 border-amber-500/40'
                                                                : 'bg-slate-950/70 hover:bg-slate-800 text-slate-400 hover:text-slate-100 border-slate-800'
                                                            }`}
                                                          >
                                                            <MoreHorizontal className="w-3.5 h-3.5" />
                                                          </button>

                                                          {openMenuId === `branch:${branch.id}` && (
                                                            <div className="absolute right-0 mt-1.5 w-56 bg-slate-900 border border-slate-700 rounded-2xl p-1.5 shadow-2xl z-50 space-y-0.5">
                                                              <button
                                                                type="button"
                                                                onClick={() => {
                                                                  handleUpdateBranch(stage.id, goal.id, branch.id, {
                                                                    mode: brMode === 'steps' ? 'actions' : 'steps'
                                                                  });
                                                                  closeMenus();
                                                                }}
                                                                className="w-full flex items-center space-x-2 px-3 py-2 rounded-xl text-xs font-bold text-slate-200 hover:bg-slate-800 transition-colors"
                                                              >
                                                                {brMode === 'steps' ? (
                                                                  <List className="w-3.5 h-3.5 text-amber-400" />
                                                                ) : (
                                                                  <ListOrdered className="w-3.5 h-3.5 text-cyan-400" />
                                                                )}
                                                                <span>
                                                                  {brMode === 'steps'
                                                                    ? 'Switch to Actions (unordered)'
                                                                    : 'Switch to Steps (1 → 2 → 3)'}
                                                                </span>
                                                              </button>
                                                              <button
                                                                type="button"
                                                                onClick={() => {
                                                                  if (!branch.needsPaper) {
                                                                    setOpenPaperNoteIds(prev => ({
                                                                      ...prev,
                                                                      [branch.id]: true
                                                                    }));
                                                                  }
                                                                  toggleBranchPaperFlag(stage.id, goal.id, branch.id);
                                                                  closeMenus();
                                                                }}
                                                                className="w-full flex items-center space-x-2 px-3 py-2 rounded-xl text-xs font-bold text-violet-300 hover:bg-violet-500/10 transition-colors"
                                                              >
                                                                <PenTool className="w-3.5 h-3.5" />
                                                                <span>
                                                                  {branch.needsPaper
                                                                    ? 'Clear paper flag'
                                                                    : 'Flag branch for paper'}
                                                                </span>
                                                              </button>
                                                              <div className="my-1 border-t border-slate-800" />
                                                              <div className="grid grid-cols-2 gap-1 px-1">
                                                                <button
                                                                  type="button"
                                                                  disabled={bIdx === 0}
                                                                  onClick={() => {
                                                                    handleMoveBranch(stage.id, goal.id, bIdx, -1);
                                                                    closeMenus();
                                                                  }}
                                                                  className="flex items-center justify-center space-x-1 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 text-slate-300 text-[11px] font-bold disabled:opacity-30"
                                                                >
                                                                  <ArrowUp className="w-3 h-3" />
                                                                  <span>Up</span>
                                                                </button>
                                                                <button
                                                                  type="button"
                                                                  disabled={bIdx === branches.length - 1}
                                                                  onClick={() => {
                                                                    handleMoveBranch(stage.id, goal.id, bIdx, 1);
                                                                    closeMenus();
                                                                  }}
                                                                  className="flex items-center justify-center space-x-1 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 text-slate-300 text-[11px] font-bold disabled:opacity-30"
                                                                >
                                                                  <ArrowDown className="w-3 h-3" />
                                                                  <span>Down</span>
                                                                </button>
                                                              </div>
                                                              <button
                                                                type="button"
                                                                onClick={() => {
                                                                  handleDeleteBranch(stage.id, goal.id, branch.id);
                                                                  closeMenus();
                                                                }}
                                                                className="w-full flex items-center space-x-2 px-3 py-2 rounded-xl text-xs font-bold text-rose-400 hover:bg-rose-500/10 transition-colors"
                                                              >
                                                                <Trash2 className="w-3.5 h-3.5" />
                                                                <span>Delete branch</span>
                                                              </button>
                                                            </div>
                                                          )}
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
                                                                    className={`flex-1 min-w-[130px] bg-transparent text-xs sm:text-sm focus:outline-none ${
                                                                      bItem.completed
                                                                        ? 'line-through text-slate-500'
                                                                        : 'text-slate-200'
                                                                    }`}
                                                                  />

                                                                  <div className="flex flex-wrap items-center gap-1 shrink-0">
                                                                    {bItem.needsPaper && (
                                                                      <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-200 border border-violet-400/40 text-[10px] font-bold">
                                                                        <PenTool className="w-2.5 h-2.5" />
                                                                        <span>Paper</span>
                                                                      </span>
                                                                    )}
                                                                    {bInWeek && activeWeeklyPlan && (
                                                                      <button
                                                                        type="button"
                                                                        onClick={() => handlePullGoalToWeek(bItem.text, bItemLinks)}
                                                                        className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 text-[10px] font-bold"
                                                                      >
                                                                        ✓ W{activeWeeklyPlan.weekNumber}
                                                                      </button>
                                                                    )}
                                                                    {bInMonth && (
                                                                      <button
                                                                        type="button"
                                                                        onClick={() => handlePullGoalToMonth(bItem.text, bItemLinks)}
                                                                        className="px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/35 text-[10px] font-bold"
                                                                      >
                                                                        ✓ Mo
                                                                      </button>
                                                                    )}
                                                                    {bInQuarter && (
                                                                      <button
                                                                        type="button"
                                                                        onClick={() => handlePullGoalToQuarter(bItem.text, bItemLinks)}
                                                                        className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/35 text-[10px] font-bold"
                                                                      >
                                                                        ✓ {activeQuarterKey.slice(5)}
                                                                      </button>
                                                                    )}

                                                                    <div className="relative" data-roadmap-menu>
                                                                      <button
                                                                        type="button"
                                                                        onClick={() => toggleMenu(`bitem:${bItem.id}`)}
                                                                        title="Branch item options"
                                                                        className={`p-1 rounded-md border transition-colors ${
                                                                          openMenuId === `bitem:${bItem.id}`
                                                                            ? 'bg-slate-800 text-amber-300 border-amber-500/40'
                                                                            : 'bg-slate-900/70 hover:bg-slate-800 text-slate-500 hover:text-slate-100 border-slate-800/70'
                                                                        }`}
                                                                      >
                                                                        <MoreHorizontal className="w-3.5 h-3.5" />
                                                                      </button>

                                                                      {openMenuId === `bitem:${bItem.id}` && (
                                                                        <div className="absolute right-0 mt-1 w-64 bg-slate-900 border border-slate-700 rounded-2xl p-1.5 shadow-2xl z-50 space-y-0.5">
                                                                          <button
                                                                            type="button"
                                                                            onClick={() => {
                                                                              toggleBranchItemPaperFlag(
                                                                                stage.id,
                                                                                goal.id,
                                                                                branch.id,
                                                                                bItem.id
                                                                              );
                                                                              closeMenus();
                                                                            }}
                                                                            className="w-full flex items-center space-x-2 px-3 py-2 rounded-xl text-xs font-bold text-violet-300 hover:bg-violet-500/10 transition-colors"
                                                                          >
                                                                            <PenTool className="w-3.5 h-3.5" />
                                                                            <span>
                                                                              {bItem.needsPaper
                                                                                ? 'Clear paper flag'
                                                                                : 'Flag for paper breakdown'}
                                                                            </span>
                                                                          </button>

                                                                          <button
                                                                            type="button"
                                                                            onClick={() => {
                                                                              setCalendarSubmenuOpen(v => !v);
                                                                              setMoveSubmenuOpen(false);
                                                                            }}
                                                                            className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold text-amber-300 hover:bg-slate-800 transition-colors"
                                                                          >
                                                                            <span className="flex items-center space-x-2">
                                                                              <CalendarPlus className="w-3.5 h-3.5" />
                                                                              <span>Send to calendar plan…</span>
                                                                            </span>
                                                                            <ChevronDown
                                                                              className={`w-3.5 h-3.5 transition-transform ${
                                                                                calendarSubmenuOpen ? 'rotate-180' : ''
                                                                              }`}
                                                                            />
                                                                          </button>
                                                                          {calendarSubmenuOpen &&
                                                                            renderCalendarSendPanel(
                                                                              bItem.text,
                                                                              bItemLinks,
                                                                              bInWeek,
                                                                              bInMonth,
                                                                              bInQuarter
                                                                            )}

                                                                          {siblingBranches.length > 0 && (
                                                                            <>
                                                                              <button
                                                                                type="button"
                                                                                onClick={() => {
                                                                                  setMoveSubmenuOpen(v => !v);
                                                                                  setCalendarSubmenuOpen(false);
                                                                                }}
                                                                                className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold text-slate-200 hover:bg-slate-800 transition-colors"
                                                                              >
                                                                                <span className="flex items-center space-x-2">
                                                                                  <FolderInput className="w-3.5 h-3.5 text-slate-400" />
                                                                                  <span>Move to branch…</span>
                                                                                </span>
                                                                                <ChevronDown
                                                                                  className={`w-3.5 h-3.5 transition-transform ${
                                                                                    moveSubmenuOpen ? 'rotate-180' : ''
                                                                                  }`}
                                                                                />
                                                                              </button>
                                                                              {moveSubmenuOpen && (
                                                                                <div className="mx-1.5 my-1 p-1.5 rounded-xl bg-slate-950 border border-slate-800 space-y-0.5">
                                                                                  {siblingBranches.map(sb => (
                                                                                    <button
                                                                                      key={sb.id}
                                                                                      type="button"
                                                                                      onClick={() => {
                                                                                        handleMoveBranchItemToSibling(
                                                                                          stage.id,
                                                                                          goal.id,
                                                                                          branch.id,
                                                                                          bItem.id,
                                                                                          sb.id
                                                                                        );
                                                                                        closeMenus();
                                                                                      }}
                                                                                      className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-bold text-slate-300 hover:bg-slate-800 hover:text-cyan-300 truncate"
                                                                                    >
                                                                                      → {sb.title || 'Untitled branch'}
                                                                                    </button>
                                                                                  ))}
                                                                                </div>
                                                                              )}
                                                                            </>
                                                                          )}

                                                                          <div className="my-1 border-t border-slate-800" />
                                                                          <div className="grid grid-cols-2 gap-1 px-1">
                                                                            <button
                                                                              type="button"
                                                                              disabled={biIdx === 0}
                                                                              onClick={() => {
                                                                                handleMoveBranchItem(
                                                                                  stage.id,
                                                                                  goal.id,
                                                                                  branch.id,
                                                                                  biIdx,
                                                                                  -1
                                                                                );
                                                                                closeMenus();
                                                                              }}
                                                                              className="flex items-center justify-center space-x-1 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 text-slate-300 text-[11px] font-bold disabled:opacity-30"
                                                                            >
                                                                              <ArrowUp className="w-3 h-3" />
                                                                              <span>Up</span>
                                                                            </button>
                                                                            <button
                                                                              type="button"
                                                                              disabled={biIdx === brItems.length - 1}
                                                                              onClick={() => {
                                                                                handleMoveBranchItem(
                                                                                  stage.id,
                                                                                  goal.id,
                                                                                  branch.id,
                                                                                  biIdx,
                                                                                  1
                                                                                );
                                                                                closeMenus();
                                                                              }}
                                                                              className="flex items-center justify-center space-x-1 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 text-slate-300 text-[11px] font-bold disabled:opacity-30"
                                                                            >
                                                                              <ArrowDown className="w-3 h-3" />
                                                                              <span>Down</span>
                                                                            </button>
                                                                          </div>
                                                                          <button
                                                                            type="button"
                                                                            onClick={() => {
                                                                              handleUpdateBranch(
                                                                                stage.id,
                                                                                goal.id,
                                                                                branch.id,
                                                                                {
                                                                                  items: brItems.filter(
                                                                                    it => it.id !== bItem.id
                                                                                  )
                                                                                }
                                                                              );
                                                                              closeMenus();
                                                                            }}
                                                                            className="w-full flex items-center space-x-2 px-3 py-2 rounded-xl text-xs font-bold text-rose-400 hover:bg-rose-500/10 transition-colors"
                                                                          >
                                                                            <Trash2 className="w-3.5 h-3.5" />
                                                                            <span>Delete</span>
                                                                          </button>
                                                                        </div>
                                                                      )}
                                                                    </div>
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
                                                      className={`flex-1 min-w-0 bg-transparent text-xs sm:text-sm focus:outline-none ${
                                                        sub.completed
                                                          ? 'line-through text-slate-500'
                                                          : 'text-slate-300'
                                                      }`}
                                                    />
                                                    {sub.needsPaper && (
                                                      <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-200 border border-violet-400/40 text-[10px] font-bold shrink-0">
                                                        <PenTool className="w-2.5 h-2.5" />
                                                        <span>Paper</span>
                                                      </span>
                                                    )}
                                                    {subInWeek && activeWeeklyPlan && (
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
                                                        className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 text-[10px] font-bold shrink-0"
                                                      >
                                                        ✓ W{activeWeeklyPlan.weekNumber}
                                                      </button>
                                                    )}
                                                    <div className="relative shrink-0" data-roadmap-menu>
                                                      <button
                                                        type="button"
                                                        onClick={() => toggleMenu(`sub:${sub.id}`)}
                                                        title="Sub-step options"
                                                        className={`p-1 rounded-md border transition-colors ${
                                                          openMenuId === `sub:${sub.id}`
                                                            ? 'bg-slate-800 text-amber-300 border-amber-500/40'
                                                            : 'bg-slate-900/60 hover:bg-slate-800 text-slate-500 hover:text-slate-200 border-slate-800/70'
                                                        }`}
                                                      >
                                                        <MoreHorizontal className="w-3.5 h-3.5" />
                                                      </button>
                                                      {openMenuId === `sub:${sub.id}` && (() => {
                                                        const subInMonth = isGoalInActiveMonth(sub.text, sub.id);
                                                        const subInQuarter = isGoalInActiveQuarter(sub.text, sub.id);
                                                        const subLinks = {
                                                          strategyPlanId: activePlan.id,
                                                          strategyStageId: stage.id,
                                                          strategyGoalId: sub.id,
                                                          sourceLabel: `${activePlan.title} · ${goal.text.slice(0, 24)}`,
                                                          completed: sub.completed
                                                        };
                                                        return (
                                                          <div className="absolute right-0 mt-1 w-60 bg-slate-900 border border-slate-700 rounded-2xl p-1.5 shadow-2xl z-50 space-y-0.5">
                                                            <button
                                                              type="button"
                                                              onClick={() => {
                                                                toggleSubPaperFlag(stage.id, goal.id, sub.id);
                                                                closeMenus();
                                                              }}
                                                              className="w-full flex items-center space-x-2 px-3 py-2 rounded-xl text-xs font-bold text-violet-300 hover:bg-violet-500/10"
                                                            >
                                                              <PenTool className="w-3.5 h-3.5" />
                                                              <span>
                                                                {sub.needsPaper
                                                                  ? 'Clear paper flag'
                                                                  : 'Flag for paper breakdown'}
                                                              </span>
                                                            </button>
                                                            <button
                                                              type="button"
                                                              onClick={() => setCalendarSubmenuOpen(v => !v)}
                                                              className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold text-amber-300 hover:bg-slate-800"
                                                            >
                                                              <span className="flex items-center space-x-2">
                                                                <CalendarPlus className="w-3.5 h-3.5" />
                                                                <span>Send to calendar plan…</span>
                                                              </span>
                                                              <ChevronDown
                                                                className={`w-3.5 h-3.5 transition-transform ${
                                                                  calendarSubmenuOpen ? 'rotate-180' : ''
                                                                }`}
                                                              />
                                                            </button>
                                                            {calendarSubmenuOpen &&
                                                              renderCalendarSendPanel(
                                                                sub.text,
                                                                subLinks,
                                                                subInWeek,
                                                                subInMonth,
                                                                subInQuarter
                                                              )}
                                                            <div className="my-1 border-t border-slate-800" />
                                                            <button
                                                              type="button"
                                                              onClick={() => {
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
                                                                });
                                                                closeMenus();
                                                              }}
                                                              className="w-full flex items-center space-x-2 px-3 py-2 rounded-xl text-xs font-bold text-rose-400 hover:bg-rose-500/10"
                                                            >
                                                              <Trash2 className="w-3.5 h-3.5" />
                                                              <span>Delete sub-step</span>
                                                            </button>
                                                          </div>
                                                        );
                                                      })()}
                                                    </div>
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
                                        {mode === 'steps' && (
                                          <div className="flex items-center pl-5 py-0.5">
                                            <div className="flex flex-col items-center">
                                              <div
                                                className={`w-0.5 h-3 ${
                                                  isGoalEffectivelyDone(goal)
                                                    ? 'bg-emerald-500/50'
                                                    : isFocusedStep
                                                    ? 'bg-amber-400/60'
                                                    : 'bg-cyan-500/30'
                                                }`}
                                              />
                                              {gIdx < stage.proximalGoals.length - 1 && (
                                                <ArrowDown
                                                  className={`w-3 h-3 -mt-0.5 ${
                                                    isGoalEffectivelyDone(goal)
                                                      ? 'text-emerald-400/70'
                                                      : 'text-cyan-500/60'
                                                  }`}
                                                />
                                              )}
                                            </div>
                                          </div>
                                        )}
                                      </React.Fragment>
                                    );
                                  })}
                                </div>
                              )}

                              {/* Inline Spine Quick-Add Node (flows directly off the last step — zero dead empty box!) */}
                              <form
                                onSubmit={e => handleAddProximalGoal(stage.id, e)}
                                className="flex flex-wrap items-center gap-2 rounded-2xl border border-dashed border-slate-800/90 hover:border-slate-700 focus-within:border-amber-500/50 bg-slate-950/60 px-3 py-2 transition-colors"
                              >
                                {mode === 'steps' ? (
                                  <span className="w-6 h-6 rounded-lg border border-dashed border-cyan-500/40 text-cyan-400/70 font-mono text-[11px] font-extrabold flex items-center justify-center shrink-0">
                                    {stage.proximalGoals.length + 1}
                                  </span>
                                ) : (
                                  <Plus className="w-4 h-4 text-amber-400/70 shrink-0" />
                                )}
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
                                      ? `Add Step #${stage.proximalGoals.length + 1} — or paste a multi-line list from paper...`
                                      : 'Add an action leading to the outcome — or paste a multi-line list...'
                                  }
                                  className="flex-1 min-w-[200px] bg-transparent py-1 text-sm text-slate-100 placeholder-slate-500 focus:outline-none"
                                />
                                <DictateButton
                                  size="xs"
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
                                  className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 text-xs font-extrabold transition-colors shrink-0"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>{mode === 'steps' ? 'Add Step' : 'Add Action'}</span>
                                </button>
                                {mode === 'steps' && (
                                  <button
                                    type="button"
                                    onClick={() => handleAddParallelStep(stage.id)}
                                    title="Insert a chronological step containing parallel branches that all converge to the next step"
                                    className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35 text-xs font-extrabold transition-colors shrink-0"
                                  >
                                    <GitBranch className="w-3.5 h-3.5" />
                                    <span>Parallel</span>
                                  </button>
                                )}
                              </form>
                            </div>
                          )}

                          {/* Progressive Blueprint Blocks: Done Criterion & Boundary (ONLY shown when filled or opened!) */}
                          {(doneCritOpen || boundaryOpen) && (
                            <div className="pt-3 border-t border-slate-800/70 grid grid-cols-1 md:grid-cols-2 gap-3">
                              {doneCritOpen && (
                                <div className="rounded-2xl bg-slate-950/80 border border-amber-500/20 p-3.5 space-y-1.5">
                                  <div className="flex items-center justify-between">
                                    <label className="text-[10px] font-extrabold uppercase tracking-wider text-amber-400">
                                      Done / Completion Criterion
                                    </label>
                                    {!hasDoneCrit && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setOpenStageDoneIds(prev => ({ ...prev, [stage.id]: false }))
                                        }
                                        className="text-slate-500 hover:text-slate-300"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                  <textarea
                                    rows={2}
                                    value={stage.gateCriterion}
                                    onChange={e => updateStage(stage.id, { gateCriterion: e.target.value })}
                                    placeholder="How do you know this stage is truly complete?"
                                    className="w-full bg-slate-900/70 border border-slate-800 rounded-xl p-2.5 text-xs text-slate-200 placeholder-slate-600 focus:outline-none resize-y"
                                  />
                                </div>
                              )}
                              {boundaryOpen && (
                                <div className="rounded-2xl bg-slate-950/80 border border-orange-500/20 p-3.5 space-y-1.5">
                                  <div className="flex items-center justify-between">
                                    <label className="text-[10px] font-extrabold uppercase tracking-wider text-orange-400">
                                      Boundary / Not Now
                                    </label>
                                    {!hasBoundary && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setOpenStageBoundaryIds(prev => ({ ...prev, [stage.id]: false }))
                                        }
                                        className="text-slate-500 hover:text-slate-300"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                  <textarea
                                    rows={2}
                                    value={stage.notPossibleUntil}
                                    onChange={e => updateStage(stage.id, { notPossibleUntil: e.target.value })}
                                    placeholder="What is off-limits or deferred until this works?"
                                    className="w-full bg-slate-900/70 border border-slate-800 rounded-xl p-2.5 text-xs text-slate-200 placeholder-slate-600 focus:outline-none resize-y"
                                  />
                                </div>
                              )}
                            </div>
                          )}

                          {/* Quiet Ghost Quick-Add Pills for Unopened Framing Blocks (zero empty boxes!) */}
                          {(!frameOpen || (!stageNotesOpen && !hasStageNotes && mode !== 'notes') || !doneCritOpen || !boundaryOpen) && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              {!frameOpen && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOpenStageFrameIds(prev => ({ ...prev, [stage.id]: true }))
                                  }
                                  className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-xl bg-slate-950/60 hover:bg-slate-800 text-slate-500 hover:text-emerald-300 border border-slate-800/80 hover:border-emerald-500/30 text-[11px] font-bold transition-colors"
                                >
                                  <Plus className="w-3 h-3" />
                                  <span>Now → Target</span>
                                </button>
                              )}
                              {!stageNotesOpen && !hasStageNotes && mode !== 'notes' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOpenStageNotesIds(prev => ({ ...prev, [stage.id]: true }))
                                  }
                                  className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-xl bg-slate-950/60 hover:bg-slate-800 text-slate-500 hover:text-amber-300 border border-slate-800/80 hover:border-amber-500/30 text-[11px] font-bold transition-colors"
                                >
                                  <Plus className="w-3 h-3" />
                                  <span>Context Notes</span>
                                </button>
                              )}
                              {!doneCritOpen && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOpenStageDoneIds(prev => ({ ...prev, [stage.id]: true }))
                                  }
                                  className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-xl bg-slate-950/60 hover:bg-slate-800 text-slate-500 hover:text-amber-300 border border-slate-800/80 hover:border-amber-500/30 text-[11px] font-bold transition-colors"
                                >
                                  <Plus className="w-3 h-3" />
                                  <span>Done Criterion</span>
                                </button>
                              )}
                              {!boundaryOpen && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOpenStageBoundaryIds(prev => ({ ...prev, [stage.id]: true }))
                                  }
                                  className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-xl bg-slate-950/60 hover:bg-slate-800 text-slate-500 hover:text-orange-300 border border-slate-800/80 hover:border-orange-500/30 text-[11px] font-bold transition-colors"
                                >
                                  <Plus className="w-3 h-3" />
                                  <span>Boundary / Not Now</span>
                                </button>
                              )}
                            </div>
                          )}

                          {/* Legacy Extra Details Drawer (Only shown if explicitly opened from ⋯ menu) */}
                          {detailsOpen && hasLegacyExtra && (
                            <div className="pt-3 border-t border-slate-800/70 grid grid-cols-1 md:grid-cols-2 gap-3">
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
                  <span>+ Brainstorm on Paper</span>
                </button>
              </div>
            </>
          )}
      </section>
    </div>
  );
};
