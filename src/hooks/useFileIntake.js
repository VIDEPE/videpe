import toast from 'react-hot-toast';
import { isEegRecordingFile } from '@/utils/launchFiles';
import { sortDroppedFiles } from '@/utils/sortDroppedFiles';

/**
 * One intake for every drop zone: whatever is dropped or picked (on either panel) is sorted by
 * the viewer that opens it, so a folder or zip with EEG and imaging files ends up in both.
 *
 * @param {Object} options
 * @param {boolean} options.isEegLoaded - a recording is shown; a new recording is then skipped.
 * @param {(files: File[]) => Promise} options.handleEegFiles - useEegFileIntake's handler
 *   (recording, electrode positions, inverse solutions, montages).
 * @param {(files: File[]) => Promise} options.loadImagingFiles - loads imaging into the empty
 *   Neuroimaging panel.
 * @param {{ current: ((files: File[]) => Promise) | null }} options.appendImagingFilesRef - set by
 *   NiiViewer to its own handler, which adds layers to the ones already shown.
 * @param {boolean} options.isImagingLoaded - NiiViewer is shown, so imaging is appended.
 * @returns {{ handleFiles: (items: { file: File, path: string }[]) => Promise<void> }} the
 *   onFiles for every drop zone, taking the zone's { file, path } items (path = where the file
 *   was in the drop); resolves once both viewers have finished loading.
 */
export function useFileIntake({
  isEegLoaded,
  handleEegFiles,
  loadImagingFiles,
  appendImagingFilesRef,
  isImagingLoaded,
}) {
  const handleFiles = async (items) => {
    // The viewers only need the Files; the paths are for choosing what to load (BIDS)
    const files = items.map((item) => item.file);

    // Split by viewer: EEG intake files, imaging files, and known non-images (see sortDroppedFiles)
    const { eegFiles, imagingFiles, skippedFiles } = await sortDroppedFiles(files);

    // With a recording loaded, a new one is skipped (replacing it needs a reset first);
    // electrodes, inverse solutions and montages still go through
    const skippedRecordings = isEegLoaded
      ? eegFiles.filter((file) => isEegRecordingFile(file.name))
      : [];
    const eegToLoad = eegFiles.filter((file) => !skippedRecordings.includes(file));

    // Both viewers load at the same time; their promises are awaited at the end
    const loads = [];

    // handleEegFiles keeps the last of each companion type and waits for a recording's missing files
    if (eegToLoad.length > 0) loads.push(handleEegFiles(eegToLoad));

    // Tell the user why the recording didn't load, and how to load it instead
    if (skippedRecordings.length > 0) {
      const warning = `EEG recording already loaded: reset the EEG panel to load another.\nSkipped:\n${skippedRecordings
        .map((file) => `- ${file.name}`)
        .join('\n')}`;

      toast(warning, { icon: '⚠️' });
    }

    // Imaging is added to what's already shown (NiiViewer's own handler), or loaded fresh
    if (imagingFiles.length > 0) {
      loads.push(
        isImagingLoaded
          ? appendImagingFilesRef.current?.(imagingFiles)
          : loadImagingFiles(imagingFiles)
      );
    }

    // Summary of where the files went, only when it adds something: for a mixed drop (e.g. a
    // folder with EEG and imaging), or when nothing could be opened (else the drop does nothing)
    const usedGroups = [eegToLoad, imagingFiles, skippedFiles].filter((g) => g.length > 0).length;
    const nothingOpened = eegToLoad.length === 0 && imagingFiles.length === 0;
    if (usedGroups > 1 || (nothingOpened && skippedFiles.length > 0)) {
      const eegText = eegToLoad.length > 0 ? `- EEG: ${eegToLoad.length}` : '';
      const imagingText = imagingFiles.length > 0 ? `- Neuroimaging: ${imagingFiles.length}` : '';
      const skippedText = skippedFiles.length > 0 ? `- Skipped: ${skippedFiles.length}` : '';
      // filter(Boolean) drops the empty parts, so they don't become blank lines
      toast(['Files:', eegText, imagingText, skippedText].filter(Boolean).join('\n'));
    }

    // Resolve once both viewers are done (callers and tests check the result afterwards)
    await Promise.all(loads);
  };

  return { handleFiles };
}
