import React, { useState, useEffect, useRef } from 'react';
import { useStorage } from '../../context/StorageContext';
import { 
  Timer, 
  Target, 
  TrendingUp, 
  Compass,
  Upload, 
  Flame,
  CheckCircle2,
  LayoutDashboard,
  Menu,
  X,
  Bell,
  Flag,
  User,
  ArrowRight,
  ArrowLeftRight,
  Command,
  Sliders,
  FileJson,
  BatteryLow
} from 'lucide-react';
import { SupabaseSyncModal } from './SupabaseSyncModal';
import { AuthModal } from './AuthModal';
import { AdminModal } from './AdminModal';
import { SystemFlagModal } from './SystemFlagModal';
import { ErrorBoundary } from './ErrorBoundary';
import {
  ShortcutManagerModal,
  formatHotkeyLabel,
  matchesHotkeyEvent
} from './ShortcutManagerModal';
import { CustomShortcut, ShortcutTargetKind } from '../../types/schema';
import { LEVEL_META, SYSTEM_LEVELS, getLevelCapabilities } from '../../lib/levelFeatures';
import { loadGWSStudio, prefetchMainTab } from '../../lib/chunkPrefetch';

export const Navbar: React.FC<{ onOpenQuickGWS: () => void }> = ({ onOpenQuickGWS }) => {
  const { 
    activeTab, 
    setActiveTab, 
    planningSubTab,
    setPlanningSubTab,
    reviewSubTab,
    setReviewSubTab,
    selectedRoadmapId,
    setSelectedRoadmapId,
    customShortcuts,
    setSelectedWeekId,
    todayDate,
    setSelectedDate,
    selectedDate, 
    gwsSessions, 
    activeGwsTimer,
    clearActiveGwsTimer,
    dailyEntries,
    systemLevel,
    setSystemLevel,
    missingPlanAlerts,
    systemFlags,
    browserNotificationsEnabled,
    enableBrowserNotifications,
    authUser,
    isAdmin,
    syncStatus,
    syncNow,
    exportData, 
    importData
  } = useStorage();

  const [levelDropdownOpen, setLevelDropdownOpen] = useState(false);
  const [notifDropdownOpen, setNotifDropdownOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showSupabaseModal, setShowSupabaseModal] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [showSystemFlagModal, setShowSystemFlagModal] = useState(false);
  const [shortcutModalTab, setShortcutModalTab] = useState<'palette' | 'customize' | null>(null);
  const [importJsonText, setImportJsonText] = useState('');
  const [importFileName, setImportFileName] = useState('');
  const [importError, setImportError] = useState('');
  const importFileInputRef = useRef<HTMLInputElement | null>(null);
  const [timerNowMs, setTimerNowMs] = useState(() => Date.now());

  const isGwsRunning = Boolean(activeGwsTimer?.startedAt);
  const activeGwsSeconds = activeGwsTimer
    ? activeGwsTimer.accumulatedSeconds +
      (activeGwsTimer.startedAt ? Math.max(0, Math.floor((timerNowMs - activeGwsTimer.startedAt) / 1000)) : 0)
    : 0;
  const hasActiveGwsTimer = Boolean(activeGwsTimer && (isGwsRunning || activeGwsSeconds > 0));

  const openSystemFlags = systemFlags.filter(
    f => f.status === 'open' || f.status === 'investigating'
  );
  const hasDeeplyWrongFlag = openSystemFlags.some(f => f.severity === 'deeply_wrong');

  const executeShortcut = (shortcut: { target: ShortcutTargetKind; roadmapPlanId?: string }) => {
    setNotifDropdownOpen(false);
    setLevelDropdownOpen(false);
    setMobileMenuOpen(false);

    const pairedPeriods = ['daily', 'weekly', 'monthly', 'quarterly', 'yearly'] as const;
    type PairedPeriod = (typeof pairedPeriods)[number];
    const isPaired = (v: string): v is PairedPeriod =>
      (pairedPeriods as readonly string[]).includes(v);

    switch (shortcut.target) {
      case 'swap_plan_review': {
        if (activeTab === 'planning') {
          const targetPeriod: PairedPeriod = isPaired(planningSubTab) ? planningSubTab : 'daily';
          setActiveTab('review');
          setReviewSubTab(targetPeriod);
        } else if (activeTab === 'review') {
          const targetPeriod: PairedPeriod = isPaired(reviewSubTab) ? reviewSubTab : 'daily';
          setActiveTab('planning');
          setPlanningSubTab(targetPeriod);
        } else {
          setActiveTab('planning');
          setPlanningSubTab('daily');
        }
        return;
      }
      case 'daily_plan':
        setActiveTab('planning');
        setPlanningSubTab('daily');
        return;
      case 'weekly_plan':
        setActiveTab('planning');
        setPlanningSubTab('weekly');
        return;
      case 'monthly_plan':
        setActiveTab('planning');
        setPlanningSubTab('monthly');
        return;
      case 'quarterly_plan':
        setActiveTab('planning');
        setPlanningSubTab('quarterly');
        return;
      case 'yearly_plan':
        setActiveTab('planning');
        setPlanningSubTab('yearly');
        return;
      case 'roadmaps':
        setActiveTab('planning');
        setPlanningSubTab('roadmaps');
        return;
      case 'roadmap_plan':
        if (shortcut.roadmapPlanId) {
          setSelectedRoadmapId(shortcut.roadmapPlanId);
        }
        setActiveTab('planning');
        setPlanningSubTab('roadmaps');
        return;
      case 'daily_review':
        setActiveTab('review');
        setReviewSubTab('daily');
        return;
      case 'weekly_review':
        setActiveTab('review');
        setReviewSubTab('weekly');
        return;
      case 'monthly_review':
        setActiveTab('review');
        setReviewSubTab('monthly');
        return;
      case 'quarterly_review':
        setActiveTab('review');
        setReviewSubTab('quarterly');
        return;
      case 'yearly_review':
        setActiveTab('review');
        setReviewSubTab('yearly');
        return;
      case 'checklist':
        setActiveTab('checklist');
        return;
      case 'dashboard':
        setActiveTab('dashboard');
        return;
      case 'gws_studio':
        setActiveTab('gws');
        return;
      case 'quick_gws':
        onOpenQuickGWS();
        return;
      case 'feels_off':
        setShowSystemFlagModal(true);
        return;
    }
  };

  const isShortcutActive = (sc: CustomShortcut): boolean => {
    switch (sc.target) {
      case 'daily_plan':
        return activeTab === 'planning' && planningSubTab === 'daily';
      case 'weekly_plan':
        return activeTab === 'planning' && planningSubTab === 'weekly';
      case 'monthly_plan':
        return activeTab === 'planning' && planningSubTab === 'monthly';
      case 'quarterly_plan':
        return activeTab === 'planning' && planningSubTab === 'quarterly';
      case 'yearly_plan':
        return activeTab === 'planning' && planningSubTab === 'yearly';
      case 'roadmaps':
        return activeTab === 'planning' && planningSubTab === 'roadmaps';
      case 'roadmap_plan':
        return (
          activeTab === 'planning' &&
          planningSubTab === 'roadmaps' &&
          Boolean(sc.roadmapPlanId && selectedRoadmapId === sc.roadmapPlanId)
        );
      case 'daily_review':
        return activeTab === 'review' && reviewSubTab === 'daily';
      case 'weekly_review':
        return activeTab === 'review' && reviewSubTab === 'weekly';
      case 'monthly_review':
        return activeTab === 'review' && reviewSubTab === 'monthly';
      case 'quarterly_review':
        return activeTab === 'review' && reviewSubTab === 'quarterly';
      case 'yearly_review':
        return activeTab === 'review' && reviewSubTab === 'yearly';
      case 'checklist':
        return activeTab === 'checklist';
      case 'dashboard':
        return activeTab === 'dashboard';
      case 'gws_studio':
        return activeTab === 'gws';
      default:
        return false;
    }
  };

  const getDynamicShortcutLabel = (sc: CustomShortcut): string => {
    if (sc.target !== 'swap_plan_review') return sc.label;
    if (sc.label !== 'Flip Plan ⇄ Review') return sc.label;
    const periodLabels: Record<string, string> = {
      daily: 'Daily',
      weekly: 'Weekly',
      monthly: 'Monthly',
      quarterly: 'Quarterly',
      yearly: 'Yearly'
    };
    if (activeTab === 'planning' && periodLabels[planningSubTab]) {
      return `${periodLabels[planningSubTab]} Review →`;
    }
    if (activeTab === 'review' && periodLabels[reviewSubTab]) {
      return `← ${periodLabels[reviewSubTab]} Plan`;
    }
    return sc.label;
  };

  const pinnedShortcuts = customShortcuts.filter(sc => sc.pinned);

  const executeShortcutRef = useRef(executeShortcut);
  executeShortcutRef.current = executeShortcut;

  useEffect(() => {
    const onShortcutKeyDown = (e: KeyboardEvent) => {
      // Cmd+K / Ctrl+K opens or closes the Quick-Jump Palette
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.code === 'KeyK') {
        e.preventDefault();
        setShortcutModalTab(prev => (prev === 'palette' ? null : 'palette'));
        return;
      }

      // While customizing/recording hotkeys, do not fire navigation shortcuts
      if (shortcutModalTab === 'customize') return;

      const targetEl = e.target as HTMLElement | null;
      const isEditingText = Boolean(
        targetEl &&
          (targetEl.tagName === 'INPUT' ||
            targetEl.tagName === 'TEXTAREA' ||
            targetEl.tagName === 'SELECT' ||
            targetEl.isContentEditable)
      );

      // While typing inside a text field, only honor Alt-based hotkeys so copy/paste/select-all remain untouched
      if (isEditingText && !e.altKey) return;

      const matched = customShortcuts.find(sc => matchesHotkeyEvent(e, sc.hotkey));
      if (matched) {
        e.preventDefault();
        setShortcutModalTab(null);
        executeShortcutRef.current(matched);
      }
    };
    window.addEventListener('keydown', onShortcutKeyDown);
    return () => window.removeEventListener('keydown', onShortcutKeyDown);
  }, [customShortcuts, shortcutModalTab]);

  useEffect(() => {
    if (!isGwsRunning) return;
    setTimerNowMs(Date.now());
    const id = setInterval(() => setTimerNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [isGwsRunning]);

  const formatShortTimer = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  // Calculate quick stats
  const todayEntry = dailyEntries[selectedDate];
  const totalGwsHours = (
    gwsSessions.reduce((acc, s) => acc + (s.actualMinutes || 0), 0) / 60
  ).toFixed(1);

  const handleExport = () => {
    const json = exportData();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeEmail = (authUser?.email || 'account')
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '_')
      .slice(0, 40);
    a.href = url;
    a.download = `legio_account_${safeEmail}_${selectedDate}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFileSelected = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      setImportFileName(file.name);
      setImportJsonText(content);
      setImportError('');
      try {
        const parsed = JSON.parse(content);
        if (parsed?.backupType === 'all_users' && Array.isArray(parsed.users)) {
          setImportError(
            'This is an All-Users Master Backup file. Open the Admin Console → "Upload ALL Users (.json)" to restore multiple accounts.'
          );
        }
      } catch {
        setImportError(`"${file.name}" does not contain valid JSON.`);
      }
    };
    reader.readAsText(file);
  };

  const handleImportSubmit = () => {
    if (!importJsonText.trim()) return;
    try {
      const parsed = JSON.parse(importJsonText);
      if (parsed?.backupType === 'all_users' && Array.isArray(parsed.users)) {
        setImportError(
          'This is an All-Users Master Backup file. Open the Admin Console → "Upload ALL Users (.json)" to restore multiple accounts.'
        );
        return;
      }
    } catch {
      setImportError('Invalid JSON format. Please verify the backup file.');
      return;
    }

    const ok = importData(importJsonText);
    if (ok) {
      setShowImportModal(false);
      setImportJsonText('');
      setImportFileName('');
      setImportError('');
      alert('Account data restored and synced!');
    } else {
      setImportError('Unrecognized backup format. Please select a valid LEGIO .json backup file.');
    }
  };

  const caps = getLevelCapabilities(systemLevel);

  // Filter nav tabs according to selected progressive system level (1 to 5)
  const allNavItems = [
    {
      id: 'planning' as const,
      label: 'Planning Hub',
      icon: Compass,
      iconSrc: '/icons/nav-planning.webp',
      enabled: caps.dailyPlan
    },
    {
      id: 'checklist' as const,
      label: 'Checklist',
      icon: CheckCircle2,
      iconSrc: '/icons/nav-checklist.webp',
      enabled: caps.dailyChecklist
    },
    {
      id: 'dashboard' as const,
      label: 'Dashboard',
      icon: LayoutDashboard,
      iconSrc: undefined as string | undefined,
      enabled: caps.weeksMatrix || caps.problemsInboxLite
    },
    {
      id: 'gws' as const,
      label: 'GWS Studio',
      icon: Timer,
      iconSrc: undefined as string | undefined,
      enabled: caps.gwsStudio
    },
    {
      id: 'review' as const,
      label: 'Review Hub',
      icon: TrendingUp,
      iconSrc: '/icons/nav-review.webp',
      enabled: caps.dailyReview
    }
  ];

  const navItems = allNavItems.filter(item => item.enabled);

  const levelDescriptions = LEVEL_META;

  return (
    <>
      <header className="sticky top-0 z-40 w-full bg-slate-900/95 backdrop-blur-md border-b border-slate-800">
        <div className="w-full max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between min-h-[60px] py-2 gap-3">
            
            {/* Brand Logo & Title */}
            <div className="flex items-center space-x-2 cursor-pointer shrink-0 group" onClick={() => setActiveTab('planning')}>
              <div className="h-9 w-9 rounded-xl bg-slate-950 border border-amber-500/40 flex items-center justify-center p-1 shadow-lg shadow-amber-500/15 group-hover:border-amber-400 group-hover:shadow-amber-500/25 transition-all">
                <img
                  src="/legio-logo.png"
                  alt="LEGIO Aquila Emblem"
                  className="w-full h-full object-contain drop-shadow-[0_0_6px_rgba(245,158,11,0.35)]"
                />
              </div>
              <span className="font-extrabold text-base lg:text-lg tracking-[0.16em] text-slate-100 uppercase whitespace-nowrap">
                LEGIO
              </span>
            </div>

            {/* Desktop Navigation Tabs (shrink-0 prevents any overlap with right controls) */}
            <nav className="hidden lg:flex items-center space-x-1 shrink-0">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => setActiveTab(item.id)}
                    onMouseEnter={() => prefetchMainTab(item.id)}
                    onFocus={() => prefetchMainTab(item.id)}
                    className={`group flex items-center space-x-1.5 px-2.5 xl:px-3 py-2 rounded-lg text-xs xl:text-sm font-semibold transition-all duration-150 whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30 shadow-sm shadow-amber-500/10'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                    }`}
                  >
                    {item.iconSrc ? (
                      <img
                        src={item.iconSrc}
                        alt=""
                        width={20}
                        height={20}
                        className={`w-5 h-5 object-contain shrink-0 transition-all duration-150 ${
                          isActive
                            ? 'opacity-100 drop-shadow-[0_2px_10px_rgba(245,193,95,0.4)]'
                            : 'opacity-80 group-hover:opacity-100 group-hover:drop-shadow-[0_2px_10px_rgba(245,193,95,0.4)]'
                        }`}
                      />
                    ) : (
                      <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-amber-400' : 'text-slate-400'}`} />
                    )}
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Quick Metrics & Actions (adapts smoothly to window width without ever overlapping) */}
            <div className="hidden lg:flex items-center space-x-2 shrink-0">
              
              {/* Level Selector Dropdown Pill */}
              <div className="relative hidden lg:block">
                <button
                  onClick={() => setLevelDropdownOpen(!levelDropdownOpen)}
                  className={`flex items-center space-x-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-all shadow-sm whitespace-nowrap ${
                    systemLevel === 0
                      ? 'bg-teal-500/15 hover:bg-teal-500/25 text-teal-300 border-teal-500/40'
                      : 'bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30'
                  }`}
                  title="Switch Experience Level (LVL 0 = Low-Energy Emergency Mode)"
                >
                  {systemLevel === 0 ? (
                    <BatteryLow className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Target className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{systemLevel === 0 ? 'LVL 0 · Low Energy' : `LVL ${systemLevel}`}</span>
                </button>

                {levelDropdownOpen && (
                  <div className="absolute right-0 mt-2 w-72 bg-slate-900 border border-slate-800 rounded-2xl p-2 shadow-2xl z-50 space-y-1">
                    <div className="px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-widest text-slate-500">
                      Select App Complexity / Fuel Level
                    </div>
                    {SYSTEM_LEVELS.map((lvl) => {
                      const isLowEnergy = lvl === 0;
                      const isSelected = systemLevel === lvl;
                      return (
                        <button
                          key={lvl}
                          onClick={() => {
                            setSystemLevel(lvl);
                            setLevelDropdownOpen(false);
                          }}
                          className={`w-full text-left p-2 rounded-xl text-xs transition-all flex flex-col ${
                            isSelected
                              ? isLowEnergy
                                ? 'bg-teal-500 text-slate-950 font-bold'
                                : 'bg-amber-500 text-slate-950 font-bold'
                              : isLowEnergy
                              ? 'bg-teal-500/5 hover:bg-teal-500/15 text-teal-200 border border-teal-500/20'
                              : 'text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          <span className="font-extrabold">{levelDescriptions[lvl].name}</span>
                          <span
                            className={`text-[10px] mt-0.5 ${
                              isSelected ? 'text-slate-900' : isLowEnergy ? 'text-teal-300/75' : 'text-slate-500'
                            }`}
                          >
                            {levelDescriptions[lvl].desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Today's live execution telemetry (shown only on wide desktop screens so navbar never crowds) */}
              <div className="hidden 2xl:flex items-center space-x-2 px-3 py-1.5 rounded-lg bg-slate-800/80 border border-slate-700 text-xs text-slate-300 whitespace-nowrap">
                <Flame className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>
                  Tasks:{' '}
                  <strong className="text-slate-100 font-mono">
                    {todayEntry ? `${todayEntry.mainTasksCompleted}/${todayEntry.mainTasksTotal}` : '0/3'}
                  </strong>
                  {todayEntry && todayEntry.executionScore > 0 && (
                    <>
                      {' '}• Grade: <strong className="text-amber-400 font-mono">{todayEntry.executionScore}/10</strong>
                    </>
                  )}
                </span>
                {caps.gwsStudio && (
                  <>
                    <span className="text-slate-600">|</span>
                    <span>
                      GWS: <strong className="text-slate-100 font-mono">{totalGwsHours}h</strong>
                    </span>
                  </>
                )}
              </div>

              {/* Start GWS / Live Active Timer Button (shown from LVL 2+, or if a timer is already running) */}
              {hasActiveGwsTimer ? (
                <div
                  className={`flex items-center rounded-lg font-bold text-xs uppercase tracking-wider shadow-md whitespace-nowrap overflow-hidden ${
                    isGwsRunning
                      ? 'bg-emerald-500 text-slate-950 shadow-emerald-500/25'
                      : 'bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-amber-500/10'
                  }`}
                >
                  <button
                    type="button"
                    onClick={onOpenQuickGWS}
                    title={`${isGwsRunning ? 'Live Sprint' : 'Paused Sprint'}: ${activeGwsTimer?.taskName || 'Active GWS'} (click to open)`}
                    className={`flex items-center space-x-1.5 pl-2.5 pr-2 py-1.5 transition-colors ${
                      isGwsRunning ? 'hover:bg-emerald-400' : 'hover:bg-amber-500/20'
                    }`}
                  >
                    {isGwsRunning ? (
                      <span className="w-2 h-2 rounded-full bg-slate-950 animate-pulse shrink-0" />
                    ) : (
                      <Timer className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span className="font-mono">
                      {isGwsRunning
                        ? `GWS ${formatShortTimer(activeGwsSeconds)}`
                        : `Paused ${formatShortTimer(activeGwsSeconds)}`}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => clearActiveGwsTimer()}
                    title="Cancel & discard this GWS sprint"
                    className={`px-2 py-1.5 border-l transition-colors ${
                      isGwsRunning
                        ? 'border-slate-950/20 hover:bg-rose-500 hover:text-white'
                        : 'border-amber-500/30 hover:bg-rose-500/30 hover:text-rose-200'
                    }`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : caps.gwsStudio ? (
                <button
                  onClick={onOpenQuickGWS}
                  onMouseEnter={() => void loadGWSStudio().catch(() => {})}
                  title="Start a GWS deep work sprint"
                  className="flex items-center space-x-1.5 px-2.5 xl:px-3 py-1.5 rounded-lg font-bold text-xs uppercase tracking-wider transition-all shadow-md active:scale-95 whitespace-nowrap bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 shadow-amber-500/20"
                >
                  <Timer className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    + GWS<span className="hidden xl:inline"> Sprint</span>
                  </span>
                </button>
              ) : null}

              {/* Modular Quick-Jump & Shortcut Manager Button (⌘K) */}
              <button
                type="button"
                onClick={() => {
                  setNotifDropdownOpen(false);
                  setLevelDropdownOpen(false);
                  setShortcutModalTab('palette');
                }}
                title="Quick Jump & Modular Shortcuts (⌘K / Ctrl+K)"
                className="flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg border border-slate-700/80 bg-slate-800/70 hover:bg-slate-800 hover:border-amber-500/40 text-slate-300 hover:text-amber-300 text-xs font-bold transition-colors whitespace-nowrap"
              >
                <Command className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                <span className="hidden xl:inline">Jump</span>
                <kbd className="px-1 py-0.5 rounded bg-slate-950 border border-slate-700 text-[10px] font-mono text-slate-400 leading-none">
                  ⌘K
                </kbd>
              </button>

              {/* System Signal Flag Button (Capture what feels off in LEGIO itself + exact time & context) */}
              <button
                type="button"
                onClick={() => {
                  setNotifDropdownOpen(false);
                  setLevelDropdownOpen(false);
                  setShowSystemFlagModal(true);
                }}
                title={
                  openSystemFlags.length > 0
                    ? `${openSystemFlags.length} open system signal(s) — click to flag what feels off or review (Alt+Shift+F)`
                    : 'Flag something that feels off in LEGIO itself (Alt+Shift+F)'
                }
                className={`relative flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-colors whitespace-nowrap ${
                  hasDeeplyWrongFlag
                    ? 'bg-rose-500/20 text-rose-300 border-rose-500/45 hover:bg-rose-500/30 shadow-sm shadow-rose-500/15'
                    : openSystemFlags.length > 0
                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/35 hover:bg-amber-500/25'
                    : 'bg-rose-500/10 text-rose-300/90 border-rose-500/30 hover:bg-rose-500/20 hover:text-rose-200'
                }`}
              >
                <Flag className="w-3.5 h-3.5 shrink-0" />
                <span>Feels Off</span>
                {openSystemFlags.length > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold leading-none ${
                      hasDeeplyWrongFlag
                        ? 'bg-rose-500 text-white'
                        : 'bg-amber-500 text-slate-950'
                    }`}
                  >
                    {openSystemFlags.length}
                  </span>
                )}
              </button>

              {/* Notification Bell (Missing Day / Week Plan Alerts) */}
              <div className="relative">
                <button
                  onClick={() => {
                    setNotifDropdownOpen(!notifDropdownOpen);
                    setLevelDropdownOpen(false);
                  }}
                  title={
                    missingPlanAlerts.length > 0
                      ? `${missingPlanAlerts.length} missed plan/review flag(s) this week`
                      : 'All plans & reviews up to date this week'
                  }
                  className={`relative p-2 rounded-lg border transition-colors ${
                    missingPlanAlerts.length > 0
                      ? 'bg-amber-500/10 text-amber-400 border-amber-500/30 hover:bg-amber-500/20'
                      : 'bg-slate-800/60 text-slate-400 border-slate-700/60 hover:text-slate-200'
                  }`}
                >
                  <Bell className="w-4 h-4" />
                  {missingPlanAlerts.length > 0 && (
                    <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-500 text-white text-[10px] font-extrabold flex items-center justify-center shadow">
                      {missingPlanAlerts.length}
                    </span>
                  )}
                </button>

                {notifDropdownOpen && (
                  <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-slate-900 border border-slate-800 rounded-2xl p-3 shadow-2xl z-50 space-y-2.5 max-h-[75vh] overflow-y-auto">
                    <div className="flex items-center justify-between px-1">
                      <span className="text-[10px] font-extrabold uppercase tracking-widest text-slate-400">
                        This Week&apos;s Missed Plans &amp; Reviews
                      </span>
                      <button
                        type="button"
                        onClick={enableBrowserNotifications}
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border transition-colors ${
                          browserNotificationsEnabled
                            ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                            : 'bg-slate-800 text-slate-400 hover:text-slate-200 border-slate-700'
                        }`}
                      >
                        {browserNotificationsEnabled ? 'Push Alerts: ON' : 'Enable Push Alerts'}
                      </button>
                    </div>

                    {missingPlanAlerts.length === 0 ? (
                      <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-300 flex items-center space-x-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>All plans and reviews for this week are caught up!</span>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {missingPlanAlerts.map((alert) => {
                          const isReview = alert.kind === 'review';
                          return (
                            <div
                              key={alert.id}
                              className={`p-3 rounded-xl bg-slate-950 border space-y-2 ${
                                isReview ? 'border-cyan-500/35' : 'border-amber-500/30'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div
                                  className={`text-xs font-bold ${
                                    isReview ? 'text-cyan-300' : 'text-amber-400'
                                  }`}
                                >
                                  {alert.title}
                                </div>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase border ${
                                    isReview
                                      ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                                      : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                  }`}
                                >
                                  {isReview ? 'Review' : 'Plan'}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-400 leading-snug">{alert.message}</p>
                              <button
                                type="button"
                                onClick={() => {
                                  if (alert.targetDate) setSelectedDate(alert.targetDate);
                                  if (alert.targetWeekId) setSelectedWeekId(alert.targetWeekId);
                                  setActiveTab(alert.targetMainTab);
                                  if (alert.targetMainTab === 'review') {
                                    setReviewSubTab(alert.targetSubTab);
                                  } else {
                                    setPlanningSubTab(alert.targetSubTab);
                                  }
                                  setNotifDropdownOpen(false);
                                }}
                                className={`w-full py-1.5 rounded-lg font-bold text-xs flex items-center justify-center space-x-1 ${
                                  isReview
                                    ? 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
                                    : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                                }`}
                              >
                                <span>{alert.actionLabel}</span>
                                <ArrowRight className="w-3 h-3" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Profile / Account & Parameters Button */}
              <button
                onClick={() => setShowAuthModal(true)}
                title={authUser ? `${authUser.email} — Open Profile & Parameters` : 'Sign In / Create Account'}
                className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors whitespace-nowrap ${
                  authUser
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20'
                    : 'bg-slate-800/80 text-slate-200 border-slate-700 hover:border-amber-500/40'
                }`}
              >
                <User className="w-3.5 h-3.5 shrink-0" />
                <span className="max-w-[110px] truncate">
                  {authUser
                    ? authUser.displayName || authUser.email.split('@')[0]
                    : 'Sign In'}
                </span>
                {isAdmin && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[9px] font-extrabold uppercase tracking-wider">
                    Admin
                  </span>
                )}
                {authUser && (
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      syncStatus === 'synced'
                        ? 'bg-emerald-400'
                        : syncStatus === 'syncing'
                        ? 'bg-amber-400 animate-pulse'
                        : 'bg-rose-400'
                    }`}
                  />
                )}
              </button>
            </div>

            {/* Compact Tablet / Mobile menu trigger (< 1024px) */}
            <div className="flex lg:hidden items-center space-x-2 shrink-0">
              <button
                type="button"
                onClick={() => setShortcutModalTab('palette')}
                className="p-1.5 rounded-lg bg-slate-800 text-amber-400 border border-slate-700/80"
                title="Quick Jump & Shortcuts (⌘K)"
              >
                <Command className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowSystemFlagModal(true)}
                className={`relative flex items-center space-x-1 px-2 py-1.5 rounded-lg text-[11px] font-bold border ${
                  hasDeeplyWrongFlag
                    ? 'bg-rose-500/20 text-rose-300 border-rose-500/45'
                    : openSystemFlags.length > 0
                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                    : 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                }`}
                title="Flag what feels off in the system"
              >
                <Flag className="w-3.5 h-3.5 shrink-0" />
                <span>Off</span>
                {openSystemFlags.length > 0 && (
                  <span
                    className={`px-1 rounded-full text-[9px] font-extrabold ${
                      hasDeeplyWrongFlag
                        ? 'bg-rose-500 text-white'
                        : 'bg-amber-500 text-slate-950'
                    }`}
                  >
                    {openSystemFlags.length}
                  </span>
                )}
              </button>
              <button
                onClick={() => setNotifDropdownOpen(!notifDropdownOpen)}
                className="relative p-1.5 rounded-lg bg-slate-800 text-amber-400"
                title="Plan Reminders"
              >
                <Bell className="w-4 h-4" />
                {missingPlanAlerts.length > 0 && (
                  <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center">
                    {missingPlanAlerts.length}
                  </span>
                )}
              </button>
              <button
                onClick={() => setShowAuthModal(true)}
                className={`px-2 py-1.5 rounded-lg text-[11px] font-bold flex items-center space-x-1 ${
                  authUser
                    ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                    : 'bg-slate-800 text-slate-200'
                }`}
                title="Profile & Parameters"
              >
                <User className="w-3.5 h-3.5" />
                <span className="max-w-[72px] truncate">
                  {authUser ? authUser.displayName || authUser.email.split('@')[0] : 'Sign In'}
                </span>
              </button>
              {hasActiveGwsTimer ? (
                <div
                  className={`flex items-center rounded-lg font-bold text-xs whitespace-nowrap overflow-hidden ${
                    isGwsRunning
                      ? 'bg-emerald-500 text-slate-950 font-mono'
                      : 'bg-amber-500/20 text-amber-300 border border-amber-500/40 font-mono'
                  }`}
                >
                  <button
                    type="button"
                    onClick={onOpenQuickGWS}
                    className="pl-2 pr-1.5 py-1.5"
                  >
                    {isGwsRunning
                      ? formatShortTimer(activeGwsSeconds)
                      : `⏸ ${formatShortTimer(activeGwsSeconds)}`}
                  </button>
                  <button
                    type="button"
                    onClick={() => clearActiveGwsTimer()}
                    title="Cancel GWS sprint"
                    className={`px-1.5 py-1.5 border-l ${
                      isGwsRunning
                        ? 'border-slate-950/20 hover:bg-rose-500 hover:text-white'
                        : 'border-amber-500/30 hover:bg-rose-500/30 hover:text-rose-200'
                    }`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ) : caps.gwsStudio ? (
                <button
                  onClick={onOpenQuickGWS}
                  className="px-2.5 py-1.5 rounded-lg font-bold text-xs whitespace-nowrap bg-amber-500 text-slate-950"
                >
                  + GWS
                </button>
              ) : null}
              <button
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                className="p-1.5 text-slate-400 hover:text-slate-100"
                title="Navigation Menu"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>

          </div>
        </div>

        {/* Compact Tablet / Mobile menu dropdown */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-slate-800 bg-slate-900 px-4 pt-2 pb-4 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`group w-full flex items-center space-x-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                    isActive ? 'bg-amber-500/20 text-amber-400' : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {item.iconSrc ? (
                    <img
                      src={item.iconSrc}
                      alt=""
                      width={24}
                      height={24}
                      className={`w-6 h-6 object-contain shrink-0 transition-all duration-150 ${
                        isActive
                          ? 'opacity-100 drop-shadow-[0_2px_10px_rgba(245,193,95,0.4)]'
                          : 'opacity-80 group-hover:opacity-100 group-hover:drop-shadow-[0_2px_10px_rgba(245,193,95,0.4)]'
                      }`}
                    />
                  ) : (
                    <Icon className="w-5 h-5" />
                  )}
                  <span>{item.label}</span>
                </button>
              );
            })}
            <div className="pt-2 border-t border-slate-800 space-y-2">
              <div className="px-3 pt-1">
                <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500 mb-1.5">
                  Level (L0 = Low Energy Mode)
                </div>
                <div className="grid grid-cols-6 gap-1">
                  {SYSTEM_LEVELS.map(lvl => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => {
                        setSystemLevel(lvl);
                        setMobileMenuOpen(false);
                      }}
                      className={`py-1.5 rounded-lg font-mono text-xs font-bold transition-colors ${
                        systemLevel === lvl
                          ? lvl === 0
                            ? 'bg-teal-500 text-slate-950'
                            : 'bg-amber-500 text-slate-950'
                          : lvl === 0
                          ? 'bg-teal-500/10 text-teal-300 border border-teal-500/30'
                          : 'bg-slate-950 text-slate-400 border border-slate-800'
                      }`}
                    >
                      L{lvl}
                    </button>
                  ))}
                </div>
              </div>
              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  setShowAuthModal(true);
                }}
                className="w-full flex items-center space-x-3 px-3 py-2.5 rounded-lg text-sm font-semibold text-slate-300 hover:bg-slate-800"
              >
                <User className="w-5 h-5 text-emerald-400" />
                <span>Profile & Parameters</span>
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Modular Pinned Quick-Shortcuts Bar (rendered only when at least 1 shortcut is pinned) */}
      {pinnedShortcuts.length > 0 && (
        <div className="w-full bg-slate-950/90 border-b border-slate-800/80">
          <div className="w-full max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-8 py-1.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar min-w-0 py-0.5">
              {pinnedShortcuts.map(sc => {
                const active = isShortcutActive(sc);
                const isSwap = sc.target === 'swap_plan_review';
                const label = getDynamicShortcutLabel(sc);
                return (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => executeShortcut(sc)}
                    title={
                      sc.hotkey
                        ? `${label} (${formatHotkeyLabel(sc.hotkey)})`
                        : label
                    }
                    className={`flex items-center space-x-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap shrink-0 border ${
                      active
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                        : isSwap
                        ? 'bg-cyan-500/12 hover:bg-cyan-500/22 text-cyan-300 border-cyan-500/35'
                        : 'bg-slate-900/90 hover:bg-slate-800 text-slate-300 hover:text-slate-100 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {isSwap && <ArrowLeftRight className="w-3 h-3 shrink-0" />}
                    <span>{label}</span>
                    {sc.hotkey && (
                      <kbd className="hidden sm:inline-block px-1 py-0.5 rounded bg-slate-950/80 border border-slate-800 text-[9px] font-mono text-slate-400 leading-none">
                        {formatHotkeyLabel(sc.hotkey)}
                      </kbd>
                    )}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setShortcutModalTab('customize')}
              title="Customize pinned shortcuts & keyboard hotkeys"
              className="flex items-center space-x-1 px-2 py-1 rounded-lg text-[11px] font-bold text-slate-400 hover:text-amber-300 hover:bg-slate-900 border border-transparent hover:border-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Sliders className="w-3 h-3" />
              <span className="hidden sm:inline">Customize</span>
            </button>
          </div>
        </div>
      )}

      {/* Admin Console Modal */}
      {isAdmin && showAdminModal && (
        <ErrorBoundary
          key="admin-modal"
          variant="modal"
          label="Admin Console"
          resetLabel="Close"
          onReset={() => setShowAdminModal(false)}
        >
          <AdminModal
            isOpen={showAdminModal}
            onClose={() => setShowAdminModal(false)}
            onOpenSupabaseSettings={() => setShowSupabaseModal(true)}
          />
        </ErrorBoundary>
      )}

      {/* Supabase Sync Modal (Admin Only) */}
      {isAdmin && showSupabaseModal && (
        <ErrorBoundary
          key="supabase-modal"
          variant="modal"
          label="Cloud Sync Settings"
          resetLabel="Close"
          onReset={() => setShowSupabaseModal(false)}
        >
          <SupabaseSyncModal
            isOpen={showSupabaseModal}
            onClose={() => setShowSupabaseModal(false)}
            onSyncNow={syncNow}
          />
        </ErrorBoundary>
      )}

      {/* Account & Parameters Modal */}
      {showAuthModal && (
        <ErrorBoundary
          key="auth-modal"
          variant="modal"
          label="Profile & Parameters"
          resetLabel="Close"
          onReset={() => setShowAuthModal(false)}
        >
          <AuthModal
            isOpen={showAuthModal}
            onClose={() => setShowAuthModal(false)}
            onOpenAdminConsole={() => {
              setShowAuthModal(false);
              setShowAdminModal(true);
            }}
            onOpenTemplates={() => {
              setShowAuthModal(false);
              setActiveTab('templates');
            }}
            onExportBackup={handleExport}
            onOpenImportBackup={() => {
              setShowAuthModal(false);
              setShowImportModal(true);
            }}
            onOpenSupabaseSettings={() => {
              setShowAuthModal(false);
              setShowSupabaseModal(true);
            }}
          />
        </ErrorBoundary>
      )}

      {/* Import Modal (Admin Only — supports single .json file upload or JSON paste) */}
      {isAdmin && showImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-lg p-6 shadow-2xl space-y-4">
            <div>
              <h3 className="text-lg font-bold text-slate-100 mb-1 flex items-center space-x-2">
                <Upload className="w-5 h-5 text-amber-400" />
                <span>Restore Account from Backup File</span>
              </h3>
              <p className="text-xs text-slate-400">
                Upload a single <code className="text-amber-300">.json</code> backup file from your computer (or paste JSON below) to restore this account. For restoring other users or an All-Users file, open the Admin Console.
              </p>
            </div>

            <input
              ref={importFileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) handleImportFileSelected(f);
              }}
            />

            <button
              type="button"
              onClick={() => importFileInputRef.current?.click()}
              className="w-full flex items-center justify-center space-x-2 py-3.5 px-4 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-dashed border-amber-500/40 text-xs font-extrabold transition-colors"
            >
              <FileJson className="w-4 h-4 shrink-0" />
              <span>
                {importFileName
                  ? `Selected: ${importFileName} (click to change file)`
                  : 'Choose .json Backup File from Your Computer'}
              </span>
            </button>

            {importError && (
              <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs">
                {importError}
              </div>
            )}

            <textarea
              value={importJsonText}
              onChange={(e) => {
                setImportJsonText(e.target.value);
                setImportFileName('');
                setImportError('');
              }}
              placeholder="Or paste backup JSON content here..."
              rows={6}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs font-mono text-slate-200 focus:outline-none focus:border-amber-500/50 resize-none"
            />
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowImportModal(false);
                  setShowAdminModal(true);
                }}
                className="text-xs font-bold text-purple-300 hover:text-purple-200"
              >
                Open All-Users Backup →
              </button>
              <div className="flex justify-end space-x-3">
                <button
                  onClick={() => {
                    setShowImportModal(false);
                    setImportFileName('');
                    setImportError('');
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-slate-200 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  onClick={handleImportSubmit}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-md shadow-amber-500/20"
                >
                  Restore Data
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {showSystemFlagModal && (
        <ErrorBoundary
          key="system-flag-modal"
          variant="modal"
          label="App Feels Off Modal"
          resetLabel="Close"
          onReset={() => setShowSystemFlagModal(false)}
        >
          <SystemFlagModal
            isOpen={showSystemFlagModal}
            onClose={() => setShowSystemFlagModal(false)}
          />
        </ErrorBoundary>
      )}
      {shortcutModalTab !== null && (
        <ErrorBoundary
          key="shortcut-manager-modal"
          variant="modal"
          label="Quick Jump & Shortcuts"
          resetLabel="Close"
          onReset={() => setShortcutModalTab(null)}
        >
          <ShortcutManagerModal
            isOpen={shortcutModalTab !== null}
            initialTab={shortcutModalTab || 'palette'}
            onClose={() => setShortcutModalTab(null)}
            onExecute={executeShortcut}
          />
        </ErrorBoundary>
      )}
    </>
  );
};
