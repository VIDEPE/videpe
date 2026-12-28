import { useRef, useEffect, useCallback } from 'react';
import { isAnyColorbarActive, ELECTRODE_LAYER_URL } from '@/utils/NiiViewer.utils';
import { selectEntry, selectLayerSettings, SYNC_GENERATED_LAYER } from '@/state/layerState';
import { applyElectrodeDisplayMode } from '@/utils/eegTopographyUtils';
import {
  EEG_NODE_POS_KEY,
  EEG_NODE_NEG_KEY,
  EEG_NODE_POS_COLORBLIND_KEY,
  EEG_NODE_NEG_COLORBLIND_KEY,
} from '@/utils/eegColormaps';

function hasSameElectrodeStructure(mesh, electrodeLayer) {
  return (
    mesh.nodes?.length === electrodeLayer.nodes.length &&
    mesh.nodes.every(
      (node, index) =>
        node.name === electrodeLayer.nodes[index].name &&
        node.x === electrodeLayer.nodes[index].x &&
        node.y === electrodeLayer.nodes[index].y &&
        node.z === electrodeLayer.nodes[index].z
    ) &&
    mesh.edges?.length === electrodeLayer.edges.length &&
    mesh.edges.every(
      (edge, index) =>
        edge.first === electrodeLayer.edges[index].first &&
        edge.second === electrodeLayer.edges[index].second
    )
  );
}

/**
 * Keeps the Electrodes connectome layer in sync with `electrodeLayer`: merges it into the
 * ImagingControls card list (NiiViewer's layer state), and builds/rebuilds/removes the
 * actual NiiVue mesh whenever its data changes. Display-mode changes update the existing
 * connectome's node data and GPU buffers in place; new electrode data still rebuilds it.
 *
 * @param {Object} params
 * @param {Object|null} params.electrodeLayer - connectome data to show (nodes/edges/calMax/
 *   name), or null to remove it. Kept separate from `layers` so a voltage-driven refresh
 *   never resets other layers' settings.
 * @param {Object} [params.initialSettings] - the settings a scene gives this layer, for when its
 *   card is made; anything left out gets its default.
 * @param {React.RefObject} params.nvRef - the shared NiiVue instance ref; both effects
 *   no-op until it's set.
 * @param {Object} params.layerState - NiiViewer's layer state (see layerState.js), read for
 *   this layer's own settings (by sentinel URL) and every layer's colorbar toggle.
 * @param {Function} params.dispatchLayers - layerState's dispatch, sent SYNC_GENERATED_LAYER
 *   whenever `electrodeLayer` changes.
 * @param {boolean} [params.colorBlindMode=false] - the app-wide colorblind mode (see
 *   useColorBlindMode); swaps the voltage node colormaps (and their colorbar) for the cividis
 *   variant. Metric display modes aren't voltage maps and keep the default colormaps.
 * @returns {Object}
 *   - `electrodeMeshRef` — the current mesh in the scene, or null. Read-only outside this
 *     hook; NiiViewer's handleSettingChange uses it to mutate mesh properties directly
 *     (connectome meshes aren't indexed in `nv.volumes`).
 *   - `clearElectrodeMesh` — call after the caller itself removes the mesh from `nv` (e.g.
 *     handleDeleteLayer), since `.current` can't be written from outside this hook.
 *   - `dismissElectrodeLayer` — call from handleDeleteLayer so the card-sync effect stops
 *     resurrecting the just-deleted card until a genuinely new `electrodeLayer` arrives.
 */
export function useElectrodeConnectome({
  electrodeLayer,
  initialSettings,
  nvRef,
  layerState,
  dispatchLayers,
  colorBlindMode = false,
}) {
  // ─── Refs ───────────────────────────────────────────────────────────────────
  const electrodeMeshRef = useRef(null); // mesh currently in the scene, if any
  const colorbarOnlyMeshRef = useRef(null); // colorbar-only mesh currently in the scene, if any (see below)
  const lastElectrodeLayerRef = useRef(null); // last layer built from — guards redundant rebuilds
  const lastElectrodeDisplayModeRef = useRef(null); // same, for the Electrode Display mode
  const lastElectrodeShowColorbarRef = useRef(null); // same, for this connectome's own showColorbar setting — NOT the nv.opts.isColorbar master switch, which is a scene-wide OR across every layer (volumes included), recomputed below
  const lastElectrodeVisibleRef = useRef(null); // tracks visibility without rebuilding the connectome mesh
  const lastColorBlindModeRef = useRef(null); // same, for the app-wide colorblind mode — flipping it swaps the voltage colormaps
  // The specific electrodeLayer dismissed via handleDeleteLayer. Not a boolean: electrodeLayer
  // keeps recomputing from live EEG data, so a plain flag could never be un-set — storing the
  // object lets the sync effect tell "still that stale layer" from "genuinely new data" by
  // identity, auto-expiring the moment a new object arrives.
  const dismissedElectrodeLayerRef = useRef(null);

  // Sanctioned setters for the refs above — external code may read `.current`, not write it.
  const clearElectrodeMesh = useCallback(() => {
    electrodeMeshRef.current = null;
  }, []);
  const dismissElectrodeLayer = useCallback(() => {
    dismissedElectrodeLayerRef.current = lastElectrodeLayerRef.current;
  }, []);

  // ─── Effect: sync the ImagingControls card list ─────────────────────────────
  // React state only — doesn't touch the 3D scene (that's the effect below).
  useEffect(() => {
    // Treat a dismissed layer as absent until a genuinely new object arrives upstream.
    const effectiveElectrodeLayer =
      electrodeLayer && electrodeLayer === dismissedElectrodeLayerRef.current
        ? null
        : electrodeLayer;

    // Add/update/remove only the Electrodes card, leaving every other layer untouched. The
    // reducer seeds a new card's defaults (joining the scene's current meshXRay) and keeps an
    // existing card's settings on a data refresh. Re-runs on every layerState change, so a card
    // dropped by something else comes back — a no-op (same state) when nothing differs.
    dispatchLayers({
      type: SYNC_GENERATED_LAYER,
      url: ELECTRODE_LAYER_URL,
      layer: effectiveElectrodeLayer,
      initialSettings,
    });
  }, [electrodeLayer, initialSettings, layerState, dispatchLayers]);

  // ─── Effect: build/rebuild/remove the NiiVue mesh ───────────────────────────
  useEffect(() => {
    const nv = nvRef.current;
    if (!nv) return; // no canvas attached yet

    // — Teardown: nothing left to show (positions/EEG cleared) —
    if (!electrodeLayer) {
      let removedSomething = false;
      if (electrodeMeshRef.current) {
        nv.removeMesh(electrodeMeshRef.current);
        electrodeMeshRef.current = null;
        lastElectrodeLayerRef.current = null; // so a future re-add isn't mistaken for "unchanged"
        lastElectrodeDisplayModeRef.current = null;
        removedSomething = true;
      }
      if (colorbarOnlyMeshRef.current) {
        nv.removeMesh(colorbarOnlyMeshRef.current);
        colorbarOnlyMeshRef.current = null;
        lastElectrodeShowColorbarRef.current = null;
        lastElectrodeVisibleRef.current = null;
        removedSomething = true;
      }
      if (removedSomething) nv.updateGLVolume();
      return;
    }

    // — Resolve this layer's settings —
    // Looked up by url. On first appearance the card isn't in layerState yet (the merge effect
    // above has only just dispatched it) — wait for it: this effect re-runs once it's there,
    // so the mesh is always built from the card's own settings, never from separate defaults.
    // Resolved before the in-place update below and before a new mesh is built.
    const settings = selectEntry(layerState, ELECTRODE_LAYER_URL)?.settings;
    if (!settings) return;
    const electrodeDisplayMode = settings.electrodeDisplayMode;
    const showColorbar = settings.showColorbar;
    const visible = settings.visible;

    // Reuse the mesh for display changes and new voltage snapshots when node/edge structure is
    // unchanged. Rebuild only if the mesh was removed or electrode geometry/topology changed.
    const existingMesh = electrodeMeshRef.current;
    const canUpdateExistingMesh =
      lastElectrodeLayerRef.current &&
      existingMesh &&
      nv.meshes.includes(existingMesh) &&
      hasSameElectrodeStructure(existingMesh, electrodeLayer);
    if (canUpdateExistingMesh) {
      const electrodeDataChanged = electrodeLayer !== lastElectrodeLayerRef.current;
      const displayModeChanged = electrodeDisplayMode !== lastElectrodeDisplayModeRef.current;
      const colormapChanged = colorBlindMode !== lastColorBlindModeRef.current;
      let shouldRedraw = false;
      let shouldRefreshColormaps = false;

      if (electrodeDataChanged || displayModeChanged || colormapChanged) {
        const nodes = electrodeDataChanged || displayModeChanged
          ? applyElectrodeDisplayMode(
              electrodeLayer.nodes,
              electrodeDisplayMode,
              electrodeLayer.metricMax
            )
          : null;
        const nodeMaxColor =
          electrodeDisplayMode === 'voltage'
            ? electrodeLayer.calMax
            : (electrodeLayer.metricMax?.[electrodeDisplayMode] ?? 1e-6);
        const useColorBlindColormaps = colorBlindMode && electrodeDisplayMode === 'voltage';
        const nodeColormap = useColorBlindColormaps
          ? EEG_NODE_POS_COLORBLIND_KEY
          : EEG_NODE_POS_KEY;
        const nodeColormapNegative = useColorBlindColormaps
          ? EEG_NODE_NEG_COLORBLIND_KEY
          : EEG_NODE_NEG_KEY;
        let shouldUpdateMesh =
          existingMesh.nodeColormap !== nodeColormap ||
          existingMesh.nodeColormapNegative !== nodeColormapNegative ||
          existingMesh.nodeMinColor !== 0 ||
          existingMesh.nodeMaxColor !== nodeMaxColor;
        existingMesh.nodeColormap = nodeColormap;
        existingMesh.nodeColormapNegative = nodeColormapNegative;
        existingMesh.nodeMinColor = 0;
        existingMesh.nodeMaxColor = nodeMaxColor;
        if (nodes) {
          nodes.forEach((node, index) => {
            if (
              existingMesh.nodes[index].colorValue !== node.colorValue ||
              existingMesh.nodes[index].sizeValue !== node.sizeValue
            ) {
              shouldUpdateMesh = true;
            }
            existingMesh.nodes[index].colorValue = node.colorValue;
            existingMesh.nodes[index].sizeValue = node.sizeValue;
          });
        }
        if (electrodeDataChanged) {
          electrodeLayer.edges.forEach((edge, index) => {
            if (existingMesh.edges[index].colorValue !== edge.colorValue) {
              shouldUpdateMesh = true;
            }
            existingMesh.edges[index].colorValue = edge.colorValue;
          });
          if (existingMesh.name !== electrodeLayer.name) shouldRedraw = true;
          existingMesh.name = electrodeLayer.name;
        }
        if (shouldUpdateMesh) {
          existingMesh.updateMesh(nv.gl);
          shouldRedraw = true;
        }
      }

      const needsColorbar = showColorbar && electrodeDisplayMode !== 'none';
      if (needsColorbar && !colorbarOnlyMeshRef.current) {
        const nodeMaxColor =
          electrodeDisplayMode === 'voltage'
            ? electrodeLayer.calMax
            : (electrodeLayer.metricMax?.[electrodeDisplayMode] ?? 1e-6);
        const useColorBlindColormaps = colorBlindMode && electrodeDisplayMode === 'voltage';
        const colorbarOnlyMesh = nv.loadConnectomeAsMesh({
          name: `${electrodeLayer.name} colorbar`,
          nodeMinColor: 0,
          nodeMaxColor: 1,
          edgeColormap: useColorBlindColormaps ? EEG_NODE_POS_COLORBLIND_KEY : EEG_NODE_POS_KEY,
          edgeColormapNegative: useColorBlindColormaps
            ? EEG_NODE_NEG_COLORBLIND_KEY
            : EEG_NODE_NEG_KEY,
          edgeMin: 0,
          edgeMax: nodeMaxColor,
          showLegend: false,
          colorbarVisible: visible,
          nodes: [{ name: '', x: 0, y: 0, z: 0, colorValue: 0, sizeValue: 1e-6 }],
          edges: [],
        });
        colorbarOnlyMesh.visible = visible;
        nv.addMesh(colorbarOnlyMesh);
        colorbarOnlyMeshRef.current = colorbarOnlyMesh;
        shouldRedraw = true;
        shouldRefreshColormaps = true;
      } else if (!needsColorbar && colorbarOnlyMeshRef.current) {
        nv.removeMesh(colorbarOnlyMeshRef.current);
        colorbarOnlyMeshRef.current = null;
        shouldRedraw = true;
        shouldRefreshColormaps = true;
      } else if (needsColorbar && colorbarOnlyMeshRef.current) {
        const colorbarOnlyMesh = colorbarOnlyMeshRef.current;
        const nodeMaxColor =
          electrodeDisplayMode === 'voltage'
            ? electrodeLayer.calMax
            : (electrodeLayer.metricMax?.[electrodeDisplayMode] ?? 1e-6);
        const useColorBlindColormaps = colorBlindMode && electrodeDisplayMode === 'voltage';
        const edgeColormap = useColorBlindColormaps
          ? EEG_NODE_POS_COLORBLIND_KEY
          : EEG_NODE_POS_KEY;
        const edgeColormapNegative = useColorBlindColormaps
          ? EEG_NODE_NEG_COLORBLIND_KEY
          : EEG_NODE_NEG_KEY;
        if (
          colorbarOnlyMesh.edgeMax !== nodeMaxColor ||
          colorbarOnlyMesh.edgeColormap !== edgeColormap ||
          colorbarOnlyMesh.edgeColormapNegative !== edgeColormapNegative
        ) {
          colorbarOnlyMesh.edgeMax = nodeMaxColor;
          colorbarOnlyMesh.edgeColormap = edgeColormap;
          colorbarOnlyMesh.edgeColormapNegative = edgeColormapNegative;
          shouldRedraw = true;
          shouldRefreshColormaps = true;
        }
        const colorbarName = `${electrodeLayer.name} colorbar`;
        if (colorbarOnlyMesh.name !== colorbarName) {
          colorbarOnlyMesh.name = colorbarName;
          shouldRedraw = true;
          shouldRefreshColormaps = true;
        }
        if (colorbarOnlyMesh.visible !== visible) {
          colorbarOnlyMesh.visible = visible;
          shouldRedraw = true;
        }
        if (colorbarOnlyMesh.colorbarVisible !== visible) {
          colorbarOnlyMesh.colorbarVisible = visible;
          shouldRedraw = true;
          shouldRefreshColormaps = true;
        }
      }

      if (existingMesh.visible !== visible) {
        existingMesh.visible = visible;
        shouldRedraw = true;
      }
      const isColorbar = isAnyColorbarActive(selectLayerSettings(layerState));
      if (nv.opts.isColorbar !== isColorbar) {
        nv.opts.isColorbar = isColorbar;
        shouldRedraw = true;
        shouldRefreshColormaps = true;
      }
      lastElectrodeLayerRef.current = electrodeLayer;
      lastElectrodeDisplayModeRef.current = electrodeDisplayMode;
      lastElectrodeShowColorbarRef.current = showColorbar;
      lastElectrodeVisibleRef.current = visible;
      lastColorBlindModeRef.current = colorBlindMode;
      if (shouldRefreshColormaps) nv.refreshColormaps();
      if (shouldRedraw) nv.drawScene();
      return;
    }
    lastElectrodeLayerRef.current = electrodeLayer;
    lastElectrodeDisplayModeRef.current = electrodeDisplayMode;
    lastElectrodeShowColorbarRef.current = showColorbar;
    lastElectrodeVisibleRef.current = visible;
    lastColorBlindModeRef.current = colorBlindMode;

    if (electrodeMeshRef.current) nv.removeMesh(electrodeMeshRef.current); // drop the stale mesh first

    // — Apply the selected display mode —
    // 'voltage' is a passthrough (nodes are already voltage-coded by the builder); 'none' and
    // any metric name are remapped by applyElectrodeDisplayMode. The colour range has to track
    // the same choice: calMax for voltage, that metric's own max otherwise.
    const nodes = applyElectrodeDisplayMode(
      electrodeLayer.nodes,
      electrodeDisplayMode,
      electrodeLayer.metricMax
    );
    // nodeMaxColor sets the max value that clamps the node color map
    // use calMax (already voltage dependant) for voltages and metricMax for other metrics
    const nodeMaxColor =
      electrodeDisplayMode === 'voltage'
        ? electrodeLayer.calMax
        : (electrodeLayer.metricMax?.[electrodeDisplayMode] ?? 1e-6);
    // Colorblind mode only swaps the diverging voltage map — metrics aren't voltages and keep
    // the default white-to-red scale. Shared by the nodes and the colorbar-only mesh below.
    const useColorBlindColormaps = colorBlindMode && electrodeDisplayMode === 'voltage';
    const posColormap = useColorBlindColormaps ? EEG_NODE_POS_COLORBLIND_KEY : EEG_NODE_POS_KEY;
    const negColormap = useColorBlindColormaps ? EEG_NODE_NEG_COLORBLIND_KEY : EEG_NODE_NEG_KEY;

    // — Build the mesh and add it to the scene —
    const mesh = nv.loadConnectomeAsMesh({
      name: electrodeLayer.name,
      nodeColormap: posColormap,
      nodeColormapNegative: negColormap,
      nodeMinColor: 0,
      nodeMaxColor,
      nodeScale: settings.nodeScale,
      edgeColormap: 'gray',
      edgeColormapNegative: 'gray',
      edgeMin: 0,
      edgeMax: 2, // edges carry a fixed colorValue of 1 (see buildIntracranialConnectome) — renders them gray
      edgeScale: settings.edgeScale,
      showLegend: false,
      colorbarVisible: false, // suppresses the colorbar NiiVue adds for a populated `edges` array
      nodes,
      edges: electrodeLayer.edges,
    });

    mesh.opacity = settings.opacity;
    mesh.visible = visible;
    // meshXRay is scene-global, and NiiVue's default (0) doesn't match this app's (DEFAULT_MESH_XRAY) — apply
    // it on build, or the card's slider reads 75% while the mesh renders opaque.
    nv.opts.meshXRay = settings.meshXRay;

    nv.addMesh(mesh);
    nv.setMeshShader(mesh.id, 'Harmonic');
    electrodeMeshRef.current = mesh;

    // — Rebuild the colorbar-only mesh alongside the real one —
    // NiiVue can't draw colorbars from nodes directly, only from a mesh's `edges`/`layers` data,
    // A mesh with an `edges` array (even if empty) gets a colorbar entry, ranged by edgeMin/edgeMax.
    // This can be exploited to show a colorbar for a connectome, adding an all-empty connectome mesh
    // This empty mesh will show the colorbar for the node metric mirroring the real mesh's node color range.
    if (colorbarOnlyMeshRef.current) nv.removeMesh(colorbarOnlyMeshRef.current);
    colorbarOnlyMeshRef.current = null;
    // Keep the colorbar mesh around while the layer is hidden; visibility toggles can then
    // hide/show its bar without rebuilding either mesh.
    if (showColorbar && electrodeDisplayMode !== 'none') {
      const colorbarOnlyMesh = nv.loadConnectomeAsMesh({
        name: `${electrodeLayer.name} colorbar`,
        nodeMinColor: 0,
        nodeMaxColor: 1, // unused — this mesh has no nodes to color
        edgeColormap: posColormap,
        edgeColormapNegative: negColormap, // lets NiiVue draw a negative bar [-edgeMax, -edgeMin]
        edgeMin: 0,
        edgeMax: nodeMaxColor, // mirrors the real mesh's node color range above
        showLegend: false,
        colorbarVisible: visible,
        nodes: [{ name: '', x: 0, y: 0, z: 0, colorValue: 0, sizeValue: 1e-6 }], // add super tiny node to supress niivue-error Catastrophic failure generatePosNormClr()
        edges: [],
      });
      colorbarOnlyMesh.visible = visible;
      nv.addMesh(colorbarOnlyMesh);
      colorbarOnlyMeshRef.current = colorbarOnlyMesh;
    }
    // isColorbar is the scene-wide master switch NiiVue checks before drawing any colorbar at
    // all — it has to reflect every layer's own showColorbar (and visible — see
    // isAnyColorbarActive), not just this connectome's, since a volume elsewhere in the scene
    // may also have its own colorbar toggled on.
    nv.opts.isColorbar = isAnyColorbarActive(selectLayerSettings(layerState));
    nv.updateGLVolume();
  }, [electrodeLayer, layerState, nvRef, colorBlindMode]);

  return {
    electrodeMeshRef,
    clearElectrodeMesh,
    dismissElectrodeLayer,
  };
}
