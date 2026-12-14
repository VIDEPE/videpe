import { ChevronRight } from 'lucide-react';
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
    // Only the folder of the pre-selected recording starts open, so long folders (e.g. many
    // spike runs) stay out of the way
    openFolders: new Set(recording.selected ? [sourceLabel(recording.selected)] : []),
  };
}

// A section header (SUBJECTS, RECORDING, IMAGING): small bold capitals over a thin divider, so
// the sections stand apart from the source headings inside them
function SectionHeader({ children }) {
  return (
    <p className="mb-1 pb-0.5 border-b border-border text-xs font-semibold uppercase text-heading">
      {children}
    </p>
  );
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
  const { session, recordings, recording, companions, imaging, openFolders } = selection;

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

  // Opens or closes one recording folder (e.g. 'raw · ieeg')
  const toggleFolder = (heading) =>
    setSelection((current) => {
      const open = new Set(current.openFolders);
      if (open.has(heading)) open.delete(heading);
      else open.add(heading);
      return { ...current, openFolders: open };
    });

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
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-background/70">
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
          <SectionHeader>Subjects</SectionHeader>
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
          <p className="text-sm font-medium text-heading">{subjectSessionLabel(session)}</p>

          {/* Recording: one at most, grouped by source and datatype folder, or None */}
          <div data-testid="bids-recording" className="mt-2">
            <SectionHeader>Recording</SectionHeader>
            {recordings.length === 0 ? (
              <span className="pl-3 text-xs">— none found</span>
            ) : (
              <div role="radiogroup" aria-label="Recording" className="max-h-56 overflow-auto">
                {/* None first, so it's easy to find above a long list of recordings */}
                <label className="flex items-center gap-2 pl-3 cursor-pointer">
                  <input
                    type="radio"
                    name={`${titleId}-recording`}
                    checked={recording === null}
                    onChange={() => chooseRecording(null)}
                  />
                  <span>None</span>
                </label>
                {/* One collapsible folder per source and datatype folder, with its count */}
                {groupBy(recordings, sourceLabel).map(([heading, group]) => (
                  <div key={heading} className="mt-1">
                    <button
                      type="button"
                      aria-expanded={openFolders.has(heading)}
                      // The folder with the selected recording lights up, so it's still clear
                      // where the selection is when that folder is closed
                      className={`flex items-center gap-1 text-xs cursor-pointer hover:text-heading ${
                        group.includes(recording)
                          ? 'text-primary font-medium'
                          : 'text-foreground/70'
                      }`}
                      onClick={() => toggleFolder(heading)}
                    >
                      <ChevronRight
                        size={12}
                        className={
                          openFolders.has(heading)
                            ? 'rotate-90 transition-transform'
                            : 'transition-transform'
                        }
                      />
                      <span>{heading}</span>
                      <span>({group.length})</span>
                    </button>
                    {openFolders.has(heading) &&
                      group.map((r) => (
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
              </div>
            )}

            {/* Companions of the chosen recording, indented under the recording list with a
                line on the left to show they belong to it. A dropdown with "None" (even for one
                candidate, so it can be left out), its options grouped by source, or "none found" */}
            {recording && (
              <div className="flex flex-col gap-1 mt-2 ml-3 pl-3 border-l border-border">
                {SLOTS.map(({ key, label }) => {
                  const { candidates, selected } = companions[key];
                  return (
                    <div
                      key={key}
                      data-testid={`bids-slot-${key}`}
                      className="flex items-center gap-2"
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
                          {groupBy(candidates, (f) => f.source).map(([source, files]) => (
                            <optgroup key={source} label={source}>
                              {files.map((f) => (
                                <option key={f.path} value={f.path}>
                                  {f.item.file.name}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                          <option value="">None</option>
                        </select>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Imaging: checkboxes grouped by source and datatype folder */}
          {imaging.length > 0 && (
            <div className="mt-3">
              <SectionHeader>Imaging</SectionHeader>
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
