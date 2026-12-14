import { useEffect, useId, useState } from 'react';
import { TrafficLightButtons } from '@/components/TrafficLightButtons';
import { getDefaultSelection } from '@/utils/indexBidsFiles';

// The selection screen for a dropped BIDS dataset that offers a choice (see needsSelection).
// Top half: what to load, one recording or "None (imaging only)". Bottom half: the files that
// means, pre-selected by getDefaultSelection (derivatives first) and changeable. Load hands the
// picked { file, path } items back, to go through the usual routing.

// The companion slots of a recording, in the order they're shown
const SLOTS = [
  { key: 'electrodes', label: 'Electrodes' },
  { key: 'inverseSolution', label: 'Inverse solution' },
  { key: 'montage', label: 'Montage' },
];

const MB = 1024 * 1024;
const GB = 1024 * MB;

// e.g. 512 KB, 40 MB, 2.1 GB: rough on purpose, to compare sizes at a glance
function formatFileSize(bytes) {
  if (bytes < MB) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < GB) return `${Math.round(bytes / MB)} MB`;
  return `${(bytes / GB).toFixed(1)} GB`;
}

const totalSize = (items) => items.reduce((sum, item) => sum + item.file.size, 0);

// The recording's format by extension (BrainVision has two: .vhdr header + .eeg data)
function getFormatLabel(recording) {
  const name = recording.items[0].file.name.toLowerCase();
  const extension = name.slice(name.lastIndexOf('.') + 1);
  return extension === 'vhdr' || extension === 'eeg' ? 'BrainVision' : extension.toUpperCase();
}

// 'sub-01 · ses-1', or 'sub-01' without a session
const subjectSessionLabel = ({ subject, session }) =>
  session ? `sub-${subject} · ses-${session}` : `sub-${subject}`;

// 'derivatives/freesurfer · anat', or the source alone for files without a datatype folder
const sourceLabel = ({ source, modality }) => (modality ? `${source} · ${modality}` : source);

// Groups items under a heading, keeping their order (they come sorted already)
function groupBy(items, getHeading) {
  const groups = new Map();
  for (const item of items) {
    const heading = getHeading(item);
    if (!groups.has(heading)) groups.set(heading, []);
    groups.get(heading).push(item);
  }
  return [...groups.entries()];
}

/**
 * @param {Object} props
 * @param {ReturnType<import('@/utils/indexBidsFiles').indexBidsFiles>} props.index - the drop.
 * @param {(items: { file: File, path: string }[]) => void} props.onLoad - the picked items.
 * @param {() => void} props.onCancel - closes without loading anything.
 */
export function BidsSelectionDialog({ index, onLoad, onCancel }) {
  const titleId = useId();
  const firstRecording = index.recordings[0] ?? null;
  const [recording, setRecording] = useState(firstRecording);
  const [selection, setSelection] = useState(() => getDefaultSelection(index, firstRecording));

  // Escape cancels, like the red X
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onCancel]);

  // Another recording (or none) resets the bottom half to that recording's defaults
  const chooseRecording = (next) => {
    setRecording(next);
    setSelection(getDefaultSelection(index, next));
  };

  const chooseCompanion = (slot, path) =>
    setSelection((current) => ({
      ...current,
      [slot]: {
        ...current[slot],
        selected: current[slot].candidates.find((f) => f.path === path) ?? null,
      },
    }));

  const toggleImage = (file) =>
    setSelection((current) => ({
      ...current,
      imaging: current.imaging.map((image) =>
        image.file === file ? { ...image, checked: !image.checked } : image
      ),
    }));

  const checkedImageItems = selection.imaging.filter((i) => i.checked).map((i) => i.file.item);
  const pickedItems = [
    ...(recording?.items ?? []),
    ...SLOTS.map(({ key }) => selection[key].selected?.item).filter(Boolean),
    ...checkedImageItems,
  ];

  const imageCount = checkedImageItems.length;
  const imagingTotal =
    imageCount > 0
      ? `${imageCount} ${imageCount === 1 ? 'image' : 'images'} · ${formatFileSize(totalSize(checkedImageItems))}`
      : 'No images';

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex flex-col w-[44rem] max-w-[calc(100vw-2rem)] max-h-[calc(100vh-2rem)] rounded-lg border border-border bg-background shadow-lg overflow-hidden"
      >
        {/* Title bar, like the editor windows; the dataset folder on the right */}
        <div className="flex items-center gap-2 px-2 py-1 border-b border-border bg-surface shrink-0 select-none">
          <span id={titleId} className="text-sm font-medium text-heading">
            Choose what to load
          </span>
          <span className="ml-auto text-xs text-foreground truncate">{index.root}</span>
          <TrafficLightButtons onClose={onCancel} />
        </div>

        {/* Top half: what to load */}
        <div
          role="radiogroup"
          aria-label="Recordings"
          className="shrink-0 max-h-[40vh] overflow-auto px-3 py-2 text-sm"
        >
          <p className="text-xs font-semibold text-heading">RECORDINGS</p>
          {groupBy(index.recordings, subjectSessionLabel).map(([heading, recordings]) => (
            <div key={heading} className="mt-1">
              <p className="text-xs text-heading">{heading}</p>
              {recordings.map((r) => (
                <label
                  key={r.id}
                  className="flex items-center gap-2 pl-3 cursor-pointer"
                  title={r.id}
                >
                  <input
                    type="radio"
                    name={`${titleId}-recording`}
                    checked={recording === r}
                    onChange={() => chooseRecording(r)}
                  />
                  <span className="flex-1 truncate">{r.label}</span>{' '}
                  <span className="w-12 text-xs">{r.modality}</span>{' '}
                  <span className="w-24 text-xs">{getFormatLabel(r)}</span>{' '}
                  <span className="w-16 text-xs text-right">
                    {formatFileSize(totalSize(r.items))}
                  </span>
                </label>
              ))}
            </div>
          ))}
          <label className="flex items-center gap-2 mt-1 cursor-pointer">
            <input
              type="radio"
              name={`${titleId}-recording`}
              checked={recording === null}
              onChange={() => chooseRecording(null)}
            />
            <span>None (imaging only)</span>
          </label>
        </div>

        {/* Bottom half: the files the choice above means */}
        <div className="flex-1 min-h-0 overflow-auto px-3 py-2 text-sm border-t border-border">
          <p className="text-xs font-semibold text-heading">
            {recording
              ? `FOR ${subjectSessionLabel(recording)} · ${recording.modality ?? ''}`
              : 'IMAGING'}
          </p>

          {/* Companions: a line for one candidate, a dropdown for several, "none found" for none */}
          {recording &&
            SLOTS.map(({ key, label }) => {
              const { candidates, selected } = selection[key];
              return (
                <div
                  key={key}
                  data-testid={`bids-slot-${key}`}
                  className="flex items-center gap-2 mt-1"
                >
                  <span className="w-32 shrink-0 text-xs text-heading">{label}</span>
                  {candidates.length === 0 && <span className="text-xs">— none found</span>}
                  {candidates.length === 1 && (
                    <span className="text-xs truncate" title={candidates[0].path}>
                      {candidates[0].item.file.name}{' '}
                      <span className="text-foreground/70">{candidates[0].source}</span>
                    </span>
                  )}
                  {candidates.length > 1 && (
                    <select
                      aria-label={label}
                      className="flex-1 min-w-0 text-xs bg-background border border-border rounded px-1"
                      value={selected?.path ?? ''}
                      title={selected?.path}
                      onChange={(e) => chooseCompanion(key, e.target.value)}
                    >
                      {candidates.map((f) => (
                        <option key={f.path} value={f.path}>
                          {`${f.item.file.name} · ${f.source}`}
                        </option>
                      ))}
                      <option value="">None</option>
                    </select>
                  )}
                </div>
              );
            })}

          {/* Imaging: checkboxes grouped by source and datatype folder */}
          {selection.imaging.length > 0 && (
            <div className="mt-2">
              {recording && <p className="text-xs text-heading">Imaging</p>}
              {groupBy(selection.imaging, (image) => sourceLabel(image.file)).map(
                ([heading, images]) => (
                  <div key={heading} className="mt-1">
                    <p className="text-xs text-foreground/70">{heading}</p>
                    {images.map(({ file, checked }) => (
                      <label
                        key={file.path}
                        className="flex items-center gap-2 pl-3 cursor-pointer"
                        title={file.path}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleImage(file)}
                        />
                        <span className="flex-1 truncate">{file.item.file.name}</span>{' '}
                        <span className="w-16 text-xs text-right">
                          {formatFileSize(file.item.file.size)}
                        </span>
                      </label>
                    ))}
                  </div>
                )
              )}
            </div>
          )}
        </div>

        {/* Footer: the checked images' total, Cancel and Load */}
        <div className="shrink-0 flex items-center justify-end gap-2 px-3 py-2 border-t border-border bg-surface">
          <span data-testid="bids-imaging-total" className="mr-auto text-xs">
            {imagingTotal}
          </span>
          <button type="button" className="button button-outline" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="button"
            disabled={pickedItems.length === 0}
            onClick={() => onLoad(pickedItems)}
          >
            Load
          </button>
        </div>
      </div>
    </div>
  );
}
