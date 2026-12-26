import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Manages a transient UI feedback message with automatic cancellation of previous
 * timers on rapid re-triggers and guaranteed clearTimeout cleanup on unmount.
 */
export function useTransientMessage<T = string>(initialValue: T | null = null) {
  const [message, setMessage] = useState<T | null>(initialValue);
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const showMessage = useCallback(
    (next: T | null, durationMs?: number) => {
      clearTimer();
      setMessage(next);
      if (next !== null && typeof durationMs === 'number' && durationMs > 0) {
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          setMessage(null);
        }, durationMs);
      }
    },
    [clearTimer]
  );

  const clearMessage = useCallback(() => {
    clearTimer();
    setMessage(null);
  }, [clearTimer]);

  useEffect(() => {
    return () => {
      clearTimer();
    };
  }, [clearTimer]);

  return [message, showMessage, clearMessage] as const;
}
