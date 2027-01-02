import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// Tour steps: each entry identifies the UI element to highlight with `target`,
// and provides the title and description displayed in the information bubble.
// Use `openLayerControls` when the next step needs a collapsed panel opened first.
const getTourSteps = (isIeeg) => [
  {
    target: '[data-tour="eeg-signals"]',
    title: isIeeg ? 'Explore the iEEG recording' : 'Explore the EEG recording',
    description: isIeeg
      ? 'The iEEG recording appears as intracranial channel traces. Scroll through channels and click a trace to inspect a timepoint.'
      : 'The EEG panel shows the scalp recording as channel traces. Scroll through channels and click a trace to inspect a timepoint.',
  },
  {
    target: '[data-tour="timeline"]',
    title: 'Move through time',
    description:
      'Drag the timeline to move through the recording. Drag the ends of the highlighted window to change how much time is shown.',
  },
  {
    target: '[data-tour="eeg-amplitude"]',
    title: 'Adjust the amplitude range',
    description:
      'Change the range in microvolts to zoom the traces vertically. A larger range zooms out; a smaller range zooms in.',
  },
  {
    target: '[data-tour="eeg-time-step"]',
    title: 'Set the time step',
    description:
      'Choose how many seconds the backward and forward buttons move through the recording.',
  },
  {
    target: '[data-tour="eeg-window-size"]',
    title: 'Set the visible window length',
    description:
      'Choose how many seconds of the recording are shown at once. Increase or decrease the window to see more or less time.',
  },
  {
    target: '[data-tour="eeg-tools"]',
    title: 'Customize your analysis',
    description:
      'Use Filters to apply low-pass high-pass or notch filters and Montage to configure channel references. You can also choose a montage template.',
  },
  {
    target: '[data-tour="eeg-channel-count"]',
    title: 'Choose how many channels to show',
    description:
      'Use the number field and arrows to control how many channels are visible at once. The button below stacks the traces together.',
  },
  {
    target: '[data-tour="eeg-maps"]',
    title: isIeeg ? 'See iEEG activity in a matrix' : 'Open maps and source imaging',
    description: isIeeg
      ? "These controls open an iEEG topography displayed as a color-coded electrode matrix or render electrodes in 3D space."
      : 'These controls open an EEG topography, render electrodes in 3D space, or compute Electrical Source Imaging when the required data are available.',
  },
  {
    target: '[data-tour="nii-view-controls"]',
    placement: 'left',
    title: 'Choose your neuroimaging view',
    description:
      'Switch between axial, coronal, sagittal, and 3D views. Change radiological/neurological display convention, use the 3D clip plane, or enable performance mode for lower-resolution, smoother rendering.',
  },
  {
    target: '[data-tour="layer-controls"]',
    title: 'Adjust the imaging layers',
    description:
      'The T1 layer menu is open. Drag its handle to reorder image layers; adjust opacity, intensity thresholds, and colormap here. The other layers have their own display settings.',
    openLayerControls: true,
  },
  {
    target: '[data-tour="save-scene"]',
    title: 'Save a scene',
    description:
      'Save a reusable scene with your files and display settings. Demo files are bundled with VIDEPE, so Save Scene is disabled for this demo; it becomes available after loading your own files.',
  },
  {
    target: '[data-tour="drop-files"]',
    title: 'Drop files or a whole folder',
    description:
      'Drag individual supported files or an entire folder onto a drop zone. VIDEPE expands dropped folders and routes supported files to the right viewer. The initial empty view also lets you choose a folder from its browse zone.',
  },
];

// Bubble width used by the positioning calculations.
// On small screens it is capped to the viewport width minus 32 px.
// The height is measured from the rendered bubble because descriptions vary
// in length and can wrap across several lines.
const CARD_WIDTH = 360;
const CARD_HEIGHT_FALLBACK = 280;
const SCREEN_MARGIN = 16;
// Minimum distance in pixels between the highlighted element and the bubble.
const TARGET_GAP = 12;

export const GuidedTour = ({ demoKey = 'eeg', onClose }) => {
  // iEEG and EEG demos share the same tour structure, with text selected
  // dynamically for the recording-specific steps.
  const steps = getTourSteps(demoKey === 'ieeg');
  const [stepIndex, setStepIndex] = useState(0);
  // Stores the target element's viewport bounds. The bubble and highlight
  // positions are both calculated from these values.
  const [targetRect, setTargetRect] = useState(null);
  const [cardHeight, setCardHeight] = useState(CARD_HEIGHT_FALLBACK);
  const dialogRef = useRef(null);
  const step = steps[stepIndex];

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;

    const updateCardHeight = () => {
      const measuredHeight = dialog.getBoundingClientRect().height;
      if (measuredHeight > 0) setCardHeight(measuredHeight);
    };

    updateCardHeight();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateCardHeight);
      observer.observe(dialog);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', updateCardHeight);
    return () => window.removeEventListener('resize', updateCardHeight);
  }, [stepIndex]);

  // Re-measure the current target to keep the highlight and bubble aligned
  // after scrolling or resizing the window.
  const updatePosition = useCallback(() => {
    const target = document.querySelector(step.target);
    if (!target) {
      setTargetRect(null);
      return;
    }

    const rect = target.getBoundingClientRect();
    setTargetRect({
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      left: rect.left,
      width: rect.width,
      height: rect.height,
    });
  }, [step.target]);

  useLayoutEffect(() => {
    const target = document.querySelector(step.target);
    // Bring the target into view when changing steps.
    target?.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    // Measure immediately and once more after scrolling settles.
    const frameId = window.requestAnimationFrame(updatePosition);
    const settledFrameId = window.setTimeout(updatePosition, 250);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(settledFrameId);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [step.target, updatePosition]);

  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // Bubble width and horizontal position.
  // The bubble is capped to the viewport and clamped 16 px from each edge.
  const cardWidth = Math.min(CARD_WIDTH, Math.max(0, window.innerWidth - 32));
  // Clamp coordinates to the viewport while reserving SCREEN_MARGIN on every side.
  // This prevents the bubble edges or navigation buttons from falling outside the screen.
  const clampLeft = (left) =>
    Math.max(SCREEN_MARGIN, Math.min(left, window.innerWidth - cardWidth - SCREEN_MARGIN));
  const clampTop = (top) =>
    Math.max(SCREEN_MARGIN, Math.min(top, window.innerHeight - cardHeight - SCREEN_MARGIN));

  // Calculate a fallback position at the center of the target.
  // Subtracting half of the bubble dimension moves the bubble's left/top edge
  // so that the bubble center aligns with the target center.
  const centeredTop = clampTop(
    targetRect
      ? targetRect.top + targetRect.height / 2 - cardHeight / 2
      : (window.innerHeight - cardHeight) / 2
  );
  const centeredLeft = clampLeft(
    targetRect
      ? targetRect.left + targetRect.width / 2 - cardWidth / 2
      : (window.innerWidth - cardWidth) / 2
  );

  let cardLeft = centeredLeft;
  let cardTop = centeredTop;

  if (targetRect) {
    const candidates =
      step.placement === 'left'
        ? [
            { left: targetRect.left - cardWidth - TARGET_GAP, top: centeredTop },
            { left: targetRect.right + TARGET_GAP, top: centeredTop },
            { left: centeredLeft, top: targetRect.top - cardHeight - TARGET_GAP },
            { left: centeredLeft, top: targetRect.bottom + TARGET_GAP },
          ]
        : [
            { left: centeredLeft, top: targetRect.bottom + TARGET_GAP },
            { left: centeredLeft, top: targetRect.top - cardHeight - TARGET_GAP },
            { left: targetRect.left - cardWidth - TARGET_GAP, top: centeredTop },
            { left: targetRect.right + TARGET_GAP, top: centeredTop },
          ];

    const placed = candidates.find(({ left, top }) => {
      const clampedLeft = clampLeft(left);
      const clampedTop = clampTop(top);
      const overlapsTarget =
        clampedLeft < targetRect.right + 5 &&
        clampedLeft + cardWidth > targetRect.left - 5 &&
        clampedTop < targetRect.bottom + 5 &&
        clampedTop + cardHeight > targetRect.top - 5;
      return (
        clampedLeft >= SCREEN_MARGIN &&
        clampedTop >= SCREEN_MARGIN &&
        clampedLeft + cardWidth <= window.innerWidth - SCREEN_MARGIN &&
        clampedTop + cardHeight <= window.innerHeight - SCREEN_MARGIN &&
        !overlapsTarget
      );
    });

    if (placed) {
      cardLeft = clampLeft(placed.left);
      cardTop = clampTop(placed.top);
    } else {
      cardLeft = centeredLeft;
      cardTop = clampTop(centeredTop);
    }
  }

  const next = () => {
    if (stepIndex === steps.length - 1) {
      onClose();
    } else {
      // Before advancing to the layer-controls step, open that panel when needed.
      if (steps[stepIndex + 1].openLayerControls) {
        const layerToggle = document.querySelector('[data-tour="layer-toggle"]');
        if (layerToggle?.getAttribute('aria-expanded') !== 'true') layerToggle?.click();
      }
      setStepIndex((current) => current + 1);
    }
  };

  return createPortal(
    // Full-screen overlay: captures visual attention and allows the tour
    // bubble and target highlight to be fixed relative to the viewport.
    <div className="fixed inset-0 z-[100]">
      {targetRect && (
        // Highlight border: 5 px larger on every side than the target element.
        <div
          aria-hidden="true"
          className="pointer-events-none fixed rounded-md border-2 border-primary shadow-[0_0_0_9999px_rgba(0,0,0,0.55)]"
          style={{
            left: targetRect.left - 5,
            top: targetRect.top - 5,
            width: targetRect.width + 10,
            height: targetRect.height + 10,
          }}
        />
      )}
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="guided-tour-title"
        aria-describedby="guided-tour-description"
        tabIndex={-1}
        className="fixed w-[min(360px,calc(100vw-32px))] overflow-y-auto rounded-xl border border-border bg-background p-4 text-foreground shadow-[var(--c-shadow)] outline-none"
        style={{
          left: cardLeft,
          top: cardTop,
          maxHeight: `calc(100vh - ${SCREEN_MARGIN * 2}px)`,
        }}
      >
        {/* Bubble header: step number and Skip control. */}
        <div className="mb-2 flex items-center justify-between gap-3">
          <p className="text-xs font-medium text-foreground/70">
            Feature tour - {stepIndex + 1} of {steps.length}
          </p>
          <button type="button" className="button button-neutral" onClick={onClose}>
            Skip
          </button>
        </div>
        <h2 id="guided-tour-title" className="mb-2">
          {step.title}
        </h2>
        <p id="guided-tour-description" className="text-sm leading-relaxed">
          {step.description}
        </p>
        {/* Bubble navigation: Previous, and Next or Finish on the last step. */}
        <div className="mt-4 flex items-center justify-between">
          <button
            type="button"
            className="button button-neutral"
            onClick={() => setStepIndex((current) => Math.max(0, current - 1))}
            disabled={stepIndex === 0}
          >
            Previous
          </button>
          <button type="button" className="button" onClick={next}>
            {stepIndex === steps.length - 1 ? 'Finish' : 'Next'}
          </button>
        </div>
      </section>
    </div>,
    document.body
  );
};
