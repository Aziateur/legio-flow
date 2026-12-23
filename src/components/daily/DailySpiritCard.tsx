import React, { useEffect, useRef } from 'react';
import { useStorage } from '../../context/StorageContext';
import { useRetractable } from '../../lib/useRetractable';
import { RetractButton } from '../common/RetractButton';
import { DictateButton, ReadAloudButton, VoiceLangToggle } from '../common/VoiceControls';

interface DailySpiritCardProps {
  selectedDate: string;
}

export const DailySpiritCard: React.FC<DailySpiritCardProps> = ({ selectedDate }) => {
  const { getEntryForDate, saveDailyEntry } = useStorage();
  const entry = getEntryForDate(selectedDate);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const value = entry.daySpirit || '';
  const [isRetracted, toggleRetracted] = useRetractable('daily_spirit_card', false);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value, selectedDate]);

  const buildDailySpeechText = () => {
    const parts: string[] = [];
    parts.push(`Daily plan for ${selectedDate}.`);
    if (value.trim()) {
      parts.push(`Goal and spirit of the day: ${value.trim()}.`);
    }
    const priorities = (entry.priorityItems || []).filter(p => p.text?.trim());
    if (priorities.length > 0) {
      parts.push('Day mission priorities:');
      priorities.forEach((p, idx) => {
        parts.push(`Priority ${idx + 1}: ${p.text.trim()}${p.completed ? ' (done)' : ''}.`);
      });
    } else if (entry.planNotes?.trim()) {
      parts.push(`Day mission: ${entry.planNotes.trim()}.`);
    }
    return parts.join(' ');
  };

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-4 sm:p-5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer select-none"
          onClick={toggleRetracted}
        >
          <span className="text-xs font-extrabold uppercase tracking-wider text-amber-400 shrink-0">
            GOAL / SPIRIT OF THE DAY
          </span>
          {isRetracted && value.trim() && (
            <span className="text-xs text-slate-300 truncate">— {value.trim()}</span>
          )}
        </div>
        <div className="flex items-center space-x-1.5">
          {!isRetracted && (
            <>
              <DictateButton
                size="xs"
                label="Dictate"
                title="Speak your Goal / Spirit of the Day"
                onTranscript={text =>
                  saveDailyEntry(selectedDate, {
                    daySpirit: value.trim() ? `${value.trim()} ${text}` : text
                  })
                }
              />
              <ReadAloudButton
                size="xs"
                label="Listen Day"
                getText={buildDailySpeechText}
                title="Read today's Goal / Spirit and Mission Priorities aloud"
              />
              <VoiceLangToggle />
            </>
          )}
          <RetractButton
            isRetracted={isRetracted}
            onToggle={toggleRetracted}
            label="Goal / Spirit of the Day"
            compact
          />
        </div>
      </div>
      {!isRetracted && (
        <textarea
          ref={textareaRef}
          rows={1}
          value={value}
          onChange={(e) => saveDailyEntry(selectedDate, { daySpirit: e.target.value })}
          placeholder="What's today's goal or spirit? (e.g., do every vital system while recovering, fix sleep, finish one key task...)"
          className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500/50 rounded-2xl px-4 py-3 text-sm sm:text-base font-medium text-slate-100 placeholder-slate-600 focus:outline-none resize-none overflow-hidden transition-colors"
        />
      )}
    </div>
  );
};
