import mapboxgl from 'mapbox-gl'
import type { SpotSummary } from '@/api/sargo/interfaces/spot'
import { spotsCache } from '@/components/maps/utils'
import { CONFIG } from '@/constants/config'
import {
  ensureSpotLayerImages,
  isSpotLayerImageId,
  removeSpotLayerImages,
  addClusterCountImage,
  clusterCountImage,
  clusterCountImageExpression,
  clusterCountImageId,
  isClusterCountImageId,
  whenClusterCountImageReady,
  preloadClusterCountImages,
  spotPinImageExpression,
  spotPinHoverTooltipOffsetPx,
  clusterHoverTooltipOffsetPx,
  spotPinIconSizeExpression,
  clusterIconSizeExpression,
  clusterDisplayRadiusPx,
  spotPinDisplayRadiusPx,
  spotPinImageId,
  spotLayerImage,
} from './spotLayerIcons'
import {
  ClusterTransitions,
  GHOST_CLUSTER_STATE,
  GHOST_PIN_STATE,
  type SpotPointFeature,
} from './clusterTransitions'
import { canUseHoverTooltips } from '@/lib/pointerCapabilities'

export const SPOTS_SOURCE_ID = 'spots'
export const SPOTS_CLUSTERS_LAYER_ID = 'spots-clusters'
export const SPOTS_UNCLUSTERED_LAYER_ID = 'spots-unclustered'

const CLUSTER_TOOLTIP_NAMES_PER_ROW = 5
/** Only the first row of names is shown; overflow goes on the line below. */
const CLUSTER_TOOLTIP_MAX_NAMES = CLUSTER_TOOLTIP_NAMES_PER_ROW

let activeClusterHoverId: number | null = null

function createSpotHoverPopup(): mapboxgl.Popup {
  return new mapboxgl.Popup({
    offset: 0,
    closeButton: false,
    closeOnClick: false,
    anchor: 'bottom',
    className: 'spot-hover-popup',
  })
}

function showSpotHoverTooltip(
  map: mapboxgl.Map,
  popup: mapboxgl.Popup,
  coords: [number, number],
  name: string,
  offset: number
): void {
  popup.setOffset(offset)
  const label = document.createElement('span')
  label.className = 'whitespace-nowrap'
  label.textContent = name
  popup.setDOMContent(label).setLngLat(coords).addTo(map)
}

function buildClusterTooltipContent(
  names: string[],
  totalCount: number
): HTMLElement {
  const container = document.createElement('div')
  container.className = 'spot-cluster-tooltip'
  const displayNames = names.slice(0, CLUSTER_TOOLTIP_MAX_NAMES)

  const namesList = document.createElement('div')
  namesList.className = 'spot-cluster-tooltip-names'

  for (const name of displayNames) {
    const cell = document.createElement('div')
    cell.className = 'spot-cluster-tooltip-name'
    cell.textContent = name
    namesList.appendChild(cell)
  }
  container.appendChild(namesList)

  const remaining = totalCount - displayNames.length
  if (remaining > 0) {
    const more = document.createElement('div')
    more.className = 'spot-cluster-tooltip-more'
    more.textContent = `${remaining} more`
    container.appendChild(more)
  }

  return container
}

function showClusterHoverTooltip(
  map: mapboxgl.Map,
  popup: mapboxgl.Popup,
  coords: [number, number],
  names: string[],
  totalCount: number,
  offset: number
): void {
  popup.setOffset(offset)
  popup
    .setDOMContent(buildClusterTooltipContent(names, totalCount))
    .setLngLat(coords)
    .addTo(map)
}

const SPOT_CLICK_INTERACTION_IDS = [
  'spots-clusters-click',
  'spots-unclustered-click',
] as const

type LayerHoverHandlers = {
  onClusterEnter: (event: mapboxgl.MapMouseEvent) => void
  onClusterLeave: () => void
  onUnclusteredEnter: (event: mapboxgl.MapMouseEvent) => void
  onUnclusteredLeave: () => void
}

let layerHoverHandlers: LayerHoverHandlers | null = null

function removeMapInteraction(map: mapboxgl.Map, id: string): void {
  try {
    map.removeInteraction(id)
  } catch {
    // Interaction was not registered.
  }
}

function detachLayerHoverHandlers(map: mapboxgl.Map): void {
  if (!layerHoverHandlers) return

  map.off(
    'mouseenter',
    SPOTS_CLUSTERS_LAYER_ID,
    layerHoverHandlers.onClusterEnter
  )
  map.off(
    'mouseleave',
    SPOTS_CLUSTERS_LAYER_ID,
    layerHoverHandlers.onClusterLeave
  )
  map.off(
    'mouseenter',
    SPOTS_UNCLUSTERED_LAYER_ID,
    layerHoverHandlers.onUnclusteredEnter
  )
  map.off(
    'mouseleave',
    SPOTS_UNCLUSTERED_LAYER_ID,
    layerHoverHandlers.onUnclusteredLeave
  )
  layerHoverHandlers = null
}

export function detachSpotLayerInteractions(map: mapboxgl.Map): void {
  for (const id of SPOT_CLICK_INTERACTION_IDS) {
    removeMapInteraction(map, id)
  }
  detachLayerHoverHandlers(map)
}

const CLUSTER_EXPAND_DURATION_MS = 600

function clusterFeatureAt(
  map: mapboxgl.Map,
  event: mapboxgl.InteractionEvent
): mapboxgl.GeoJSONFeature | undefined {
  if (event.feature) return event.feature

  return map.queryRenderedFeatures(event.point, {
    layers: [SPOTS_CLUSTERS_LAYER_ID],
  })[0]
}

function expandCluster(
  map: mapboxgl.Map,
  feature: mapboxgl.GeoJSONFeature
): void {
  const clusterId = Number(feature.properties?.cluster_id)
  if (!Number.isFinite(clusterId)) return

  const source = map.getSource(SPOTS_SOURCE_ID) as
    mapboxgl.GeoJSONSource | undefined
  if (!source) return

  const geometry = feature.geometry
  if (geometry.type !== 'Point') return

  source.getClusterExpansionZoom(clusterId, (err, zoom) => {
    if (err || zoom === undefined || zoom === null) return

    map.flyTo({
      center: geometry.coordinates as [number, number],
      zoom,
      duration: CLUSTER_EXPAND_DURATION_MS,
      curve: 1,
      essential: true,
    })
  })
}

const MAPBOX_MAX_ZOOM = 22

function clusterRadiusPx(): number {
  return CONFIG.map.clusters.radius
}

async function whenStyleReady(map: mapboxgl.Map): Promise<void> {
  if (map.isStyleLoaded()) return
  // Never wait solely on `style.load`: it fires ONCE per setStyle, while
  // `isStyleLoaded()` also returns false TRANSIENTLY during sprite/glyph/tile
  // loads long after that event. A one-shot listener taken during such a
  // window waits forever — the intermittent "pins never appear" bug. Instead
  // re-check on every styledata/idle tick; `idle` is guaranteed to fire once
  // the map settles, so this always terminates.
  await new Promise<void>((resolve) => {
    const check = (): void => {
      if (!map.isStyleLoaded()) return
      map.off('styledata', check)
      map.off('idle', check)
      resolve()
    }
    map.on('styledata', check)
    map.on('idle', check)
  })
}

interface SpotPointFeatureCollection {
  type: 'FeatureCollection'
  features: SpotPointFeature[]
}

export interface SpotLayerState {
  listenersAttached: boolean
  hoverPopup: mapboxgl.Popup | null
}

function unclusteredFilter(): mapboxgl.FilterSpecification {
  return ['!', ['has', 'point_count']]
}

function unclusteredPinLayout(): mapboxgl.SymbolLayerSpecification['layout'] {
  return {
    // Selected vs default is baked into the icon-image expression (keyed on the
    // active spot id) — a single layer, no filter swapping / second layer.
    'icon-image': spotPinImageExpression(selectedSpotId),
    'icon-size': spotPinIconSizeExpression(),
    'icon-anchor': 'center',
    'icon-allow-overlap': true,
    // ignore-placement TRUE so pins never get collision-dropped as the
    // viewport changes — dropping/re-adding on pan was the "pins pop on
    // pan-back" flicker. Density is already handled by clustering.
    'icon-ignore-placement': true,
    'icon-padding': 2,
  }
}

/** Opacity that drops to 0 while a split/merge animation stands in for it. */
function ghostableOpacity(stateKey: string): mapboxgl.ExpressionSpecification {
  return ['case', ['boolean', ['feature-state', stateKey], false], 0, 1]
}

function ensureClusterTransitions(map: mapboxgl.Map): ClusterTransitions {
  return ClusterTransitions.forMap(map, {
    sourceId: SPOTS_SOURCE_ID,
    clusterRadius: clusterRadiusPx(),
    clusterMinPoints: CONFIG.map.clusters.minPoints,
    clusterMaxZoom: MAPBOX_MAX_ZOOM,
    image: ({ cluster, id, label, hasWebcam }) =>
      cluster
        ? clusterCountImage(label)
        : spotLayerImage(
            spotPinImageId(
              id === selectedSpotId,
              hasWebcam ? 'camera' : 'waves'
            )
          ),
    diameterPx: ({ cluster, count }, zoom) =>
      2 *
      (cluster ? clusterDisplayRadiusPx(count) : spotPinDisplayRadiusPx(zoom)),
  })
}

function clusterSymbolLayout(): mapboxgl.SymbolLayerSpecification['layout'] {
  return {
    // The count is drawn into the image (see clusterCountImage), no text field.
    'icon-image': clusterCountImageExpression(),
    'icon-size': clusterIconSizeExpression(),
    'icon-anchor': 'center',
    'icon-allow-overlap': true,
    'icon-ignore-placement': true,
  }
}

let lastSpotDataSignature: string | null = null
let lastSpotDataSource: mapboxgl.GeoJSONSource | null = null
let lastSpotsForLayers: SpotSummary[] = []
let selectedSpotId: number | null = null

function spotDataSignature(spots: SpotSummary[]): string {
  if (spots.length === 0) return ''
  return spots
    .map((spot) => spot.id)
    .sort((a, b) => a - b)
    .join(',')
}

function resetSpotLayerDataCache(): void {
  lastSpotDataSignature = null
  lastSpotDataSource = null
  lastSpotsForLayers = []
  activeClusterHoverId = null
}

function spotsToFeatureCollection(
  spots: SpotSummary[]
): SpotPointFeatureCollection {
  return {
    type: 'FeatureCollection',
    features: spots.map((spot) => ({
      type: 'Feature',
      id: spot.id,
      geometry: {
        type: 'Point',
        coordinates: [spot.location.long, spot.location.lat],
      },
      properties: {
        id: spot.id,
        name: spot.name,
        hasWebcam: Number(
          Boolean(spot.webcam?.url || spot.webcam?.website_url)
        ),
      },
    })),
  }
}

// Serializes ensureSpotLayers per map: two concurrent callers (the
// style.load restore path and the spots-data sync effect) could otherwise
// both pass the `!map.getSource(...)` checks and double-add, throwing and
// killing one caller's setup halfway.
const ensureSpotLayersChain = new WeakMap<mapboxgl.Map, Promise<void>>()

export function ensureSpotLayers(map: mapboxgl.Map): Promise<void> {
  const prev = ensureSpotLayersChain.get(map) ?? Promise.resolve()
  const next = prev.catch(() => {}).then(() => ensureSpotLayersInner(map))
  ensureSpotLayersChain.set(map, next)
  return next
}

async function ensureSpotLayersInner(map: mapboxgl.Map): Promise<void> {
  await whenStyleReady(map)

  // Safety net for symbols rendering blank: if GL ever asks for one of our
  // pin/cluster images and it's missing (lost to an addImage/style-switch
  // race), reload the full set instead of silently drawing nothing.
  ensureMissingImageListener(map)

  // Guarantee a repaint whenever the spots source finishes clustering, so
  // symbols never stay blank until the user pans (idempotent per map).
  ensureSpotsRepaintListener(map)

  const { minPoints } = CONFIG.map.clusters

  if (!map.getSource(SPOTS_SOURCE_ID)) {
    map.addSource(SPOTS_SOURCE_ID, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
      cluster: true,
      // No zoom cutoff — clustering is purely pixel-distance at the current zoom.
      clusterMaxZoom: MAPBOX_MAX_ZOOM,
      clusterMinPoints: minPoints,
      clusterRadius: clusterRadiusPx(),
    })
  }

  if (!map.getLayer(SPOTS_CLUSTERS_LAYER_ID)) {
    map.addLayer({
      id: SPOTS_CLUSTERS_LAYER_ID,
      type: 'symbol',
      source: SPOTS_SOURCE_ID,
      filter: ['has', 'point_count'],
      layout: clusterSymbolLayout(),
      paint: {
        'icon-opacity': ghostableOpacity(GHOST_CLUSTER_STATE),
      },
    })
  }

  if (!map.getLayer(SPOTS_UNCLUSTERED_LAYER_ID)) {
    map.addLayer({
      id: SPOTS_UNCLUSTERED_LAYER_ID,
      type: 'symbol',
      source: SPOTS_SOURCE_ID,
      filter: unclusteredFilter(),
      layout: unclusteredPinLayout(),
      paint: {
        'icon-opacity': ghostableOpacity(GHOST_PIN_STATE),
      },
    })
  }

  ensureClusterTransitions(map)

  // Load the icon images and (re-)apply icon-image/colors AFTER the layers
  // exist. This is what a theme switch does, and it's the step that makes the
  // symbols actually render — removing it left clusters invisible until a
  // style change forced this to run.
  await updateSpotLayerTheme(map)
}

function applyUnclusteredPinTheme(map: mapboxgl.Map): void {
  if (!map.getLayer(SPOTS_UNCLUSTERED_LAYER_ID)) return
  map.setLayoutProperty(
    SPOTS_UNCLUSTERED_LAYER_ID,
    'icon-image',
    spotPinImageExpression(selectedSpotId)
  )
  map.setLayoutProperty(
    SPOTS_UNCLUSTERED_LAYER_ID,
    'icon-size',
    spotPinIconSizeExpression()
  )
}

function applyClusterSizeLayout(map: mapboxgl.Map): void {
  if (!map.getLayer(SPOTS_CLUSTERS_LAYER_ID)) return
  map.setLayoutProperty(
    SPOTS_CLUSTERS_LAYER_ID,
    'icon-size',
    clusterIconSizeExpression()
  )
}

/**
 * Force a render WHENEVER the spots source finishes (re-)loading. Clustering
 * runs in a worker, so cluster features aren't ready synchronously after
 * setData; an idle map may not auto-repaint once they land, leaving symbols
 * invisible until the user interacts (the "blank until you pan, then they pop
 * in" bug).
 *
 * This is a PERSISTENT listener attached once per map. The previous one-shot
 * version raced: if the source had already loaded by the time it attached, the
 * repaint never fired and the layer stayed blank. Guarded by a WeakMap keyed on
 * the map (NOT a module global) so a remounted/new map re-attaches cleanly and
 * the handler is GC'd with the map — no stale-singleton desync across remounts.
 */
const missingImageAttached = new WeakMap<mapboxgl.Map, true>()

function ensureMissingImageListener(map: mapboxgl.Map): void {
  if (missingImageAttached.has(map)) return
  missingImageAttached.set(map, true)
  let reloading = false
  map.on('styleimagemissing', (event: { id: string }): void => {
    if (isClusterCountImageId(event.id)) {
      // Made on demand. Before the circle image and the font have loaded,
      // draw it once they have: adding it later re-lays-out the tiles.
      if (addClusterCountImage(map, event.id)) return
      const label = event.id.slice(clusterCountImageId('').length)
      void Promise.all([
        whenClusterCountImageReady(label),
        reloading ? undefined : ensureSpotLayerImages(map),
      ])
        .then(() => addClusterCountImage(map, event.id))
        .catch(() => {})
      return
    }
    if (!isSpotLayerImageId(event.id) || reloading) return
    reloading = true
    void ensureSpotLayerImages(map)
      .catch(() => {})
      .finally(() => {
        reloading = false
      })
  })
}

const spotsRepaintAttached = new WeakMap<mapboxgl.Map, true>()

function ensureSpotsRepaintListener(map: mapboxgl.Map): void {
  if (spotsRepaintAttached.has(map)) return
  spotsRepaintAttached.set(map, true)
  map.on(
    'sourcedata',
    (
      event: mapboxgl.MapSourceDataEvent & { isSourceLoaded?: boolean }
    ): void => {
      if (event.sourceId !== SPOTS_SOURCE_ID || !event.isSourceLoaded) return
      map.triggerRepaint()
    }
  )
}

function pushSpotLayerData(map: mapboxgl.Map): void {
  const source = map.getSource(SPOTS_SOURCE_ID) as
    mapboxgl.GeoJSONSource | undefined
  if (!source) return

  const signature = spotDataSignature(lastSpotsForLayers)
  if (signature === lastSpotDataSignature && source === lastSpotDataSource)
    return

  lastSpotDataSignature = signature
  lastSpotDataSource = source
  const data = spotsToFeatureCollection(lastSpotsForLayers)
  source.setData(data)
  // Same features, same order: the animation's index clusters as GL does.
  const transitions = ensureClusterTransitions(map)
  transitions.setData(data.features)
  void preloadClusterCountImages(map, transitions.clusterLabels()).catch(
    () => {}
  )
  // The persistent repaint listener (attached in ensureSpotLayers) fires when
  // the worker finishes clustering this data — no per-push one-shot needed.
}

/** Update which pin renders as selected — re-applies the icon-image expression
 *  (keyed on the active spot id) on the single pins layer. No setData / no
 *  re-cluster; just a layout-property swap. */
export function syncActiveSpotPinState(
  map: mapboxgl.Map,
  activeSpotId: number | null
): void {
  selectedSpotId = activeSpotId
  if (map.getLayer(SPOTS_UNCLUSTERED_LAYER_ID)) {
    map.setLayoutProperty(
      SPOTS_UNCLUSTERED_LAYER_ID,
      'icon-image',
      spotPinImageExpression(activeSpotId)
    )
  }
}

export async function updateSpotLayerTheme(map: mapboxgl.Map): Promise<void> {
  await ensureSpotLayerImages(map)

  if (map.getLayer(SPOTS_CLUSTERS_LAYER_ID)) {
    map.setLayoutProperty(
      SPOTS_CLUSTERS_LAYER_ID,
      'icon-image',
      clusterCountImageExpression()
    )
    applyClusterSizeLayout(map)
  }
  if (map.getLayer(SPOTS_UNCLUSTERED_LAYER_ID)) {
    applyUnclusteredPinTheme(map)
  }
}

export function updateSpotLayerData(
  map: mapboxgl.Map,
  spots: SpotSummary[]
): void {
  lastSpotsForLayers = spots
  pushSpotLayerData(map)
}

export function attachSpotLayerInteractions(
  map: mapboxgl.Map,
  state: SpotLayerState,
  onSpotClick: (spot: SpotSummary) => void,
  /** Called when the user navigates via the map itself (e.g. expanding a
   *  cluster) so the camera controller can treat it as a takeover. */
  onUserNavigate?: () => void
): void {
  if (state.listenersAttached) return

  detachSpotLayerInteractions(map)

  const enableHoverTooltips = canUseHoverTooltips()

  if (enableHoverTooltips && !state.hoverPopup) {
    state.hoverPopup = createSpotHoverPopup()
  }

  // addInteraction handles touch taps reliably on iOS (map.on layer clicks do not).
  map.addInteraction('spots-clusters-click', {
    type: 'click',
    target: { layerId: SPOTS_CLUSTERS_LAYER_ID },
    handler: (event) => {
      const feature = clusterFeatureAt(map, event)
      if (!feature) return
      onUserNavigate?.()
      expandCluster(map, feature)
    },
  })

  map.addInteraction('spots-unclustered-click', {
    type: 'click',
    target: { layerId: SPOTS_UNCLUSTERED_LAYER_ID },
    handler: (event) => {
      const feature = event.feature
      if (!feature) return

      const spotId = Number(feature.properties?.id)
      if (!Number.isFinite(spotId)) return

      const spot = spotsCache.getSpot(spotId)
      if (!spot) return

      state.hoverPopup?.remove()
      onSpotClick(spot)
    },
  })

  // Hover uses layer events — addInteraction mouseenter calls getFeatureState,
  // which errors on cluster features (no stable feature id).
  detachLayerHoverHandlers(map)

  if (!enableHoverTooltips) {
    state.hoverPopup?.remove()
    state.hoverPopup = null
    state.listenersAttached = true
    return
  }

  const onClusterEnter = (event: mapboxgl.MapMouseEvent): void => {
    map.getCanvas().style.cursor = 'pointer'

    const feature = event.features?.[0]
    if (!feature || feature.geometry.type !== 'Point' || !state.hoverPopup)
      return

    const clusterId = Number(feature.properties?.cluster_id)
    const pointCount = Number(feature.properties?.point_count)
    if (!Number.isFinite(clusterId) || !Number.isFinite(pointCount)) return

    const source = map.getSource(SPOTS_SOURCE_ID) as
      mapboxgl.GeoJSONSource | undefined
    if (!source) return

    activeClusterHoverId = clusterId
    const coords = feature.geometry.coordinates as [number, number]
    const offset = clusterHoverTooltipOffsetPx(pointCount)

    source.getClusterLeaves(
      clusterId,
      CLUSTER_TOOLTIP_MAX_NAMES,
      0,
      (err, leaves) => {
        if (err || activeClusterHoverId !== clusterId || !state.hoverPopup)
          return

        const names = (leaves ?? [])
          .map((leaf) => leaf.properties?.name)
          .filter(
            (name): name is string =>
              typeof name === 'string' && name.length > 0
          )

        showClusterHoverTooltip(
          map,
          state.hoverPopup,
          coords,
          names,
          pointCount,
          offset
        )
      }
    )
  }
  const onClusterLeave = (): void => {
    activeClusterHoverId = null
    map.getCanvas().style.cursor = ''
    state.hoverPopup?.remove()
  }
  const onUnclusteredEnter = (event: mapboxgl.MapMouseEvent): void => {
    map.getCanvas().style.cursor = 'pointer'

    const feature = event.features?.[0]
    if (!feature || feature.geometry.type !== 'Point') return

    const name = feature.properties?.name
    if (!name || !state.hoverPopup) return

    showSpotHoverTooltip(
      map,
      state.hoverPopup,
      feature.geometry.coordinates as [number, number],
      String(name),
      spotPinHoverTooltipOffsetPx(map.getZoom())
    )
  }
  const onUnclusteredLeave = (): void => {
    map.getCanvas().style.cursor = ''
    state.hoverPopup?.remove()
  }

  map.on('mouseenter', SPOTS_CLUSTERS_LAYER_ID, onClusterEnter)
  map.on('mouseleave', SPOTS_CLUSTERS_LAYER_ID, onClusterLeave)
  map.on('mouseenter', SPOTS_UNCLUSTERED_LAYER_ID, onUnclusteredEnter)
  map.on('mouseleave', SPOTS_UNCLUSTERED_LAYER_ID, onUnclusteredLeave)

  layerHoverHandlers = {
    onClusterEnter,
    onClusterLeave,
    onUnclusteredEnter,
    onUnclusteredLeave,
  }

  state.listenersAttached = true
}

export function resetSpotLayerState(state: SpotLayerState): void {
  state.listenersAttached = false
  state.hoverPopup?.remove()
  state.hoverPopup = null
  resetSpotLayerDataCache()
}

export function removeSpotLayers(map: mapboxgl.Map): void {
  detachSpotLayerInteractions(map)
  ClusterTransitions.removeFrom(map)
  resetSpotLayerDataCache()
  selectedSpotId = null
  for (const layerId of [SPOTS_UNCLUSTERED_LAYER_ID, SPOTS_CLUSTERS_LAYER_ID]) {
    if (map.getLayer(layerId)) {
      map.removeLayer(layerId)
    }
  }
  if (map.getSource(SPOTS_SOURCE_ID)) {
    map.removeSource(SPOTS_SOURCE_ID)
  }
  removeSpotLayerImages(map)
}
