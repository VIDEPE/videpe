const MAX_FILTER_WORKERS = 4;

function getWorkerCount(jobCount) {
  const hardwareConcurrency = globalThis.navigator?.hardwareConcurrency ?? 2;
  const availableWorkers = Math.max(1, hardwareConcurrency - 1);
  return Math.min(jobCount, MAX_FILTER_WORKERS, availableWorkers);
}

/**
 * Filters independent display rows in workers. Jobs retain their original row indexes so
 * results can be assembled in display order even when workers finish out of order.
 *
 * @param {{ index: number, row: object }[]} jobs - Rows that have at least one active filter.
 * @param {(job: { index: number, row: object }) => ArrayLike<number>} getSamples - Derives a
 *   row's samples on demand, avoiding copies for queued jobs.
 * @param {number} fs - Sampling frequency in Hz.
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<Map<number, Float64Array>>}
 */
export function filterRowsInWorkers(jobs, getSamples, fs, { signal } = {}) {
  signal?.throwIfAborted();
  if (jobs.length === 0) return Promise.resolve(new Map());

  const resultsByIndex = new Map();
  const workerCount = getWorkerCount(jobs.length);

  return new Promise((resolve, reject) => {
    const workers = [];
    const currentJobs = new Map();
    let nextJob = 0;
    let completedJobs = 0;
    let settled = false;

    function cleanup() {
      signal?.removeEventListener('abort', abort);
      for (const worker of workers) {
        worker.onmessage = null;
        worker.onerror = null;
        worker.terminate();
      }
    }

    function fail(error) {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    }

    function abort() {
      try {
        signal?.throwIfAborted();
      } catch (error) {
        fail(error);
      }
    }

    function finish() {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(new Map(jobs.map(({ index }) => [index, resultsByIndex.get(index)])));
    }

    function dispatch(worker) {
      if (settled) return;
      if (signal?.aborted) {
        abort();
        return;
      }

      const job = jobs[nextJob++];
      if (!job) return;

      try {
        const samples = Float64Array.from(getSamples(job));
        const activeJob = { ...job, samplesLength: samples.length };
        currentJobs.set(worker, activeJob);
        worker.postMessage(
          {
            type: 'filter-row',
            rowIndex: job.index,
            rowId: job.row.id,
            row: {
              highPass: job.row.highPass,
              lowPass: job.row.lowPass,
              notch: job.row.notch,
              notchHarmonics: job.row.notchHarmonics,
            },
            fs,
            samples: samples.buffer,
          },
          [samples.buffer]
        );
      } catch (error) {
        fail(error);
      }
    }

    signal?.addEventListener('abort', abort, { once: true });

    try {
      for (let i = 0; i < workerCount; i++) {
        const worker = new Worker(new URL('../workers/eegFilter.worker.js', import.meta.url), {
          type: 'module',
        });
        workers.push(worker);

        worker.onmessage = ({ data }) => {
          const job = currentJobs.get(worker);
          if (!job || data.rowIndex !== job.index || data.rowId !== job.row.id) {
            fail(new Error('EEG filter worker returned a result for an unexpected row'));
            return;
          }

          if (data.type === 'error') {
            const error = new Error(data.error?.message ?? 'EEG filter worker failed');
            error.name = data.error?.name ?? 'Error';
            fail(error);
            return;
          }
          if (data.type !== 'result' || !data.samples) {
            fail(new Error('EEG filter worker returned an invalid result'));
            return;
          }

          const samples = data.samples instanceof Float64Array ? data.samples : new Float64Array(data.samples);
          if (samples.length !== job.samplesLength) {
            fail(new Error(`EEG filter worker returned an invalid sample count for row ${job.row.id}`));
            return;
          }

          currentJobs.delete(worker);
          resultsByIndex.set(job.index, samples);
          completedJobs++;
          if (completedJobs === jobs.length) finish();
          else dispatch(worker);
        };

        worker.onerror = (event) => {
          event.preventDefault();
          fail(event.error ?? new Error(event.message || 'EEG filter worker crashed'));
        };
      }

      for (const worker of workers) dispatch(worker);
    } catch (error) {
      fail(error);
    }
  });
}
