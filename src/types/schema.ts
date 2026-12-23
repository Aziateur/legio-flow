export type FieldType = 
  | 'rating_5'         // 1-5 score (Focus, Execution, Output)
  | 'rating_10'        // 1-10 execution score
  | 'text'             // Short string
  | 'textarea'         // Multiline reflexion or notes
  | 'numbered_list'    // Numbered 1, 2, 3 discrete priority items
  | 'duration'         // Planned vs Actual minutes
  | 'checkbox'         // Single toggle (Automatic tasks done?)
  | 'checklist'        // List of checkable tasks with status
  | 'score_target'     // Target score vs achieved (e.g. 3/3)
  | 'reward_ladder'    // Tiered rewards table
  | 'gws_session_link' // Interactive GWS session list for the day
  | 'task_points_table'; // Table with task + assigned score summing to target

export type CardWidth = 'col-span-12' | 'col-span-6' | 'col-span-4' | 'col-span-8' | 'col-span-3';
export type CardShape = 'standard' | 'compact' | 'highlight' | 'minimal' | 'bordered';

export interface TemplateField {
  id: string;
  label: string;
  description?: string;
  type: FieldType;
  width: CardWidth;
  shape: CardShape;
  required?: boolean;
  hidden?: boolean;
  min?: number;
  max?: number;
  placeholder?: string;
  options?: string[]; // For checklists or predefined selections
  defaultValue?: any;
}

export type SystemLevel = 0 | 1 | 2 | 3 | 4 | 5;

export type TemplateCategory = 'daily' | 'gws' | 'weekly' | 'review' | 'custom';

export interface Template {
  id: string;
  name: string;
  description: string;
  category: TemplateCategory;
  isDefault?: boolean;
  columns: 1 | 2 | 3 | 4; // Overall container layout
  fields: TemplateField[];
  createdAt: string;
  updatedAt: string;
}

export interface SubTaskItem {
  id: string;
  text: string;
  completed: boolean;
  strategyPlanId?: string;
  strategyStageId?: string;
  strategyGoalId?: string;
  problemId?: string; // Links a dispatched Problem fix sub-goal back to its ProblemEntry
}

export type ParkReasonTag = 'reality_shift' | 'disproved' | 'deferred';

export interface TaskItem {
  id: string;
  text: string;
  completed: boolean;
  score?: number; // Weight in points (for weekly goal crusher)
  notes?: string;
  subTasks?: SubTaskItem[];
  kpiTarget?: string; // Optional measurable proof check ("What proves this is done?")
  kpiActual?: string; // Optional actual result verified at review time (never tracked daily)
  status?: 'active' | 'parked'; // Lightweight fluid-reality pause (does not delete or fail)
  parkedReasonTag?: ParkReasonTag; // Why it was parked (prevents disguised quitting & forgotten dead loops)
  parkedReasonNote?: string; // Optional 1-line memory for future-you
  parkedAt?: string; // YYYY-MM-DD when parked
  parentLinkMode?: 'step' | 'mirror'; // 'step' rolls up progress without auto-closing parent; 'mirror' syncs completion 1:1
  monthlyTaskId?: string;
  quarterlyTaskId?: string;
  yearlyTaskId?: string;
  strategyPlanId?: string;
  strategyStageId?: string;
  strategyGoalId?: string;
  problemId?: string; // Links a dispatched Problem fix task back to its ProblemEntry
  sourceLabel?: string;
  pushedToPeriod?: string; // e.g. 'week_4', '2026-12', '2027-Q1', '2027' (original stays Not Done for review)
  pushedFromPeriod?: string; // Origin period when pushed forward
  carriedDiagnosisCause?: OutcomeRootCause; // Miss root-cause carried forward from origin period review
  carriedDiagnosisNote?: string; // Optional 1-line diagnosis note carried forward
}

export interface ActiveGWSTimer {
  taskName: string;
  linkedPriorityId: string | null;
  linkedWeeklyTaskId?: string;
  linkedSubTaskId?: string;
  plannedMinutes: number;
  startedAt: number | null; // Epoch ms while actively running; null while paused
  accumulatedSeconds: number;
  focusTag?: string; // Optional Top Focus label or custom focus tag
  roadmapPlanId?: string; // Optional linked StrategyPlan ID
  pillarId?: string; // Optional linked LifePillar ID
}

export interface RewardTier {
  id: string;
  minScore: number;
  reward: string;
}

export interface GWSSession {
  id: string;
  date: string; // YYYY-MM-DD
  taskName: string;
  plannedMinutes: number;
  actualMinutes: number;
  focusTag?: string; // Optional Top Focus label (from Monthly/Quarterly Top 3 Focuses)
  roadmapPlanId?: string; // Optional linked Strategy Roadmap ID
  pillarId?: string; // Optional linked Life Pillar ID
  linkedWeeklyTaskId?: string; // Enables retroactive Roadmap inheritance when Weekly Goal is assigned later
  linkedSubTaskId?: string;
  ratings: {
    focus: number;     // 1-5
    execution: number; // 1-5
    output: number;    // 1-5
    total: number;     // /15
  };
  reflexions: {
    accomplished: string; // 1. What did I accomplish?
    heldBack: string;     // 2. What held me back?
    improveNext: string;  // 3. What will I improve next session?
  };
  customFields?: Record<string, any>;
  createdAt: string;
  updatedAt?: string;
}

export interface DailyPriorityItem {
  id: string;
  text: string;
  completed: boolean;
  weeklyTaskId?: string;
  subTaskId?: string;
  checklistItemId?: string;
  pushedToDate?: string; // YYYY-MM-DD when pushed forward (kept Not Done on origin day for honest review)
  pushedFromDate?: string; // Origin YYYY-MM-DD when carried forward via Push
  carriedDiagnosisCause?: OutcomeRootCause; // Miss root-cause carried forward from origin day review
  carriedDiagnosisNote?: string; // Optional 1-line diagnosis note carried forward
}

export type NervousSystemState = 'calm' | 'sharp' | 'wired' | 'foggy' | 'drained';
export type AlignmentVerdict = 'on_plan' | 'better_pivot' | 'mixed' | 'unwise_drift';

export interface DailyEnergyCheck {
  wakeUp?: number; // 1–10 energy at wake-up
  midday?: number; // 1–10 energy during the day
  night?: number;  // 1–10 energy at night
  nervousSystemScore?: number; // 1–10 (10 = grounded/regulated, <6 = warning)
  nervousSystemState?: NervousSystemState;
  nervousSystemNote?: string; // Optional brief note on how body/nervous system feels
}

export interface ScheduledRestBlock {
  id: string;
  timeWindow: string; // e.g. "14:00–14:45" or "21:30"
  activity: string;   // e.g. "30m NSDR / Nap (no screens)"
  completed: boolean;
}

export type HibernationNecessityVerdict = 'necessary' | 'mixed' | 'coping';
export type HibernationRepeatRisk = 'one_off' | 'likely_repeat' | 'preventable_now';

export interface HibernationAudit {
  verdict?: HibernationNecessityVerdict;
  trigger?: string;
  repeatRisk?: HibernationRepeatRisk;
  preventionNote?: string;
}

export interface DailyEntry {
  date: string; // YYYY-MM-DD
  templateId: string;
  mainTasksCompleted: number;
  mainTasksTotal: number;
  executionScore: number; // e.g. 6 out of 10
  goalMeasurabilityScore?: number; // 1-10: how clear & measurable today's goals were
  automaticTasksCompleted: boolean;
  automaticTaskList?: TaskItem[];
  daySpirit?: string; // Goal / Spirit of the day
  isHibernationDay?: boolean; // Everything on hold today — classified as Rest in Weekly Matrix (excluded from missed)
  hibernationNote?: string; // Optional reason/note for Hibernation Day
  hibernationAudit?: HibernationAudit; // End-of-week audit: necessary vs coping, trigger, repeat risk
  planNotes: string; // e.g. Day priorities
  priorityItems?: DailyPriorityItem[];
  restBlocks?: ScheduledRestBlock[]; // LVL 0 / recovery scheduled rest blocks
  gwsSessionIds: string[];
  problemsEncountered?: string;
  reviewNotes?: string;
  energyCheck?: DailyEnergyCheck;
  alignmentVerdict?: AlignmentVerdict;
  alignmentNote?: string;
  priorityAudits?: Record<string, OutcomeAuditEntry>; // Per-priority miss diagnosis (keyed by DailyPriorityItem.id)
  customFieldValues: Record<string, any>;
  updatedAt: string;
}

export interface WeeklyPlan {
  id: string;
  weekNumber: number; // e.g. 1 or 3
  startDate: string; // YYYY-MM-DD
  endDate: string;
  focusTheme: string; // e.g. "systems launched"
  notes: string;
  tasks: TaskItem[]; // 5-10 tasks with scores totaling 10
  totalPossibleScore: number; // 10
  achievedScore: number;
  rewards: RewardTier[]; // 6+, 7+, 8+, 9+, 10
  winsNotes?: string;
  problemsEncountered?: string;
  courseCorrectionNotes?: string;
  reviewNotes?: string;
  prevPromiseVerdict?: PromiseVerdict;
  prevPromiseNote?: string;
  alignmentVerdict?: AlignmentVerdict;
  alignmentNote?: string;
  goalMeasurabilityScore?: number; // 1-10: how clear & measurable the week's goals were
  outcomeAudits?: Record<string, OutcomeAuditEntry>;
  updatedAt: string;
}

export interface ScoreboardMetric {
  id: string;
  name: string;        // e.g. "Monthly Revenue", "Trading Rule Adherence"
  domain?: string;     // Optional domain/roadmap label e.g. "Trading", "Business", "Health"
  startValue: string;  // Day-1 baseline e.g. "$0", "65%"
  targetValue: string; // Target e.g. "$3,000", "95%"
  actualValue: string; // Actual end-of-period result
}

export interface TargetGateRef {
  planId: string;
  stageId: string;
}

export interface LifePillar {
  id: string;
  name: string;
  description?: string;
}

export interface CustomReviewPrompt {
  id: string;
  scope: 'quarterly' | 'yearly';
  title: string;
  placeholder?: string;
}

export interface MacroReviewSettings {
  hiddenStages?: {
    quarterly?: number[];
    yearly?: number[];
  };
  customPromptLabels?: Record<string, string>; // key e.g. "quarterly:effortVsOutcome" -> custom label
}

export type OutcomeVerdict = 'hit' | 'partial' | 'missed' | 'dropped';
export type OutcomeRootCause =
  | 'time'
  | 'skill'
  | 'energy'
  | 'execution'
  | 'clarity'
  | 'scope'
  | 'strategy'
  | 'external'
  | 'shifted';
export type RoadmapVerdict = 'push_gate' | 'redesign' | 'maintain' | 'pause';
export type PromiseVerdict = 'executed' | 'partial' | 'repeated';

export interface OutcomeAuditEntry {
  verdict?: OutcomeVerdict;
  rootCause?: OutcomeRootCause;
  note?: string;
}

export interface RoadmapAuditEntry {
  verdict?: RoadmapVerdict;
  constraintNote?: string;
}

export interface PillarAuditEntry {
  score?: number; // 1-10
  note?: string;
}

export interface MonthlyPlan {
  id: string;        // e.g. '2026-11'
  monthKey: string;  // 'YYYY-MM'
  focusTheme: string;
  topFocuses?: string[]; // Mirrored Top 3 Focuses (customizable slot count)
  notes: string;
  tasks: TaskItem[];
  scoreboard?: ScoreboardMetric[]; // Optional Monthly KPI / Proof Checks (checked at review time)
  updatedAt: string;
}

export interface QuarterlyPlan {
  id: string;        // e.g. '2026-Q4'
  quarterKey: string; // 'YYYY-Q#'
  focusTheme: string;
  topFocuses?: string[]; // Mirrored Top 3 Focuses (customizable slot count)
  notes: string;
  tasks: TaskItem[];
  targetGateRefs?: TargetGateRef[];
  scoreboard?: ScoreboardMetric[];
  updatedAt: string;
}

export interface YearlyPlan {
  id: string;       // e.g. '2026'
  yearKey: string;  // 'YYYY'
  focusTheme: string;
  topFocuses?: string[]; // Mirrored Top 3 Focuses (customizable slot count)
  notes: string;
  tasks: TaskItem[];
  targetGateRefs?: TargetGateRef[];
  scoreboard?: ScoreboardMetric[];
  updatedAt: string;
}

export interface ReviewEntry {
  id: string;
  title: string;
  periodType: 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly' | 'custom';
  periodKey?: string; // e.g. '2026-11' for monthly, '2026-Q4' for quarterly, '2026' for yearly
  startDate: string;
  endDate: string;
  score?: number; // 1-10 execution/discipline rating for the period
  goalMeasurabilityScore?: number; // 1-10: how clear & measurable the period's goals were
  wins: string;
  blockers: string;
  courseCorrections: string;
  headline?: string; // Quarter verdict headline or Yearly chapter title
  prevPromiseVerdict?: PromiseVerdict;
  prevPromiseNote?: string;
  alignmentVerdict?: AlignmentVerdict;
  alignmentNote?: string;
  outcomeAudits?: Record<string, OutcomeAuditEntry>;
  effortVsOutcomeNote?: string;
  roadmapAudits?: Record<string, RoadmapAuditEntry>;
  pillarAudits?: Record<string, PillarAuditEntry>;
  assumptionsDisproved?: string;
  energyAndMountainNote?: string;
  customAnswers?: Record<string, string>;
  ratings: {
    clarity: number;
    consistency: number;
    overall: number;
  };
  createdAt: string;
  updatedAt?: string;
}

export type ChecklistRecurrence = 'daily' | 'weekly' | 'monthly' | 'tally' | 'none' | 'on_hold';

export interface ChecklistCategory {
  id: string;
  name: string;
}

export type PriorityScale = 1 | 2 | 3; // 1 = Low, 2 = Medium, 3 = High
export type OneOffKind = 'task' | 'idea' | 'research';

export interface ChecklistSubTask {
  id: string;
  text: string;
  completed: boolean;
}

export interface ChecklistItem {
  id: string;
  categoryId: string;
  text: string;
  recurrence: ChecklistRecurrence;
  previousRecurrence?: Exclude<ChecklistRecurrence, 'on_hold'>; // Remembered when paused to 'on_hold' so Resume restores it
  pausedAt?: string; // YYYY-MM-DD when moved to 'on_hold'
  completed: boolean; // Used when recurrence === 'none'
  completedAt?: string; // YYYY-MM-DD when a One-Off task was marked done (used in End-of-Week Review)
  oneOffKind?: OneOffKind; // Classifies a One-Off item as 'task' (default), 'idea', or 'research'
  subTasks?: ChecklistSubTask[]; // Nested sub-tasks for breaking down a One-Off item
  urgency?: PriorityScale; // 2-parameter Priority: Urgency level (1 Low · 2 Med · 3 High)
  importance?: PriorityScale; // 2-parameter Priority: Importance level (1 Low · 2 Med · 3 High)
  completedPeriods?: string[]; // Stores 'YYYY-MM-DD' for daily/tally logs, 'week_N' for weekly, 'YYYY-MM' for monthly
  totalCount?: number; // Used when recurrence === 'tally' (cumulative total done — never resets, excluded from weekly matrix)
  volumePerRep?: number; // Optional volume per single rep (e.g. 5 for "5 min guitar session", 500 for "500 ml hydrate")
  volumeUnit?: string; // Optional unit label (e.g. "min", "ml", "pages", "reps")
  scheduleWeekday?: number; // Optional weekly schedule day: 1=Mon..6=Sat, 0=Sun (undefined = Any day)
  scheduleDayOfMonth?: number | 'last'; // Optional monthly schedule day: 1..28 or 'last' (undefined = Any day)
  createdAt?: string; // YYYY-MM-DD when item was created (never retroactively marked missed before this date)
  sourceDailyDate?: string; // YYYY-MM-DD when auto-captured from a standalone Daily Mission task
  problemId?: string; // Links a dispatched Problem fix (One-Off, Habit, or Rep) back to its ProblemEntry
}

export type AllowancePeriod = 'daily' | 'weekly' | 'monthly';

export interface AllowanceItem {
  id: string;
  name: string;
  period: AllowancePeriod; // Resets automatically every day / week / month
  limit: number; // Total points allowed per period (e.g. 2 outings/week)
  step?: number; // Points deducted per click (default 1)
  unit?: string; // Optional unit label (e.g. "outings", "pts", "hrs", "€")
  usageByPeriod: Record<string, number>; // 'YYYY-MM-DD' | 'week_N' | 'YYYY-MM' -> points spent
  allowOverspend?: boolean; // Default true (negative = over budget); false caps spending at 0 remaining
  color?: ProblemColorKey;
  createdAt?: string;
  updatedAt?: string;
}

export type StrategySectionMode = 'actions' | 'steps' | 'notes';
export type StrategyStageStatus = 'active' | 'up_next' | 'done';

export interface StrategyStepResource {
  id: string;
  label: string;
  url?: string;
}

export interface StrategyStepBranch {
  id: string;
  title: string;              // e.g. "Enhancing the onboarding", "Classifying reactions", "Main process"
  mode?: 'actions' | 'steps'; // Default 'steps' (1→2→3) or 'actions' (unordered)
  items: StrategyProximalGoal[];
  needsPaper?: boolean;       // Flagged as feeling wrong / needing breakdown on paper
  paperFlagNote?: string;     // Optional 1-line note on what feels off in this branch
  paperFlaggedAt?: string;    // YYYY-MM-DD when flagged
}

export interface StrategyProximalGoal {
  id: string;
  text: string;
  completed: boolean;
  isCurrentFocus?: boolean;   // Explicitly pinned as the active focus step
  note?: string;              // Multi-line thinking, context, or spec for this step
  condition?: string;         // Optional If/Then rule or prerequisite condition
  riskOrUnknown?: string;     // Optional open question, risk, or unknown
  resources?: StrategyStepResource[]; // Links or reference materials attached to this step
  subSteps?: StrategyProximalGoal[]; // Nested sub-actions / sub-steps as clarity grows
  branches?: StrategyStepBranch[]; // Parallel branches running simultaneously inside this step & converging to the next step
  needsPaper?: boolean; // Flagged as feeling wrong in the plan — must be broken down on paper
  paperFlagNote?: string; // Optional 1-line note on what feels off about this step
  paperFlaggedAt?: string; // YYYY-MM-DD when flagged
}

export interface StrategyStage {
  id: string;
  title: string;             // Section title (e.g. "Actions toward outcome", "Launch Steps")
  stageStatus?: StrategyStageStatus; // Explicit 'active' ("You are here"), 'up_next', or 'done'
  stageGoal?: string;        // 1-line purpose / what this stage achieves
  startingState?: string;    // "Now" — where things currently stand entering this stage
  targetState?: string;      // "After" — concrete state once this stage is complete
  stageNotes?: string;       // Context & thinking scratchpad available alongside Steps or Actions
  mode?: StrategySectionMode; // 'actions' = unordered cluster, 'steps' = chronological 1→2→3, 'notes' = freeform paper scratchpad
  notesBody?: string;        // Freeform notes / paper transcription text
  systemState: string;       // Optional legacy tag
  proximalGoals: StrategyProximalGoal[];
  whatItLooksLike: string;   // Optional details
  notPossibleUntil: string;  // Optional boundary
  dayInALife: string;        // Optional legacy narrative
  gateCriterion: string;     // Optional completion criterion
  gatePassed: boolean;
  gatePassedAt?: string;     // YYYY-MM-DD when marked done
  startedAt?: string;        // YYYY-MM-DD
}

export interface StrategyPivotLog {
  id: string;
  date: string; // YYYY-MM-DD
  tag: ParkReasonTag;
  note: string;
}

export type StrategyPlanStatus = 'active' | 'paused' | 'pivoted' | 'possible' | 'not_pursuing';
export type StrategyPlanPriority = 1 | 2 | 3 | 4; // 1 = P1 Primary, 2 = P2 High, 3 = P3 Medium, 4 = P4 Low

export interface StrategyPlan {
  id: string;
  title: string;             // e.g. "Trading Strategy"
  targetOutcome?: string;    // Concrete outcome all actions/steps lead to
  description?: string;
  activationCondition?: string; // Trigger/gate parameter required before activating a possible/shelved roadmap
  priority?: StrategyPlanPriority;
  status?: StrategyPlanStatus;
  pivotHistory?: StrategyPivotLog[];
  stages: StrategyStage[];
  createdAt: string;
  updatedAt: string;
}

export type ProblemCategory = string;

export type ProblemColorKey =
  | 'rose'
  | 'sky'
  | 'amber'
  | 'emerald'
  | 'violet'
  | 'cyan'
  | 'orange'
  | 'slate';

export interface CustomProblemCategory {
  id: string;
  label: string;
  hint?: string;
  color: ProblemColorKey;
}

export type ProblemStatus = 'open' | 'testing' | 'solved';

export type ProblemScale = 'friction' | 'bottleneck' | 'blocker';

export type ProblemImpact = 'low' | 'high' | 'critical';

export type ProblemSeverity = 1 | 2 | 3 | 4 | 5;

export type ProblemFixType =
  | 'task'
  | 'habit_rewire'
  | 'skill_reps'
  | 'rule_guardrail'
  | 'plan_change'
  | 'watch';

export type ProblemSourceType =
  | 'gws'
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'quarterly'
  | 'yearly'
  | 'roadmap';

export type ProblemDispatchTarget =
  | 'weekly_plan'
  | 'checklist_oneoff'
  | 'checklist_daily'
  | 'checklist_weekly'
  | 'reps_board';

export interface ProblemOccurrence {
  date: string; // YYYY-MM-DD
  sourceType: ProblemSourceType;
  sourceRef?: string;
  note?: string;
}

export interface ProblemFixAttempt {
  id: string;
  fixText: string;
  startedAt: string; // YYYY-MM-DD
  endedAt: string;   // YYYY-MM-DD
  outcome: 'failed' | 'replaced' | 'verified';
  daysHeld: number;
  note?: string;
}

export interface ProblemSettings {
  maxTopConstraints?: number;      // Default 3 (1-5)
  defaultVerifyDays?: number;      // Legacy calendar window (deprecated)
  defaultVerifyTarget?: number;    // Default 5 (3 / 5 / 10 confirmed Worked reps)
  showBreakdownBar?: boolean;      // Default true
  showPreFlightInDaily?: boolean;  // Default true
  showPreFlightInGws?: boolean;    // Default true
  showPreFlightInWeekly?: boolean; // Default true
  separateInboxTab?: boolean;      // Default true
}

export type ProblemCheckInOutcome = 'effective' | 'not_triggered' | 'tweaked' | 'failed';

export interface ProblemCheckIn {
  date: string; // YYYY-MM-DD
  outcome: ProblemCheckInOutcome;
  note?: string;
  tweakNote?: string;
  tweakApplied?: boolean;
}

export interface ProblemEntry {
  id: string;
  title: string;
  category: ProblemCategory;
  classified?: boolean; // false = raw capture waiting for classification; true = classified
  scale?: ProblemScale; // 'friction' (Slip) | 'bottleneck' (Root Problem) | 'blocker' (Macro / Roadmap Blocker)
  impact?: ProblemImpact; // 'low' | 'high' | 'critical'
  severity?: ProblemSeverity; // Graded 1-5 severity (1 Minor, 2 Low, 3 Moderate, 4 Severe, 5 Critical)
  isTopConstraint?: boolean; // Pinned in the Top 3 Constraints focus spotlight
  watching?: boolean; // Explicit active Observation mode (distinct from idle backlog)
  watchQuestion?: string; // Optional 1-line question: what to look out for while observing
  promptNoteOnHit?: boolean; // When true, logging a hit asks for a 1-line context sentence (defaults true for Top 3 / Watching)
  trigger?: string; // When / in what context does this fire?
  rootCause?: string; // Why is this actually happening below the surface symptom?
  isGuardrail?: boolean; // Pinned as an active Reminder / Pre-Flight cue
  reminderText?: string; // Dedicated Reminder / Mental Shift text (can coexist with concrete fixNote action!)
  parentProblemId?: string; // Clusters this slip under a Root Problem
  roadmapPlanId?: string; // Stable StrategyPlan.id link (survives Roadmap renames!)
  tags: string[]; // Plan names (e.g. "Trading Strategy") + custom tags
  status: ProblemStatus;
  occurrences: ProblemOccurrence[];
  checkIns?: ProblemCheckIn[]; // Dated 4-way review check-ins ('effective' | 'not_triggered' | 'tweaked' | 'failed')
  heldDates?: string[]; // YYYY-MM-DD dates when active solution/reminder held (without closing prematurely)
  lastHeldDate?: string; // Latest YYYY-MM-DD when user confirmed it held
  fixType?: ProblemFixType;
  fixNote?: string;
  fixStartedAt?: string; // YYYY-MM-DD when the active fix experiment started
  fixTaskCompletedAt?: string; // YYYY-MM-DD when a dispatched Weekly fix task/sub-goal was checked off
  verifyDays?: number; // Legacy clean days window (deprecated)
  verifyTarget?: number; // Confirmed Worked reps required before Ready to Resolve (default 5)
  fixAttempts?: ProblemFixAttempt[]; // Experiment history of failed/replaced/verified fixes
  lastFixFailedAt?: string; // Set automatically when +1 recurs while Testing Fix
  dispatchedTo?: ProblemDispatchTarget[];
  createdAt: string;
  updatedAt: string;
  prunedAt?: string;
  solvedAt?: string;
}

export type PlaybookKind = 'principle' | 'routine' | 'catalyst';

export interface PlaybookEntry {
  id: string;
  kind: PlaybookKind;
  title: string;
  note?: string; // Concrete rule, timing, or why it works
  pinned?: boolean; // Pin key catalysts/principles to surface in Daily Brief
  tags?: string[];
  createdAt: string;
  updatedAt: string;
}

export type SystemFlagSeverity = 'feels_off' | 'fighting_me' | 'deeply_wrong';
export type SystemFlagStatus = 'open' | 'investigating' | 'resolved' | 'dismissed';

export interface SystemFlagOccurrence {
  id: string;
  date: string;         // YYYY-MM-DD
  time: string;         // HH:MM local time
  timestamp: string;    // ISO timestamp
  area: string;         // Auto-captured app location (e.g. "Planning Hub → Roadmaps")
  contextLine?: string; // Auto-captured live context (viewing date, week, level, active GWS, etc.)
  doingWhat?: string;   // What you were doing / trying to do in that moment
}

export interface SystemFlagScreenshot {
  id: string;
  dataUrl: string;    // Compressed WebP/JPEG data URL
  caption?: string;
  addedAt: string;    // ISO timestamp
}

export interface SystemFlagEntry {
  id: string;
  feature?: string;                   // Explicit app feature that feels off (e.g. "Roadmaps", "Daily Review", "Checklist")
  whatFeelsOff: string;               // Raw felt signal — what feels off/wrong in the system itself
  proposedUpdate?: string;            // Actionable app update to make (optional — can be filled later)
  doingWhat?: string;                 // Optional 1-liner: what you were doing when it felt off
  severity: SystemFlagSeverity;
  status: SystemFlagStatus;
  area: string;                       // Primary app location where flagged
  contextLine?: string;               // Context snapshot at initial flag time
  feelTags: string[];                 // Optional gut-feel descriptors
  stateTags: string[];                // Optional user state / moment tags
  occurrences: SystemFlagOccurrence[]; // Full timeline of when & in what context this felt off
  screenshots?: SystemFlagScreenshot[]; // Optional compressed screenshots showing the issue
  resolutionNote?: string;            // Optional note once redesigned/resolved
  createdAt: string;
  updatedAt: string;
}

export type ShortcutTargetKind =
  | 'swap_plan_review'
  | 'daily_plan'
  | 'daily_review'
  | 'weekly_plan'
  | 'weekly_review'
  | 'monthly_plan'
  | 'monthly_review'
  | 'quarterly_plan'
  | 'quarterly_review'
  | 'yearly_plan'
  | 'yearly_review'
  | 'roadmaps'
  | 'checklist'
  | 'dashboard'
  | 'gws_studio'
  | 'quick_gws'
  | 'feels_off'
  | 'roadmap_plan';

export interface CustomShortcut {
  id: string;
  label: string;
  target: ShortcutTargetKind;
  roadmapPlanId?: string; // Used when target === 'roadmap_plan'
  hotkey?: string;        // e.g. 'alt+s', 'alt+1', 'alt+shift+f'
  pinned: boolean;        // Shown in the slim Quick-Shortcuts bar
}
