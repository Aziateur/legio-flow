import { ChecklistItem, OneOffKind, PriorityScale } from '../types/schema';

export const ONE_OFF_KIND_META: Record<
  OneOffKind,
  {
    id: OneOffKind;
    label: string;
    pluralLabel: string;
    badgeCls: string;
    tabActiveCls: string;
    placeholder: string;
  }
> = {
  task: {
    id: 'task',
    label: 'Task',
    pluralLabel: 'Tasks',
    badgeCls: 'border-slate-700 bg-slate-900 text-slate-300',
    tabActiveCls: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
    placeholder: 'Add one-off task...'
  },
  idea: {
    id: 'idea',
    label: 'Idea',
    pluralLabel: 'Ideas',
    badgeCls: 'border-violet-500/40 bg-violet-500/15 text-violet-200',
    tabActiveCls: 'border-violet-500/45 bg-violet-500/20 text-violet-200',
    placeholder: 'Capture an idea...'
  },
  research: {
    id: 'research',
    label: 'Research',
    pluralLabel: 'Research',
    badgeCls: 'border-sky-500/40 bg-sky-500/15 text-sky-200',
    tabActiveCls: 'border-sky-500/45 bg-sky-500/20 text-sky-200',
    placeholder: 'Add topic or link to research...'
  }
};

export function resolveOneOffKind(item: Pick<ChecklistItem, 'oneOffKind'>): OneOffKind {
  return item.oneOffKind === 'idea' || item.oneOffKind === 'research' ? item.oneOffKind : 'task';
}

export type EisenhowerTier = 'p1' | 'p2' | 'p3' | 'p4';

export interface EisenhowerMeta {
  tier: EisenhowerTier;
  code: 'P1' | 'P2' | 'P3' | 'P4';
  label: string;
  shortLabel: string;
  hint: string;
  badgeCls: string;
  order: number; // Lower = higher priority (1..4)
}

export const PRIORITY_SCALE_META: Record<
  PriorityScale,
  {
    value: PriorityScale;
    label: string;
    short: string;
    urgencyCls: string;
    importanceCls: string;
  }
> = {
  3: {
    value: 3,
    label: 'High',
    short: 'High',
    urgencyCls: 'border-rose-500/45 bg-rose-500/15 text-rose-300',
    importanceCls: 'border-amber-500/45 bg-amber-500/15 text-amber-200'
  },
  2: {
    value: 2,
    label: 'Med',
    short: 'Med',
    urgencyCls: 'border-orange-500/35 bg-orange-500/10 text-orange-300',
    importanceCls: 'border-cyan-500/35 bg-cyan-500/10 text-cyan-300'
  },
  1: {
    value: 1,
    label: 'Low',
    short: 'Low',
    urgencyCls: 'border-slate-700 bg-slate-900 text-slate-400',
    importanceCls: 'border-slate-700 bg-slate-900 text-slate-400'
  }
};

export const EISENHOWER_META: Record<EisenhowerTier, EisenhowerMeta> = {
  p1: {
    tier: 'p1',
    code: 'P1',
    label: 'Do Now',
    shortLabel: 'P1 · Do Now',
    hint: 'High Urgency + High Importance — handle immediately',
    badgeCls: 'border-rose-500/45 bg-rose-500/15 text-rose-300',
    order: 1
  },
  p2: {
    tier: 'p2',
    code: 'P2',
    label: 'Schedule',
    shortLabel: 'P2 · Schedule',
    hint: 'High Importance (or Urgent + Med Importance) — schedule intentionally',
    badgeCls: 'border-amber-500/45 bg-amber-500/15 text-amber-300',
    order: 2
  },
  p3: {
    tier: 'p3',
    code: 'P3',
    label: 'Quick',
    shortLabel: 'P3 · Quick',
    hint: 'Urgent or Medium both — batch quickly or delegate',
    badgeCls: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300',
    order: 3
  },
  p4: {
    tier: 'p4',
    code: 'P4',
    label: 'Later',
    shortLabel: 'P4 · Later',
    hint: 'Low urgency & low importance — defer or drop',
    badgeCls: 'border-slate-700 bg-slate-900 text-slate-400',
    order: 4
  }
};

/**
 * Computes the Eisenhower Priority Tier from the two parameters:
 * Urgency (1=Low, 2=Med, 3=High) & Importance (1=Low, 2=Med, 3=High).
 * Returns null if neither parameter has been rated yet.
 */
export function computeEisenhowerPriority(
  urgency?: PriorityScale,
  importance?: PriorityScale
): EisenhowerMeta | null {
  if (!urgency && !importance) return null;
  const u: PriorityScale = urgency || 2;
  const imp: PriorityScale = importance || 2;

  if (imp === 3 && u === 3) return EISENHOWER_META.p1;
  if (imp === 3 || (imp === 2 && u === 3)) return EISENHOWER_META.p2;
  if (u === 3 || (imp === 2 && u === 2)) return EISENHOWER_META.p3;
  return EISENHOWER_META.p4;
}

/**
 * Numeric rank for sorting tasks from highest priority to lowest (higher = first).
 * Unrated items return -1 so they appear below rated tasks.
 */
export function getTaskPriorityScore(item: Pick<ChecklistItem, 'urgency' | 'importance'>): number {
  const meta = computeEisenhowerPriority(item.urgency, item.importance);
  if (!meta) return -1;
  const u = item.urgency || 2;
  const imp = item.importance || 2;
  // Primary: tier (P1=400, P2=300, P3=200, P4=100), secondary: importance, tertiary: urgency
  return (5 - meta.order) * 100 + imp * 10 + u;
}

export function sortByEisenhowerPriority<T extends Pick<ChecklistItem, 'urgency' | 'importance'>>(
  items: T[]
): T[] {
  return [...items].sort((a, b) => getTaskPriorityScore(b) - getTaskPriorityScore(a));
}
