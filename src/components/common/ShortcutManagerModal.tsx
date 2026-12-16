import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStorage } from '../../context/StorageContext';
import { CustomShortcut, ShortcutTargetKind } from '../../types/schema';
import { isActiveStrategyPlan, sortStrategyPlansByPriority } from '../../lib/planHierarchy';
import {
  Command,
  Search,
  X,
  Plus,
  Pin,
  PinOff,
  Trash2,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  ArrowLeftRight,
  Zap,
  Sliders,
  Keyboard,
  CornerDownLeft
} from 'lucide-react';

export const SHORTCUT_TARGET_OPTIONS: Array<{
  target: ShortcutTargetKind;
  defaultLabel: string;
  group: 'Smart' | 'Planning' | 'Review' | 'Core' | 'Actions';
}> = [
  { target: 'swap_plan_review', defaultLabel: 'Flip Plan ⇄ Review', group: 'Smart' },
  { target: 'daily_plan', defaultLabel: 'Daily Plan', group: 'Planning' },
  { target: 'weekly_plan', defaultLabel: 'Weekly Plan', group: 'Planning' },
  { target: 'monthly_plan', defaultLabel: 'Monthly Plan', group: 'Planning' },
  { target: 'quarterly_plan', defaultLabel: 'Quarterly Plan', group: 'Planning' },
  { target: 'yearly_plan', defaultLabel: 'Yearly Plan', group: 'Planning' },
  { target: 'roadmaps', defaultLabel: 'Roadmaps', group: 'Planning' },
  { target: 'daily_review', defaultLabel: 'Daily Review', group: 'Review' },
  { target: 'weekly_review', defaultLabel: 'Weekly Review', group: 'Review' },
  { target: 'monthly_review', defaultLabel: 'Monthly Review', group: 'Review' },
  { target: 'quarterly_review', defaultLabel: 'Quarterly Review', group: 'Review' },
  { target: 'yearly_review', defaultLabel: 'Yearly Review', group: 'Review' },
  { target: 'checklist', defaultLabel: 'Checklist', group: 'Core' },
  { target: 'dashboard', defaultLabel: 'Dashboard', group: 'Core' },
  { target: 'gws_studio', defaultLabel: 'GWS Studio', group: 'Core' },
  { target: 'quick_gws', defaultLabel: 'Start GWS Sprint', group: 'Actions' },
  { target: 'feels_off', defaultLabel: 'App Feels Off', group: 'Actions' },
  { target: 'roadmap_plan', defaultLabel: 'Specific Roadmap…', group: 'Planning' }
];

const codeToKeyToken = (e: KeyboardEvent): string | null => {
  const code = e.code || '';
  if (code.startsWith('Key') && code.length === 4) return code.slice(3).toLowerCase();
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5);
  const k = (e.key || '').toLowerCase();
  if (['alt', 'shift', 'control', 'meta', 'dead', 'unidentified'].includes(k)) return null;
  if (k.length === 1) return k;
  if (['escape', 'enter', 'tab', 'backspace', 'space'].includes(k)) return k;
  return null;
};

export const eventToHotkeyString = (e: KeyboardEvent): string | null => {
  const token = codeToKeyToken(e);
  if (!token) return null;
  const parts: string[] = [];
  if (e.metaKey) parts.push('meta');
  if (e.ctrlKey) parts.push('ctrl');
  if (e.altKey) parts.push('alt');
  if (e.shiftKey) parts.push('shift');
  if (parts.length === 0) return null; // Require at least one modifier so normal typing never triggers shortcuts
  parts.push(token);
  return parts.join('+');
};

export const matchesHotkeyEvent = (e: KeyboardEvent, hotkey?: string): boolean => {
  if (!hotkey?.trim()) return false;
  const captured = eventToHotkeyString(e);
  return captured === hotkey.trim().toLowerCase();
};

const isMacPlatform = (): boolean =>
  typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent || '');

export const formatHotkeyLabel = (hotkey?: string): string => {
  if (!hotkey?.trim()) return '';
  const mac = isMacPlatform();
  return hotkey
    .toLowerCase()
    .split('+')
    .map(part => {
      if (part === 'meta') return mac ? '⌘' : 'Win';
      if (part === 'ctrl') return mac ? '⌃' : 'Ctrl';
      if (part === 'alt') return mac ? '⌥' : 'Alt';
      if (part === 'shift') return mac ? '⇧' : 'Shift';
      return part.toUpperCase();
    })
    .join(mac ? '' : '+');
};

interface ShortcutManagerModalProps {
  isOpen: boolean;
  initialTab?: 'palette' | 'customize';
  onClose: () => void;
  onExecute: (shortcut: { target: ShortcutTargetKind; roadmapPlanId?: string }) => void;
}

export const ShortcutManagerModal: React.FC<ShortcutManagerModalProps> = ({
  isOpen,
  initialTab = 'palette',
  onClose,
  onExecute
}) => {
  const {
    customShortcuts,
    saveCustomShortcuts,
    resetCustomShortcuts,
    strategyPlans
  } = useStorage();

  const activeRoadmaps = useMemo(
    () => sortStrategyPlansByPriority(strategyPlans.filter(isActiveStrategyPlan)),
    [strategyPlans]
  );

  const [tab, setTab] = useState<'palette' | 'customize'>(initialTab);
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [recordingId, setRecordingId] = useState<string | null>(null);

  // Add custom shortcut form
  const [newTarget, setNewTarget] = useState<ShortcutTargetKind>('daily_review');
  const [newRoadmapId, setNewRoadmapId] = useState<string>('');
  const [newLabel, setNewLabel] = useState('');
  const [newHotkey, setNewHotkey] = useState('');
  const [recordingNewKey, setRecordingNewKey] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setTab(initialTab);
    setQuery('');
    setSelectedIdx(0);
    setRecordingId(null);
    setRecordingNewKey(false);
    if (initialTab === 'palette') {
      setTimeout(() => searchInputRef.current?.focus(), 30);
    }
  }, [isOpen, initialTab]);

  // Capture keybind when recording
  useEffect(() => {
    if (!isOpen || (!recordingId && !recordingNewKey)) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecordingId(null);
        setRecordingNewKey(false);
        return;
      }
      const hk = eventToHotkeyString(e);
      if (!hk) return;
      if (recordingNewKey) {
        setNewHotkey(hk);
        setRecordingNewKey(false);
      } else if (recordingId) {
        saveCustomShortcuts(
          customShortcuts.map(sc => (sc.id === recordingId ? { ...sc, hotkey: hk } : sc))
        );
        setRecordingId(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isOpen, recordingId, recordingNewKey, customShortcuts, saveCustomShortcuts]);

  // Escape closes when not recording
  useEffect(() => {
    if (!isOpen || recordingId || recordingNewKey) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, recordingId, recordingNewKey, onClose]);

  const paletteItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list: Array<{
      key: string;
      label: string;
      subtitle: string;
      hotkey?: string;
      target: ShortcutTargetKind;
      roadmapPlanId?: string;
    }> = [];

    const seenTargets = new Set<string>();
    customShortcuts.forEach(sc => {
      const k = sc.target === 'roadmap_plan' ? `rm:${sc.roadmapPlanId}` : sc.target;
      seenTargets.add(k);
      list.push({
        key: sc.id,
        label: sc.label,
        subtitle: sc.pinned ? 'Pinned Shortcut' : 'Shortcut',
        hotkey: sc.hotkey,
        target: sc.target,
        roadmapPlanId: sc.roadmapPlanId
      });
    });

    SHORTCUT_TARGET_OPTIONS.filter(o => o.target !== 'roadmap_plan').forEach(opt => {
      if (!seenTargets.has(opt.target)) {
        list.push({
          key: `builtin_${opt.target}`,
          label: opt.defaultLabel,
          subtitle: opt.group,
          target: opt.target
        });
      }
    });

    activeRoadmaps.forEach(rm => {
      if (!seenTargets.has(`rm:${rm.id}`)) {
        list.push({
          key: `rm_${rm.id}`,
          label: `Roadmap: ${rm.title || 'Untitled'}`,
          subtitle: 'Active Roadmap',
          target: 'roadmap_plan',
          roadmapPlanId: rm.id
        });
      }
    });

    if (!q) return list;
    return list.filter(
      item =>
        item.label.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        (item.hotkey && item.hotkey.toLowerCase().includes(q))
    );
  }, [query, customShortcuts, activeRoadmaps]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  if (!isOpen) return null;

  const handleMoveShortcut = (idx: number, delta: -1 | 1) => {
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= customShortcuts.length) return;
    const next = [...customShortcuts];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    saveCustomShortcuts(next);
  };

  const handleAddShortcut = (e: React.FormEvent) => {
    e.preventDefault();
    const fallbackLabel =
      newTarget === 'roadmap_plan'
        ? activeRoadmaps.find(r => r.id === (newRoadmapId || activeRoadmaps[0]?.id))?.title ||
          'Roadmap'
        : SHORTCUT_TARGET_OPTIONS.find(o => o.target === newTarget)?.defaultLabel || 'Shortcut';
    const label = newLabel.trim() || fallbackLabel;
    const created: CustomShortcut = {
      id: `sc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label,
      target: newTarget,
      ...(newTarget === 'roadmap_plan'
        ? { roadmapPlanId: newRoadmapId || activeRoadmaps[0]?.id }
        : {}),
      ...(newHotkey ? { hotkey: newHotkey } : {}),
      pinned: true
    };
    saveCustomShortcuts([...customShortcuts, created]);
    setNewLabel('');
    setNewHotkey('');
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-black/80 backdrop-blur-md p-3 sm:p-6 flex justify-center items-start"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-xl shadow-2xl my-6 overflow-hidden">
        {/* Header + Tabs */}
        <div className="px-4 py-3.5 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-900 border border-slate-800">
            <button
              type="button"
              onClick={() => setTab('palette')}
              className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold transition-colors ${
                tab === 'palette'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/35'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Command className="w-3.5 h-3.5" />
              <span>Quick Jump</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('customize')}
              className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold transition-colors ${
                tab === 'customize'
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/35'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Customize Shortcuts</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-slate-100 border border-slate-800"
            title="Close (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* TAB 1: QUICK JUMP PALETTE */}
        {tab === 'palette' && (
          <div className="p-4 space-y-3">
            <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl bg-slate-950 border border-slate-800 focus-within:border-amber-500/50">
              <Search className="w-4 h-4 text-slate-500 shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setSelectedIdx(i => Math.min(paletteItems.length - 1, i + 1));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setSelectedIdx(i => Math.max(0, i - 1));
                  } else if (e.key === 'Enter' && paletteItems[selectedIdx]) {
                    e.preventDefault();
                    const picked = paletteItems[selectedIdx];
                    onExecute({ target: picked.target, roadmapPlanId: picked.roadmapPlanId });
                    onClose();
                  }
                }}
                placeholder="Jump to Daily Review, Daily Plan, Roadmaps, Checklist..."
                className="flex-1 bg-transparent text-sm text-slate-100 placeholder-slate-500 focus:outline-none"
              />
              <kbd className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 font-mono text-[10px] text-slate-400">
                ESC
              </kbd>
            </div>

            <div className="max-h-[55vh] overflow-y-auto space-y-1">
              {paletteItems.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  No matching views or shortcuts.
                </div>
              ) : (
                paletteItems.map((item, idx) => {
                  const active = idx === selectedIdx;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onMouseEnter={() => setSelectedIdx(idx)}
                      onClick={() => {
                        onExecute({ target: item.target, roadmapPlanId: item.roadmapPlanId });
                        onClose();
                      }}
                      className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-left transition-colors ${
                        active
                          ? 'bg-amber-500/15 border border-amber-500/35 text-amber-200'
                          : 'bg-transparent border border-transparent text-slate-200 hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="flex items-center space-x-2.5 min-w-0">
                        {item.target === 'swap_plan_review' ? (
                          <ArrowLeftRight className="w-4 h-4 text-amber-400 shrink-0" />
                        ) : (
                          <Zap className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-bold truncate">{item.label}</div>
                          <div className="text-[10px] text-slate-500">{item.subtitle}</div>
                        </div>
                      </div>
                      <div className="flex items-center space-x-2 shrink-0">
                        {item.hotkey && (
                          <kbd className="px-2 py-0.5 rounded-lg bg-slate-950 border border-slate-700 font-mono text-[10px] font-bold text-slate-300">
                            {formatHotkeyLabel(item.hotkey)}
                          </kbd>
                        )}
                        {active && <CornerDownLeft className="w-3.5 h-3.5 text-amber-400" />}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* TAB 2: CUSTOMIZE MODULAR SHORTCUTS */}
        {tab === 'customize' && (
          <div className="p-4 space-y-4 max-h-[75vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-slate-400">
                Pin shortcuts to your quick-access bar, reorder them, or press <strong className="text-slate-200">Set Key</strong> to bind any modifier hotkey (e.g. <kbd className="px-1 py-0.5 rounded bg-slate-950 border border-slate-800 font-mono text-[10px]">⌥S</kbd>).
              </p>
              <button
                type="button"
                onClick={resetCustomShortcuts}
                className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 text-slate-400 hover:text-slate-200 border border-slate-800 text-[11px] font-bold shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            </div>

            {/* Existing Shortcuts */}
            <div className="space-y-2">
              {customShortcuts.map((sc, idx) => {
                const isRec = recordingId === sc.id;
                return (
                  <div
                    key={sc.id}
                    className="flex flex-wrap items-center gap-2 p-2.5 rounded-2xl bg-slate-950/90 border border-slate-800"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        saveCustomShortcuts(
                          customShortcuts.map(item =>
                            item.id === sc.id ? { ...item, pinned: !item.pinned } : item
                          )
                        )
                      }
                      title={sc.pinned ? 'Unpin from Quick Bar' : 'Pin to Quick Bar'}
                      className={`p-1.5 rounded-lg border transition-colors shrink-0 ${
                        sc.pinned
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                          : 'bg-slate-900 text-slate-500 border-slate-800 hover:text-slate-200'
                      }`}
                    >
                      {sc.pinned ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
                    </button>

                    <input
                      type="text"
                      value={sc.label}
                      onChange={e =>
                        saveCustomShortcuts(
                          customShortcuts.map(item =>
                            item.id === sc.id ? { ...item, label: e.target.value } : item
                          )
                        )
                      }
                      className="flex-1 min-w-[120px] bg-transparent text-xs font-bold text-slate-100 focus:outline-none focus:bg-slate-900 rounded-lg px-2 py-1"
                    />

                    <button
                      type="button"
                      onClick={() => {
                        setRecordingNewKey(false);
                        setRecordingId(isRec ? null : sc.id);
                      }}
                      className={`inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg border font-mono text-[11px] font-bold transition-colors shrink-0 ${
                        isRec
                          ? 'bg-rose-500/20 text-rose-200 border-rose-500/50 animate-pulse'
                          : sc.hotkey
                          ? 'bg-slate-900 text-cyan-300 border-slate-700 hover:border-cyan-500/45'
                          : 'bg-slate-900 text-slate-500 border-slate-800 hover:text-slate-200'
                      }`}
                      title="Click then press a key combo like Option+R or Alt+S (Esc to cancel)"
                    >
                      <Keyboard className="w-3 h-3" />
                      <span>
                        {isRec ? 'Press keys…' : sc.hotkey ? formatHotkeyLabel(sc.hotkey) : 'Set Key'}
                      </span>
                    </button>

                    {sc.hotkey && !isRec && (
                      <button
                        type="button"
                        onClick={() =>
                          saveCustomShortcuts(
                            customShortcuts.map(item =>
                              item.id === sc.id ? { ...item, hotkey: undefined } : item
                            )
                          )
                        }
                        title="Clear keybind"
                        className="p-1 text-slate-600 hover:text-slate-300"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleMoveShortcut(idx, -1)}
                        disabled={idx === 0}
                        className="p-1 text-slate-500 hover:text-slate-200 disabled:opacity-25"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveShortcut(idx, 1)}
                        disabled={idx === customShortcuts.length - 1}
                        className="p-1 text-slate-500 hover:text-slate-200 disabled:opacity-25"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          saveCustomShortcuts(customShortcuts.filter(item => item.id !== sc.id))
                        }
                        title="Delete shortcut"
                        className="p-1 text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Add New Custom Shortcut */}
            <form
              onSubmit={handleAddShortcut}
              className="p-3.5 rounded-2xl bg-slate-950 border border-dashed border-slate-700 space-y-2.5"
            >
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-amber-400">
                + Add Custom Shortcut
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={newTarget}
                  onChange={e => setNewTarget(e.target.value as ShortcutTargetKind)}
                  className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs font-semibold text-slate-200 focus:outline-none"
                >
                  {SHORTCUT_TARGET_OPTIONS.map(opt => (
                    <option key={opt.target} value={opt.target} className="bg-slate-950">
                      {opt.group}: {opt.defaultLabel}
                    </option>
                  ))}
                </select>

                {newTarget === 'roadmap_plan' ? (
                  <select
                    value={newRoadmapId || activeRoadmaps[0]?.id || ''}
                    onChange={e => setNewRoadmapId(e.target.value)}
                    className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs font-semibold text-amber-200 focus:outline-none"
                  >
                    {activeRoadmaps.map(rm => (
                      <option key={rm.id} value={rm.id} className="bg-slate-950">
                        {rm.title || 'Untitled Roadmap'}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={newLabel}
                    onChange={e => setNewLabel(e.target.value)}
                    placeholder="Custom label (optional)..."
                    className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRecordingId(null);
                    setRecordingNewKey(v => !v);
                  }}
                  className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl border font-mono text-xs font-bold ${
                    recordingNewKey
                      ? 'bg-rose-500/20 text-rose-200 border-rose-500/50 animate-pulse'
                      : 'bg-slate-900 text-cyan-300 border-slate-800 hover:border-cyan-500/40'
                  }`}
                >
                  <Keyboard className="w-3.5 h-3.5" />
                  <span>
                    {recordingNewKey
                      ? 'Press modifier + key…'
                      : newHotkey
                      ? `Key: ${formatHotkeyLabel(newHotkey)}`
                      : 'Bind Keyboard Key (Optional)'}
                  </span>
                </button>

                <button
                  type="submit"
                  className="inline-flex items-center space-x-1 px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add &amp; Pin</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
