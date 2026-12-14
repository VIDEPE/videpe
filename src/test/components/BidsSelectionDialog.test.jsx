import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { BidsSelectionDialog } from '@/components/BidsSelectionDialog';
import { indexBidsFiles } from '@/utils/indexBidsFiles';

const MB = 1024 * 1024;

// A dropped { file, path } item, as the drop zones hand it on. `size` (bytes) is set without
// allocating the data.
const item = (path, size = MB) => {
  const file = new File(['x'], path.split('/').pop());
  Object.defineProperty(file, 'size', { value: size });
  return { file, path };
};

// Two subjects; sub-01 has two sessions, raw and derivative electrodes and images
const STUDY = [
  item('study/dataset_description.json'),
  item('study/sub-01/ses-1/ieeg/sub-01_ses-1_task-rest_ieeg.vhdr', 0.1 * MB),
  item('study/sub-01/ses-1/ieeg/sub-01_ses-1_task-rest_ieeg.eeg', 40 * MB),
  item('study/sub-01/ses-1/ieeg/sub-01_ses-1_electrodes.tsv'),
  item('study/sub-01/ses-1/anat/sub-01_ses-1_T1w.nii.gz', 21 * MB),
  item('study/sub-01/ses-2/ieeg/sub-01_ses-2_task-sleep_ieeg.trc', 900 * MB),
  item('study/sub-02/eeg/sub-02_task-rest_eeg.edf', 20 * MB),
  item('study/derivatives/loc/sub-01/ses-1/ieeg/sub-01_ses-1_space-T1w_electrodes.tsv'),
  item('study/derivatives/freesurfer/sub-01/anat/T1.mgz', 16 * MB),
  item('study/derivatives/freesurfer/sub-01/anat/lh.pial', 9 * MB),
  item('study/derivatives/videpe/sub-01/sub-01_bipolar.mtg'),
];

function setup(items = STUDY) {
  const onLoad = vi.fn();
  const onCancel = vi.fn();
  render(<BidsSelectionDialog index={indexBidsFiles(items)} onLoad={onLoad} onCancel={onCancel} />);
  return { onLoad, onCancel };
}

const loadedNames = (onLoad) => onLoad.mock.calls[0][0].map((i) => i.file.name).sort();
const imageBox = (name) => screen.getByRole('checkbox', { name: new RegExp(name) });

describe('BidsSelectionDialog — recordings', () => {
  it('is a dialog titled with the dataset folder', () => {
    setup();
    expect(screen.getByRole('dialog', { name: /choose what to load/i })).toHaveTextContent('study');
  });

  it('lists every recording under its subject and session, plus "None (imaging only)"', () => {
    setup();
    const recordings = screen.getByRole('radiogroup', { name: /recordings/i });
    expect(within(recordings).getByText('sub-01 · ses-1')).toBeInTheDocument();
    expect(within(recordings).getByText('sub-01 · ses-2')).toBeInTheDocument();
    expect(within(recordings).getByText('sub-02')).toBeInTheDocument();
    expect(within(recordings).getAllByRole('radio')).toHaveLength(4);
    expect(
      within(recordings).getByRole('radio', { name: /none \(imaging only\)/i })
    ).toBeInTheDocument();
  });

  it('shows each recording with its modality, format and size', () => {
    setup();
    expect(
      screen.getByRole('radio', { name: /task-rest.*ieeg.*BrainVision.*40 MB/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('radio', { name: /task-sleep.*ieeg.*TRC.*900 MB/ })
    ).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /task-rest.*eeg.*EDF.*20 MB/ })).toBeInTheDocument();
  });

  it('selects the first recording by default', () => {
    setup();
    expect(screen.getByRole('radio', { name: /task-rest.*ieeg/ })).toBeChecked();
  });
});

describe('BidsSelectionDialog — files for the chosen recording', () => {
  it('offers several electrode files in a dropdown, the derivative one selected', () => {
    setup();
    const electrodes = screen.getByRole('combobox', { name: /electrodes/i });
    expect(
      within(electrodes)
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual([
      'sub-01_ses-1_space-T1w_electrodes.tsv · derivatives/loc',
      'sub-01_ses-1_electrodes.tsv · raw',
      'None',
    ]);
    expect(electrodes).toHaveValue(
      'derivatives/loc/sub-01/ses-1/ieeg/sub-01_ses-1_space-T1w_electrodes.tsv'
    );
  });

  it('offers a single candidate in a dropdown too, so it can be left out with "None"', () => {
    setup();
    const montage = screen.getByRole('combobox', { name: /montage/i });
    expect(
      within(montage)
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual(['sub-01_bipolar.mtg · derivatives/videpe', 'None']);
    expect(montage).toHaveValue('derivatives/videpe/sub-01/sub-01_bipolar.mtg');
  });

  it('shows "none found" for a slot without candidates', () => {
    setup();
    expect(screen.getByTestId('bids-slot-inverseSolution')).toHaveTextContent(/none found/i);
  });

  it('loads no montage when "None" is picked for it', () => {
    const { onLoad } = setup();
    fireEvent.change(screen.getByRole('combobox', { name: /montage/i }), {
      target: { value: '' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Load' }));
    expect(loadedNames(onLoad)).not.toContain('sub-01_bipolar.mtg');
  });

  it('lists the images with their sizes, the derivative anat/ ones checked', () => {
    setup();
    expect(imageBox('T1.mgz')).toBeChecked();
    expect(imageBox('lh.pial')).toBeChecked();
    expect(imageBox('sub-01_ses-1_T1w')).not.toBeChecked();
    expect(screen.getByText('21 MB')).toBeInTheDocument();
    expect(screen.getByText('derivatives/freesurfer · anat')).toBeInTheDocument();
    expect(screen.getByText('raw · anat')).toBeInTheDocument();
  });

  it('sums the checked images in the footer', () => {
    setup();
    expect(screen.getByTestId('bids-imaging-total')).toHaveTextContent('2 images · 25 MB');
    fireEvent.click(imageBox('lh.pial'));
    expect(screen.getByTestId('bids-imaging-total')).toHaveTextContent('1 image · 16 MB');
  });

  it('shows the files of another recording when it is chosen', () => {
    setup();
    fireEvent.click(screen.getByRole('radio', { name: /task-rest.*EDF/ }));
    expect(screen.getByTestId('bids-slot-electrodes')).toHaveTextContent(/none found/i);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});

describe('BidsSelectionDialog — loading and cancelling', () => {
  it('loads the recording, the selected companions and the checked images', () => {
    const { onLoad } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Load' }));
    expect(loadedNames(onLoad)).toEqual(
      [
        'sub-01_ses-1_task-rest_ieeg.vhdr',
        'sub-01_ses-1_task-rest_ieeg.eeg',
        'sub-01_ses-1_space-T1w_electrodes.tsv',
        'sub-01_bipolar.mtg',
        'T1.mgz',
        'lh.pial',
      ].sort()
    );
    // the paths go along, for the scenes later
    expect(onLoad.mock.calls[0][0][0].path).toMatch(/^study\//);
  });

  it('follows the changes: another electrode file, "None", an image (un)checked', () => {
    const { onLoad } = setup();
    fireEvent.change(screen.getByRole('combobox', { name: /electrodes/i }), {
      target: { value: 'sub-01/ses-1/ieeg/sub-01_ses-1_electrodes.tsv' },
    });
    fireEvent.click(imageBox('lh.pial'));
    fireEvent.click(imageBox('sub-01_ses-1_T1w'));
    fireEvent.click(screen.getByRole('button', { name: 'Load' }));
    const names = loadedNames(onLoad);
    expect(names).toContain('sub-01_ses-1_electrodes.tsv');
    expect(names).not.toContain('sub-01_ses-1_space-T1w_electrodes.tsv');
    expect(names).not.toContain('lh.pial');
    expect(names).toContain('sub-01_ses-1_T1w.nii.gz');
  });

  it('loads no electrodes when "None" is picked', () => {
    const { onLoad } = setup();
    fireEvent.change(screen.getByRole('combobox', { name: /electrodes/i }), {
      target: { value: '' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Load' }));
    expect(loadedNames(onLoad).some((name) => name.endsWith('electrodes.tsv'))).toBe(false);
  });

  it('loads only the checked images with "None (imaging only)"', () => {
    const { onLoad } = setup();
    fireEvent.click(screen.getByRole('radio', { name: /none \(imaging only\)/i }));
    fireEvent.click(imageBox('sub-01_ses-1_T1w'));
    fireEvent.click(screen.getByRole('button', { name: 'Load' }));
    expect(loadedNames(onLoad)).toEqual(['sub-01_ses-1_T1w.nii.gz']);
  });

  it('disables Load while nothing is chosen', () => {
    setup();
    fireEvent.click(screen.getByRole('radio', { name: /none \(imaging only\)/i }));
    expect(screen.getByRole('button', { name: 'Load' })).toBeDisabled();
  });

  it('cancels with the Cancel button, the close button and Escape', () => {
    const { onCancel } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(3);
  });
});
