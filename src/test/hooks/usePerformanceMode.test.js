import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { usePerformanceMode } from '@/hooks/usePerformanceMode';

// Controllable matchMedia stand-in: `isNarrow` decides the initial match, and setNarrow()
// fires the 'change' event the hook listens to — mimicking the window crossing the breakpoint.
function mockMatchMedia(isNarrow) {
  const listeners = new Set();
  const mq = {
    matches: isNarrow,
    addEventListener: vi.fn((_type, cb) => listeners.add(cb)),
    removeEventListener: vi.fn((_type, cb) => listeners.delete(cb)),
  };
  window.matchMedia = vi.fn(() => mq);
  const setNarrow = (next) => {
    mq.matches = next;
    act(() => listeners.forEach((cb) => cb({ matches: next })));
  };
  return { mq, listeners, setNarrow };
}

describe('usePerformanceMode', () => {
  const originalMatchMedia = window.matchMedia;
  let nvRef;

  beforeEach(() => {
    nvRef = { current: { setHighResolutionCapable: vi.fn() } };
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it('starts off on a wide window and renders at full resolution', () => {
    mockMatchMedia(false);
    const { result } = renderHook(() => usePerformanceMode({ nvRef }));
    expect(result.current.isPerformanceMode).toBe(false);
    expect(nvRef.current.setHighResolutionCapable).toHaveBeenLastCalledWith(true);
  });

  it('starts on when the window is already narrow', () => {
    mockMatchMedia(true);
    const { result } = renderHook(() => usePerformanceMode({ nvRef }));
    expect(result.current.isPerformanceMode).toBe(true);
    expect(nvRef.current.setHighResolutionCapable).toHaveBeenLastCalledWith(false);
  });

  it('toggles on and off by hand', () => {
    mockMatchMedia(false);
    const { result } = renderHook(() => usePerformanceMode({ nvRef }));
    act(() => result.current.handlePerformanceModeToggle());
    expect(result.current.isPerformanceMode).toBe(true);
    expect(nvRef.current.setHighResolutionCapable).toHaveBeenLastCalledWith(false);
    act(() => result.current.handlePerformanceModeToggle());
    expect(result.current.isPerformanceMode).toBe(false);
    expect(nvRef.current.setHighResolutionCapable).toHaveBeenLastCalledWith(true);
  });

  it('turns on when the window is resized narrow, and back off when it widens again', () => {
    const { setNarrow } = mockMatchMedia(false);
    const { result } = renderHook(() => usePerformanceMode({ nvRef }));
    setNarrow(true);
    expect(result.current.isPerformanceMode).toBe(true);
    expect(nvRef.current.setHighResolutionCapable).toHaveBeenLastCalledWith(false);
    setNarrow(false);
    expect(result.current.isPerformanceMode).toBe(false);
    expect(nvRef.current.setHighResolutionCapable).toHaveBeenLastCalledWith(true);
  });

  it('turns off when a window that loaded narrow is widened', () => {
    const { setNarrow } = mockMatchMedia(true);
    const { result } = renderHook(() => usePerformanceMode({ nvRef }));
    setNarrow(false);
    expect(result.current.isPerformanceMode).toBe(false);
  });

  it('stays on after widening when the user had turned it on before narrowing', () => {
    const { setNarrow } = mockMatchMedia(false);
    const { result } = renderHook(() => usePerformanceMode({ nvRef }));
    act(() => result.current.handlePerformanceModeToggle());
    setNarrow(true);
    setNarrow(false);
    expect(result.current.isPerformanceMode).toBe(true);
  });

  it("keeps the user's own choice made while narrow when the window widens", () => {
    const { setNarrow } = mockMatchMedia(false);
    const { result } = renderHook(() => usePerformanceMode({ nvRef }));
    setNarrow(true);
    // Off, then on again by hand — the final "on" is now the user's choice, not the auto-enable
    act(() => result.current.handlePerformanceModeToggle());
    act(() => result.current.handlePerformanceModeToggle());
    setNarrow(false);
    expect(result.current.isPerformanceMode).toBe(true);
  });

  it('stops listening for window resizes on unmount', () => {
    const { listeners } = mockMatchMedia(false);
    const { unmount } = renderHook(() => usePerformanceMode({ nvRef }));
    expect(listeners.size).toBe(1);
    unmount();
    expect(listeners.size).toBe(0);
  });
});
