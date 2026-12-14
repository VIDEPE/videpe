import { getTukeyWindow, applyMontageRowFilter } from './eegFilters';

let cachedWindowLength = 0;
let cachedSampleRate = 0;
let cachedWindow;

export function filterRowSamples(samples, row, fs) {
  const hasFilter = row.highPass !== null || row.lowPass !== null || row.notch !== null;
  let window;

  if (hasFilter) {
    const windowLength = samples.length + fs;
    if (cachedWindowLength !== windowLength || cachedSampleRate !== fs) {
      cachedWindow = getTukeyWindow(windowLength, 0.1);
      cachedWindowLength = windowLength;
      cachedSampleRate = fs;
    }
    window = cachedWindow;
  }

  return Float64Array.from(applyMontageRowFilter(samples, row, fs, window));
}
