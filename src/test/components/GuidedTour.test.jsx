import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GuidedTour } from '@/components/GuidedTour';

afterEach(() => {
  vi.restoreAllMocks();
});

const renderTour = (onClose = vi.fn(), demoKey = 'eeg') => {
  const onExpandLayer = vi.fn();
  render(
    <>
      <div data-tour="eeg-signals" />
      <div data-tour="timeline" />
      <div data-tour="eeg-maps" />
      <div data-tour="eeg-tools" />
      <div data-tour="eeg-channel-count" />
      <div data-tour="eeg-amplitude" />
      <div data-tour="eeg-time-step" />
      <div data-tour="eeg-window-size" />
      <div data-tour="nii-view-controls" />
      <div data-tour="layer-controls" />
      <button data-tour="layer-toggle" aria-expanded="false" onClick={onExpandLayer} />
      <button data-tour="save-scene" />
      <div data-tour="drop-files" />
      <GuidedTour demoKey={demoKey} onClose={onClose} />
    </>
  );
  return { onClose, onExpandLayer };
};

describe('GuidedTour', () => {
  it('navigates forward and back through the feature descriptions', () => {
    renderTour();

    expect(screen.getByRole('heading', { name: 'Explore the EEG recording' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('heading', { name: 'Move through time' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(screen.getByRole('heading', { name: 'Explore the EEG recording' })).toBeInTheDocument();
  });

  it('closes when skipped', () => {
    const { onClose } = renderTour();

    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes with Escape', () => {
    const { onClose } = renderTour();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('finishes after the final step', () => {
    const { onClose } = renderTour();

    for (let step = 0; step < 11; step += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    }

    expect(screen.getByRole('heading', { name: 'Drop files or a whole folder' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('opens the first image layer before describing its controls', () => {
    const { onExpandLayer } = renderTour();
    for (let step = 0; step < 8; step += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    }

    expect(screen.getByRole('heading', { name: 'Choose your neuroimaging view' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(onExpandLayer).toHaveBeenCalledOnce();
    expect(screen.getByRole('heading', { name: 'Adjust the imaging layers' })).toBeInTheDocument();
  });

  it('has separate stops for channel count, amplitude, time step, and window length', () => {
    renderTour();
    for (let step = 0; step < 2; step += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    }

    expect(screen.getByRole('heading', { name: 'Adjust the amplitude range' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('heading', { name: 'Set the time step' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('heading', { name: 'Set the visible window length' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('heading', { name: 'Customize your analysis' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('heading', { name: 'Choose how many channels to show' })).toBeInTheDocument();
  });

  it('explains scene saving and dropping files or folders in separate stops', () => {
    renderTour();
    for (let step = 0; step < 10; step += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    }

    expect(screen.getByRole('heading', { name: 'Save a scene' })).toBeInTheDocument();
    expect(screen.getByText(/disabled for this demo/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('heading', { name: 'Drop files or a whole folder' })).toBeInTheDocument();
    expect(screen.getByText(/individual supported files or an entire folder/i)).toBeInTheDocument();
  });

  it('describes the iEEG matrix at the corresponding tour stop', () => {
    renderTour(vi.fn(), 'ieeg');
    expect(screen.getByRole('heading', { name: 'Explore the iEEG recording' })).toBeInTheDocument();

    for (let step = 0; step < 7; step += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    }

    expect(screen.getByRole('heading', { name: 'See iEEG activity in a matrix' })).toBeInTheDocument();
    expect(screen.getByText(/color-coded electrode matrix/i)).toBeInTheDocument();
  });

  it('keeps the bubble and navigation controls inside a short viewport', () => {
    const originalWidth = window.innerWidth;
    const originalHeight = window.innerHeight;
    window.innerWidth = 320;
    window.innerHeight = 300;

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function getRect() {
      if (this.hasAttribute('data-tour')) {
        return {
          top: 260,
          right: 220,
          bottom: 290,
          left: 100,
          width: 120,
          height: 30,
        };
      }
      if (this.getAttribute('role') === 'dialog') {
        return {
          top: 0,
          right: 240,
          bottom: 100,
          left: 16,
          width: 224,
          height: 100,
        };
      }
      return { top: 0, right: 0, bottom: 0, left: 0, width: 0, height: 0 };
    });

    renderTour();
    const dialog = screen.getByRole('dialog');
    const bubbleTop = Number.parseFloat(dialog.style.top);
    const bubbleHeight = dialog.getBoundingClientRect().height;

    expect(bubbleTop).toBeGreaterThanOrEqual(16);
    expect(bubbleTop + bubbleHeight).toBeLessThanOrEqual(300 - 16);

    window.innerWidth = originalWidth;
    window.innerHeight = originalHeight;
  });

  it('places the neuroimaging bubble beside, rather than over, its control column', () => {
    const originalWidth = window.innerWidth;
    const originalHeight = window.innerHeight;
    window.innerWidth = 1024;
    window.innerHeight = 768;

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function getRect() {
      if (this.hasAttribute('data-tour') === true) {
        if (this.dataset.tour === 'nii-view-controls') {
          return {
            top: 120,
            right: 1008,
            bottom: 520,
            left: 958,
            width: 50,
            height: 400,
          };
        }
        return {
          top: 20,
          right: 120,
          bottom: 80,
          left: 20,
          width: 100,
          height: 60,
        };
      }
      if (this.getAttribute('role') === 'dialog') {
        return {
          top: 0,
          right: 360,
          bottom: 180,
          left: 0,
          width: 360,
          height: 180,
        };
      }
      return { top: 0, right: 0, bottom: 0, left: 0, width: 0, height: 0 };
    });

    renderTour();
    for (let step = 0; step < 8; step += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    }

    const dialog = screen.getByRole('dialog');
    const bubbleLeft = Number.parseFloat(dialog.style.left);
    const bubbleTop = Number.parseFloat(dialog.style.top);
    const bubbleWidth = dialog.getBoundingClientRect().width;
    const bubbleHeight = dialog.getBoundingClientRect().height;

    expect(bubbleLeft + bubbleWidth).toBeLessThan(958);
    expect(bubbleTop).toBeGreaterThanOrEqual(16);
    expect(bubbleTop + bubbleHeight).toBeLessThanOrEqual(768 - 16);

    window.innerWidth = originalWidth;
    window.innerHeight = originalHeight;
  });
});
