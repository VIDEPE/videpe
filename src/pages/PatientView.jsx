import { Niivue, DRAG_MODE } from '@niivue/niivue';
import { ArrowLeft, ChevronDown, ChevronUp, FolderOpen, Info, Save } from 'lucide-react';
import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import toast from 'react-hot-toast';
import { Link } from 'react-router-dom';
// Components
import { BidsSelectionDialog } from '@/components/BidsSelectionDialog';
import { ColorBlindToggle } from '@/components/ColorBlindToggle';
import { EegViewer } from '@/components/EegViewer';
import { FileDropZone } from '@/components/FileDropZone';
import { FullWidthLayout } from '@/components/FullWidthLayout';
import { GuidedTour } from '@/components/GuidedTour';
import { NiiViewer } from '@/components/NiiViewer';
import { SaveSceneDialog } from '@/components/SaveSceneDialog';
import { SplitPane } from '@/components/SplitPane';
import { ThemeToggle } from '@/components/ThemeToggle';
import { ResearchUseBadge } from '@/components/VidepeLogo';
import { VidepeTitle } from '@/components/VidepeTitle';
// Utils
import {
  EEG_FORMAT_EXTENSIONS,
  ELEC_POS_EXTENSIONS,
  INV_SOLUTIONS_EXTENSIONS,
  MONTAGE_EXTENSIONS,
  SUPPORTED_EEG_FORMATS,
} from '@/loaders/eegFormatRegistry';
import {
  buildScene,
  getDefaultSceneName,
  getMontageFileName,
  getSceneFileName,
} from '@/utils/buildVidepeScene';
import { buildElectrodeLayer } from '@/utils/eegTopographyUtils';
import { downloadTextFile } from '@/utils/fileDownload';
import { IMAGING_DROPZONE_DESCRIPTION } from '@/utils/imagingFormats';
import {
  cleanLayerSettings,
  filesToLayers,
  NII_LOADING_TOAST_ID,
  rotateViews,
} from '@/utils/NiiViewer.utils';
import { emptySpaceDoubleClickProps } from '@/utils/emptySpaceDoubleClick';
import { cn } from '@/utils/utils';
// Hooks
import { useDemoData } from '@/hooks/useDemoData';
import { useEegFileIntake } from '@/hooks/useEegFileIntake';
import { useElectricalSourceImaging } from '@/hooks/useElectricalSourceImaging';
import { useFileIntake } from '@/hooks/useFileIntake';
import { DEFAULT_CAMERA_ANGLE } from '@/hooks/useSceneImagingView';
import { useHostAppSession } from '@/hostApp/HostAppSessionContext';
import { useHostAppData } from '@/hostApp/useHostAppData';
import { useShanoirSession } from '@/shanoir/ShanoirSessionContext';
import { useShanoirData } from '@/shanoir/useShanoirData';

// Assets
import neuxelecLogo from '@/assets/neuxelec_logo.ico';
import shanoirLogo from '@/assets/shanoirLogoBlack.svg';

// Shared title styling — keeps "Neuroimaging" and the toggle's labels visually
// consistent, and both header bars the same height (TrafficLightButtons are 16px tall).
const PANEL_TITLE_CLASS = 'h-7 flex items-center text-xl font-medium leading-none text-heading';
const PANEL_SUBTITLE_CLASS = 'text-xs font-medium text-foreground pl-2';

// The two demo buttons in the top bar, by the demo key useDemoData's handleLoadDemo takes
const DEMO_BUTTONS = [
  {
    key: 'eeg',
    label: 'EEG Demo',
    title: 'Load a scalp EEG demo, with an inverse solution, to test VIDEPE without your own files',
  },
  {
    key: 'ieeg',
    label: 'iEEG Demo',
    title: 'Load an intracranial (SEEG) demo to test VIDEPE without your own files',
  },
];

// Everything the initial EEG dropzone handles: recordings, electrode positions, inverse
// solutions and montages. Built from the registry, so the file picker never falls behind a
// newly added format.
const EEG_DROPZONE_ACCEPTED_FORMATS = [
  ...EEG_FORMAT_EXTENSIONS,
  ...ELEC_POS_EXTENSIONS,
  ...INV_SOLUTIONS_EXTENSIONS,
  ...MONTAGE_EXTENSIONS,
].join(',');

// What the initial EEG dropzone lists: one row per recording format (from the registry, so a new
// format is listed automatically), then electrode positions, inverse solutions and montages
const EEG_DROPZONE_DESCRIPTION = [
  ...SUPPORTED_EEG_FORMATS.map((format) => ({
    label: `${format.name}:`,
    value: format.extensions.join(' + '),
  })),
  { label: 'Electrode Positions:', value: '.elc + .tsv' },
  { label: 'Inverse Solution:', value: '.mat (FieldTrip)' },
  { label: 'Montage:', value: '.mtg (AnyWave, Cartool)' },
];

export const PatientView = () => {
  // Prevent default browser drag-and-drop behavior (e.g., opening files in a new tab)
  useEffect(() => {
    const prevent = (e) => e.preventDefault();
    document.addEventListener('dragover', prevent);
    document.addEventListener('drop', prevent);
    return () => {
      document.removeEventListener('dragover', prevent);
      document.removeEventListener('drop', prevent);
    };
  }, []);

  // Banner collapse state: always starts expanded (not remembered across reloads). isBannerExpanding
  // is true while the expand animation runs, as the content must stay clipped until it has finished.
  const [isBannerCollapsed, setIsBannerCollapsed] = useState(false);
  const [isBannerExpanding, setIsBannerExpanding] = useState(false);
  const toggleBanner = () => {
    setIsBannerExpanding(isBannerCollapsed);
    setIsBannerCollapsed(!isBannerCollapsed);
  };

  const [eeg, setEeg] = useState(null); // recording provider: { channelNames, fs, tMax, getChunk }
  const [eegSourceName, setEegSourceName] = useState(null); // name of the EEG recording loaded by a launching app (Shanoir: the dataset, host app: the file), shown in the EEG panel header
  const [layers, setLayers] = useState([]); // image volumes/meshes loaded from files
  // Whether NiiViewer holds layers dropped into its own internal dropzone — those never
  // touch `layers` above, so this prevents wrongly unmounting NiiViewer (and discarding
  // them) when e.g. a montage-editor channel-type edit clears electrodeLayer.
  const [niiHasOwnContent, setNiiHasOwnContent] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const eegReadyResolveRef = useRef(null); // set before demo/shanoir/host-app load; EegViewer calls it when charts are ready
  const niiReadyResolveRef = useRef(null); // set before demo/shanoir/host-app load; NiiViewer calls it when volumes are ready

  // Live EEG/electrode state lifted out of EegViewer — drives the intracranial connectome
  // layer in the Neuroimaging pane. { isIntracranial, matched, voltages } | null.
  const [electrodeSnapshot, setElectrodeSnapshot] = useState(null);
  // Per-click voltage snapshot lifted out of EegViewer — { isIntracranial, channelNames,
  // voltages } | null. isIntracranial here is EegViewer's live channelSettings-derived
  // majority, not a manually-set recording type (there's no toggle anymore).
  const [channelSnapshot, setChannelSnapshot] = useState(null);
  // channelSettings type per channelNames index, reported independent of any plot click —
  // lets the Inverse Solution LED/ESI toggle react to a montage-editor type edit right away
  // instead of waiting for the next topo click to refresh channelSnapshot.
  const [channelTypes, setChannelTypes] = useState([]);
  const [electrodeRenderEnabled, setElectrodeRenderEnabled] = useState(false); // boolean to enable/disable the 3D rendering of the electrodes
  const [esiEnabled, setEsiEnabled] = useState(false); // boolean to enable/disable showing the Electrical Source Imaging layer — same gating pattern as electrodeRenderEnabled

  const [clickedEegChannelPos, setClickedEegChannelPos] = useState({ pos: null, clickId: null });

  const {
    inverseSolutionFile,
    inverseSolutionFileName,
    esiChannelMatchCount,
    esiChannelTotalCount,
    isEsiChannelMatchGoodForLed,
    esiNonEegChannelNames,
    esiLayer,
    handleInverseSolutionFile,
    resetInverseSolution,
  } = useElectricalSourceImaging({
    channelSnapshot,
    channelNames: eeg?.channelNames,
    channelTypes,
    esiEnabled,
  });

  const {
    pendingEegFiles,
    eegHint,
    recordingFile,
    customElectrodes,
    customElecPosFile,
    customElecPosFileName,
    droppedMontage,
    handleElecPosFile,
    handleMontageTemplate,
    handleEegFiles,
    resetIntake,
  } = useEegFileIntake({
    setEeg,
    setIsLoading,
    onInverseSolutionFile: handleInverseSolutionFile,
  });

  const { loadingDemo, handleLoadDemo } = useDemoData({
    setEeg,
    setLayers,
    handleElecPosFile,
    handleInverseSolutionFile,
    setIsLoading,
    eegReadyResolveRef,
    niiReadyResolveRef,
  });
  const [isTourOpen, setIsTourOpen] = useState(false);
  const [tourDemoKey, setTourDemoKey] = useState('eeg');
  const handleDemoLoad = async (demoKey) => {
    await handleLoadDemo(demoKey);
    setTourDemoKey(demoKey);
    setIsTourOpen(true);
  };

  const shanoirSession = useShanoirSession(); // null, or { client, examinationId }

  const { isShanoirLoading } = useShanoirData({
    handleEegFiles,
    setLayers,
    setShanoirEegName: setEegSourceName,
    eegReadyResolveRef,
    niiReadyResolveRef,
    client: shanoirSession?.client, // the client, or undefined
    examinationId: shanoirSession?.examinationId, // the examinationId, or undefined
  });

  const hostAppSession = useHostAppSession(); // null, or { client, appName }

  const { isHostAppLoading, title: hostAppTitle } = useHostAppData({
    client: hostAppSession?.client, // the client, or undefined
    appName: hostAppSession?.appName,
    handleEegFiles,
    setLayers,
    setEegName: setEegSourceName,
    eegReadyResolveRef,
    niiReadyResolveRef,
  });

  // Launched by another app (Shanoir or a host app), rather than opened directly: no Back or
  // demo buttons, as leaving or resetting would discard the data the app handed over
  const isLaunched = Boolean(shanoirSession || hostAppSession);

  // Build the electrode layer if the toggle is on.
  // If snapshot is empty it generates a white bulb connectome
  // if there is a electrode snapshot taken from the uPlots,
  // then the voltage is represented in the node colour
  const electrodeLayer = useMemo(() => {
    return electrodeRenderEnabled ? buildElectrodeLayer(electrodeSnapshot ?? {}) : null;
  }, [electrodeRenderEnabled, electrodeSnapshot]);

  // NiiViewer puts its own add-to-the-loaded-images handler here, so files dropped on any zone can be appended to what's shown
  const appendImagingFilesRef = useRef(null);

  // Whether the Neuroimaging pane currently has anything to show — same condition that
  // decides whether NiiViewer is mounted at all (below) and whether its reset button appears.
  const niiViewerHasContent =
    layers.length > 0 || Boolean(electrodeLayer) || Boolean(esiLayer) || niiHasOwnContent;

  // when both these flags are true, then the two plots can be synchronised
  const [niiNvReady, setNiiNvReady] = useState(false); // flag when the NiiViewer canvas is initialised
  const [topoNvReady, setTopoNvReady] = useState(false); // flag when EegTopoViewer canvas is initialised
  // useCallback returns the same function every render, instead of a new one each time —
  // EegTopoViewer's setup effect can then list it as a dependency without re-running on
  // every PatientView re-render.
  const handleTopoNvReady = useCallback(() => setTopoNvReady(true), []);
  // Flags indicating whether the topography/imaging NiiVue canvas currently has a 3D scene with a 3D extent.
  // The rotation sync — broadcastTo() — between them must stay off unless BOTH do. It'll throw 'zero-extend warnings'.
  // 'Zero 3D extend' happens for an empty scene AND for a connectome-only scene (intracranial electrodes / ESI in connectome
  // mode), therefor a "has a volume or mesh", not merely "has any layer" condition is needed.
  // EegTopoViewer always builds a real convex-hull surface mesh => topoHasContent always implies a usable extent.
  // NiiViewer reports its own via onHas3DExtentChange, which is set to 'false' on unmount (see useSharedNiiVueInstance.js)
  const [topoHasContent, setTopoHasContent] = useState(false); // reported by EegViewer/EegTopoViewer
  const [niiHas3DExtent, setNiiHas3DExtent] = useState(false); // reported by NiiViewer

  // Lazy ref init — created once, never replaced. A cleanup-based useEffect would let
  // StrictMode's remount cycle recreate this and break NiiViewer's canvasReadyRef guard.
  const nvRef_niiviewer = useRef(null);
  if (nvRef_niiviewer.current === null) {
    nvRef_niiviewer.current = new Niivue({
      isOrientCube: true,
      dragAndDropEnabled: false,
      show3Dcrosshair: true,
      // Right-drag zooms the 2D slices around the crosshair (up/down) instead of NiiVue's default
      // contrast windowing. Only here: the topography viewer is a 3D render only, where the
      // scroll wheel already zooms.
      dragMode: DRAG_MODE.slicer3D,
    });
  }

  // Same lazy-ref pattern as nvRef_niiviewer, for the topography view's NiiVue instance.
  const nvRef_eegtopo = useRef(null);
  if (nvRef_eegtopo.current === null) {
    nvRef_eegtopo.current = new Niivue({
      isOrientCube: true,
      dragAndDropEnabled: false,
    });
  }

  // Once both viewers are ready and BOTH sides have a 3D scene, then and only then the 3D rotation
  // can be synced (see niiHas3DExtent/topoHasContent above for why).
  // Re-runs whenever this changes on either side (not just once at mount),
  // so e.g. closing the topo window, or resetting the imaging panel down to just an ESI connectome,
  // un-links the panels — broadcastTo([]) — instead of leaving a stale link to a now-degenerate NiiVue instance whose sync() would crash the still-focused panel.
  useEffect(() => {
    if (!niiNvReady || !topoNvReady) return;
    const nvNii = nvRef_niiviewer.current;
    const nvTopo = nvRef_eegtopo.current;
    if (niiHas3DExtent && topoHasContent) {
      nvNii.broadcastTo([nvTopo], { '2d': false, '3d': true });
      nvTopo.broadcastTo([nvNii], { '2d': false, '3d': true });
    } else {
      nvNii.broadcastTo([]);
      nvTopo.broadcastTo([]);
    }
  }, [niiNvReady, topoNvReady, niiHas3DExtent, topoHasContent]);

  // Handler that rotates both 3D views so it faces the selected position when
  // clicking an EEG channel label Rotating happens here rather than in NiiViewer because
  // PatientView owns both NiiVue instances and rotating the topography view should
  // still be possible even when NiiViewer isn't mounted
  const handleChannelPositionClick = (click) => {
    setClickedEegChannelPos(click);
    const { x, y, z } = click.pos;
    const nvNii = nvRef_niiviewer.current;
    const nvTopo = nvRef_eegtopo.current;
    // pivot from the imaging view only while it has a 3D scene, otherwise from the topography
    rotateViews(niiHas3DExtent ? [nvNii, nvTopo] : [nvTopo, nvNii], [x, y, z]);
  };

  // Handler for when imaging files are dropped or selected. It reads the files as ArrayBuffers and prepares them for visualization, updating state accordingly.
  // Shows the loading toast from the drop: converting a DICOM series can take seconds before
  // NiiViewer mounts and takes over the toast (same id) to turn it into its success message.
  // `sceneImages`: the images among them that a scene lists, with their settings (see filesToLayers).
  const loadImagingFiles = async (files, sceneImages) => {
    setIsLoading(true);
    toast.loading('Loading imaging data…', { id: NII_LOADING_TOAST_ID });
    try {
      const result = await filesToLayers(files, sceneImages);
      setLayers(result);
      // nothing to show, so NiiViewer won't mount to take the toast over
      if (result.length === 0) toast.dismiss(NII_LOADING_TOAST_ID);
    } catch (err) {
      // replaces the loading toast (same id), so it doesn't keep spinning
      toast.error(`Error loading imaging data:\n${err.message}`, { id: NII_LOADING_TOAST_ID });
    } finally {
      setIsLoading(false);
    }
  };

  const {
    handleFiles,
    selectionScreen,
    hasFolder,
    reopenFolder,
    recordingView,
    clearRecordingView,
    imagingView,
    clearImagingView,
    panelLayout,
    getFilePath,
    handleSelectionLoad,
    handleSelectionCancel,
  } = useFileIntake({
    isEegLoaded: Boolean(eeg),
    handleEegFiles,
    handleMontageTemplate,
    loadImagingFiles,
    appendImagingFilesRef,
    isImagingLoaded: niiViewerHasContent,
  });

  // A scene's electrodes and ESI layers: turned on with its recording, and its settings for them
  // (used when their cards are made, see layerState.js). Done during render (comparing against the
  // previous view), so the recording never shows without them first.
  const [sceneLayerSettings, setSceneLayerSettings] = useState({
    electrodes: {},
    esi: {},
    esiPosition: null,
  });
  const [prevRecordingView, setPrevRecordingView] = useState(recordingView);
  if (recordingView !== prevRecordingView) {
    setPrevRecordingView(recordingView);
    setElectrodeRenderEnabled(recordingView?.electrodes.enabled ?? false);
    setEsiEnabled(recordingView?.esi.enabled ?? false);
    setSceneLayerSettings({
      electrodes: cleanLayerSettings(recordingView?.electrodes),
      esi: cleanLayerSettings(recordingView?.esi),
      esiPosition: recordingView?.esiPosition ?? null,
    });
  }

  // A scene has its own crosshair: forget the last clicked channel, or NiiViewer would move there
  // when it opens
  const [prevImagingView, setPrevImagingView] = useState(imagingView);
  if (imagingView !== prevImagingView) {
    setPrevImagingView(imagingView);
    if (imagingView) setClickedEegChannelPos({ pos: null, clickId: null });
  }

  // Its topography's 3D camera; here, as this component owns the NiiVue instance
  useEffect(() => {
    const camera = recordingView?.topographyCamera;
    if (!camera) return;
    nvRef_eegtopo.current.setRenderAzimuthElevation(camera.azimuth, camera.elevation);
    nvRef_eegtopo.current.setScale(camera.zoom);
  }, [recordingView]);

  // Without a Node Metric these electrodes don't have
  const electrodeInitialSettings = useMemo(() => {
    const { electrodeDisplayMode, ...settings } = sceneLayerSettings.electrodes;
    const modes = ['none', 'voltage', ...(electrodeLayer?.availableMetrics ?? [])];
    return modes.includes(electrodeDisplayMode) ? sceneLayerSettings.electrodes : settings;
  }, [sceneLayerSettings.electrodes, electrodeLayer?.availableMetrics]);

  // The user's toggles. Turning a layer off drops the scene's settings for it, so it starts with
  // the defaults when it's turned on again
  const handleElectrodeRenderChange = (enabled) => {
    setElectrodeRenderEnabled(enabled);
    if (!enabled) setSceneLayerSettings((prev) => ({ ...prev, electrodes: {} }));
  };
  const handleEsiEnabledChange = (enabled) => {
    setEsiEnabled(enabled);
    if (!enabled) setSceneLayerSettings((prev) => ({ ...prev, esi: {}, esiPosition: null }));
  };

  // Saving a scene: Save Scene gathers what's loaded and opens the dialog that asks for its name
  const getImagingSceneRef = useRef(null); // NiiViewer puts a function here that gives its part
  const getEegSceneRef = useRef(null); // likewise for EegViewer
  const getPanelLayoutRef = useRef(null); // and SplitPane
  const [sceneToSave, setSceneToSave] = useState(null); // its { files, view }, while the dialog is open
  // A demo's recording and images don't come from files, so a scene couldn't find them again
  const canSaveScene = Boolean(recordingFile) || layers.some((layer) => layer.files);
  const handleSaveScene = () => {
    const { montage, ...eegView } = getEegSceneRef.current?.() ?? {}; // nothing without a recording
    const imagingScene = getImagingSceneRef.current?.(); // undefined while NiiViewer isn't shown
    // The electrodes or ESI in the scene. On without a card yet (nothing clicked in the EEG): the
    // settings of the scene that's open now, which the card will get
    const getLayerView = (enabled, cardSettings, openSceneSettings) =>
      enabled ? { enabled, ...(cardSettings ?? openSceneSettings) } : { enabled };
    setSceneToSave({
      files: {
        recording: recordingFile,
        electrodes: customElecPosFile,
        inverseSolution: inverseSolutionFile,
        montage,
        images: imagingScene?.images ?? [],
      },
      view: {
        ...eegView,
        // These two are made from the recording
        ...(recordingFile && {
          electrodes: getLayerView(
            electrodeRenderEnabled,
            imagingScene?.electrodes,
            sceneLayerSettings.electrodes
          ),
          esi: getLayerView(esiEnabled, imagingScene?.esi, {
            ...sceneLayerSettings.esi,
            position: sceneLayerSettings.esiPosition ?? undefined, // undefined isn't written
          }),
        }),
        imaging: imagingScene?.imaging,
        panelLayout: getPanelLayoutRef.current(),
      },
    });
  };
  const handleSceneNamed = (name) => {
    const scene = buildScene({ name, ...sceneToSave, getFilePath });
    downloadTextFile(JSON.stringify(scene, null, 2), getSceneFileName(name), 'application/json');
    const montageText = sceneToSave.files.montage?.text; // undefined for a template
    if (montageText) downloadTextFile(montageText, getMontageFileName(name));
    setSceneToSave(null);
  };

  // SplitPane's left (EEG) panel reset button — clears only the EEG side (recording,
  // pending files, electrode positions, inverse solution/ESI).
  // Leaves `layers`/`niiHasOwnContent` untouched, so any imaging data already loaded in
  // the Neuroimaging panel survives; the electrode connectome layer built from EEG
  // state does get cleared, via setElectrodeSnapshot(null) below.
  const handleEegReset = () => {
    setEeg(null);
    resetIntake();
    clearRecordingView();
    setElectrodeSnapshot(null);
    resetInverseSolution();
    setChannelSnapshot(null);
    setElectrodeRenderEnabled(false);
    setEsiEnabled(false);
    setEegSourceName(null);
    setClickedEegChannelPos({ pos: null, clickId: null });
    // The topography's NiiVue instance is reused for the next recording (its zoom is set on opening)
    const { azimuth, elevation } = DEFAULT_CAMERA_ANGLE;
    nvRef_eegtopo.current.setRenderAzimuthElevation(azimuth, elevation);
  };

  // SplitPane's right (Neuroimaging) panel reset button — clears only the imaging volumes
  // dropped via PatientView's `layers` state and NiiViewer's own internal dropzone flag.
  // Leaves the EEG side, and therefore the intracranial/ESI connectome layers derived
  // from it, untouched — NiiViewer stays mounted and simply re-renders without `layers`.
  const handleImagingReset = () => {
    clearImagingView();
    setLayers([]);
    setNiiHasOwnContent(false);
  };

  // Top-bar "Reset" button — clears both panels back to their empty drop zone state, as
  // if the page had just loaded. State to clear belongs in one of the two panel resets above.
  // The last dropped folder is kept, so Navigate folder still works.
  const handleReset = () => {
    handleEegReset();
    handleImagingReset();
  };

  // The selection screen's Load. Opened with Navigate folder, it replaces what's loaded
  const handleDialogLoad = (...args) => {
    if (selectionScreen.isReopened) handleReset();
    return handleSelectionLoad(...args);
  };

  // Called by NiiViewer/useLayerLoader when one or more layers passed via `layers` failed to
  // load. NiiViewer already drops the failed layers from its own local orderedLayers/
  // layerSettings, but that state is internal to NiiViewer — without this, PatientView's own
  // `layers` stays non-empty forever, keeping niiViewerHasContent true and NiiViewer mounted in
  // a permanently broken state instead of reverting to the dropzone. Only removes the failed
  // urls (not a full reset) so a load that's a partial success keeps showing what did load.
  const handleLoadError = (failedUrls) => {
    setLayers((prev) => prev.filter((layer) => !failedUrls.has(layer.url)));
  };

  return (
    <FullWidthLayout>
      {/* Banner, collapsible to a slim strip */}
      <div
        data-testid="banner"
        className="shrink-0 relative min-h-6 border-b border-border"
        {...emptySpaceDoubleClickProps(toggleBanner)}
      >
        {/* Strip title, shown while collapsed */}
        <span
          data-testid="banner-strip-title"
          aria-hidden={!isBannerCollapsed}
          className={cn(
            'absolute inset-x-0 top-0 h-6 flex items-center justify-center',
            'text-sm font-medium text-heading select-none pointer-events-none',
            'transition-opacity duration-200',
            isBannerCollapsed ? 'opacity-100' : 'opacity-0'
          )}
        >
          VIDEPE
        </span>

        {/* Banner content, animated like the imaging layer cards */}
        <div
          className={cn(
            'grid transition-[grid-template-rows] duration-200 ease-in-out',
            isBannerCollapsed ? 'grid-rows-[0fr]' : 'grid-rows-[1fr]'
          )}
          aria-hidden={isBannerCollapsed}
          inert={isBannerCollapsed}
          onTransitionEnd={(e) => {
            if (e.target === e.currentTarget) setIsBannerExpanding(false);
          }}
        >
          {/* Not clipped once open, so the RUO disclaimer card can open below the banner */}
          <div className={cn((isBannerCollapsed || isBannerExpanding) && 'overflow-hidden')}>
            {/* Top bar: 3-column grid with equal side columns (1fr | auto | 1fr), so the title stays
                centered on the screen however wide the left/right content is */}
            <div className="grid grid-cols-[1fr_auto_1fr] items-start">
              {/* Left column: Back + the demo buttons (or, when launched: About + where the data came from) in normal flow — top bar never scrolls so fixed isn't needed */}
              {/* self-stretch: full banner height, so the launched-mode logo row can center in the space below the About button */}
              <div className="self-stretch flex flex-col items-start gap-2.5 px-5 max-sm:px-2 py-2 z-10">
                {isLaunched ? (
                  /* Launched from Shanoir or a host app: no Back (leaving the patient view would discard
                     the loaded data), but the About page in a new tab. BASE_URL drops the launch URL's
                     ?examinationId, so that tab opens plain VIDEPE instead of signing in and loading again.
                     (A host-app token isn't in the URL any more, and a new tab doesn't get this tab's
                     sessionStorage, so that tab doesn't relaunch either.) */
                  <a
                    href={`${import.meta.env.BASE_URL}#/about`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="button button-neutral flex items-center gap-2 whitespace-nowrap"
                    title="Opens in a new tab"
                  >
                    <Info size={16} /> About VIDEPE
                  </a>
                ) : (
                  // flex-wrap: on a narrow screen they go below each other
                  <div className="flex flex-wrap gap-2">
                    <Link
                      to="/"
                      className="button button-neutral flex items-center gap-2 whitespace-nowrap"
                    >
                      <ArrowLeft size={16} /> Back
                    </Link>
                    {hasFolder && (
                      <button
                        type="button"
                        className="button button-neutral flex items-center gap-2 whitespace-nowrap"
                        onClick={reopenFolder}
                        disabled={isLoading}
                        title="Load something else from the last dropped folder"
                      >
                        <FolderOpen size={16} /> Navigate folder
                      </button>
                    )}
                  </div>
                )}
                {/* Normal VIDEPE Top button layout (Back + Demo buttons) */}
                {shanoirSession ? (
                  /* Launched from Shanoir: the Shanoir logo instead of the demo/reset button.
                     max-w-none on the logos: Tailwind's base img max-width: 100% makes the grid count an
                     image as 0 wide when sizing the column, so it overlapped the title column's badge.
                     flex-wrap: on narrow screens the text moves below the logo instead of widening the page.
                     flex-1 content-center: fills the space below the About button, centered in it */
                  <div className="flex-1 flex flex-wrap content-center items-baseline gap-x-2 gap-y-1">
                    <img
                      src={shanoirLogo}
                      alt="Shanoir logo"
                      className="app-logo h-7 w-auto max-w-none"
                    />
                    <span className="text-xs text-foreground">
                      Examination ID: {shanoirSession.examinationId}
                    </span>
                  </div>
                ) : hostAppSession ? (
                  /* Launched from a host app: its name and the launch's title, as plain text — no
                     logo, as the Shanoir logo is reserved for the official Shanoir collaboration.
                     Only NeuXelec has its own logo: an icon without the name in it, so the name stays,
                     and no app-logo class, as that would invert the logo's colors in dark mode.
                     flex-1 content-center: fills the space below the About button, centered in it */
                  <div className="flex-1 flex flex-wrap content-center items-center gap-x-2 gap-y-1">
                    {/* No flex-wrap: the logo and "Opened from …" always stay side by side */}
                    <div className="flex items-center gap-2">
                      {hostAppSession.appName === 'NeuXelec' && (
                        <img
                          src={neuxelecLogo}
                          alt="NeuXelec logo"
                          className="h-7 w-auto max-w-none"
                        />
                      )}
                      <span className="text-xs font-bold text-foreground">
                        Opened from {hostAppSession.appName}
                      </span>
                    </div>
                    {hostAppTitle && (
                      <span className="text-xs text-foreground italic">{hostAppTitle}</span>
                    )}
                  </div>
                ) : (eeg || layers.length > 0 || pendingEegFiles.length > 0) && !loadingDemo ? (
                  /* Normal VIDEPE with data loaded: one Reset button in place of the demo buttons.
                     Not while a demo loads, as its EEG is set before its volumes: the demo buttons
                     stay until the whole demo has loaded */
                  <button
                    type="button"
                    className="button whitespace-nowrap"
                    onClick={handleReset}
                    disabled={isLoading || isShanoirLoading || isHostAppLoading}
                    title="Reset both viewers"
                  >
                    Reset
                  </button>
                ) : (
                  /* Normal VIDEPE without data: the EEG and iEEG demo buttons side by side. Both are
                     disabled while either loads; only the clicked one says "Loading…".
                     flex-wrap: on a phone they go below each other instead of widening the page */
                  <div className="flex flex-wrap gap-2">
                    {DEMO_BUTTONS.map(({ key, label, title }) => (
                      <button
                        key={key}
                        type="button"
                        className={cn(
                          'button whitespace-nowrap',
                          loadingDemo !== key && 'button-neutral'
                        )}
                        onClick={() => handleDemoLoad(key)}
                        disabled={isLoading || isShanoirLoading || isHostAppLoading}
                        title={loadingDemo === key ? `Loading ${label} data…` : title}
                      >
                        {loadingDemo === key ? 'Loading…' : label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Center column: title, centered on the screen because the side columns are equally wide */}
              <div className="flex flex-col items-center justify-center py-2 text-center select-none pointer-events-none">
                {/* revealFrom="lg": the opened title also needs room for the side columns' content */}
                <VidepeTitle revealFrom="lg" className="!mt-1.5 !mb-0" />{' '}
                {/* ! is needed to overwrite the H1 class margins */}
                <ResearchUseBadge className="pb-0.5" />
              </div>

              {/* Right column: colorblind and theme toggles, with Save Scene below them.
                  self-stretch: full banner height, so the button lines up with the collapse button */}
              <div className="self-stretch flex flex-col items-end justify-between px-1 pt-2">
                <div className="flex flex-row">
                  <ColorBlindToggle className="" />
                  <ThemeToggle className="" />
                </div>
                {/* Not when launched by another app: its files aren't on the user's computer */}
                {!isLaunched && (
                  <button
                    type="button"
                    // mr-9: room for the collapse button, which is placed over the banner's corner
                    className="button button-neutral flex items-center gap-2 whitespace-nowrap mr-9 mb-1"
                    data-tour="save-scene"
                    onClick={handleSaveScene}
                    disabled={!canSaveScene || isLoading}
                    title={
                      canSaveScene
                        ? 'Save which files are loaded and how they are shown, to open them again later'
                        : 'Load your own files first to save them as a scene'
                    }
                  >
                    <Save size={16} /> Save Scene
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Collapse/expand button, above the panel header's X (right-3 + w-4: SplitPane's header padding and the X's width) */}
        <div
          className={cn(
            'absolute right-3 h-6 w-4 flex items-center justify-center z-20',
            isBannerCollapsed ? 'bottom-0' : 'bottom-1'
          )}
        >
          <button
            type="button"
            onClick={toggleBanner}
            className="button button-outline size-icon"
            title={
              isBannerCollapsed
                ? 'Expand banner (or double-click the strip)'
                : 'Collapse banner (or double-click empty banner space)'
            }
            aria-label={isBannerCollapsed ? 'Expand banner' : 'Collapse banner'}
            aria-expanded={!isBannerCollapsed}
          >
            {isBannerCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </button>
        </div>
      </div>

      <SplitPane
        layout={panelLayout}
        getLayoutRef={getPanelLayoutRef}
        leftLabel={
          <span className={PANEL_TITLE_CLASS}>
            EEG
            {eeg && eegSourceName && (
              // truncate: long names end in "…" instead of pushing the header buttons away; the
              // full name shows on hover (pointer-events-auto, as SplitPane's header ignores the mouse)
              <span
                className={`${PANEL_SUBTITLE_CLASS} truncate pointer-events-auto`}
                title={eegSourceName}
              >{`- ${eegSourceName}`}</span>
            )}
          </span>
        }
        rightLabel={<span className={PANEL_TITLE_CLASS}>Neuroimaging</span>}
        onLeftReset={eeg || pendingEegFiles.length > 0 ? handleEegReset : undefined}
        onRightReset={niiViewerHasContent ? handleImagingReset : undefined}
        left={
          eeg ? (
            <EegViewer
              nvRef_eegtopo={nvRef_eegtopo}
              provider={eeg}
              channelNames={eeg.channelNames}
              onViewReady={() => eegReadyResolveRef.current?.()} // charts ready
              onTopoNvReady={handleTopoNvReady} // topo canvas ready
              customElectrodes={customElectrodes}
              customElecPosFileName={customElecPosFileName}
              inverseSolutionFileName={inverseSolutionFileName}
              esiChannelMatchCount={esiChannelMatchCount}
              esiChannelTotalCount={esiChannelTotalCount}
              isEsiChannelMatchGoodForLed={isEsiChannelMatchGoodForLed}
              esiNonEegChannelNames={esiNonEegChannelNames}
              droppedMontage={droppedMontage}
              recordingView={recordingView}
              onElecPosFile={handleElecPosFile}
              onElectrodeSnapshotChange={setElectrodeSnapshot}
              onChannelSnapshotChange={setChannelSnapshot}
              onChannelTypesChange={setChannelTypes}
              onTopoHasContentChange={setTopoHasContent}
              electrodeRenderEnabled={electrodeRenderEnabled}
              onElectrodeRenderChange={handleElectrodeRenderChange}
              esiEnabled={esiEnabled}
              onEsiEnabledChange={handleEsiEnabledChange}
              onChannelPositionClick={handleChannelPositionClick}
              getEegSceneRef={getEegSceneRef}
              onFiles={handleFiles}
            />
          ) : (
            <div className="h-full p-2">
              <FileDropZone
                onFiles={handleFiles}
                accepted_formats={EEG_DROPZONE_ACCEPTED_FORMATS}
                label={'Drop EEG files'}
                description={EEG_DROPZONE_DESCRIPTION}
                // Registered electrode-position/inverse-solution/montage files ride along in the same checkmark list as pending EEG files.
                pendingFiles={[
                  ...pendingEegFiles.map((f) => ({ name: `EEG Recording: ${f.name}` })),
                  ...(customElecPosFileName
                    ? [{ name: `Electrode positions: ${customElecPosFileName}` }]
                    : []),
                  ...(inverseSolutionFileName
                    ? [{ name: `Inverse solution: ${inverseSolutionFileName}` }]
                    : []),
                  ...(droppedMontage
                    ? [{ name: `Montage: ${droppedMontage.fileName ?? droppedMontage.templateId}` }]
                    : []),
                ]}
                hint={eegHint}
                className="h-full min-h-48"
              />
            </div>
          )
        }
        right={
          niiViewerHasContent ? (
            <NiiViewer
              nvRef={nvRef_niiviewer}
              layers={layers}
              electrodeLayer={electrodeLayer}
              esiLayer={esiLayer}
              electrodeInitialSettings={electrodeInitialSettings}
              esiInitialSettings={sceneLayerSettings.esi}
              esiPosition={sceneLayerSettings.esiPosition}
              imagingView={imagingView}
              isSceneMoment={
                channelSnapshot !== null &&
                channelSnapshot.timepoint === recordingView?.snapshotTime
              }
              onHasContentChange={setNiiHasOwnContent}
              onHas3DExtentChange={setNiiHas3DExtent}
              onViewReady={() => niiReadyResolveRef.current?.()}
              onNiiNvReady={() => setNiiNvReady(true)}
              onElectrodeLayerDismissed={() => handleElectrodeRenderChange(false)}
              onEsiLayerDismissed={() => handleEsiEnabledChange(false)}
              onLoadError={handleLoadError}
              clickedEegChannelPos={clickedEegChannelPos}
              nvTopoRef={nvRef_eegtopo}
              appendImagingFilesRef={appendImagingFilesRef}
              getImagingSceneRef={getImagingSceneRef}
              onFiles={handleFiles}
            />
          ) : (
            <div className="h-full p-2">
              {/* No accepted_formats: NiiVue reads dozens of formats beyond the listed ones, and an
                  accept list would hide those in the file picker. The description says so. */}
              <FileDropZone
                onFiles={handleFiles}
                label="Drop imaging files"
                description={IMAGING_DROPZONE_DESCRIPTION}
                className="h-full min-h-48"
              />
            </div>
          )
        }
      />

      {/* BIDS selection screen, for a dropped dataset that offers a choice (see useFileIntake) */}
      {selectionScreen && (
        <BidsSelectionDialog
          key={selectionScreen.id} // a new drop while it's open starts over
          index={selectionScreen.index}
          initialSelection={selectionScreen.initialSelection}
          onLoad={handleDialogLoad}
          onCancel={handleSelectionCancel}
        />
      )}

      {/* Asks for a name for the scene to save */}
      {sceneToSave && (
        <SaveSceneDialog
          defaultName={getDefaultSceneName(sceneToSave.files)}
          hasMontageFile={Boolean(sceneToSave.files.montage?.text)}
          onSave={handleSceneNamed}
          onCancel={() => setSceneToSave(null)}
        />
      )}
      {isTourOpen && <GuidedTour demoKey={tourDemoKey} onClose={() => setIsTourOpen(false)} />}
    </FullWidthLayout>
  );
};
