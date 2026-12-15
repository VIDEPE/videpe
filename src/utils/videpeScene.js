import { getCompanionDefaults, getSessionDefaults } from '@/utils/indexBidsFiles';

// A VIDEPE scene file (*.videpe.json): which files of a BIDS dataset to load, and how to show
// them. Paths are relative to the dataset root. Format, version 1:
//   {
//     "videpe": "scene", "version": 1, "name": "...",
//     "files": {
//       "recording": "<path>" | null, "electrodes": "<path>" | null,
//       "inverseSolution": "<path>" | null,
//       "montage": { "path": "<path>" } | { "template": "<template id>" } | null,
//       "imaging": [{ "path": "<path>", "settings": { "colormap": "gray", "cal_min": 0.2, ... } }]
//     },
//     "view": {
//       "recording": { "startTime": 40, "windowSize": 10, "snapshotTime": 42.5 },
//       "topography": { "enabled": true },
//       "electrodes": { "enabled": true, "electrodeDisplayMode": "voltage" },
//       "esi": { "enabled": true, "isEsiVolume": true, "cal_min": 0.3, "cal_max": 1 },
//       "imaging": { "sliceType": "render", "radiologicalConvention": false, ... }
//     }
//   }
// - Times are in seconds from the start of the recording. `snapshotTime` is the clicked time
//   point that the topography, the 3D electrodes' voltages and the ESI are all computed for.
// - `settings`, `electrodes` and `esi` use the layer cards' setting names (see layerState.js).
//   The electrodes and ESI layers are under `view` because they're made from the EEG, not files.
// Unknown keys are ignored, so a newer version still loads what this one understands.
// `view` and `settings` are only read so far, not applied yet.

/**
 * Reads a scene file's text.
 *
 * @param {string} text - the file's contents.
 * @returns {{ name: string, files: Object, view: Object }} with every file slot present (null or
 *   [] when the scene leaves it out).
 * @throws {Error} when the text isn't a VIDEPE scene (not JSON, or no "videpe": "scene" with a
 *   version of 1 or higher).
 */
export function parseScene(text) {
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    // handled below, like any other file that isn't a scene
  }
  if (data?.videpe !== 'scene' || !Number.isInteger(data.version) || data.version < 1) {
    throw new Error('Not a valid VIDEPE scene file');
  }

  const files = data.files ?? {};
  return {
    name: data.name ?? '',
    files: {
      recording: files.recording ?? null,
      electrodes: files.electrodes ?? null,
      inverseSolution: files.inverseSolution ?? null,
      montage: files.montage ?? null,
      imaging: Array.isArray(files.imaging)
        ? files.imaging.filter((image) => typeof image?.path === 'string')
        : [],
    },
    view: data.view ?? {},
  };
}

// Whether a dropped file's root-relative path and a scene's path name the same file. On their
// ending, so a scene still finds its files when the root is found elsewhere in the drop, or only
// part of the dataset is dropped
const isSamePath = (indexPath, scenePath) =>
  indexPath === scenePath ||
  indexPath.endsWith(`/${scenePath}`) ||
  scenePath.endsWith(`/${indexPath}`);

/**
 * What the selection screen shows for a scene: the scene's files selected, the session's other
 * files still on offer, and the paths the drop doesn't hold.
 *
 * @param {ReturnType<import('@/utils/indexBidsFiles').indexBidsFiles>} index
 * @param {ReturnType<typeof parseScene>} scene
 * @param {Object} session - one of index.sessions, whose other files are offered next to the
 *   scene's.
 * @returns {{ recording, companions, imaging, missing }}
 *   - `recording`, `companions`, `imaging`: as getSessionDefaults and getCompanionDefaults
 *     return them, with the scene's choices selected. A scene file outside the session's
 *     candidates is added to them. A montage template has no file, so no montage file is
 *     selected.
 *   - `missing`: the scene's paths the drop doesn't hold, in the scene's order.
 */
export function getSceneDefaults(index, scene, session) {
  const { files } = scene;
  const missing = [];
  // Looks a scene path up in a list of indexed entries, and notes it as missing if it isn't there
  const find = (scenePath, entries, getPath) => {
    if (!scenePath) return null;
    const found = entries.find((entry) => isSamePath(getPath(entry), scenePath)) ?? null;
    if (!found) missing.push(scenePath);
    return found;
  };
  const withCandidate = (candidates, entry) =>
    !entry || candidates.includes(entry) ? candidates : [...candidates, entry];

  const sessionDefaults = getSessionDefaults(index, session);

  // The recording: found through its file (e.g. the .vhdr), then the recording holding it
  const recordingFile = find(files.recording, index.files, (f) => f.path);
  const recording =
    index.recordings.find((r) => recordingFile && r.items.includes(recordingFile.item)) ?? null;

  // Companions belong to a recording: without one none is selected, though a missing path is
  // still noted
  const companionDefaults = getCompanionDefaults(index, recording);
  const companion = (key, scenePath) => {
    const file = find(scenePath, index.files, (f) => f.path);
    const selected = recording ? file : null;
    return { candidates: withCandidate(companionDefaults[key].candidates, selected), selected };
  };
  const companions = {
    electrodes: companion('electrodes', files.electrodes),
    inverseSolution: companion('inverseSolution', files.inverseSolution),
    montage: companion('montage', files.montage?.path ?? null),
  };

  // Images by their id, so a DICOM series is found by its folder
  const sceneImages = files.imaging
    .map(({ path }) => find(path, index.images, (image) => image.id))
    .filter(Boolean);
  const offered = sessionDefaults.imaging.map(({ image }) => image);
  const imaging = [...offered, ...sceneImages.filter((image) => !offered.includes(image))].map(
    (image) => ({ image, checked: sceneImages.includes(image) })
  );

  return {
    recording: {
      candidates: withCandidate(sessionDefaults.recording.candidates, recording),
      selected: recording,
    },
    companions,
    imaging,
    missing,
  };
}
