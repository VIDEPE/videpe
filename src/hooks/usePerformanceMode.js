import { useState, useEffect, useRef } from 'react';
import { COLUMN_BREAKPOINT } from '@/components/SplitPane';

// Same breakpoint where the panels stack vertically — below it, assume a small, low-power device
const NARROW_QUERY = `(max-width: ${COLUMN_BREAKPOINT - 1}px)`;

/**
 * Performance mode for the imaging viewer: renders at CSS-pixel resolution instead of the
 * screen's full device-pixel density (NiiVue's setHighResolutionCapable). On a 2× screen that's
 * 4× fewer pixels, which matters most for 3D volume rendering, whose cost grows with pixel count.
 *
 * Turns itself on when the window becomes narrow (or loads narrow), and back to its previous
 * state when it widens again — unless the user toggled it in the meantime, then their choice wins.
 *
 * @param {Object} params
 * @param {React.RefObject} params.nvRef - the imaging viewer's NiiVue instance.
 * @returns {Object}
 *   - `isPerformanceMode` (boolean)
 *   - `handlePerformanceModeToggle` (Function) — the user's manual on/off toggle.
 */
export function usePerformanceMode({ nvRef }) {
  const [isPerformanceMode, setIsPerformanceMode] = useState(
    () => window.matchMedia(NARROW_QUERY).matches
  );
  // The state to go back to on widening, set when narrowing auto-enabled it.
  // null = nothing to restore (never auto-enabled, or the user toggled since).
  const restoreOnWideRef = useRef(isPerformanceMode ? false : null);

  // Re-subscribes on every change so the handler sees the current state when narrowing
  useEffect(() => {
    const mq = window.matchMedia(NARROW_QUERY);
    const handler = (e) => {
      if (e.matches) {
        restoreOnWideRef.current = isPerformanceMode;
        setIsPerformanceMode(true);
      } else if (restoreOnWideRef.current !== null) {
        setIsPerformanceMode(restoreOnWideRef.current);
        restoreOnWideRef.current = null;
      }
    };
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [isPerformanceMode]);

  // nv is long-lived and outlives this component, so sync on mount as well as on change
  useEffect(() => {
    nvRef.current?.setHighResolutionCapable(!isPerformanceMode);
  }, [nvRef, isPerformanceMode]);

  const handlePerformanceModeToggle = () => {
    restoreOnWideRef.current = null; // the user's choice wins over the next auto-restore
    setIsPerformanceMode((prev) => !prev);
  };

  return { isPerformanceMode, handlePerformanceModeToggle };
}
