import type mapboxgl from 'mapbox-gl'
import Supercluster from 'supercluster'

/**
 * Split and merge animations for the spot clusters, in the manner of
 * Leaflet.markercluster: zooming in, a cluster's children fly out of it to
 * their own places; zooming out, they fly back in and the cluster grows in
 * where they meet.
 *
 * The pins and clusters themselves stay GL symbols. GL has no way to move a
 * symbol, so for the length of an animation the features that change are
 * hidden (by feature state, which needs no re-layout) and short-lived DOM
 * copies ("ghosts") play the motion over the map, then hand back to GL.
 *
 * Which pins came out of which cluster is the clustering's own business, and
 * GL keeps it in a worker. This keeps a second index built by the same
 * library (supercluster 9, which mapbox-gl bundles) with the same options over
 * the same features, so its clusters and their ids match the ones GL draws,
 * and answers synchronously, before GL has re-tiled for the new zoom.
 */

/** Feature-state keys read by the two layers' opacity (see spotClusters.ts). */
export const GHOST_PIN_STATE = 'ghostPin'
export const GHOST_CLUSTER_STATE = 'ghostCluster'

/**
 * Event data for a camera move that should not animate clusters: pass it as
 * the second argument of flyTo/easeTo/jumpTo. Mapbox hands it to every
 * `zoom` event of that move. A flight to a spot crosses many clustering
 * levels; animating each one leaves pins bursting out after the camera has
 * landed, so those moves just let GL redraw.
 */
export const QUIET_CLUSTERS = { quietClusters: true } as const

/** Where a zoom-in flight lands, for the one split that plays along with it. */
interface ClusterFlight {
  center: [number, number]
  zoom: number
  padding: { top?: number; bottom?: number; left?: number; right?: number }
  durationMs: number
  startedAt: number
}

/**
 * Event data for a zoom-in flight to a spot, in place of QUIET_CLUSTERS.
 * Instead of animating each clustering level it crosses, the clusters that
 * hold the landing view split once, straight into the landing level's
 * markers, over the rest of the flight: the pins burst out as the camera
 * zooms and settle as it lands. Anything the split can't cover well (a
 * flight that zooms out first, too many markers) falls back to a quiet one.
 */
export function clusterFlight(flight: Omit<ClusterFlight, 'startedAt'>): {
  clusterFlight: ClusterFlight
} {
  return { clusterFlight: { ...flight, startedAt: performance.now() } }
}

const SPLIT_DURATION_MS = 420
const MERGE_DURATION_MS = 380
/** More changing markers than this and the jump is too big to animate well. */
const MAX_GHOSTS = 80
/** Largest zoom-level jump that is still animated. */
const MAX_LEVEL_JUMP = 4
/** Markers this far off-screen still animate, so they don't pop at the edge. */
const VIEWPORT_PAD_PX = 80
/** How long a finished animation waits for GL's new tiles before handing back. */
const MAX_TILE_WAIT_MS = 600
/** A GeoJSON source's default maxzoom: past it GL overscales its last tiles. */
const GEOJSON_SOURCE_MAX_ZOOM = 18

export interface SpotPointProperties {
  id: number
  name: string
  hasWebcam: number
}

export type SpotPointFeature = GeoJSON.Feature<
  GeoJSON.Point,
  SpotPointProperties
> & { id: number }

type LngLat = [number, number]

/** One pin or cluster as drawn at a given zoom. */
interface Item {
  key: string
  cluster: boolean
  /** Spot id for a pin, cluster id for a cluster (GL's feature id either way). */
  id: number
  lngLat: LngLat
  /** Spots it stands for: 1 for a pin. */
  count: number
  label: string
  hasWebcam: boolean
}

interface Track {
  from: number
  to: number
  /** Fraction of the animation over which it runs. */
  start: number
  end: number
  ease: (x: number) => number
}

interface Ghost {
  item: Item
  el: HTMLDivElement
  from: LngLat
  to: LngLat
  move: Omit<Track, 'from' | 'to'>
  scale: Track
  opacity: Track
  /**
   * The element's CSS box, set once: every change of size after that is a
   * scale in its transform, so a frame never costs the browser a layout.
   */
  boxPx: number
  /** Where it is now, for an animation that takes over from this one. */
  now: { lngLat: LngLat; scale: number; opacity: number }
}

export interface ClusterTransitionOptions {
  sourceId: string
  clusterRadius: number
  clusterMinPoints: number
  clusterMaxZoom: number
  /**
   * The very bitmap the GL layer draws for this pin or cluster (a cluster's
   * count is part of it), so a ghost and the feature it stands for match to
   * the pixel when GL takes back over.
   */
  image: (item: {
    cluster: boolean
    id: number
    label: string
    hasWebcam: boolean
  }) => HTMLImageElement | HTMLCanvasElement | null
  /** On-screen diameter of the GL icon, in CSS pixels. */
  diameterPx: (
    item: { cluster: boolean; count: number },
    zoom: number
  ) => number
}

const easeOutCubic = (x: number): number => 1 - (1 - x) ** 3
const easeInOutCubic = (x: number): number =>
  x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2
/** A small overshoot, so a marker settles rather than stops. */
const easeOutBack = (x: number): number => {
  const c1 = 1.2
  const c3 = c1 + 1
  return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2
}
const linear = (x: number): number => x

function trackAt(track: Track, t: number): number {
  if (t <= track.start) return track.from
  if (t >= track.end) return track.to
  const local = (t - track.start) / (track.end - track.start)
  return track.from + (track.to - track.from) * track.ease(local)
}

function inBbox([lng, lat]: LngLat, bbox: GeoJSON.BBox): boolean {
  return lng >= bbox[0] && lng <= bbox[2] && lat >= bbox[1] && lat <= bbox[3]
}

function unionBbox(a: GeoJSON.BBox, b: GeoJSON.BBox): GeoJSON.BBox {
  return [
    Math.min(a[0], b[0]),
    Math.min(a[1], b[1]),
    Math.max(a[2], b[2]),
    Math.max(a[3], b[3]),
  ]
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  )
}

const INSTANCE_KEY = Symbol.for('seaprophet.clusterTransitions')

/** Typed loosely on purpose: after a hot reload it holds the old class. */
type MapWithTransitions = mapboxgl.Map & {
  [INSTANCE_KEY]?: {
    features: SpotPointFeature[]
    destroy: () => void
  }
}

export class ClusterTransitions {
  private readonly map: mapboxgl.Map
  private options: ClusterTransitionOptions
  features: SpotPointFeature[] = []
  private index: Supercluster<SpotPointProperties> | null = null
  /** The cluster zoom GL is (or is about to be) drawing. */
  private shownZoom: number | null = null
  /** The flight whose split already played: its later levels play nothing. */
  private flight: ClusterFlight | null = null

  private container: HTMLDivElement | null = null
  private ghosts = new Map<string, Ghost>()
  private startedAt = 0
  private duration = 0
  private finishedAt: number | null = null
  private removeOnNextRender = false
  /** The pending browser frame that advances the animation. */
  private frame: number | null = null
  private readonly hiddenPins = new Set<number>()
  private readonly hiddenClusters = new Set<number>()

  constructor(map: mapboxgl.Map, options: ClusterTransitionOptions) {
    this.map = map
    this.options = options
    map.on('zoom', this.onZoom)
    map.on('render', this.onRender)
  }

  /**
   * The map's one controller, made on first use. It lives on the map object,
   * not in module state: when this module or its caller is evaluated again
   * (a hot reload), a module-level registry would start empty and a second
   * controller would join the first, each drawing its own copies and showing
   * the other's hidden pins. Here the newcomer finds the old one and takes
   * its place.
   */
  static forMap(
    map: mapboxgl.Map,
    options: ClusterTransitionOptions
  ): ClusterTransitions {
    const holder = map as MapWithTransitions
    const existing = holder[INSTANCE_KEY]
    if (existing instanceof ClusterTransitions) {
      existing.options = options
      return existing
    }
    const fresh = new ClusterTransitions(map, options)
    if (existing) {
      fresh.setData(existing.features)
      existing.destroy()
    }
    holder[INSTANCE_KEY] = fresh
    return fresh
  }

  /** Stop and detach the map's controller, if it has one. */
  static removeFrom(map: mapboxgl.Map): void {
    const holder = map as MapWithTransitions
    holder[INSTANCE_KEY]?.destroy()
    delete holder[INSTANCE_KEY]
  }

  destroy(): void {
    this.map.off('zoom', this.onZoom)
    this.map.off('render', this.onRender)
    this.stop()
    this.container?.remove()
    this.container = null
  }

  /**
   * The features just handed to the GL source, in the same order. A running
   * animation plays on: the spots in view refresh after most camera moves,
   * and cutting it short there would snap the markers into place.
   */
  setData(features: SpotPointFeature[]): void {
    this.features = features
    this.index = null
    this.shownZoom = this.clusterZoom()
  }

  /** Every count label the clustering can show, at any zoom. */
  clusterLabels(): string[] {
    if (this.features.length === 0) return []
    const index = this.ensureIndex()
    const labels = new Set<string>()
    const maxZoom = Math.min(
      GEOJSON_SOURCE_MAX_ZOOM,
      this.options.clusterMaxZoom
    )
    for (let zoom = 0; zoom <= maxZoom; zoom++) {
      for (const feature of index.getClusters([-180, -85, 180, 85], zoom)) {
        const props = feature.properties
        if ('cluster' in props && props.cluster) {
          labels.add(String(props.point_count_abbreviated))
        }
      }
    }
    return [...labels]
  }

  /** Drop any animation at once and give every feature back to GL. */
  stop(): void {
    this.cancelFrame()
    this.clearHidden()
    this.removeGhosts()
    this.finishedAt = null
    this.removeOnNextRender = false
  }

  /**
   * The zoom GL clusters at: GeoJSON tiles are 512px, so the tile zoom is the
   * map zoom floored, and past the source's maxzoom its last tiles overscale.
   */
  private clusterZoom(): number {
    const maxZoom = Math.min(
      GEOJSON_SOURCE_MAX_ZOOM,
      this.options.clusterMaxZoom
    )
    return Math.max(0, Math.min(Math.floor(this.map.getZoom()), maxZoom))
  }

  private ensureIndex(): Supercluster<SpotPointProperties> {
    if (!this.index) {
      this.index = new Supercluster<SpotPointProperties>({
        radius: this.options.clusterRadius,
        extent: 512,
        minPoints: this.options.clusterMinPoints,
        maxZoom: this.options.clusterMaxZoom,
      }).load(this.features)
    }
    return this.index
  }

  private readonly onZoom = (event: object): void => {
    if (this.features.length === 0) return
    const zoom = this.clusterZoom()
    if (this.shownZoom === null) {
      this.shownZoom = zoom
      return
    }
    if (zoom === this.shownZoom) return
    const from = this.shownZoom
    this.shownZoom = zoom
    const flight =
      'clusterFlight' in event ? (event.clusterFlight as ClusterFlight) : null
    if (flight) {
      if (flight === this.flight) return
      this.flight = flight
      // First level this flight crosses: split once, to where it lands. A
      // flight that dips out first would need a merge and a split; it just
      // lets GL redraw, as quiet moves do.
      if (zoom < from) this.stop()
      else this.startFlight(from, flight)
      return
    }
    this.flight = null
    if ('quietClusters' in event && event.quietClusters) {
      // Also ends an animation already playing, so its copies don't trail
      // behind the flight.
      this.stop()
      return
    }
    this.start(from, zoom)
  }

  private paddedBbox(): GeoJSON.BBox {
    const bounds = this.map.getBounds()
    if (!bounds) return [-180, -85, 180, 85]
    const canvas = this.map.getCanvas()
    const width = canvas.clientWidth || 1
    const height = canvas.clientHeight || 1
    const padLng =
      ((bounds.getEast() - bounds.getWest()) * VIEWPORT_PAD_PX) / width
    const padLat =
      ((bounds.getNorth() - bounds.getSouth()) * VIEWPORT_PAD_PX) / height
    return [
      bounds.getWest() - padLng,
      Math.max(-85, bounds.getSouth() - padLat),
      bounds.getEast() + padLng,
      Math.min(85, bounds.getNorth() + padLat),
    ]
  }

  private itemsAt(bbox: GeoJSON.BBox, zoom: number): Item[] {
    return this.ensureIndex()
      .getClusters(bbox, zoom)
      .map((feature): Item => {
        const lngLat = feature.geometry.coordinates as LngLat
        const props = feature.properties
        if ('cluster' in props && props.cluster) {
          return {
            key: `c${props.cluster_id}`,
            cluster: true,
            id: props.cluster_id,
            lngLat,
            count: props.point_count,
            label: String(props.point_count_abbreviated),
            hasWebcam: false,
          }
        }
        const spot = props as SpotPointProperties
        return {
          key: `p${spot.id}`,
          cluster: false,
          id: spot.id,
          lngLat,
          count: 1,
          label: '',
          hasWebcam: spot.hasWebcam === 1,
        }
      })
  }

  private leavesOf(item: Item, limit: number): number[] {
    if (!item.cluster) return [item.id]
    return this.ensureIndex()
      .getLeaves(item.id, limit)
      .map((leaf) => leaf.properties.id)
  }

  private start(fromZoom: number, toZoom: number): void {
    if (
      prefersReducedMotion() ||
      document.hidden ||
      Math.abs(toZoom - fromZoom) > MAX_LEVEL_JUMP
    ) {
      this.stop()
      return
    }

    let oldItems: Item[]
    let newItems: Item[]
    try {
      const bbox = this.paddedBbox()
      oldItems = this.itemsAt(bbox, fromZoom)
      newItems = this.itemsAt(bbox, toZoom)
    } catch {
      this.stop()
      return
    }

    const oldKeys = new Set(oldItems.map((item) => item.key))
    const newKeys = new Set(newItems.map((item) => item.key))
    const leaving = oldItems.filter((item) => !newKeys.has(item.key))
    const arriving = newItems.filter((item) => !oldKeys.has(item.key))

    if (leaving.length === 0 && arriving.length === 0) return
    if (leaving.length + arriving.length > MAX_GHOSTS) {
      this.stop()
      return
    }

    const splitting = toZoom > fromZoom
    this.play(
      leaving,
      arriving,
      splitting,
      splitting ? SPLIT_DURATION_MS : MERGE_DURATION_MS
    )
  }

  /**
   * The split for a zoom-in flight, from the level it starts on straight to
   * the one it lands on. Only clusters with a child in the landing view
   * split, and all their children come out, on- or off-screen, so nothing
   * pops. The levels the flight passes through are hidden for them as well:
   * GL draws those on the way, and their clusters belong to neither end.
   */
  private startFlight(fromZoom: number, flight: ClusterFlight): void {
    const maxZoom = Math.min(
      GEOJSON_SOURCE_MAX_ZOOM,
      this.options.clusterMaxZoom
    )
    const toZoom = Math.max(0, Math.min(Math.floor(flight.zoom), maxZoom))
    if (prefersReducedMotion() || document.hidden || toZoom <= fromZoom) {
      this.stop()
      return
    }

    let leaving: Item[]
    let arriving: Item[]
    const passing: Item[] = []
    try {
      const landing = this.landingBbox(flight)
      const bbox = unionBbox(this.paddedBbox(), landing)
      const oldItems = this.itemsAt(bbox, fromZoom)
      const newItems = this.itemsAt(bbox, toZoom)
      const oldKeys = new Set(oldItems.map((item) => item.key))
      const newKeys = new Set(newItems.map((item) => item.key))
      const splitting = oldItems.filter((item) => !newKeys.has(item.key))
      const parentOfSpot = this.parentOfSpot(splitting)
      const parentOfItem = (item: Item): Item | undefined => {
        const [spotId] = this.leavesOf(item, 1)
        return spotId === undefined ? undefined : parentOfSpot.get(spotId)
      }

      const children = newItems.filter((item) => !oldKeys.has(item.key))
      const parents = new Set<Item>()
      for (const child of children) {
        if (!inBbox(child.lngLat, landing)) continue
        const parent = parentOfItem(child)
        if (parent) parents.add(parent)
      }
      leaving = [...parents]
      arriving = children.filter((child) => {
        const parent = parentOfItem(child)
        return parent !== undefined && parents.has(parent)
      })

      for (let zoom = fromZoom + 1; zoom < toZoom; zoom++) {
        for (const item of this.itemsAt(bbox, zoom)) {
          if (oldKeys.has(item.key) || newKeys.has(item.key)) continue
          const parent = parentOfItem(item)
          if (parent && parents.has(parent)) passing.push(item)
        }
      }
    } catch {
      this.stop()
      return
    }

    if (leaving.length === 0) return
    if (leaving.length + arriving.length > MAX_GHOSTS) {
      this.stop()
      return
    }

    const remaining = flight.durationMs - (performance.now() - flight.startedAt)
    this.play(
      leaving,
      arriving,
      true,
      Math.max(SPLIT_DURATION_MS, remaining),
      passing
    )
  }

  /**
   * The map's view once a flight lands, in lng/lat: the target sits at the
   * centre of the padded area, at the landing zoom. Worked out from the
   * current camera, so it holds for an unrotated, untilted map, as this
   * one is.
   */
  private landingBbox(flight: ClusterFlight): GeoJSON.BBox {
    const canvas = this.map.getCanvas()
    const width = canvas.clientWidth || 1
    const height = canvas.clientHeight || 1
    const { top = 0, bottom = 0, left = 0, right = 0 } = flight.padding
    const anchorX = left + (width - left - right) / 2
    const anchorY = top + (height - top - bottom) / 2
    const k = 2 ** (this.map.getZoom() - flight.zoom)
    const target = this.map.project(flight.center)
    const xs = [-anchorX - VIEWPORT_PAD_PX, width - anchorX + VIEWPORT_PAD_PX]
    const ys = [-anchorY - VIEWPORT_PAD_PX, height - anchorY + VIEWPORT_PAD_PX]
    let west = Infinity
    let south = Infinity
    let east = -Infinity
    let north = -Infinity
    for (const x of xs) {
      for (const y of ys) {
        const corner = this.map.unproject([target.x + x * k, target.y + y * k])
        west = Math.min(west, corner.lng)
        east = Math.max(east, corner.lng)
        south = Math.min(south, corner.lat)
        north = Math.max(north, corner.lat)
      }
    }
    return [west, Math.max(-85, south), east, Math.min(85, north)]
  }

  /** Each spot held by one of these clusters, to the cluster holding it. */
  private parentOfSpot(parents: Item[]): Map<number, Item> {
    const parentOfSpot = new Map<number, Item>()
    for (const parent of parents) {
      for (const spotId of this.leavesOf(parent, Infinity)) {
        parentOfSpot.set(spotId, parent)
      }
    }
    return parentOfSpot
  }

  /**
   * Play markers changing: on a split the leaving ones are clusters and the
   * arriving ones their children, on a merge the other way round. `passing`
   * are GL features to keep hidden for the length of it without a copy.
   */
  private play(
    leaving: Item[],
    arriving: Item[],
    splitting: boolean,
    durationMs: number,
    passing: Item[] = []
  ): void {
    // Each child is matched to its parent through one of its spots: the
    // parent is whichever marker on the other side holds that spot.
    const parents = splitting ? leaving : arriving
    const children = splitting ? arriving : leaving
    const parentOfSpot = this.parentOfSpot(parents)
    const parentOf = new Map<string, Item>()
    for (const child of children) {
      const [spotId] = this.leavesOf(child, 1)
      const parent = spotId === undefined ? undefined : parentOfSpot.get(spotId)
      if (parent) parentOf.set(child.key, parent)
    }

    // Take over from an animation still running: markers start where its
    // ghosts are now rather than jumping back to their resting places.
    const previous = this.ghosts
    this.ghosts = new Map()
    const takeOver = (item: Item): Ghost | undefined => previous.get(item.key)
    const nextGhosts: Ghost[] = []

    // Whatever draws on top is solid while it overlaps what's under it:
    // half-transparent markers stacked on each other read as a smudge of pin
    // glyphs over the count. Splitting, the children burst out on top of
    // their parent; merging, the new cluster grows over its children.
    if (splitting) {
      // The parent shrinks and fades underneath...
      for (const parent of leaving) {
        const was = takeOver(parent)
        nextGhosts.push(
          this.makeGhost(parent, was, {
            from: was?.now.lngLat ?? parent.lngLat,
            to: parent.lngLat,
            move: { start: 0, end: 1, ease: easeOutCubic },
            scale: {
              from: was?.now.scale ?? 1,
              to: 0.3,
              start: 0,
              end: 0.25,
              ease: easeOutCubic,
            },
            opacity: {
              from: was?.now.opacity ?? 1,
              to: 0,
              start: 0.04,
              end: 0.18,
              ease: linear,
            },
          })
        )
      }
      // ...while its children burst out over it, solid from the first frame.
      // They start at half size, big enough to cover the count at once:
      // smaller, they read as specks on it.
      for (const child of arriving) {
        const was = takeOver(child)
        const parent = parentOf.get(child.key)
        const origin = parent
          ? (previous.get(parent.key)?.now.lngLat ?? parent.lngLat)
          : child.lngLat
        nextGhosts.push(
          this.makeGhost(child, was, {
            from: was?.now.lngLat ?? origin,
            to: child.lngLat,
            move: { start: 0, end: 1, ease: easeOutCubic },
            scale: {
              from: was?.now.scale ?? (parent ? 0.5 : 0.6),
              to: 1,
              start: 0,
              end: 1,
              ease: easeOutBack,
            },
            opacity: parent
              ? {
                  from: was?.now.opacity ?? 1,
                  to: 1,
                  start: 0,
                  end: 0.1,
                  ease: linear,
                }
              : {
                  from: was?.now.opacity ?? 0,
                  to: 1,
                  start: 0.2,
                  end: 0.7,
                  ease: linear,
                },
          })
        )
      }
    } else {
      // The children gather where their cluster will be...
      for (const child of leaving) {
        const was = takeOver(child)
        const parent = parentOf.get(child.key)
        nextGhosts.push(
          this.makeGhost(child, was, {
            from: was?.now.lngLat ?? child.lngLat,
            to: parent?.lngLat ?? child.lngLat,
            move: { start: 0, end: 0.75, ease: easeInOutCubic },
            scale: {
              from: was?.now.scale ?? 1,
              to: 0.6,
              start: 0,
              end: 0.75,
              ease: easeInOutCubic,
            },
            // With a parent they end up under it; fade only once covered.
            opacity: {
              from: was?.now.opacity ?? 1,
              to: 0,
              start: parent ? 0.6 : 0,
              end: parent ? 0.8 : 0.5,
              ease: linear,
            },
          })
        )
      }
      // ...and it grows in over them, turning solid while still tiny.
      for (const parent of arriving) {
        const was = takeOver(parent)
        nextGhosts.push(
          this.makeGhost(parent, was, {
            from: was?.now.lngLat ?? parent.lngLat,
            to: parent.lngLat,
            move: { start: 0, end: 1, ease: easeOutCubic },
            scale: {
              from: was?.now.scale ?? 0.1,
              to: 1,
              start: 0.3,
              end: 1,
              ease: easeOutBack,
            },
            opacity: {
              from: was?.now.opacity ?? 0,
              to: 1,
              start: 0.3,
              end: 0.36,
              ease: linear,
            },
          })
        )
      }
    }

    // Ghosts of the interrupted animation that this one doesn't take over
    // carry on to where they were going: their GL features stay hidden until
    // the hand-back, so dropping them would blink those markers out.
    const carried: Ghost[] = []
    for (const ghost of previous.values()) {
      if (this.ghosts.has(ghost.item.key)) continue
      carried.push(
        this.makeGhost(ghost.item, ghost, {
          from: ghost.now.lngLat,
          to: ghost.to,
          move: { start: 0, end: 1, ease: easeOutCubic },
          scale: {
            from: ghost.now.scale,
            to: ghost.scale.to,
            start: 0,
            end: 1,
            ease: easeOutCubic,
          },
          opacity: {
            from: ghost.now.opacity,
            to: ghost.opacity.to,
            start: 0,
            end: 0.6,
            ease: linear,
          },
        })
      )
    }
    // Paint order: later ghosts draw on top.
    const container = this.ensureContainer()
    for (const ghost of [...carried, ...nextGhosts]) {
      container.appendChild(ghost.el)
    }

    // Hide the GL features the ghosts stand in for, on both sides. Earlier
    // ones stay hidden too: GL may still be showing an older zoom's tiles.
    for (const item of [...leaving, ...arriving, ...passing]) this.hide(item)

    this.startedAt = performance.now()
    this.duration = durationMs
    this.finishedAt = null
    this.removeOnNextRender = false
    this.draw(0)
    this.scheduleFrame()
  }

  private makeGhost(
    item: Item,
    was: Ghost | undefined,
    spec: Omit<Ghost, 'item' | 'el' | 'boxPx' | 'now'>
  ): Ghost {
    let el = was?.el
    let boxPx = was?.boxPx
    if (!el || boxPx === undefined) {
      el = this.createGhostElement(item)
      boxPx = this.options.diameterPx(item, this.map.getZoom())
      el.style.width = `${boxPx}px`
      el.style.height = `${boxPx}px`
    }
    const ghost: Ghost = {
      item,
      el,
      boxPx,
      ...spec,
      now: {
        lngLat: spec.from,
        scale: spec.scale.from,
        opacity: spec.opacity.from,
      },
    }
    this.ghosts.set(item.key, ghost)
    return ghost
  }

  private createGhostElement(item: Item): HTMLDivElement {
    const el = document.createElement('div')
    el.style.cssText =
      'position:absolute;left:0;top:0;pointer-events:none;' +
      'will-change:transform,opacity;'
    // Copied onto a canvas: drawn synchronously, with no decode gap, from
    // the same pixels GL uploaded.
    const image = this.options.image(item)
    if (image) {
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      canvas.getContext('2d')?.drawImage(image, 0, 0)
      canvas.style.cssText = 'display:block;width:100%;height:100%;'
      el.appendChild(canvas)
    }
    return el
  }

  private ensureContainer(): HTMLDivElement {
    if (!this.container || !this.container.isConnected) {
      const container = document.createElement('div')
      container.style.cssText =
        'position:absolute;inset:0;overflow:hidden;pointer-events:none;'
      container.setAttribute('aria-hidden', 'true')
      this.map.getCanvasContainer().appendChild(container)
      this.container = container
    }
    return this.container
  }

  private draw(t: number): void {
    const zoom = this.map.getZoom()
    for (const ghost of this.ghosts.values()) {
      const move = ghost.move.ease(
        Math.min(
          1,
          Math.max(
            0,
            (t - ghost.move.start) / (ghost.move.end - ghost.move.start)
          )
        )
      )
      const lngLat: LngLat = [
        ghost.from[0] + (ghost.to[0] - ghost.from[0]) * move,
        ghost.from[1] + (ghost.to[1] - ghost.from[1]) * move,
      ]
      const scale = trackAt(ghost.scale, t)
      const opacity = Math.min(1, Math.max(0, trackAt(ghost.opacity, t)))
      ghost.now = { lngLat, scale, opacity }

      const point = this.map.project(lngLat)
      // GL sizes pins by zoom: follow it within the fixed box, by scale.
      const fit = this.options.diameterPx(ghost.item, zoom) / ghost.boxPx
      const half = ghost.boxPx / 2
      const style = ghost.el.style
      style.opacity = String(opacity)
      style.transform =
        `translate(${point.x - half}px, ${point.y - half}px) ` +
        `scale(${scale * fit})`
    }
  }

  private progress(): number {
    return Math.min(1, (performance.now() - this.startedAt) / this.duration)
  }

  private scheduleFrame(): void {
    this.frame ??= requestAnimationFrame(this.onFrame)
  }

  private cancelFrame(): void {
    if (this.frame !== null) cancelAnimationFrame(this.frame)
    this.frame = null
  }

  /**
   * The animation runs on the browser's frames, not the map's: a map that
   * isn't moving draws nothing, and forcing it to redraw everything (the
   * satellite tiles included) every frame just to move a few DOM copies was
   * most of an animation's cost. GL draws only at the start (hiding features)
   * and once at the hand-back.
   */
  private readonly onFrame = (): void => {
    this.frame = null
    if (this.ghosts.size === 0 || this.removeOnNextRender) return

    const now = performance.now()
    const t = this.progress()
    this.draw(t)
    if (t < 1) {
      this.scheduleFrame()
      return
    }

    // Hold the last frame until GL has tiles for this zoom, so the hand-back
    // doesn't reveal the previous zoom's markers.
    this.finishedAt ??= now
    const tilesReady = this.map.isSourceLoaded(this.options.sourceId)
    if (!tilesReady && now - this.finishedAt < MAX_TILE_WAIT_MS) {
      this.scheduleFrame()
      return
    }

    // Show the features again; GL redraws for that, and the copies go in
    // that same frame (onRender).
    this.finishedAt = null
    this.clearHidden()
    this.removeOnNextRender = true
    this.map.triggerRepaint()
  }

  /**
   * The map's own frames: the hand-back, and while the camera moves, placing
   * the copies again after GL has moved it, so they stay pinned to the map
   * (a browser frame can run before GL's camera update in the same frame).
   */
  private readonly onRender = (): void => {
    if (this.removeOnNextRender) {
      // GL drew this frame with the features shown again: drop the copies.
      this.removeOnNextRender = false
      this.removeGhosts()
      return
    }
    if (this.ghosts.size > 0 && this.map.isMoving()) this.draw(this.progress())
  }

  private hide(item: Item): void {
    const set = item.cluster ? this.hiddenClusters : this.hiddenPins
    if (set.has(item.id)) return
    set.add(item.id)
    this.map.setFeatureState(
      { source: this.options.sourceId, id: item.id },
      { [item.cluster ? GHOST_CLUSTER_STATE : GHOST_PIN_STATE]: true }
    )
  }

  private clearHidden(): void {
    if (!this.map.getSource(this.options.sourceId)) {
      this.hiddenPins.clear()
      this.hiddenClusters.clear()
      return
    }
    const clear = (ids: Set<number>, key: string): void => {
      for (const id of ids) {
        this.map.removeFeatureState({ source: this.options.sourceId, id }, key)
      }
      ids.clear()
    }
    clear(this.hiddenPins, GHOST_PIN_STATE)
    clear(this.hiddenClusters, GHOST_CLUSTER_STATE)
  }

  private removeGhosts(): void {
    for (const ghost of this.ghosts.values()) ghost.el.remove()
    this.ghosts.clear()
  }
}
