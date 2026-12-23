import { useCallback, useState } from 'react';

/**
 * Persistent retract/collapse state backed by localStorage (safe in private/quota-limited browsers).
 */
export function useRetractable(storageKey: string, defaultRetracted = false) {
  const fullKey = `legio_retract_${storageKey}`;
  const [isRetracted, setIsRetracted] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(fullKey);
      if (saved === null) return defaultRetracted;
      return saved === 'true';
    } catch {
      return defaultRetracted;
    }
  });

  const setRetracted = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      setIsRetracted((prev) => {
        const value = typeof next === 'function' ? next(prev) : next;
        try {
          localStorage.setItem(fullKey, String(value));
        } catch {
          // ignore storage quota / privacy mode restrictions
        }
        return value;
      });
    },
    [fullKey]
  );

  const toggle = useCallback(() => {
    setRetracted((prev) => !prev);
  }, [setRetracted]);

  return [isRetracted, toggle, setRetracted] as const;
}
