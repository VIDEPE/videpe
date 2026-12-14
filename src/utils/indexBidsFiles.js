import {
  isEegRecordingFile,
  isElectrodePositionFile,
  isInverseSolutionFile,
  isMontageFile,
} from '@/utils/launchFiles';
import { isKnownNonImage } from '@/utils/sortDroppedFiles';

// Indexes a dropped BIDS dataset (raw sub-*/[ses-*/]<datatype>/ plus derivatives/), from the
// paths of the dropped files only, so the selection screen can offer what to load:
//   - indexBidsFiles: every usable file, with its subject, session, datatype folder and source
//     (raw or derivatives), and the recordings among them.
//   - getDefaultSelection: what a recording comes with (electrodes, inverse solution, montage,
//     images), and what's pre-checked. Derivatives come first: they're usually the processed
//     version (e.g. coregistered electrodes), but the user sees and can change the choice.
//   - needsSelection: whether the drop offers a choice at all, else everything loads as today.
// Sorting is by name only: no file is read.

// BIDS datatype folders (the folder right above the files), from the spec's schema:
// https://github.com/bids-standard/bids-specification/blob/master/src/schema/objects/datatypes.yaml
// ('phenotype' is left out: it's a dataset-level folder, never under sub-*)
const DATATYPES = [
  'anat',
  'beh',
  'dwi',
  'eeg',
  'emg',
  'fmap',
  'func',
  'ieeg',
  'meg',
  'micr',
  'motion',
  'mrs',
  'nirs',
  'perf',
  'pet',
];

// Above these, a BIDS drop opens the selection screen rather than loading all images at once
const MAX_DIRECT_IMAGES = 4;
const MAX_DIRECT_IMAGING_BYTES = 500 * 1024 * 1024; // e.g. 4 × 2 GB would likely crash the tab

/**
 * Reads the key-value entities of a BIDS file name (the part before the first dot).
 *
 * @param {string} name - e.g. 'sub-01_ses-1_task-rest_ieeg.vhdr'.
 * @returns {Object<string, string>} e.g. { sub: '01', ses: '1', task: 'rest' }; the suffix
 *   ('ieeg') and extensions are left out.
 */
export function parseEntities(name) {
  const entities = {};
  for (const part of name.split('.')[0].split('_')) {
    const match = part.match(/^([a-zA-Z0-9]+)-(.+)$/);
    if (match) entities[match[1]] = match[2]; // if there is a match, split the key (e.g. 'sub') from the value (e.g. '01')
  }
  return entities;
}

// What a file is for, by name: 'recording', 'electrodes', 'inverseSolution', 'montage', 'imaging',
// or null for files that aren't offered (sidecars, tables, text)
function getKind(name) {
  if (isEegRecordingFile(name)) return 'recording';
  if (isElectrodePositionFile(name)) return 'electrodes';
  if (isInverseSolutionFile(name)) return 'inverseSolution';
  if (isMontageFile(name)) return 'montage';
  const lowerName = name.toLowerCase();
  // .tsv/.json are BIDS tables and sidecars here: reading each to find the odd connectome or
  // position file isn't worth it for a whole dataset
  if (lowerName.endsWith('.tsv') || lowerName.endsWith('.json')) return null;
  if (isKnownNonImage(lowerName)) return null;
  return 'imaging';
}

// The dataset root inside the drop: the folder of the top-most dataset_description.json, else
// everything before the first sub-* or derivatives folder ('' when the drop is the root itself)
function findRoot(paths) {
  const descriptions = paths
    .map((path) => path.split('/'))
    .filter((segments) => segments.at(-1) === 'dataset_description.json')
    .sort((a, b) => a.length - b.length);
  if (descriptions.length > 0) return descriptions[0].slice(0, -1).join('/');

  for (const path of paths) {
    const folders = path.split('/').slice(0, -1);
    const start = folders.findIndex((f) => f.startsWith('sub-') || f === 'derivatives');
    if (start !== -1) return folders.slice(0, start).join('/');
  }
  return '';
}

// 'raw', 'derivatives' (sub-* right below it) or 'derivatives/<pipeline>'
function getSource(folders) {
  if (folders[0] !== 'derivatives') return 'raw';
  return folders[1] && !folders[1].startsWith('sub-') ? `derivatives/${folders[1]}` : 'derivatives';
}

// The value of the nearest folder named <key>-<value> (e.g. sub-01 → '01'), or null
function findFolderEntity(folders, key) {
  const folder = folders.findLast((f) => f.startsWith(`${key}-`));
  return folder ? folder.slice(key.length + 1) : null;
}

// Plain string order (not localeCompare), so the order doesn't depend on the browser's locale
const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Derivatives first, then by path
const compareDerivativesFirst = (a, b) =>
  Number(a.source === 'raw') - Number(b.source === 'raw') || compareText(a.path, b.path);

// Subject and session labels by their numbers (19 before 123), with a fixed locale so the
// order is the same in every browser
const compareLabel = new Intl.Collator('en', { numeric: true }).compare;

// null (no session) first, then by label
const compareSession = (a, b) => compareLabel(a ?? '', b ?? '');

// Every .mat can be an inverse solution, but derivatives also hold other .mat files (leadfields,
// ICA mixing matrices): only *_inversefilters.mat is pre-selected, the rest has to be picked
const isInverseFiltersFile = (file) => /_inversefilters\.mat$/i.test(file.path);

/**
 * Indexes dropped files as a BIDS dataset. See the overview above.
 *
 * @param {{ file: File, path: string }[]} items - as the drop zones hand them on.
 * @returns {{ root: string, isBids: boolean, files: Object[], recordings: Object[] }}
 *   - `root`: the dataset folder's path in the drop ('' when the drop is the root's contents).
 *   - `isBids`: whether the drop has a sub-* folder (BIDS-named loose files aren't enough).
 *   - `files`: the usable files with a subject, each { path (relative to the root), item,
 *     subject, session, modality, source, entities, kind }. Dataset-level files (README,
 *     participants.tsv, code/) and sidecars are left out.
 *   - `recordings`: each { id, subject, session, modality, source, label, items }, with all its
 *     parts in `items` (e.g. BrainVision .vhdr + .eeg), sorted by subject, session and path.
 */
export function indexBidsFiles(items) {
  const root = findRoot(items.map((item) => item.path));
  const prefix = root ? `${root}/` : '';

  const files = [];
  for (const item of items) {
    const path = item.path.startsWith(prefix) ? item.path.slice(prefix.length) : item.path;
    const folders = path.split('/').slice(0, -1);
    const name = item.file.name;
    const entities = parseEntities(name);
    const subject = entities.sub ?? findFolderEntity(folders, 'sub');
    const kind = getKind(name);
    if (!subject || !kind) continue;
    files.push({
      path,
      item,
      subject,
      session: entities.ses ?? findFolderEntity(folders, 'ses'),
      modality: folders.findLast((f) => DATATYPES.includes(f)) ?? null,
      source: getSource(folders),
      entities,
      kind,
    });
  }

  // A recording's parts share their folder and name without extension
  const recordingsById = new Map();
  for (const file of files.filter((f) => f.kind === 'recording')) {
    const id = file.path.slice(0, file.path.lastIndexOf('.'));
    if (!recordingsById.has(id)) {
      // Subject and session are shown by the screen itself, so the label is the rest (task, run...)
      const label = Object.entries(file.entities)
        .filter(([key]) => key !== 'sub' && key !== 'ses')
        .map(([key, value]) => `${key}-${value}`)
        .join('_');
      recordingsById.set(id, {
        id,
        subject: file.subject,
        session: file.session,
        modality: file.modality,
        source: file.source,
        label: label || id.split('/').pop(),
        items: [],
      });
    }
    recordingsById.get(id).items.push(file.item);
  }
  const recordings = [...recordingsById.values()].sort(
    (a, b) =>
      compareLabel(a.subject, b.subject) ||
      compareSession(a.session, b.session) ||
      compareText(a.id, b.id)
  );

  // A sub-* folder, not just sub- in a name: loose files with BIDS names are a plain drop
  const isBids = files.some((f) =>
    f.path
      .split('/')
      .slice(0, -1)
      .some((d) => d.startsWith('sub-'))
  );

  return { root, isBids, files, recordings };
}

// Whether a file belongs with a recording: same subject, and the same session and datatype
// folder when both have one (a session-less anat/ or a montage without a datatype folder fits all)
function belongsTo(recording, file, { matchModality }) {
  const fits = (a, b) => a === null || b === null || a === b;
  return (
    file.subject === recording.subject &&
    fits(file.session, recording.session) &&
    (!matchModality || fits(file.modality, recording.modality))
  );
}

// Pre-checks the anat/ images: the derivative ones, or the raw ones when there are no
// derivative images. Other folders (func/, dwi/...) are offered unchecked.
function withDefaultChecks(images) {
  const hasDerivatives = images.some((f) => f.source !== 'raw');
  return images.map((file) => ({
    file,
    checked: file.modality === 'anat' && (file.source !== 'raw' || !hasDerivatives),
  }));
}

/**
 * What the selection screen offers for one recording (or for none), and what it pre-selects.
 *
 * @param {ReturnType<typeof indexBidsFiles>} index
 * @param {Object|null} recording - one of index.recordings, or null for imaging only.
 * @returns {{ electrodes, inverseSolution, montage, imaging }} each companion as
 *   { candidates, selected } (derivatives first, the first one selected, or null; for the
 *   inverse solution *_inversefilters.mat first, and only such a file selected); imaging as
 *   [{ file, checked }]. Without a recording: no companions, and every image, checked only when
 *   the drop has one subject.
 */
export function getDefaultSelection(index, recording) {
  const ofKind = (kind) => index.files.filter((f) => f.kind === kind);

  // Preferred files come first and only they are pre-selected; the others can still be picked
  const companion = (kind, { isPreferred = () => true } = {}) => {
    const candidates = recording
      ? ofKind(kind)
          .filter((f) => belongsTo(recording, f, { matchModality: true }))
          .sort(
            (a, b) =>
              Number(!isPreferred(a)) - Number(!isPreferred(b)) || compareDerivativesFirst(a, b)
          )
      : [];
    return { candidates, selected: candidates.find(isPreferred) ?? null };
  };

  let imaging;
  if (recording) {
    const images = ofKind('imaging')
      .filter((f) => belongsTo(recording, f, { matchModality: false }))
      .sort(compareDerivativesFirst);
    imaging = withDefaultChecks(images);
  } else {
    const images = ofKind('imaging').sort(compareDerivativesFirst);
    const oneSubject = new Set(index.files.map((f) => f.subject)).size === 1;
    imaging = oneSubject
      ? withDefaultChecks(images)
      : images.map((file) => ({ file, checked: false }));
  }

  return {
    electrodes: companion('electrodes'),
    inverseSolution: companion('inverseSolution', { isPreferred: isInverseFiltersFile }),
    montage: companion('montage'),
    imaging,
  };
}

/**
 * Whether a drop offers a choice, so the selection screen opens instead of loading everything.
 * Only BIDS drops do, when they hold more than one recording, subject or session, files under
 * derivatives/, or more images (in number or size) than are sensible to load at once.
 * Two electrode files for one recording don't count: the last one wins, as for loose drops.
 *
 * @param {ReturnType<typeof indexBidsFiles>} index
 * @returns {boolean}
 */
export function needsSelection(index) {
  if (!index.isBids) return false;
  const { files, recordings } = index;

  const subjects = new Set(files.map((f) => f.subject));
  // Session-less files (e.g. an anat/ shared by all sessions) don't make a second session
  const sessions = new Set(
    files.filter((f) => f.session !== null).map((f) => `${f.subject}/${f.session}`)
  );
  const images = files.filter((f) => f.kind === 'imaging');
  const imagingBytes = images.reduce((sum, f) => sum + f.item.file.size, 0);

  return (
    recordings.length > 1 ||
    subjects.size > 1 ||
    sessions.size > 1 ||
    files.some((f) => f.source !== 'raw') ||
    images.length > MAX_DIRECT_IMAGES ||
    imagingBytes > MAX_DIRECT_IMAGING_BYTES
  );
}
