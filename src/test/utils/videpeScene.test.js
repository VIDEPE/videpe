import { describe, it, expect } from 'vitest';
import { indexBidsFiles } from '@/utils/indexBidsFiles';
import { parseScene, getSceneDefaults } from '@/utils/videpeScene';

// A dropped { file, path } item, as the drop zones hand it on
const item = (path) => ({ file: new File(['x'], path.split('/').pop()), path });
const items = (...paths) => paths.map(item);

const scene = (files, extra = {}) =>
  JSON.stringify({ videpe: 'scene', version: 1, name: 'test', files, ...extra });

describe('parseScene', () => {
  it('reads the name, files and view of a scene file', () => {
    const parsed = parseScene(
      scene(
        {
          recording: 'sub-01/eeg/sub-01_task-rest_eeg.vhdr',
          electrodes: 'sub-01/eeg/sub-01_electrodes.tsv',
          inverseSolution: null,
          montage: { template: 'LongBipolar_10-20' },
          imaging: [{ path: 'sub-01/anat/sub-01_T1w.nii', settings: { colormap: 'gray' } }],
        },
        { view: { recording: { startTime: 12.5 } } }
      )
    );
    expect(parsed).toEqual({
      name: 'test',
      files: {
        recording: 'sub-01/eeg/sub-01_task-rest_eeg.vhdr',
        electrodes: 'sub-01/eeg/sub-01_electrodes.tsv',
        inverseSolution: null,
        montage: { template: 'LongBipolar_10-20' },
        imaging: [{ path: 'sub-01/anat/sub-01_T1w.nii', settings: { colormap: 'gray' } }],
      },
      view: { recording: { startTime: 12.5 } },
    });
  });

  it('fills in what a scene leaves out, so every file slot is there', () => {
    expect(parseScene(scene({ recording: 'sub-01/eeg/a.edf' }))).toEqual({
      name: 'test',
      files: {
        recording: 'sub-01/eeg/a.edf',
        electrodes: null,
        inverseSolution: null,
        montage: null,
        imaging: [],
      },
      view: {},
    });
  });

  it('ignores keys it does not know, so a newer version still loads what it can', () => {
    const parsed = parseScene(
      JSON.stringify({ videpe: 'scene', version: 2, files: {}, extra: 1, view: { future: true } })
    );
    expect(parsed.files.recording).toBeNull();
    expect(parsed).not.toHaveProperty('extra');
  });

  it('rejects a file that is not a VIDEPE scene', () => {
    expect(() => parseScene('{ not json')).toThrow(/not a valid VIDEPE scene/i);
    expect(() => parseScene(JSON.stringify({ Name: 'BIDS sidecar' }))).toThrow(
      /not a valid VIDEPE scene/i
    );
    expect(() => parseScene(JSON.stringify({ videpe: 'scene', version: 0 }))).toThrow(
      /not a valid VIDEPE scene/i
    );
  });
});

describe('getSceneDefaults', () => {
  const DATASET = items(
    'study/dataset_description.json',
    'study/sub-01/ses-1/eeg/sub-01_ses-1_task-rest_eeg.vhdr',
    'study/sub-01/ses-1/eeg/sub-01_ses-1_task-rest_eeg.eeg',
    'study/sub-01/ses-1/eeg/sub-01_ses-1_electrodes.tsv',
    'study/sub-01/ses-1/anat/sub-01_ses-1_T1w.nii',
    'study/sub-01/ses-1/anat/sub-01_ses-1_FLAIR.nii',
    'study/derivatives/prep/sub-01/ses-1/eeg/sub-01_ses-1_task-rest_desc-clean_eeg.edf',
    'study/derivatives/loc/sub-01/ses-1/eeg/sub-01_ses-1_space-T1w_electrodes.tsv',
    'study/derivatives/src/sub-01/ses-1/eeg/sub-01_ses-1_inversefilters.mat',
    'study/derivatives/fs/sub-01/anat/T1.mgz'
  );
  const index = indexBidsFiles(DATASET);
  const ses1 = index.sessions[0];
  const defaultsFor = (files) => getSceneDefaults(index, parseScene(scene(files)), ses1);

  it("selects the scene's recording and companions instead of the defaults", () => {
    const defaults = defaultsFor({
      recording: 'sub-01/ses-1/eeg/sub-01_ses-1_task-rest_eeg.vhdr', // raw, not the derivative
      electrodes: 'sub-01/ses-1/eeg/sub-01_ses-1_electrodes.tsv',
      inverseSolution: null,
      montage: null,
    });
    expect(defaults.recording.selected.id).toBe('sub-01/ses-1/eeg/sub-01_ses-1_task-rest_eeg');
    // The session's other recordings stay on offer
    expect(defaults.recording.candidates).toHaveLength(2);
    expect(defaults.companions.electrodes.selected.path).toBe(
      'sub-01/ses-1/eeg/sub-01_ses-1_electrodes.tsv'
    );
    // null in the scene means none, even when a candidate exists
    expect(defaults.companions.inverseSolution.candidates).toHaveLength(1);
    expect(defaults.companions.inverseSolution.selected).toBeNull();
    expect(defaults.missing).toEqual([]);
  });

  it("checks the scene's images and offers the session's other images unchecked", () => {
    const defaults = defaultsFor({
      recording: null,
      imaging: [{ path: 'derivatives/fs/sub-01/anat/T1.mgz' }],
    });
    expect(defaults.recording.selected).toBeNull();
    expect(defaults.imaging.map((i) => [i.image.id, i.checked])).toEqual([
      ['derivatives/fs/sub-01/anat/T1.mgz', true],
      ['sub-01/ses-1/anat/sub-01_ses-1_FLAIR.nii', false],
      ['sub-01/ses-1/anat/sub-01_ses-1_T1w.nii', false], // the default would check it
    ]);
  });

  it('matches paths on their ending, so a scene finds its files when only part of the dataset is dropped', () => {
    // Only the session folder dropped: the index path starts at ses-1/, the scene's at sub-01/
    const defaults = getSceneDefaults(
      indexBidsFiles(items('ses-1/eeg/sub-01_ses-1_task-rest_eeg.vhdr')),
      parseScene(scene({ recording: 'sub-01/ses-1/eeg/sub-01_ses-1_task-rest_eeg.vhdr' })),
      { id: '01/1', subject: '01', session: '1' }
    );
    expect(defaults.recording.selected).not.toBeNull();
  });

  it('lists the paths the drop does not hold as missing, and loads the rest', () => {
    const defaults = defaultsFor({
      recording: 'sub-01/ses-1/eeg/sub-01_ses-1_task-sleep_eeg.vhdr',
      electrodes: 'derivatives/loc/sub-01/ses-1/eeg/sub-01_ses-1_space-T1w_electrodes.tsv',
      montage: { path: 'derivatives/videpe/sub-01/bipolar.mtg' },
      imaging: [{ path: 'sub-01/ses-1/anat/sub-01_ses-1_T2w.nii' }],
    });
    expect(defaults.missing).toEqual([
      'sub-01/ses-1/eeg/sub-01_ses-1_task-sleep_eeg.vhdr',
      'derivatives/videpe/sub-01/bipolar.mtg',
      'sub-01/ses-1/anat/sub-01_ses-1_T2w.nii',
    ]);
    // Without its recording, the scene's electrodes aren't offered (they belong to a recording)
    expect(defaults.recording.selected).toBeNull();
  });

  it('selects a montage template by leaving the montage file empty', () => {
    const defaults = defaultsFor({
      recording: 'sub-01/ses-1/eeg/sub-01_ses-1_task-rest_eeg.vhdr',
      montage: { template: 'LongBipolar_10-20' },
    });
    expect(defaults.companions.montage.selected).toBeNull();
    expect(defaults.missing).toEqual([]);
  });
});
