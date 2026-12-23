import React from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

interface RetractButtonProps {
  isRetracted: boolean;
  onToggle: () => void;
  label?: string;
  compact?: boolean;
  className?: string;
}

export const RetractButton: React.FC<RetractButtonProps> = ({
  isRetracted,
  onToggle,
  label = 'section',
  compact = false,
  className = ''
}) => {
  const action = isRetracted ? 'Expand' : 'Retract';
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      aria-expanded={!isRetracted}
      aria-label={`${action} ${label}`}
      title={`${action} ${label}`}
      className={`inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 text-slate-300 transition-colors hover:border-slate-700 hover:bg-slate-800 hover:text-slate-100 ${
        compact ? 'px-2 py-1 text-[11px] font-semibold' : 'px-2.5 py-1 text-xs font-semibold'
      } ${className}`}
    >
      {!compact && <span>{action}</span>}
      {isRetracted ? (
        <ChevronDown className="h-3.5 w-3.5" />
      ) : (
        <ChevronUp className="h-3.5 w-3.5" />
      )}
    </button>
  );
};
