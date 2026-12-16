import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStorage } from '../../context/StorageContext';
import {
  SystemFlagEntry,
  SystemFlagScreenshot,
  SystemFlagSeverity,
  SystemFlagStatus
} from '../../types/schema';
import {
  buildLabeledScreenshotsSheetPng,
  compressScreenshotToDataUrl,
  copyPngBlobToClipboard,
  dataUrlToPngBlob
} from '../../lib/imageCompress';
import { DictateButton, VoiceLangToggle } from './VoiceControls';
import {
  Flag,
  X,
  Clock,
  MapPin,
  Copy,
  Check,
  Plus,
  Trash2,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Sparkles,
  AlertTriangle,
  Edit3,
  Wrench,
  ListChecks,
  Image as ImageIcon,
  Download,
  ZoomIn
} from 'lucide-react';

export type SystemFlagModalTab = 'capture' | 'updates' | 'ledger';

interface SystemFlagModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: SystemFlagModalTab;
}

export const APP_FEATURE_OPTIONS = [
  'Roadmaps',
  'Daily Plan',
  'Daily Review',
  'Weekly Plan',
  'Weekly Review',
  'Monthly / Quarterly / Yearly',
  'Checklist & Reps',
  'Dashboard & Matrix',
  'Problems Ledger',
  'GWS Studio',
  'Navigation / General'
] as const;

const SEVERITY_META: Record<
  SystemFlagSeverity,
  {
    label: string;
    hint: string;
    rank: number;
    activeCls: string;
    badgeCls: string;
  }
> = {
  feels_off: {
    label: 'Feels Off',
    hint: 'Subtle gut signal — something feels unnatural or slightly misaligned',
    rank: 1,
    activeCls: 'bg-amber-500/20 text-amber-300 border-amber-500/45',
    badgeCls: 'bg-amber-500/15 text-amber-300 border-amber-500/35'
  },
  fighting_me: {
    label: 'Fighting Me',
    hint: 'This feature adds friction or forces the wrong structure',
    rank: 2,
    activeCls: 'bg-orange-500/20 text-orange-300 border-orange-500/45',
    badgeCls: 'bg-orange-500/15 text-orange-300 border-orange-500/35'
  },
  deeply_wrong: {
    label: 'Deeply Wrong',
    hint: 'Structural flaw — needs a real update / redesign',
    rank: 3,
    activeCls: 'bg-rose-500/20 text-rose-300 border-rose-500/45',
    badgeCls: 'bg-rose-500/15 text-rose-300 border-rose-500/35'
  }
};

const STATUS_META: Record<SystemFlagStatus, { label: string; badgeCls: string }> = {
  open: {
    label: 'Open',
    badgeCls: 'bg-rose-500/15 text-rose-300 border-rose-500/30'
  },
  investigating: {
    label: 'Planned Update',
    badgeCls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
  },
  resolved: {
    label: 'Updated',
    badgeCls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
  },
  dismissed: {
    label: 'Dismissed',
    badgeCls: 'bg-slate-800 text-slate-400 border-slate-700'
  }
};

const FEEL_CHIPS = [
  "Doesn't fit how I think",
  'Feels rigid / forced',
  'Score / metric feels fake',
  'Paper → app mismatch',
  'Too much friction',
  'Noisy / cluttered',
  'Missing a vital piece',
  'Pushes wrong behavior'
];

const STATE_CHIPS = [
  'Mid-planning',
  'Mid-review',
  'Translating from paper',
  'Low energy / recovering',
  'Rushed / pressured',
  'After a session',
  'Keeps repeating'
];

const PLANNING_SUBTAB_LABELS: Record<string, string> = {
  daily: 'Daily Plan',
  weekly: 'Weekly Plan',
  monthly: 'Monthly Plan',
  quarterly: 'Quarterly Plan',
  yearly: 'Yearly Plan',
  roadmaps: 'Roadmaps'
};

const REVIEW_SUBTAB_LABELS: Record<string, string> = {
  daily: 'Daily Review',
  weekly: 'Weekly Review',
  monthly: 'Monthly Review',
  quarterly: 'Quarterly Review',
  yearly: 'Yearly Review'
};

const formatNowTime = (): string => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const formatWeekdayShort = (isoDate: string): string => {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return '';
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short' });
};

export const inferFeatureFromFlag = (flag: SystemFlagEntry): string => {
  if (flag.feature?.trim()) return flag.feature.trim();
  const area = (flag.area || '').toLowerCase();
  if (area.includes('roadmap')) return 'Roadmaps';
  if (area.includes('daily plan')) return 'Daily Plan';
  if (area.includes('daily review')) return 'Daily Review';
  if (area.includes('weekly plan')) return 'Weekly Plan';
  if (area.includes('weekly review')) return 'Weekly Review';
  if (area.includes('monthly') || area.includes('quarterly') || area.includes('yearly')) {
    return 'Monthly / Quarterly / Yearly';
  }
  if (area.includes('checklist')) return 'Checklist & Reps';
  if (area.includes('dashboard') || area.includes('matrix')) return 'Dashboard & Matrix';
  if (area.includes('problem')) return 'Problems Ledger';
  if (area.includes('gws')) return 'GWS Studio';
  return 'Navigation / General';
};

export const SystemFlagModal: React.FC<SystemFlagModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'capture'
}) => {
  const {
    activeTab,
    planningSubTab,
    reviewSubTab,
    todayDate,
    selectedDate,
    selectedWeekId,
    weeklyPlans,
    dailyEntries,
    systemLevel,
    activeGwsTimer,
    systemFlags,
    addSystemFlag,
    updateSystemFlag,
    recordSystemFlagRecurrence,
    deleteSystemFlag
  } = useStorage();

  const liveArea = useMemo(() => {
    if (activeTab === 'planning') {
      return `Planning Hub → ${PLANNING_SUBTAB_LABELS[planningSubTab] || planningSubTab}`;
    }
    if (activeTab === 'review') {
      return `Review Hub → ${REVIEW_SUBTAB_LABELS[reviewSubTab] || reviewSubTab}`;
    }
    if (activeTab === 'checklist') return 'Checklist & Reps Board';
    if (activeTab === 'dashboard' || activeTab === 'matrix') return 'Dashboard';
    if (activeTab === 'gws') return 'GWS Studio';
    if (activeTab === 'templates') return 'Template Manager';
    return 'LEGIO';
  }, [activeTab, planningSubTab, reviewSubTab]);

  const liveFeature = useMemo(() => {
    if (activeTab === 'planning') {
      if (planningSubTab === 'roadmaps') return 'Roadmaps';
      if (planningSubTab === 'daily') return 'Daily Plan';
      if (planningSubTab === 'weekly') return 'Weekly Plan';
      return 'Monthly / Quarterly / Yearly';
    }
    if (activeTab === 'review') {
      if (reviewSubTab === 'daily') return 'Daily Review';
      if (reviewSubTab === 'weekly') return 'Weekly Review';
      return 'Monthly / Quarterly / Yearly';
    }
    if (activeTab === 'checklist') return 'Checklist & Reps';
    if (activeTab === 'dashboard' || activeTab === 'matrix') return 'Dashboard & Matrix';
    if (activeTab === 'gws') return 'GWS Studio';
    return 'Navigation / General';
  }, [activeTab, planningSubTab, reviewSubTab]);

  const liveContextLine = useMemo(() => {
    const parts: string[] = [];
    parts.push(selectedDate === todayDate ? `Today (${todayDate})` : `Viewing ${selectedDate}`);
    const wp = weeklyPlans[selectedWeekId];
    if (wp) parts.push(`Week ${wp.weekNumber}`);
    parts.push(systemLevel === 0 ? 'LVL 0 · Low Energy' : `LVL ${systemLevel}`);
    const viewingEntry = dailyEntries[selectedDate];
    if (viewingEntry?.isHibernationDay) parts.push('Hibernation Day');
    if (activeGwsTimer?.taskName) parts.push(`GWS: "${activeGwsTimer.taskName}"`);
    return parts.join(' · ');
  }, [selectedDate, todayDate, weeklyPlans, selectedWeekId, systemLevel, dailyEntries, activeGwsTimer]);

  const [tab, setTab] = useState<SystemFlagModalTab>(initialTab);
  const [selectedFeature, setSelectedFeature] = useState<string>(liveFeature);
  const [whatFeelsOff, setWhatFeelsOff] = useState('');
  const [proposedUpdate, setProposedUpdate] = useState('');
  const [doingWhat, setDoingWhat] = useState('');
  const [severity, setSeverity] = useState<SystemFlagSeverity>('deeply_wrong');
  const [feelTags, setFeelTags] = useState<string[]>([]);
  const [stateTags, setStateTags] = useState<string[]>([]);
  const [editingMeta, setEditingMeta] = useState(false);
  const [customArea, setCustomArea] = useState(liveArea);
  const [customDate, setCustomDate] = useState(todayDate);
  const [customTime, setCustomTime] = useState(formatNowTime);
  const [customContext, setCustomContext] = useState(liveContextLine);
  const [justSavedMsg, setJustSavedMsg] = useState<string | null>(null);
  const [showQuickBump, setShowQuickBump] = useState(false);
  const [draftScreenshots, setDraftScreenshots] = useState<SystemFlagScreenshot[]>([]);
  const [compressingShot, setCompressingShot] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [lightboxShot, setLightboxShot] = useState<SystemFlagScreenshot | null>(null);

  // Ledger / Update log state
  const [statusFilter, setStatusFilter] = useState<'open' | 'deeply_wrong' | 'resolved' | 'all'>('open');
  const [featureFilter, setFeatureFilter] = useState<string>('all');
  const [expandedTimelineIds, setExpandedTimelineIds] = useState<Record<string, boolean>>({});
  const [bumpingFlagId, setBumpingFlagId] = useState<string | null>(null);
  const [bumpNote, setBumpNote] = useState('');
  const [editingResId, setEditingResId] = useState<string | null>(null);
  const [resDraft, setResDraft] = useState('');
  const [copiedBrief, setCopiedBrief] = useState(false);
  const [copiedShotsState, setCopiedShotsState] = useState<'idle' | 'working' | 'done'>('idle');
  const [copiedShotId, setCopiedShotId] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const draftFileInputRef = useRef<HTMLInputElement | null>(null);
  const existingFileInputRef = useRef<HTMLInputElement | null>(null);
  const attachTargetFlagIdRef = useRef<string | null>(null);

  const MAX_SCREENSHOTS_PER_FLAG = 3;

  const processFilesToScreenshots = async (
    files: Blob[],
    existingCount: number
  ): Promise<SystemFlagScreenshot[]> => {
    const remaining = Math.max(0, MAX_SCREENSHOTS_PER_FLAG - existingCount);
    if (remaining === 0) return [];
    const imageBlobs = files
      .filter(f => !f.type || f.type.startsWith('image/'))
      .slice(0, remaining);
    if (imageBlobs.length === 0) return [];
    setCompressingShot(true);
    try {
      const results: SystemFlagScreenshot[] = [];
      for (const blob of imageBlobs) {
        const dataUrl = await compressScreenshotToDataUrl(blob, {
          maxWidth: 1280,
          maxHeight: 1280,
          quality: 0.78
        });
        results.push({
          id: `sfshot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          dataUrl,
          addedAt: new Date().toISOString()
        });
      }
      return results;
    } finally {
      setCompressingShot(false);
    }
  };

  const handleAddDraftScreenshots = async (files: Blob[]) => {
    const added = await processFilesToScreenshots(files, draftScreenshots.length);
    if (added.length > 0) {
      setDraftScreenshots(prev => [...prev, ...added].slice(0, MAX_SCREENSHOTS_PER_FLAG));
    }
  };

  const handleAttachToExistingFlag = async (flagId: string, files: Blob[]) => {
    const target = systemFlags.find(f => f.id === flagId);
    if (!target) return;
    const current = target.screenshots || [];
    const added = await processFilesToScreenshots(files, current.length);
    if (added.length > 0) {
      updateSystemFlag(flagId, {
        screenshots: [...current, ...added].slice(0, MAX_SCREENSHOTS_PER_FLAG)
      });
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setTab(initialTab);
    setSelectedFeature(liveFeature);
    setCustomArea(liveArea);
    setCustomDate(todayDate);
    setCustomTime(formatNowTime());
    setCustomContext(liveContextLine);
    setEditingMeta(false);
    setJustSavedMsg(null);
    if (initialTab === 'capture') {
      setTimeout(() => textareaRef.current?.focus(), 40);
    }
  }, [isOpen, initialTab, liveFeature, liveArea, todayDate, liveContextLine]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxShot) {
          setLightboxShot(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose, lightboxShot]);

  // Global clipboard paste (Cmd+V / Ctrl+V) for screenshots when capturing
  useEffect(() => {
    if (!isOpen || tab !== 'capture') return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const imageFiles: Blob[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type && item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) imageFiles.push(blob);
        }
      }
      if (imageFiles.length > 0) {
        e.preventDefault();
        void handleAddDraftScreenshots(imageFiles);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [isOpen, tab, draftScreenshots.length]);

  const openFlags = useMemo(
    () => systemFlags.filter(f => f.status === 'open' || f.status === 'investigating'),
    [systemFlags]
  );

  // Grouped actionable Updates To Do by App Feature, sorted by severity & recurrences
  const updatesByFeature = useMemo(() => {
    const map = new Map<string, SystemFlagEntry[]>();
    const sorted = [...openFlags].sort((a, b) => {
      const sevDiff = (SEVERITY_META[b.severity]?.rank || 0) - (SEVERITY_META[a.severity]?.rank || 0);
      if (sevDiff !== 0) return sevDiff;
      const occDiff = (b.occurrences?.length || 1) - (a.occurrences?.length || 1);
      if (occDiff !== 0) return occDiff;
      return (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0);
    });
    sorted.forEach(flag => {
      const feat = inferFeatureFromFlag(flag);
      const list = map.get(feat) || [];
      list.push(flag);
      map.set(feat, list);
    });
    return Array.from(map.entries());
  }, [openFlags]);

  const uniqueFeatures = useMemo(() => {
    const set = new Set<string>();
    systemFlags.forEach(f => set.add(inferFeatureFromFlag(f)));
    return Array.from(set).sort();
  }, [systemFlags]);

  const filteredFlags = useMemo(() => {
    return systemFlags.filter(f => {
      if (statusFilter === 'open' && f.status !== 'open' && f.status !== 'investigating') return false;
      if (
        statusFilter === 'deeply_wrong' &&
        (f.severity !== 'deeply_wrong' || f.status === 'resolved' || f.status === 'dismissed')
      ) {
        return false;
      }
      if (statusFilter === 'resolved' && f.status !== 'resolved' && f.status !== 'dismissed') {
        return false;
      }
      if (featureFilter !== 'all' && inferFeatureFromFlag(f) !== featureFilter) return false;
      return true;
    });
  }, [systemFlags, statusFilter, featureFilter]);

  if (!isOpen) return null;

  const toggleChip = (list: string[], val: string, setter: (next: string[]) => void) => {
    setter(list.includes(val) ? list.filter(item => item !== val) : [...list, val]);
  };

  const handleSaveFlag = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!whatFeelsOff.trim()) return;
    addSystemFlag({
      feature: selectedFeature || liveFeature,
      whatFeelsOff: whatFeelsOff.trim(),
      proposedUpdate: proposedUpdate.trim() || undefined,
      doingWhat: doingWhat.trim() || undefined,
      severity,
      area: customArea.trim() || liveArea,
      contextLine: customContext.trim() || liveContextLine,
      feelTags,
      stateTags,
      screenshots: draftScreenshots.length > 0 ? draftScreenshots : undefined,
      date: customDate || todayDate,
      time: customTime || formatNowTime()
    });
    setWhatFeelsOff('');
    setProposedUpdate('');
    setDoingWhat('');
    setFeelTags([]);
    setStateTags([]);
    setDraftScreenshots([]);
    setJustSavedMsg(`Logged under ${selectedFeature || liveFeature} · ${customTime || formatNowTime()}`);
    setTimeout(() => setJustSavedMsg(null), 3200);
  };

  const handleBumpFlag = (flag: SystemFlagEntry, noteOverride?: string) => {
    recordSystemFlagRecurrence(flag.id, {
      date: todayDate,
      time: formatNowTime(),
      area: liveArea,
      contextLine: liveContextLine,
      doingWhat: (noteOverride ?? bumpNote).trim() || undefined
    });
    setBumpingFlagId(null);
    setBumpNote('');
    setJustSavedMsg(`Logged recurrence on "${flag.whatFeelsOff.slice(0, 42)}..."`);
    setTimeout(() => setJustSavedMsg(null), 2600);
  };

  const openScreenshotsList = useMemo(() => {
    const items: Array<{ label: string; dataUrl: string }> = [];
    updatesByFeature.forEach(([featureName, flags]) => {
      flags.forEach((flag, idx) => {
        const shots = Array.isArray(flag.screenshots) ? flag.screenshots : [];
        shots.forEach((shot, sIdx) => {
          items.push({
            label: `[${featureName}] #${idx + 1}${shots.length > 1 ? ` (${sIdx + 1}/${shots.length})` : ''}: ${(
              flag.proposedUpdate?.trim() || flag.whatFeelsOff
            ).slice(0, 75)}`,
            dataUrl: shot.dataUrl
          });
        });
      });
    });
    return items;
  }, [updatesByFeature]);

  const handleCopySingleShot = async (shot: SystemFlagScreenshot) => {
    try {
      const pngBlob = await dataUrlToPngBlob(shot.dataUrl);
      await copyPngBlobToClipboard(pngBlob);
      setCopiedShotId(shot.id);
      setTimeout(() => setCopiedShotId(prev => (prev === shot.id ? null : prev)), 2000);
    } catch {
      alert('Could not copy image to clipboard in this browser — use Download instead.');
    }
  };

  const handleCopyAllScreenshots = async () => {
    if (openScreenshotsList.length === 0) return;
    setCopiedShotsState('working');
    try {
      const pngBlob = await buildLabeledScreenshotsSheetPng(openScreenshotsList);
      await copyPngBlobToClipboard(pngBlob);
      setCopiedShotsState('done');
      setTimeout(() => setCopiedShotsState('idle'), 2400);
    } catch {
      setCopiedShotsState('idle');
      alert('Could not copy screenshots to clipboard in this browser.');
    }
  };

  const escapeHtml = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const handleCopyUpdatesBrief = async () => {
    const lines: string[] = [];
    const htmlParts: string[] = [];
    lines.push(`# LEGIO — App Updates To Do (${openFlags.length} open)`);
    lines.push(`Exported: ${todayDate} ${formatNowTime()}`);
    lines.push('');

    htmlParts.push(`<h1>LEGIO — App Updates To Do (${openFlags.length} open)</h1>`);
    htmlParts.push(`<p><em>Exported: ${escapeHtml(todayDate)} ${escapeHtml(formatNowTime())}</em></p>`);

    if (updatesByFeature.length === 0) {
      lines.push('No open feature issues or pending app updates.');
      htmlParts.push('<p>No open feature issues or pending app updates.</p>');
    } else {
      updatesByFeature.forEach(([featureName, flags]) => {
        lines.push(`## ${featureName} (${flags.length})`);
        htmlParts.push(`<h2>${escapeHtml(featureName)} (${flags.length})</h2>`);
        flags.forEach((flag, idx) => {
          const occs = Array.isArray(flag.occurrences) ? flag.occurrences : [];
          const shots = Array.isArray(flag.screenshots) ? flag.screenshots : [];
          const sevLabel = SEVERITY_META[flag.severity]?.label || flag.severity;
          const headline = flag.proposedUpdate?.trim()
            ? `UPDATE NEEDED: ${flag.proposedUpdate.trim()}`
            : 'Needs design / update';
          lines.push(
            `${idx + 1}. **[${sevLabel}${occs.length > 1 ? ` · ${occs.length}×` : ''}]** ${headline}`
          );
          lines.push(`   - **What felt off:** ${flag.whatFeelsOff}`);
          if (flag.doingWhat?.trim()) {
            lines.push(`   - **Doing what:** ${flag.doingWhat.trim()}`);
          }
          if ((flag.feelTags || []).length > 0) {
            lines.push(`   - **Feels like:** ${flag.feelTags.join(', ')}`);
          }
          if (occs.length > 0) {
            const latest = occs[0];
            lines.push(
              `   - **When & Context:** ${latest.date} ${latest.time} · ${latest.area}${
                latest.contextLine ? ` (${latest.contextLine})` : ''
              }${occs.length > 1 ? ` (+${occs.length - 1} earlier)` : ''}`
            );
          }
          if (shots.length > 0) {
            lines.push(`   - **Screenshots attached:** ${shots.length} (paste via "Copy Screenshots" or rich HTML paste)`);
          }

          htmlParts.push(
            `<p><strong>${idx + 1}. [${escapeHtml(sevLabel)}${occs.length > 1 ? ` · ${occs.length}×` : ''}] ${escapeHtml(headline)}</strong></p>`
          );
          htmlParts.push('<ul>');
          htmlParts.push(`<li><strong>What felt off:</strong> ${escapeHtml(flag.whatFeelsOff)}</li>`);
          if (flag.doingWhat?.trim()) {
            htmlParts.push(`<li><strong>Doing what:</strong> ${escapeHtml(flag.doingWhat.trim())}</li>`);
          }
          if ((flag.feelTags || []).length > 0) {
            htmlParts.push(`<li><strong>Feels like:</strong> ${escapeHtml(flag.feelTags.join(', '))}</li>`);
          }
          if (occs.length > 0) {
            const latest = occs[0];
            htmlParts.push(
              `<li><strong>When &amp; Context:</strong> ${escapeHtml(latest.date)} ${escapeHtml(latest.time)} · ${escapeHtml(latest.area)}${
                latest.contextLine ? ` (${escapeHtml(latest.contextLine)})` : ''
              }</li>`
            );
          }
          htmlParts.push('</ul>');
          shots.forEach((shot, sIdx) => {
            htmlParts.push(
              `<p><img src="${shot.dataUrl}" alt="${escapeHtml(featureName)} screenshot ${sIdx + 1}" style="max-width:720px;border-radius:8px;" /></p>`
            );
          });
        });
        lines.push('');
      });
    }

    const plainText = lines.join('\n').trim();
    const htmlDoc = htmlParts.join('\n');

    try {
      if (
        typeof navigator !== 'undefined' &&
        navigator.clipboard?.write &&
        typeof ClipboardItem !== 'undefined'
      ) {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/plain': new Blob([plainText], { type: 'text/plain' }),
            'text/html': new Blob([htmlDoc], { type: 'text/html' })
          })
        ]);
      } else {
        await navigator.clipboard.writeText(plainText);
      }
    } catch {
      await navigator.clipboard.writeText(plainText);
    }

    setCopiedBrief(true);
    setTimeout(() => setCopiedBrief(false), 2200);
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-black/80 backdrop-blur-md p-3 sm:p-6 flex justify-center items-start"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-2xl shadow-2xl my-4 sm:my-8 overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center space-x-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-rose-500/15 border border-rose-500/35 flex items-center justify-center text-rose-400 shrink-0">
              <Flag className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold text-slate-100 truncate">
                App Feels Off &amp; Update Log
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Record when a feature feels off → builds your list of LEGIO updates to do
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-slate-100 border border-slate-800 transition-colors shrink-0"
            title="Close (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3-Tab Mode Switcher */}
        <div className="px-5 pt-3.5 pb-2 bg-slate-950/50 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex flex-wrap items-center p-1 rounded-xl bg-slate-950 border border-slate-800 gap-0.5">
            <button
              type="button"
              onClick={() => setTab('capture')}
              className={`inline-flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg text-xs font-extrabold transition-colors ${
                tab === 'capture'
                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/35'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Flag className="w-3.5 h-3.5" />
              <span>Record Off</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('updates')}
              className={`inline-flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg text-xs font-extrabold transition-colors ${
                tab === 'updates'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>Updates To Do</span>
              <span
                className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] ${
                  openFlags.length > 0
                    ? 'bg-rose-500/25 text-rose-200'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                {openFlags.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setTab('ledger')}
              className={`inline-flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg text-xs font-extrabold transition-colors ${
                tab === 'ledger'
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/35'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <ListChecks className="w-3.5 h-3.5" />
              <span>Full Log ({systemFlags.length})</span>
            </button>
          </div>

          {tab !== 'capture' && systemFlags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleCopyUpdatesBrief()}
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-200 border border-slate-800 text-xs font-bold transition-colors"
                title="Copies Markdown text + rich HTML with inline screenshots (works in Docs/Notes & chat)"
              >
                {copiedBrief ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-amber-400" />
                )}
                <span>{copiedBrief ? 'Copied Updates!' : 'Copy Updates To Do'}</span>
              </button>
              {openScreenshotsList.length > 0 && (
                <button
                  type="button"
                  disabled={copiedShotsState === 'working'}
                  onClick={() => void handleCopyAllScreenshots()}
                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-500/35 text-xs font-bold transition-colors disabled:opacity-50"
                  title="Copies all open issue screenshots as a single labeled PNG image so ⌘V pastes them straight into chat"
                >
                  {copiedShotsState === 'done' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <ImageIcon className="w-3.5 h-3.5 text-cyan-300" />
                  )}
                  <span>
                    {copiedShotsState === 'working'
                      ? 'Building PNG...'
                      : copiedShotsState === 'done'
                      ? 'Copied Image!'
                      : `Copy Screenshots (${openScreenshotsList.length})`}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Save confirmation banner */}
        {justSavedMsg && (
          <div className="mx-5 mt-3.5 px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-xs font-bold text-emerald-300 flex items-center justify-between gap-2">
            <span>✓ {justSavedMsg}</span>
            {tab === 'capture' && (
              <button
                type="button"
                onClick={() => setTab('updates')}
                className="underline hover:text-emerald-200 shrink-0"
              >
                View Updates To Do →
              </button>
            )}
          </div>
        )}

        {/* TAB 1: QUICK CAPTURE */}
        {tab === 'capture' && (
          <form onSubmit={handleSaveFlag} className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
            {/* Auto-Captured Feature, When & Context Strip */}
            <div className="rounded-2xl bg-slate-950/90 border border-slate-800 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  Which App Feature + Auto-Captured When &amp; Context
                </span>
                <button
                  type="button"
                  onClick={() => setEditingMeta(v => !v)}
                  className="inline-flex items-center space-x-1 text-[11px] font-bold text-slate-400 hover:text-amber-300 transition-colors"
                >
                  <Edit3 className="w-3 h-3" />
                  <span>{editingMeta ? 'Done editing' : 'Edit time / context'}</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  value={selectedFeature}
                  onChange={e => setSelectedFeature(e.target.value)}
                  className="bg-amber-500/15 border border-amber-500/40 rounded-lg px-2.5 py-1 text-[11px] font-extrabold text-amber-200 focus:outline-none cursor-pointer"
                  title="Which feature of the app feels off?"
                >
                  {APP_FEATURE_OPTIONS.map(feat => (
                    <option key={feat} value={feat} className="bg-slate-950 text-slate-100">
                      Feature: {feat}
                    </option>
                  ))}
                </select>
                <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-slate-200 font-mono text-[11px]">
                  <Clock className="w-3 h-3 text-amber-400 shrink-0" />
                  <span>
                    {formatWeekdayShort(customDate)} {customDate} · {customTime}
                  </span>
                </span>
                <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 font-bold text-[11px]">
                  <MapPin className="w-3 h-3 shrink-0" />
                  <span>{customArea}</span>
                </span>
              </div>

              {editingMeta && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs pt-1">
                  <input
                    type="text"
                    value={customArea}
                    onChange={e => setCustomArea(e.target.value)}
                    placeholder="Where in the app..."
                    className="bg-slate-900 border border-slate-800 focus:border-cyan-500/50 rounded-xl px-3 py-1.5 text-xs text-slate-100 focus:outline-none"
                  />
                  <div className="flex items-center gap-2">
                    <input
                      type="date"
                      value={customDate}
                      onChange={e => setCustomDate(e.target.value)}
                      className="flex-1 bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none"
                    />
                    <input
                      type="time"
                      value={customTime}
                      onChange={e => setCustomTime(e.target.value)}
                      className="w-24 bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none"
                    />
                  </div>
                  <input
                    type="text"
                    value={customContext}
                    onChange={e => setCustomContext(e.target.value)}
                    placeholder="Context snapshot..."
                    className="sm:col-span-2 bg-slate-900 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-300 focus:outline-none"
                  />
                </div>
              )}
            </div>

            {/* Core Prompt: What feels off */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-extrabold text-slate-100 block">
                  What feels off about this feature?
                </label>
                <div className="flex items-center space-x-1">
                  <DictateButton
                    continuous
                    size="xs"
                    label="Dictate"
                    title="Speak what feels off right now"
                    onTranscript={text =>
                      setWhatFeelsOff(prev => (prev.trim() ? `${prev.trim()} ${text}` : text))
                    }
                  />
                  <VoiceLangToggle />
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Capture the raw gut signal while you feel it — even if you don&apos;t know the exact update yet.
              </p>
              <textarea
                ref={textareaRef}
                rows={3}
                value={whatFeelsOff}
                onChange={e => setWhatFeelsOff(e.target.value)}
                onKeyDown={e => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && whatFeelsOff.trim()) {
                    e.preventDefault();
                    handleSaveFlag();
                  }
                }}
                placeholder="e.g. Updating my roadmap from paper feels awkward because I have parallel branches..."
                className="w-full bg-slate-950 border border-slate-800 focus:border-rose-500/50 rounded-2xl p-3.5 text-xs sm:text-sm text-slate-100 placeholder-slate-600 focus:outline-none leading-relaxed resize-y"
              />
            </div>

            {/* Optional: Update To Do */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-bold text-amber-300 block">
                  Update to do <span className="text-slate-500 font-normal">(optional — leave blank if you&apos;ll decide later)</span>
                </label>
                <DictateButton
                  size="xs"
                  title="Dictate the update to build"
                  onTranscript={text =>
                    setProposedUpdate(prev => (prev.trim() ? `${prev.trim()} ${text}` : text))
                  }
                />
              </div>
              <input
                type="text"
                value={proposedUpdate}
                onChange={e => setProposedUpdate(e.target.value)}
                placeholder="e.g. Add a 1-click button to collapse all parallel branches, or flag missed reviews in the same week..."
                className="w-full bg-slate-950 border border-amber-500/30 focus:border-amber-400/60 rounded-xl px-3.5 py-2 text-xs text-slate-100 placeholder-slate-600 focus:outline-none"
              />
            </div>

            {/* Optional: Screenshots showing the issue (Paste Cmd+V, Drop, or Upload) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-bold text-slate-300 block">
                  Screenshots showing the issue{' '}
                  <span className="text-slate-500 font-normal">
                    (optional · up to {MAX_SCREENSHOTS_PER_FLAG} · auto-compressed)
                  </span>
                </label>
                {draftScreenshots.length < MAX_SCREENSHOTS_PER_FLAG && (
                  <button
                    type="button"
                    onClick={() => draftFileInputRef.current?.click()}
                    className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-slate-950 hover:bg-slate-800 text-cyan-300 border border-slate-800 hover:border-cyan-500/40 text-[10px] font-bold transition-colors"
                  >
                    <ImageIcon className="w-3 h-3" />
                    <span>Upload Image</span>
                  </button>
                )}
              </div>

              <input
                ref={draftFileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={e => {
                  const files = e.target.files ? Array.from(e.target.files) : [];
                  if (files.length > 0) void handleAddDraftScreenshots(files);
                  e.target.value = '';
                }}
              />

              {draftScreenshots.length < MAX_SCREENSHOTS_PER_FLAG && (
                <div
                  onDragOver={e => {
                    e.preventDefault();
                    setIsDragOver(true);
                  }}
                  onDragLeave={() => setIsDragOver(false)}
                  onDrop={e => {
                    e.preventDefault();
                    setIsDragOver(false);
                    const files = Array.from(e.dataTransfer.files || []);
                    if (files.length > 0) void handleAddDraftScreenshots(files);
                  }}
                  onClick={() => draftFileInputRef.current?.click()}
                  className={`cursor-pointer rounded-2xl border border-dashed px-4 py-3 text-center transition-colors ${
                    isDragOver
                      ? 'border-cyan-400 bg-cyan-500/10 text-cyan-200'
                      : 'border-slate-800 hover:border-cyan-500/45 bg-slate-950/70 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-center space-x-2 text-xs font-semibold">
                    <ImageIcon className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span>
                      {compressingShot
                        ? 'Compressing screenshot...'
                        : 'Paste screenshot (⌘V / Ctrl+V), drag & drop, or click to upload'}
                    </span>
                  </div>
                </div>
              )}

              {draftScreenshots.length > 0 && (
                <div className="grid grid-cols-3 gap-2">
                  {draftScreenshots.map(shot => (
                    <div
                      key={shot.id}
                      className="group relative rounded-xl overflow-hidden border border-slate-700 bg-slate-950 aspect-video"
                    >
                      <img
                        src={shot.dataUrl}
                        alt="Attached issue screenshot"
                        onClick={() => setLightboxShot(shot)}
                        className="w-full h-full object-cover cursor-zoom-in group-hover:opacity-90 transition-opacity"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setDraftScreenshots(prev => prev.filter(s => s.id !== shot.id))
                        }
                        title="Remove screenshot"
                        className="absolute top-1 right-1 p-1 rounded-lg bg-slate-950/85 hover:bg-rose-500 text-slate-200 hover:text-white transition-colors"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Optional: What were you doing in that moment? */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-slate-300 block">
                What were you doing in that moment?{' '}
                <span className="text-slate-500 font-normal">(optional)</span>
              </label>
              <input
                type="text"
                value={doingWhat}
                onChange={e => setDoingWhat(e.target.value)}
                placeholder="e.g. Translating my paper plan, doing weekly review on Monday..."
                className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500/50 rounded-xl px-3.5 py-2 text-xs text-slate-100 placeholder-slate-600 focus:outline-none"
              />
            </div>

            {/* Depth / Severity */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-slate-300 block">How urgent / deep is it?</label>
              <div className="grid grid-cols-3 gap-2">
                {(['feels_off', 'fighting_me', 'deeply_wrong'] as SystemFlagSeverity[]).map(sev => {
                  const meta = SEVERITY_META[sev];
                  const active = severity === sev;
                  return (
                    <button
                      key={sev}
                      type="button"
                      onClick={() => setSeverity(sev)}
                      title={meta.hint}
                      className={`p-2.5 rounded-xl border text-left transition-all ${
                        active
                          ? meta.activeCls
                          : 'bg-slate-950/70 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                      }`}
                    >
                      <div className="text-xs font-extrabold">{meta.label}</div>
                      <div className="text-[10px] opacity-75 leading-snug mt-0.5 line-clamp-2">
                        {meta.hint}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional Gut-Feel Chips */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-slate-400 block">
                How it feels <span className="text-slate-600 font-normal">(optional · tap any)</span>
              </span>
              <div className="flex flex-wrap gap-1.5">
                {FEEL_CHIPS.map(chip => {
                  const active = feelTags.includes(chip);
                  return (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => toggleChip(feelTags, chip, setFeelTags)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${
                        active
                          ? 'bg-rose-500/20 text-rose-200 border-rose-500/45'
                          : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-700'
                      }`}
                    >
                      {chip}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional Moment / State Chips */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-slate-400 block">
                Moment / state <span className="text-slate-600 font-normal">(optional · tap any)</span>
              </span>
              <div className="flex flex-wrap gap-1.5">
                {STATE_CHIPS.map(chip => {
                  const active = stateTags.includes(chip);
                  return (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => toggleChip(stateTags, chip, setStateTags)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${
                        active
                          ? 'bg-cyan-500/20 text-cyan-200 border-cyan-500/45'
                          : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-700'
                      }`}
                    >
                      {chip}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Submit Row */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
              <span className="text-[11px] text-slate-500">
                Shortcut:{' '}
                <kbd className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 font-mono text-[10px] text-slate-300">
                  ⌘/Ctrl + Enter
                </kbd>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-400 border border-slate-800 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!whatFeelsOff.trim()}
                  className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-slate-950 font-extrabold text-xs shadow-lg shadow-rose-500/20 disabled:opacity-40 transition-colors"
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>Log to Update Queue</span>
                </button>
              </div>
            </div>

            {/* Quick "+ Felt this again" for already-open flags */}
            {openFlags.length > 0 && (
              <div className="pt-2 border-t border-slate-800/80">
                <button
                  type="button"
                  onClick={() => setShowQuickBump(v => !v)}
                  className="w-full flex items-center justify-between text-[11px] font-bold text-slate-400 hover:text-amber-300 py-1"
                >
                  <span>
                    Same feature issue as an open item? ({openFlags.length} open)
                  </span>
                  {showQuickBump ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
                {showQuickBump && (
                  <div className="mt-2 space-y-1.5">
                    {openFlags.slice(0, 6).map(flag => (
                      <div
                        key={flag.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800"
                      >
                        <div className="min-w-0">
                          <div className="text-xs text-slate-200 truncate">
                            <span className="text-amber-300 font-bold mr-1.5">
                              [{inferFeatureFromFlag(flag)}]
                            </span>
                            {flag.whatFeelsOff}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {(flag.occurrences || []).length}× felt
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleBumpFlag(flag, doingWhat)}
                          className="shrink-0 inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 text-[11px] font-bold"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Felt again</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </form>
        )}

        {/* TAB 2: ACTIONABLE UPDATES TO DO (GROUPED BY APP FEATURE) */}
        {tab === 'updates' && (
          <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
            <div className="rounded-2xl bg-amber-500/8 border border-amber-500/30 p-3.5 flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <div className="text-xs font-extrabold uppercase tracking-wider text-amber-300">
                  App Updates Queue ({openFlags.length} pending)
                </div>
                <p className="text-[11px] text-slate-400">
                  Grouped by feature &amp; sorted by severity + recurrences so you immediately know what updates to build next.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTab('capture')}
                className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-xl bg-rose-500 hover:bg-rose-400 text-slate-950 text-xs font-extrabold"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Record Feature Off</span>
              </button>
            </div>

            {updatesByFeature.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-950/60 p-8 text-center space-y-2">
                <Sparkles className="w-6 h-6 text-emerald-400/80 mx-auto" />
                <p className="text-xs text-slate-300 font-bold">
                  Zero pending app updates!
                </p>
                <p className="text-[11px] text-slate-500">
                  Whenever any feature in LEGIO feels off, record it here and it will queue up in your Updates To Do log.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {updatesByFeature.map(([featureName, items]) => (
                  <div
                    key={featureName}
                    className="rounded-2xl border border-slate-800 bg-slate-950/75 overflow-hidden"
                  >
                    <div className="px-4 py-2.5 bg-slate-950 border-b border-slate-800/80 flex items-center justify-between">
                      <div className="flex items-center space-x-2">
                        <Wrench className="w-3.5 h-3.5 text-amber-400" />
                        <span className="text-xs font-extrabold uppercase tracking-wider text-amber-300">
                          {featureName}
                        </span>
                      </div>
                      <span className="font-mono text-[10px] font-bold text-slate-400">
                        {items.length} update{items.length === 1 ? '' : 's'}
                      </span>
                    </div>

                    <div className="divide-y divide-slate-800/70">
                      {items.map(flag => {
                        const sevMeta = SEVERITY_META[flag.severity] || SEVERITY_META.feels_off;
                        const occs = flag.occurrences || [];
                        const latest = occs[0];
                        return (
                          <div key={flag.id} className="p-3.5 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`px-2 py-0.5 rounded-md border text-[10px] font-extrabold uppercase ${sevMeta.badgeCls}`}
                                >
                                  {sevMeta.label}
                                </span>
                                {occs.length > 1 && (
                                  <span className="px-1.5 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/35 text-amber-300 font-mono text-[10px] font-extrabold">
                                    {occs.length}× felt
                                  </span>
                                )}
                                {latest && (
                                  <span className="text-[10px] font-mono text-slate-500">
                                    {latest.date} {latest.time}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleBumpFlag(flag, '')}
                                  title="Stamp that this felt off again right now"
                                  className="px-2 py-0.5 rounded-lg bg-slate-900 hover:bg-amber-500/15 text-amber-300 border border-slate-800 hover:border-amber-500/35 text-[10px] font-bold"
                                >
                                  +1 Felt
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateSystemFlag(flag.id, {
                                      status: 'resolved',
                                      resolutionNote:
                                        flag.resolutionNote ||
                                        flag.proposedUpdate ||
                                        `Updated on ${todayDate}`
                                    })
                                  }
                                  className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 text-[10px] font-bold"
                                >
                                  <Check className="w-3 h-3" />
                                  <span>Mark Updated</span>
                                </button>
                              </div>
                            </div>

                            {/* Actionable Update To Do inline editor */}
                            <div className="flex items-center gap-2">
                              <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-400 shrink-0">
                                Update:
                              </span>
                              <input
                                type="text"
                                value={flag.proposedUpdate || ''}
                                onChange={e =>
                                  updateSystemFlag(flag.id, { proposedUpdate: e.target.value })
                                }
                                placeholder="Write the exact update to build for this (or leave as raw gut signal)..."
                                className="flex-1 bg-slate-900/90 border border-slate-800 focus:border-amber-500/50 rounded-lg px-2.5 py-1 text-xs font-semibold text-amber-100 placeholder-slate-600 focus:outline-none"
                              />
                            </div>

                            <p className="text-xs text-slate-300 leading-relaxed">
                              <span className="text-slate-500 font-bold mr-1">Felt off:</span>
                              {flag.whatFeelsOff}
                            </p>

                            {/* Screenshots strip + add button in Updates To Do */}
                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                              {(flag.screenshots || []).map(shot => (
                                <div
                                  key={shot.id}
                                  className="group relative w-24 h-14 rounded-lg overflow-hidden border border-slate-700 bg-slate-900 shrink-0"
                                >
                                  <img
                                    src={shot.dataUrl}
                                    alt="Issue screenshot"
                                    onClick={() => setLightboxShot(shot)}
                                    className="w-full h-full object-cover cursor-zoom-in"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => void handleCopySingleShot(shot)}
                                    title="Copy screenshot as PNG to clipboard"
                                    className="absolute bottom-0.5 left-0.5 px-1 py-0.5 rounded bg-slate-950/90 hover:bg-cyan-500 text-slate-100 hover:text-slate-950 text-[9px] font-extrabold opacity-0 group-hover:opacity-100 transition-opacity"
                                  >
                                    {copiedShotId === shot.id ? '✓' : 'Copy'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateSystemFlag(flag.id, {
                                        screenshots: (flag.screenshots || []).filter(
                                          s => s.id !== shot.id
                                        )
                                      })
                                    }
                                    title="Remove screenshot"
                                    className="absolute top-0.5 right-0.5 p-0.5 rounded bg-slate-950/85 hover:bg-rose-500 text-slate-200 opacity-0 group-hover:opacity-100 transition-opacity"
                                  >
                                    <X className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              ))}
                              {(flag.screenshots || []).length < MAX_SCREENSHOTS_PER_FLAG && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    attachTargetFlagIdRef.current = flag.id;
                                    existingFileInputRef.current?.click();
                                  }}
                                  className="inline-flex items-center space-x-1 px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-cyan-300/90 border border-slate-800 hover:border-cyan-500/35 text-[10px] font-bold"
                                >
                                  <ImageIcon className="w-3 h-3" />
                                  <span>+ Screenshot</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: FULL CHRONOLOGICAL LOG */}
        {tab === 'ledger' && (
          <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
            {/* Filters */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'open' as const, label: `Open (${openFlags.length})` },
                    {
                      id: 'deeply_wrong' as const,
                      label: `Deeply Wrong (${
                        openFlags.filter(f => f.severity === 'deeply_wrong').length
                      })`
                    },
                    {
                      id: 'resolved' as const,
                      label: `Updated (${
                        systemFlags.filter(f => f.status === 'resolved' || f.status === 'dismissed').length
                      })`
                    },
                    { id: 'all' as const, label: `All (${systemFlags.length})` }
                  ]
                ).map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setStatusFilter(opt.id)}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
                      statusFilter === opt.id
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                        : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {uniqueFeatures.length > 1 && (
                <select
                  value={featureFilter}
                  onChange={e => setFeatureFilter(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-slate-300 focus:outline-none"
                >
                  <option value="all">All Features</option>
                  {uniqueFeatures.map(feat => (
                    <option key={feat} value={feat}>
                      {feat}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {filteredFlags.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-950/60 p-8 text-center space-y-2">
                <Sparkles className="w-6 h-6 text-slate-600 mx-auto" />
                <p className="text-xs text-slate-400 font-semibold">
                  No logged feature signals in this filter.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredFlags.map(flag => {
                  const sevMeta = SEVERITY_META[flag.severity] || SEVERITY_META.feels_off;
                  const stMeta = STATUS_META[flag.status] || STATUS_META.open;
                  const occs = flag.occurrences || [];
                  const latestOcc = occs[0];
                  const isTimelineOpen = Boolean(expandedTimelineIds[flag.id]);
                  const isBumping = bumpingFlagId === flag.id;
                  const isEditingRes = editingResId === flag.id;
                  const featureName = inferFeatureFromFlag(flag);

                  return (
                    <div
                      key={flag.id}
                      className={`rounded-2xl border p-4 space-y-2.5 transition-colors ${
                        flag.status === 'resolved'
                          ? 'bg-emerald-500/5 border-emerald-500/25'
                          : flag.status === 'dismissed'
                          ? 'bg-slate-950/50 border-slate-800/70 opacity-75'
                          : flag.severity === 'deeply_wrong'
                          ? 'bg-slate-950/90 border-rose-500/35'
                          : 'bg-slate-950/85 border-slate-800'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/35 text-amber-200 text-[10px] font-extrabold">
                            {featureName}
                          </span>
                          <span
                            className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded-md border text-[10px] font-extrabold uppercase tracking-wider ${sevMeta.badgeCls}`}
                          >
                            {flag.severity === 'deeply_wrong' && (
                              <AlertTriangle className="w-2.5 h-2.5" />
                            )}
                            <span>{sevMeta.label}</span>
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${stMeta.badgeCls}`}
                          >
                            {stMeta.label}
                          </span>
                          {occs.length > 1 && (
                            <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/35 text-amber-300 font-mono text-[10px] font-extrabold">
                              {occs.length}× felt
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            if (confirm('Delete this entry from the log?')) {
                              deleteSystemFlag(flag.id);
                            }
                          }}
                          title="Delete entry"
                          className="p-1 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 text-slate-300 font-mono">
                          <Clock className="w-3 h-3 text-amber-400" />
                          <span>
                            {latestOcc
                              ? `${formatWeekdayShort(latestOcc.date)} ${latestOcc.date} · ${latestOcc.time}`
                              : flag.createdAt.slice(0, 16).replace('T', ' ')}
                          </span>
                        </span>
                        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-md bg-cyan-500/10 border border-cyan-500/25 text-cyan-300 font-bold">
                          <MapPin className="w-3 h-3" />
                          <span>{latestOcc?.area || flag.area}</span>
                        </span>
                        {(latestOcc?.contextLine || flag.contextLine) && (
                          <span className="text-slate-500 text-[10px]">
                            {latestOcc?.contextLine || flag.contextLine}
                          </span>
                        )}
                      </div>

                      <p className="text-xs sm:text-sm text-slate-100 leading-relaxed whitespace-pre-wrap">
                        {flag.whatFeelsOff}
                      </p>

                      {flag.proposedUpdate && (
                        <div className="text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-1.5">
                          <span className="font-extrabold uppercase text-[10px] tracking-wider text-amber-400 mr-1.5">
                            Update To Do:
                          </span>
                          {flag.proposedUpdate}
                        </div>
                      )}

                      {/* Attached Screenshots in Full Log */}
                      {(flag.screenshots || []).length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {(flag.screenshots || []).map(shot => (
                            <div
                              key={shot.id}
                              className="group relative w-28 h-16 rounded-xl overflow-hidden border border-slate-700 bg-slate-900"
                            >
                              <img
                                src={shot.dataUrl}
                                alt="Issue screenshot"
                                onClick={() => setLightboxShot(shot)}
                                className="w-full h-full object-cover cursor-zoom-in"
                              />
                              <button
                                type="button"
                                onClick={() => setLightboxShot(shot)}
                                title="Zoom screenshot"
                                className="absolute bottom-1 left-1 p-1 rounded bg-slate-950/80 text-slate-200 opacity-0 group-hover:opacity-100 transition-opacity"
                              >
                                <ZoomIn className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  updateSystemFlag(flag.id, {
                                    screenshots: (flag.screenshots || []).filter(
                                      s => s.id !== shot.id
                                    )
                                  })
                                }
                                title="Remove screenshot"
                                className="absolute top-1 right-1 p-0.5 rounded bg-slate-950/85 hover:bg-rose-500 text-slate-200 opacity-0 group-hover:opacity-100 transition-opacity"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {flag.doingWhat && (
                        <div className="text-[11px] text-slate-400 bg-slate-900/70 border border-slate-800/80 rounded-xl px-3 py-1.5">
                          <span className="text-slate-500 font-bold uppercase text-[10px] tracking-wider mr-1.5">
                            Doing:
                          </span>
                          {flag.doingWhat}
                        </div>
                      )}

                      {(flag.feelTags.length > 0 || flag.stateTags.length > 0) && (
                        <div className="flex flex-wrap gap-1.5">
                          {flag.feelTags.map(tag => (
                            <span
                              key={tag}
                              className="px-2 py-0.5 rounded-md bg-rose-500/10 border border-rose-500/25 text-rose-300 text-[10px] font-semibold"
                            >
                              {tag}
                            </span>
                          ))}
                          {flag.stateTags.map(tag => (
                            <span
                              key={tag}
                              className="px-2 py-0.5 rounded-md bg-cyan-500/10 border border-cyan-500/25 text-cyan-300 text-[10px] font-semibold"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}

                      {isEditingRes ? (
                        <div className="flex items-center gap-1.5 pt-1">
                          <input
                            type="text"
                            value={resDraft}
                            onChange={e => setResDraft(e.target.value)}
                            placeholder="What update did you ship?"
                            className="flex-1 bg-slate-900 border border-emerald-500/40 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              updateSystemFlag(flag.id, {
                                status: 'resolved',
                                resolutionNote: resDraft.trim() || undefined
                              });
                              setEditingResId(null);
                              setResDraft('');
                            }}
                            className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-[11px]"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingResId(null);
                              setResDraft('');
                            }}
                            className="px-2 py-1.5 rounded-lg bg-slate-900 text-slate-400 text-[11px]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : flag.resolutionNote ? (
                        <div className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-xl px-3 py-1.5">
                          <span className="font-extrabold uppercase text-[10px] tracking-wider mr-1.5">
                            Updated:
                          </span>
                          {flag.resolutionNote}
                        </div>
                      ) : null}

                      {isBumping && (
                        <div className="p-2.5 rounded-xl bg-slate-900 border border-amber-500/35 space-y-2">
                          <div className="text-[10px] font-bold text-amber-300">
                            Will stamp: {todayDate} · {formatNowTime()} · {liveArea}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={bumpNote}
                              onChange={e => setBumpNote(e.target.value)}
                              placeholder="Optional: what were you doing just now?"
                              className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 text-xs text-slate-100 placeholder-slate-600 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => handleBumpFlag(flag)}
                              className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-[11px]"
                            >
                              Stamp Now
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setBumpingFlagId(null);
                                setBumpNote('');
                              }}
                              className="px-2 py-1 rounded-lg bg-slate-800 text-slate-400 text-[11px]"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}

                      {occs.length > 1 && isTimelineOpen && (
                        <div className="pl-3 border-l-2 border-amber-500/35 space-y-1.5 pt-1">
                          {occs.map(occ => (
                            <div
                              key={occ.id}
                              className="text-[11px] text-slate-400 flex flex-wrap items-center gap-1.5"
                            >
                              <span className="font-mono text-amber-300/90">
                                {occ.date} {occ.time}
                              </span>
                              <span className="text-cyan-300 font-semibold">{occ.area}</span>
                              {occ.contextLine && (
                                <span className="text-slate-500">({occ.contextLine})</span>
                              )}
                              {occ.doingWhat && (
                                <span className="text-slate-300 italic">— &ldquo;{occ.doingWhat}&rdquo;</span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/70">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setBumpingFlagId(isBumping ? null : flag.id);
                              setBumpNote('');
                            }}
                            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 text-[11px] font-bold transition-colors"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Felt this again</span>
                          </button>

                          {(flag.screenshots || []).length < MAX_SCREENSHOTS_PER_FLAG && (
                            <button
                              type="button"
                              onClick={() => {
                                attachTargetFlagIdRef.current = flag.id;
                                existingFileInputRef.current?.click();
                              }}
                              className="inline-flex items-center space-x-1 px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-cyan-300 border border-slate-800 hover:border-cyan-500/35 text-[10px] font-bold"
                            >
                              <ImageIcon className="w-3 h-3" />
                              <span>+ Screenshot</span>
                            </button>
                          )}

                          {occs.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedTimelineIds(prev => ({
                                  ...prev,
                                  [flag.id]: !isTimelineOpen
                                }))
                              }
                              className="inline-flex items-center space-x-1 px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-slate-200 border border-slate-800 text-[10px] font-bold"
                            >
                              <span>{isTimelineOpen ? 'Hide' : 'Show'} {occs.length} moments</span>
                            </button>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {flag.status !== 'resolved' ? (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingResId(flag.id);
                                setResDraft(flag.resolutionNote || flag.proposedUpdate || '');
                              }}
                              className="px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 text-[10px] font-bold"
                            >
                              Mark Updated
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => updateSystemFlag(flag.id, { status: 'open' })}
                              className="inline-flex items-center space-x-1 px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 text-[10px] font-bold"
                            >
                              <RotateCcw className="w-2.5 h-2.5" />
                              <span>Reopen</span>
                            </button>
                          )}
                          {flag.status !== 'dismissed' && flag.status !== 'resolved' && (
                            <button
                              type="button"
                              onClick={() => updateSystemFlag(flag.id, { status: 'dismissed' })}
                              className="px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-500 hover:text-slate-300 border border-slate-800 text-[10px] font-bold"
                            >
                              Dismiss
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Hidden shared file input for attaching screenshots to existing flags */}
        <input
          ref={existingFileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={e => {
            const targetId = attachTargetFlagIdRef.current;
            const files = e.target.files ? Array.from(e.target.files) : [];
            if (targetId && files.length > 0) {
              void handleAttachToExistingFlag(targetId, files);
            }
            attachTargetFlagIdRef.current = null;
            e.target.value = '';
          }}
        />
      </div>

      {/* Full-Screen Screenshot Lightbox Preview */}
      {lightboxShot && (
        <div
          className="fixed inset-0 z-[60] bg-black/90 backdrop-blur-md p-4 sm:p-8 flex flex-col items-center justify-center gap-3"
          onClick={e => {
            if (e.target === e.currentTarget) setLightboxShot(null);
          }}
        >
          <div className="flex items-center gap-2 self-end">
            <button
              type="button"
              onClick={() => void handleCopySingleShot(lightboxShot)}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/40 text-xs font-bold"
            >
              {copiedShotId === lightboxShot.id ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedShotId === lightboxShot.id ? 'Copied PNG!' : 'Copy Image'}</span>
            </button>
            <a
              href={lightboxShot.dataUrl}
              download={`legio_issue_${lightboxShot.addedAt.slice(0, 10)}.webp`}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-100 border border-slate-700 text-xs font-bold"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download</span>
            </a>
            <button
              type="button"
              onClick={() => setLightboxShot(null)}
              className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700"
              title="Close preview (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <img
            src={lightboxShot.dataUrl}
            alt="Full-size issue screenshot"
            className="max-w-full max-h-[82vh] rounded-2xl border border-slate-700 shadow-2xl object-contain"
          />
        </div>
      )}
    </div>
  );
};
