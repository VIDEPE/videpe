import { filterRowSamples } from '../utils/eegFilterWorkerUtils';

self.addEventListener('message', ({ data }) => {
  if (data.type !== 'filter-row') return;

  try {
    const samples = new Float64Array(data.samples);
    const result = filterRowSamples(samples, data.row, data.fs);
    self.postMessage(
      {
        type: 'result',
        rowIndex: data.rowIndex,
        rowId: data.rowId,
        samples: result,
      },
      [result.buffer]
    );
  } catch (error) {
    self.postMessage({
      type: 'error',
      rowIndex: data.rowIndex,
      rowId: data.rowId,
      error: { name: error.name, message: error.message },
    });
  }
});
