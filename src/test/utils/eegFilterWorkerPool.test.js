import { afterEach, describe, expect, it, vi } from 'vitest';
import { filterRowsInWorkers } from '@/utils/eegFilterWorkerPool';
import { filterRowSamples } from '@/utils/eegFilterWorkerUtils';
import { applyMontageRowFilter, getTukeyWindow } from '@/utils/eegFilters';
import { filterMontageRows } from '@/utils/eegViewerUtils';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('filterRowsInWorkers', () => {
  it('assembles rows in input order when workers finish out of order', async () => {
    const completionOrder = [];

    class FakeWorker {
      postMessage(message) {
        const samples = new Float64Array(message.samples);
        const delay = message.rowIndex === 0 ? 20 : 0;
        setTimeout(() => {
          completionOrder.push(message.rowIndex);
          this.onmessage({
            data: {
              type: 'result',
              rowIndex: message.rowIndex,
              rowId: message.rowId,
              samples,
            },
          });
        }, delay);
      }

      terminate() {}
    }

    vi.stubGlobal('Worker', FakeWorker);
    vi.stubGlobal('navigator', { hardwareConcurrency: 3 });

    const jobs = [0, 1, 2].map((index) => ({
      index,
      row: { id: `row-${index}` },
    }));
    const result = await filterRowsInWorkers(jobs, ({ index }) => [index], 100);

    expect(completionOrder).not.toEqual([0, 1, 2]);
    expect([...result.keys()]).toEqual([0, 1, 2]);
    expect([...result.values()].map((samples) => samples[0])).toEqual([0, 1, 2]);
  });

  it('keeps filtered samples associated with their display rows', async () => {
    class FakeWorker {
      postMessage(message) {
        const samples = new Float64Array(message.samples);
        const delay = message.rowIndex === 0 ? 20 : 0;
        setTimeout(() => {
          this.onmessage({
            data: {
              type: 'result',
              rowIndex: message.rowIndex,
              rowId: message.rowId,
              samples,
            },
          });
        }, delay);
      }

      terminate() {}
    }

    vi.stubGlobal('Worker', FakeWorker);
    vi.stubGlobal('navigator', { hardwareConcurrency: 3 });

    const channels = [Float32Array.from([11, 12]), Float32Array.from([21, 22])];
    const rows = [
      {
        id: 'later-result',
        channelIndex: 0,
        referenceIndex: null,
        referenceMode: null,
        highPass: 1,
        lowPass: null,
        notch: null,
      },
      {
        id: 'earlier-result',
        channelIndex: 1,
        referenceIndex: null,
        referenceMode: null,
        highPass: 1,
        lowPass: null,
        notch: null,
      },
    ];

    const result = await filterMontageRows(channels, rows, null, 100);

    expect([...result.keys()]).toEqual(['later-result', 'earlier-result']);
    expect(Array.from(result.get('later-result'))).toEqual([11, 12]);
    expect(Array.from(result.get('earlier-result'))).toEqual([21, 22]);
  });

  it('terminates active workers and rejects when the run is aborted', async () => {
    let workerTerminated = false;

    class IdleWorker {
      postMessage() {}

      terminate() {
        workerTerminated = true;
      }
    }

    vi.stubGlobal('Worker', IdleWorker);
    const controller = new AbortController();
    const promise = filterRowsInWorkers([{ index: 0, row: { id: 'row-0' } }], () => [1], 100, {
      signal: controller.signal,
    });
    controller.abort();

    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(workerTerminated).toBe(true);
  });
});

describe('filterRowSamples', () => {
  it('matches the existing row filter, including its edge window', () => {
    const fs = 100;
    const samples = Float64Array.from(
      { length: 5 * fs },
      (_, index) => 10 + Math.sin((2 * Math.PI * index) / fs)
    );
    const row = { highPass: 0.5, lowPass: null, notch: null };
    const expected = applyMontageRowFilter(
      samples,
      row,
      fs,
      getTukeyWindow(samples.length + fs, 0.1)
    );

    expect(Array.from(filterRowSamples(samples, row, fs))).toEqual(expected);
  });
});
