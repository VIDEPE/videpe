import { useEffect, useId, useState } from 'react';
import { TrafficLightButtons } from '@/components/TrafficLightButtons';
import { getCompanionDefaults, getSessionDefaults } from '@/utils/indexBidsFiles';

// The selection screen for a dropped BIDS dataset that offers a choice (see needsSelection).
// Top half: which subject and session (one patient at a time). Bottom half: that session's files
// (a recording or none, its companions, the images), pre-selected by getSessionDefaults and
// getCompanionDefaults (derivatives first) and changeable. Load hands the picked { file, path }
// items back, to go through the usual routing.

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

// The bottom half's defaults for a session: its recordings (the first selected), that
// recording's companions, and its images
function getSessionSelection(index, session) {
  const { recording, imaging } = getSessionDefaults(index, session);
  return {
    session,
    recordings: recording.candidates,
    recording: recording.selected,
    companions: getCompanionDefaults(index, recording.selected),
    imaging,
  };
}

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
  // One state object, so a new session replaces the recording, companions and images at once
  const [selection, setSelection] = useState(() => getSessionSelection(index, index.sessions[0]));
  const { session, recordings, recording, companions, imaging } = selection;

  // Escape cancels, like the red X
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onCancel]);

  // Another session (or subject) resets the whole bottom half to that session's defaults
  const chooseSession = (next) => setSelection(getSessionSelection(index, next));

  // Another recording (or none) resets the companions to that recording's; images stay as set
  const chooseRecording = (next) =>
    setSelection((current) => ({
      ...current,
      recording: next,
      companions: getCompanionDefaults(index, next),
    }));

  const chooseCompanion = (slot, path) =>
    setSelection((current) => ({
      ...current,
      companions: {
        ...current.companions,
        [slot]: {
          ...current.companions[slot],
          selected: current.companions[slot].candidates.find((f) => f.path === path) ?? null,
        },
      },
    }));

  const toggleImage = (file) =>
    setSelection((current) => ({
      ...current,
      imaging: current.imaging.map((image) =>
        image.file === file ? { ...image, checked: !image.checked } : image
      ),
    }));

  const checkedImageItems = imaging.filter((i) => i.checked).map((i) => i.file.item);
  const pickedItems = [
    ...(recording?.items ?? []),
    ...SLOTS.map(({ key }) => companions[key].selected?.item).filter(Boolean),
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

        {/* Top half: which subject and session. A radio per subject, and for a subject with
            sessions a radio per session below it: only the selected subject has a checked
            session, its first when the subject is clicked */}
        <div
          role="radiogroup"
          aria-label="Subjects"
          className="shrink-0 max-h-[40vh] overflow-auto px-3 py-2 text-sm"
        >
          <p className="text-xs font-semibold text-heading">SUBJECTS</p>
          {groupBy(index.sessions, (s) => s.subject).map(([subject, subjectSessions]) => {
            const hasSessions = subjectSessions[0].session !== null;
            return (
              <div key={subject} className="mt-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name={`${titleId}-subject`}
                    aria-label={`sub-${subject}`}
                    checked={session.subject === subject}
                    onChange={() => chooseSession(subjectSessions[0])}
                  />
                  <span>sub-{subject}</span>
                </label>
                {/* Its own radio group, indented to line up with the subject name */}
                {hasSessions &&
                  subjectSessions.map((s) => (
                    <label key={s.id} className="flex items-center gap-2 pl-6 cursor-pointer">
                      <input
                        type="radio"
                        name={`${titleId}-session-${subject}`}
                        aria-label={subjectSessionLabel(s)}
                        checked={session === s}
                        onChange={() => chooseSession(s)}
                      />
                      <span>ses-{s.session}</span>
                    </label>
                  ))}
              </div>
            );
          })}
        </div>

        {/* Bottom half: that session's files */}
        <div className="flex-1 min-h-0 overflow-auto px-3 py-2 text-sm border-t border-border">
          <p className="text-xs font-semibold text-heading">{subjectSessionLabel(session)}</p>

          {/* Recording: one at most, grouped by source and datatype folder, or None */}
          <div data-testid="bids-recording" className="mt-1">
            <p className="text-xs text-heading">Recording</p>
            {recordings.length === 0 ? (
              <span className="pl-3 text-xs">— none found</span>
            ) : (
              <div role="radiogroup" aria-label="Recording">
                {groupBy(recordings, sourceLabel).map(([heading, group]) => (
                  <div key={heading} className="mt-1">
                    <p className="text-xs text-foreground/70">{heading}</p>
                    {group.map((r) => (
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
                        <span className="w-24 text-xs">{getFormatLabel(r)}</span>{' '}
                        <span className="w-16 text-xs text-right">
                          {formatFileSize(totalSize(r.items))}
                        </span>
                      </label>
                    ))}
                  </div>
                ))}
                <label className="flex items-center gap-2 pl-3 mt-1 cursor-pointer">
                  <input
                    type="radio"
                    name={`${titleId}-recording`}
                    checked={recording === null}
                    onChange={() => chooseRecording(null)}
                  />
                  <span>None</span>
                </label>
              </div>
            )}
          </div>

          {/* Companions: a dropdown with "None" (even for one candidate, so it can be left out),
              or "none found" */}
          {recording &&
            SLOTS.map(({ key, label }) => {
              const { candidates, selected } = companions[key];
              return (
                <div
                  key={key}
                  data-testid={`bids-slot-${key}`}
                  className="flex items-center gap-2 mt-1"
                >
                  <span className="w-32 shrink-0 text-xs text-heading">{label}</span>
                  {candidates.length === 0 && <span className="text-xs">— none found</span>}
                  {candidates.length > 0 && (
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
          {imaging.length > 0 && (
            <div className="mt-2">
              <p className="text-xs text-heading">Imaging</p>
              {groupBy(imaging, (image) => sourceLabel(image.file)).map(([heading, images]) => (
                <div key={heading} className="mt-1">
                  <p className="text-xs text-foreground/70">{heading}</p>
                  {images.map(({ file, checked }) => (
                    <label
                      key={file.path}
                      className="flex items-center gap-2 pl-3 cursor-pointer"
                      title={file.path}
                    >
                      <input type="checkbox" checked={checked} onChange={() => toggleImage(file)} />
                      <span className="flex-1 truncate">{file.item.file.name}</span>{' '}
                      <span className="w-16 text-xs text-right">
                        {formatFileSize(file.item.file.size)}
                      </span>
                    </label>
                  ))}
                </div>
              ))}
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
