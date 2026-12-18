import type mapboxgl from 'mapbox-gl'
import { CONFIG } from '@/constants/config'
import { getMapThemeColors } from './mapThemeColors'

function clusterPixelSize(): number {
  return Math.round(CONFIG.map.markers.size * CONFIG.map.clusters.sizeRatio)
}

export function spotPinPixelSize(): number {
  return Math.round(CONFIG.map.markers.size * 1.4)
}

const SPOT_PIN_VIEWBOX = 48
const SPOT_PIN_CIRCLE_RADIUS = 20
const SPOT_PIN_CIRCLE_STROKE = 1
const SPOT_PIN_ICON_STROKE = 2
// One inner-icon scale for both glyphs. (Previously separate wave/camera
// scales plus per-icon stroke-width normalisation — unnecessary machinery; a
// single scale + fixed stroke reads the same on screen.)
const SPOT_PIN_ICON_SCALE = 0.82

const SPOT_CLUSTER_IMAGE = 'spot-cluster'
const SPOT_PIN_WAVE_DEFAULT = 'spot-pin-wave-default'
const SPOT_PIN_WAVE_SELECTED = 'spot-pin-wave-selected'
const SPOT_PIN_CAMERA_DEFAULT = 'spot-pin-camera-default'
const SPOT_PIN_CAMERA_SELECTED = 'spot-pin-camera-selected'

const SPOT_IMAGE_IDS = [
  SPOT_CLUSTER_IMAGE,
  SPOT_PIN_WAVE_DEFAULT,
  SPOT_PIN_WAVE_SELECTED,
  SPOT_PIN_CAMERA_DEFAULT,
  SPOT_PIN_CAMERA_SELECTED,
] as const

export type SpotPinIcon = 'waves' | 'camera'

export const WAVE_PATHS = [
  'M2 12q2.5 2 5 0t5 0 5 0 5 0',
  'M2 19q2.5 2 5 0t5 0 5 0 5 0',
  'M2 5q2.5 2 5 0t5 0 5 0 5 0',
] as const

export const CAMERA_PATH =
  'm16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5'

/**
 * Slight drop shadow baked into every marker image (mirrors the toolbar
 * buttons' shadow-sm) so markers separate from the map on any base style.
 * `unit` converts the offset/blur into the SVG's viewBox scale so the
 * rendered shadow looks identical across icons with different viewBoxes.
 */
export function markerShadowFilterSvg(id: string, unit: number = 1): string {
  return `<filter id="${id}" x="-30%" y="-30%" width="160%" height="160%">
    <feDropShadow dx="0" dy="${unit}" stdDeviation="${unit}" flood-color="#000000" flood-opacity="0.25"/>
  </filter>`
}

function clusterCircleSvg(): string {
  const { foreground } = getMapThemeColors()
  const size = clusterPixelSize()
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 48 48">
    <defs>${markerShadowFilterSvg('shadow')}</defs>
    <circle cx="24" cy="24" r="20" fill="${foreground}" filter="url(#shadow)"/>
  </svg>`
}

function spotPinInnerIconSvg(
  iconColor: string,
  icon: SpotPinIcon,
  selected: boolean
): string {
  const strokeWidth = SPOT_PIN_ICON_STROKE
  const iconFill = icon === 'camera' && selected ? iconColor : 'none'
  const strokeAttrs = `stroke="${iconColor}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" fill="${iconFill}"`

  if (icon === 'camera') {
    return `<rect x="2" y="6" width="14" height="12" rx="2" ${strokeAttrs}/>
      <path d="${CAMERA_PATH}" ${strokeAttrs}/>`
  }

  return WAVE_PATHS.map((path) => `<path d="${path}" ${strokeAttrs}/>`).join('')
}

function spotPinSvg(selected: boolean, icon: SpotPinIcon): string {
  const { foreground, background } = getMapThemeColors()
  const size = spotPinPixelSize()
  const center = SPOT_PIN_VIEWBOX / 2
  const fill = selected ? background : foreground
  const iconColor = selected ? foreground : background
  const innerIcon = spotPinInnerIconSvg(iconColor, icon, selected)

  const iconTransform = `translate(${center} ${center}) scale(${SPOT_PIN_ICON_SCALE}) translate(-12 -12)`

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${SPOT_PIN_VIEWBOX} ${SPOT_PIN_VIEWBOX}">
    <defs>${markerShadowFilterSvg('shadow')}</defs>
    <circle cx="${center}" cy="${center}" r="${SPOT_PIN_CIRCLE_RADIUS}" fill="${fill}" stroke="${foreground}" stroke-width="${SPOT_PIN_CIRCLE_STROKE}" filter="url(#shadow)"/>
    <g transform="${iconTransform}">${innerIcon}</g>
  </svg>`
}

/** Rasterise an SVG string to an `HTMLImageElement` for `map.addImage`. */
export function loadSvgImage(
  svg: string,
  width: number,
  height: number
): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image(width, height)
    img.onload = (): void => resolve(img)
    img.onerror = reject
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  })
}

export function spotClusterImageId(): string {
  return SPOT_CLUSTER_IMAGE
}

export function spotPinImageId(selected: boolean, icon: SpotPinIcon): string {
  if (icon === 'camera') {
    return selected ? SPOT_PIN_CAMERA_SELECTED : SPOT_PIN_CAMERA_DEFAULT
  }
  return selected ? SPOT_PIN_WAVE_SELECTED : SPOT_PIN_WAVE_DEFAULT
}

/**
 * icon-image for the single unclustered-pins layer: selected vs default is
 * chosen by the spot id (no second layer / filter swapping), and within each,
 * camera vs wave by `hasWebcam`. Re-applied via setLayoutProperty when the
 * active spot changes. (`selectedSpotId` null/-1 → nothing matches → all default.)
 */
export function spotPinImageExpression(
  selectedSpotId: number | null
): mapboxgl.ExpressionSpecification {
  return [
    'case',
    ['==', ['get', 'id'], selectedSpotId ?? -1],
    [
      'case',
      ['==', ['get', 'hasWebcam'], 1],
      spotPinImageId(true, 'camera'),
      spotPinImageId(true, 'waves'),
    ],
    [
      'case',
      ['==', ['get', 'hasWebcam'], 1],
      spotPinImageId(false, 'camera'),
      spotPinImageId(false, 'waves'),
    ],
  ]
}

export const SPOT_PIN_DEFAULT_ICON_SIZE = 1.15
const SPOT_PIN_IMAGE_PIXEL_RATIO = 2

const SPOT_PIN_ZOOM_SIZE_MULTIPLIERS = [
  [8, 0.6], // ~24px min diameter (35 × 1.15 × 0.6)
  [11, 0.78],
  [14, 1],
  [18, 1.22],
] as const

/** Piecewise-linear interpolation over [input, output] stops (clamped at the
 *  ends). One JS implementation shared by the pin- and cluster-size readbacks
 *  used for tooltip positioning (the GL render uses the matching `interpolate`
 *  expressions built from the same stop arrays). */
function lerpStops(
  stops: ReadonlyArray<readonly [number, number]>,
  x: number
): number {
  if (x <= stops[0][0]) return stops[0][1]
  const last = stops[stops.length - 1]
  if (x >= last[0]) return last[1]
  for (let i = 0; i < stops.length - 1; i++) {
    const [x0, y0] = stops[i]
    const [x1, y1] = stops[i + 1]
    if (x >= x0 && x <= x1) return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0)
  }
  return last[1]
}

function spotPinIconSizeAtZoom(zoom: number): number {
  return lerpStops(
    SPOT_PIN_ZOOM_SIZE_MULTIPLIERS.map(
      ([z, multiplier]) => [z, SPOT_PIN_DEFAULT_ICON_SIZE * multiplier] as const
    ),
    zoom
  )
}

/** Screen-pixel radius of an unclustered spot pin at a given zoom. */
export function spotPinDisplayRadiusPx(zoom: number): number {
  const logicalPinSize = spotPinPixelSize() / SPOT_PIN_IMAGE_PIXEL_RATIO
  return (logicalPinSize * spotPinIconSizeAtZoom(zoom)) / 2
}

const SPOT_HOVER_TOOLTIP_GAP_PX = 8

const CLUSTER_ICON_SIZE_STOPS = [
  [2, 1],
  [10, 1.12],
  [25, 1.24],
  [50, 1.36],
  [100, 1.48],
  [250, 1.58],
] as const

function clusterIconSizeAtPointCount(pointCount: number): number {
  return lerpStops(CLUSTER_ICON_SIZE_STOPS, pointCount)
}

/**
 * Cluster icon scales with `point_count`. Same single source of truth
 * (`CLUSTER_ICON_SIZE_STOPS`) as `clusterDisplayRadiusPx`, so the rendered size
 * and the hover-tooltip offset can't drift apart.
 */
export function clusterIconSizeExpression(): mapboxgl.ExpressionSpecification {
  return [
    'interpolate',
    ['linear'],
    ['get', 'point_count'],
    ...CLUSTER_ICON_SIZE_STOPS.flatMap(([count, size]) => [count, size]),
  ]
}

/** Screen-pixel radius of a cluster icon for a given point count. */
export function clusterDisplayRadiusPx(pointCount: number): number {
  const logicalSize = clusterPixelSize() / SPOT_PIN_IMAGE_PIXEL_RATIO
  return (logicalSize * clusterIconSizeAtPointCount(pointCount)) / 2
}

/** Pin radius (scales with zoom) plus a fixed gap above the circle. */
export function spotPinHoverTooltipOffsetPx(zoom: number): number {
  return Math.round(spotPinDisplayRadiusPx(zoom) + SPOT_HOVER_TOOLTIP_GAP_PX)
}

/** Cluster radius (scales with point count) plus a fixed gap above the circle. */
export function clusterHoverTooltipOffsetPx(pointCount: number): number {
  return Math.round(
    clusterDisplayRadiusPx(pointCount) + SPOT_HOVER_TOOLTIP_GAP_PX
  )
}

/** Pin diameter in screen pixels scales with map zoom. */
export function spotPinIconSizeExpression(): mapboxgl.ExpressionSpecification {
  const base = SPOT_PIN_DEFAULT_ICON_SIZE

  return [
    'interpolate',
    ['linear'],
    ['zoom'],
    ...SPOT_PIN_ZOOM_SIZE_MULTIPLIERS.flatMap(([z, multiplier]) => [
      z,
      base * multiplier,
    ]),
  ]
}

/**
 * The loaded image behind each id, kept so the cluster split/merge animation
 * can draw its DOM copies of the markers from the very same pictures.
 */
const loadedSpotImages = new Map<string, HTMLImageElement>()

/** The decoded picture GL draws for one of the fixed pin/cluster ids. */
export function spotLayerImage(id: string): HTMLImageElement | null {
  const image = loadedSpotImages.get(id)
  return image?.complete ? image : null
}

const CLUSTER_COUNT_IMAGE_PREFIX = 'spot-cluster-count-'

/** [point_count, count text size in screen px] stops: a step per band. */
function clusterTextSizeStops(): Array<readonly [number, number]> {
  const base = CONFIG.map.clusters.textSize
  return [2, 10, 25, 50, 100, 250].map(
    (count, step) => [count, base + step] as const
  )
}

/**
 * The cluster's count is part of its picture, not a GL text field: one image
 * per label, drawn on a canvas in the page's own Inter. GL's text would set it
 * from Mapbox's glyph files, a different cut of Inter, and the split/merge
 * animation's DOM copies (which draw this same canvas) would visibly change
 * font as GL took back over. Images are made on demand, as GL asks for them.
 */
export function clusterCountImageExpression(): mapboxgl.ExpressionSpecification {
  return [
    'concat',
    CLUSTER_COUNT_IMAGE_PREFIX,
    ['to-string', ['get', 'point_count_abbreviated']],
  ]
}

export function clusterCountImageId(label: string): string {
  return `${CLUSTER_COUNT_IMAGE_PREFIX}${label}`
}

export function isClusterCountImageId(id: string): boolean {
  return id.startsWith(CLUSTER_COUNT_IMAGE_PREFIX)
}

/** Labels are `point_count_abbreviated`: past 999 they read "1.2k". */
function pointCountForLabel(label: string): number {
  const count = Number(label)
  return Number.isFinite(count) ? count : 1000
}

function clusterCountFont(pixelSize: number): string {
  const family =
    typeof document === 'undefined'
      ? 'sans-serif'
      : getComputedStyle(document.body).fontFamily || 'sans-serif'
  // Regular, not medium: white on the dark circle reads heavier than the
  // weight says.
  return `400 ${pixelSize}px ${family}`
}

/** The cluster circle's CSS size at icon-size 1. */
function clusterLogicalSize(): number {
  return clusterPixelSize() / SPOT_PIN_IMAGE_PIXEL_RATIO
}

/**
 * Image pixels per CSS pixel for the count images. GL enlarges a cluster by
 * its icon-size (up to ~1.6×), and an enlarged bitmap blurs, which fattens
 * the digits: drawn with enough pixels for the screen's density times that,
 * the image is only ever shrunk.
 */
function clusterCountPixelRatio(label: string): number {
  const deviceRatio =
    typeof window === 'undefined' ? 2 : window.devicePixelRatio || 1
  // Per label: small clusters, the most of them, show near 1×, so they need
  // far fewer pixels (and atlas memory) than the biggest.
  const iconSize = clusterIconSizeAtPointCount(pointCountForLabel(label))
  return Math.max(2, Math.ceil(deviceRatio * iconSize))
}

/** Count text size in the image's own pixels for this label. */
function clusterCountTextPx(label: string, pixelRatio: number): number {
  const count = pointCountForLabel(label)
  // GL scales the whole image by icon-size; the text keeps its screen size.
  return (
    (lerpStops(clusterTextSizeStops(), count) * pixelRatio) /
    clusterIconSizeAtPointCount(count)
  )
}

const clusterCountImages = new Map<string, HTMLCanvasElement>()

/**
 * The cluster picture with `label` in it, or null until the circle image and
 * the page's font have loaded (see `whenClusterCountImagesReady`).
 */
export function clusterCountImage(label: string): HTMLCanvasElement | null {
  const cached = clusterCountImages.get(label)
  if (cached) return cached

  const circle = spotLayerImage(SPOT_CLUSTER_IMAGE)
  if (!circle) return null
  const size = Math.round(clusterLogicalSize() * clusterCountPixelRatio(label))
  const pixelRatio = size / clusterLogicalSize()
  const font = clusterCountFont(clusterCountTextPx(label, pixelRatio))
  if (!document.fonts.check(font, label)) return null

  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')
  if (!context) return null
  // The circle is an SVG image, so drawing it larger stays sharp.
  context.drawImage(circle, 0, 0, size, size)
  context.font = font
  context.fillStyle = getMapThemeColors().background
  context.textAlign = 'center'
  context.textBaseline = 'alphabetic'
  // Centre the digits' ink, not the font's line box.
  const metrics = context.measureText(label)
  const baseline =
    size / 2 +
    (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2
  context.fillText(label, size / 2, baseline)

  clusterCountImages.set(label, canvas)
  return canvas
}

/** Resolves once `clusterCountImage(label)` can draw. */
export async function whenClusterCountImageReady(label: string): Promise<void> {
  const pixelRatio = clusterCountPixelRatio(label)
  await document.fonts.load(
    clusterCountFont(clusterCountTextPx(label, pixelRatio)),
    label
  )
}

function canvasImageData(canvas: HTMLCanvasElement): ImageData | null {
  return (
    canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height) ??
    null
  )
}

/** Give GL the count image `id` asks for; false if it can't be drawn yet. */
export function addClusterCountImage(map: mapboxgl.Map, id: string): boolean {
  if (map.hasImage(id)) return true
  const canvas = clusterCountImage(id.slice(CLUSTER_COUNT_IMAGE_PREFIX.length))
  const data = canvas && canvasImageData(canvas)
  if (!data) return false
  map.addImage(id, data, {
    pixelRatio: canvas.width / clusterLogicalSize(),
  })
  return true
}

/**
 * Add the count images for every label the clustering can show, before GL
 * asks: one it has to ask for (styleimagemissing) makes it lay the spots'
 * tiles out again once the image lands, which holds up pins and clusters.
 */
export async function preloadClusterCountImages(
  map: mapboxgl.Map,
  labels: string[]
): Promise<void> {
  const missing = labels.filter(
    (label) => !map.hasImage(clusterCountImageId(label))
  )
  if (missing.length === 0) return
  // One face and weight for every label: a single load covers them all.
  await whenClusterCountImageReady(missing[0])
  if (!spotLayerImage(SPOT_CLUSTER_IMAGE)) return
  for (const label of missing) {
    addClusterCountImage(map, clusterCountImageId(label))
  }
}

/** Redraw the count images GL already has, after a theme change. */
function refreshClusterCountImages(map: mapboxgl.Map): void {
  const labels = [...clusterCountImages.keys()]
  clusterCountImages.clear()
  for (const label of labels) {
    const id = clusterCountImageId(label)
    if (!map.hasImage(id)) continue
    const canvas = clusterCountImage(label)
    const data = canvas && canvasImageData(canvas)
    if (data) map.updateImage(id, data)
    else map.removeImage(id)
  }
}

export async function ensureSpotLayerImages(map: mapboxgl.Map): Promise<void> {
  const clusterSize = clusterPixelSize()
  const pinSize = spotPinPixelSize()
  const entries: Array<[string, string, number, number]> = [
    [SPOT_CLUSTER_IMAGE, clusterCircleSvg(), clusterSize, clusterSize],
    [SPOT_PIN_WAVE_DEFAULT, spotPinSvg(false, 'waves'), pinSize, pinSize],
    [SPOT_PIN_WAVE_SELECTED, spotPinSvg(true, 'waves'), pinSize, pinSize],
    [SPOT_PIN_CAMERA_DEFAULT, spotPinSvg(false, 'camera'), pinSize, pinSize],
    [SPOT_PIN_CAMERA_SELECTED, spotPinSvg(true, 'camera'), pinSize, pinSize],
  ]

  await Promise.all(
    entries.map(async ([id, svg, width, height]) => {
      const image = await loadSvgImage(svg, width, height)
      loadedSpotImages.set(id, image)
      if (map.hasImage(id)) {
        map.removeImage(id)
      }
      map.addImage(id, image, { pixelRatio: 2 })
    })
  )
  refreshClusterCountImages(map)
}

/** Whether `id` is one of the pin/cluster images this module owns. */
export function isSpotLayerImageId(id: string): boolean {
  return (SPOT_IMAGE_IDS as readonly string[]).includes(id)
}

export function removeSpotLayerImages(map: mapboxgl.Map): void {
  const countIds = [...clusterCountImages.keys()].map(clusterCountImageId)
  for (const id of [...SPOT_IMAGE_IDS, ...countIds]) {
    if (map.hasImage(id)) {
      map.removeImage(id)
    }
  }
}
