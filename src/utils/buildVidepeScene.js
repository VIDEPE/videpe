import { isDicomName, SCENE_EXTENSION } from '@/utils/indexBidsFiles';

// Builds a scene file from what's loaded. The format is described in videpeScene.js, which reads it.

// SplitPane's sides, as a scene names them
const PANEL_NAMES = { left: 'eeg', right: 'imaging' };

/**
 * @param {Object} params
 * @param {string} params.name - the scene's name, as the user typed it.
 * @param {{ recording?: File|null, electrodes?: File|null, inverseSolution?: File|null,
 *   images: { files: File[], settings: Object }[] }} params.files - the loaded files; the images
 *   in card order, each with the settings to save.
 * @param {{ recording?: Object, topography?: Object, electrodes?: Object, esi?: Object,
 *   imaging?: Object, panelLayout: Object }} params.view - the parts as they go in the scene (see
 *   EegViewer's getEegSceneRef and NiiViewer's getImagingSceneRef), left out when there's nothing
 *   loaded for them; the layout as SplitPane gives it (the opposite of getPanelLayout).
 * @param {(file: File) => string} params.getFilePath - a file's path in its dataset (see
 *   useFileIntake).
 * @returns {Object} the scene, ready for JSON.stringify.
 */
export function buildScene({ name, files, view, getFilePath }) {
  const { panelLayout } = view;
  const pathOrNull = (file) => (file ? getFilePath(file) : null);

  // A DICOM series is listed by its folder, like in indexBidsFiles. One folder can give several
  // volumes, which all get the same settings on loading: it's listed once, with the first one's
  const imaging = new Map();
  for (const image of files.images) {
    for (const file of image.files) {
      const path = getFilePath(file);
      const isInFolder = path.includes('/');
      const imagePath =
        isDicomName(file.name) && isInFolder ? path.slice(0, path.lastIndexOf('/')) : path;
      if (!imaging.has(imagePath)) imaging.set(imagePath, image.settings);
    }
  }

  return {
    videpe: 'scene',
    version: 1,
    name,
    files: {
      recording: pathOrNull(files.recording),
      electrodes: pathOrNull(files.electrodes),
      inverseSolution: pathOrNull(files.inverseSolution),
      montage: null,
      imaging: [...imaging].map(([path, settings]) => ({ path, settings })),
    },
    view: {
      recording: view.recording,
      topography: view.topography,
      electrodes: view.electrodes,
      esi: view.esi,
      imaging: view.imaging,
      ...(panelLayout.maximized && { maximizedPanel: PANEL_NAMES[panelLayout.maximized] }),
      eegPanelSize: Math.round(panelLayout.leftPercent * 100) / 100,
      panelsSwapped: panelLayout.swapped,
    },
  };
}

/**
 * The name the save dialog starts with.
 *
 * @param {{ recording: File|null, images: { files: File[] }[] }} files - see buildScene.
 * @returns {string} the recording's file name without extension and BIDS suffix (e.g.
 *   'sub-01_task-rest'), else the first image's name.
 */
export function getDefaultSceneName({ recording, images }) {
  if (recording) return recording.name.replace(/\.[^.]+$/, '').replace(/_(eeg|ieeg|meg)$/, '');
  return images[0]?.files[0].name.split('.')[0] ?? '';
}

/**
 * @param {string} name - the scene's name.
 * @returns {string|null} the file name for it: without characters Windows doesn't allow, and with
 *   '_' for spaces. Null when nothing is left.
 */
export function getSceneFileName(name) {
  const baseName = name.toLowerCase().endsWith(SCENE_EXTENSION)
    ? name.slice(0, -SCENE_EXTENSION.length)
    : name;
  const cleaned = baseName.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|[_.]+$/g, '');
  return cleaned ? `${cleaned}${SCENE_EXTENSION}` : null;
}
