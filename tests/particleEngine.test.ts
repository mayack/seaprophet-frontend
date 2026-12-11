import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { latFromMercatorY, mercatorY } from '@/components/maps/fillGrid'
import type {
  ParticleEngine as Engine,
  ParticleField,
} from '@/components/maps/particleEngine'
import { createSwellField } from '@/components/maps/swellData'
import { createWindField } from '@/components/maps/windData'

// The engine draws with Canvas2D into an off-DOM canvas and reads the map
// only through project/unproject, zoom, centre and events. Here: a flat Web
// Mercator map of W × H px, and a canvas that records every stroke.
const W = 800
const H = 600

interface Stroke {
  width: number
  style: string
  segments: number[][]
}

let strokes: Stroke[] = []
let frameCallback: FrameRequestCallback | null = null

function recordingContext() {
  let path: number[][] = []
  let from: number[] = [0, 0]
  const ctx = {
    lineWidth: 1,
    strokeStyle: '',
    lineCap: 'butt',
    setTransform() {},
    clearRect() {},
    beginPath() {
      path = []
    },
    moveTo(x: number, y: number) {
      from = [x, y]
    },
    lineTo(x: number, y: number) {
      path.push([from[0], from[1], x, y])
      from = [x, y]
    },
    stroke() {
      strokes.push({
        width: ctx.lineWidth,
        style: String(ctx.strokeStyle),
        segments: path,
      })
    },
  }
  return ctx
}

function fakeMap(center: [number, number], zoom: number) {
  const world = 512 * 2 ** zoom
  const cx = ((center[0] + 180) / 360) * world
  const cy = mercatorY(center[1]) * world
  const layers = new Set<string>()
  return {
    getZoom: () => zoom,
    getCenter: () => ({ lng: center[0], lat: center[1] }),
    getContainer: () => ({ clientWidth: W, clientHeight: H }),
    getProjection: () => ({ name: 'mercator' }),
    project: ([lon, lat]: [number, number]) => ({
      x: ((lon + 180) / 360) * world - cx + W / 2,
      y: mercatorY(lat) * world - cy + H / 2,
    }),
    unproject: ([x, y]: [number, number]) => ({
      lng: ((x - W / 2 + cx) / world) * 360 - 180,
      lat: latFromMercatorY((y - H / 2 + cy) / world),
    }),
    on() {},
    off() {},
    getLayer: (id: string) => (layers.has(id) ? { id } : undefined),
    addLayer: (layer: { id: string }) => layers.add(layer.id),
    removeLayer: (id: string) => layers.delete(id),
    triggerRepaint() {},
  }
}

beforeEach(() => {
  strokes = []
  const g = globalThis as Record<string, unknown>
  g.window = { devicePixelRatio: 1 }
  g.document = {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => recordingContext(),
    }),
  }
  g.requestAnimationFrame = (cb: FrameRequestCallback) => {
    frameCallback = cb
    return 1
  }
  g.cancelAnimationFrame = () => {}
})

afterEach(() => {
  engines.forEach((e) => e.destroy())
  engines = []
})

let engines: Engine[] = []

async function run(
  field: ParticleField,
  zoom: number,
  frames: number,
  center: [number, number] = [0, 0]
) {
  const { ParticleEngine } = await import('@/components/maps/particleEngine')
  const engine = new ParticleEngine(fakeMap(center, zoom) as never)
  engines.push(engine)
  engine.setField(field, new Uint8Array(0))
  for (let i = 0; i < frames; i++) {
    strokes = []
    frameCallback?.(0)
  }
  const inner = engine as unknown as {
    particles: { dx: number; dy: number; lon: number }[]
  }
  return { engine, particles: inner.particles, strokes }
}

const gridMeta = {
  width: 4,
  height: 3,
  lon0: -180,
  lat0: 90,
  step: 90,
  times: [],
  generatedAt: '',
}
const swellStyle = createSwellField(
  {
    ...gridMeta,
    bytesPerPoint: 4,
    noData: 255,
    heightMax: 15,
    periodMax: 25.4,
  },
  null
)
const windStyle = createWindField({
  ...gridMeta,
  uMin: -40,
  uMax: 40,
  vMin: -40,
  vMax: 40,
})

/** The swell layer's look over a uniform sea travelling east at `speed` m/s. */
function sea(
  height: number,
  speed = 7,
  allows?: (lon: number, lat: number) => boolean
): ParticleField {
  return {
    ...swellStyle,
    spec: undefined,
    allows,
    coverage: undefined,
    sample: () => ({ u: speed, v: 0, value: height }),
  }
}

const segments = (s: Stroke[]) => s.flatMap((k) => k.segments)

describe('ParticleEngine', () => {
  it("keeps as many particles as the layer's zoom table asks", async () => {
    const at8 = await run(sea(1.5), 8, 3)
    expect(at8.particles.length).toBe(Math.round((W * H * 1) / 420))
    const at11 = await run(sea(1.5), 11, 3)
    expect(at11.particles.length).toBe(Math.round((W * H * 0.52) / 420))
  })

  it('draws crests across the direction of travel', async () => {
    const { strokes } = await run(sea(1.5), 8, 60)
    const segs = segments(strokes)
    expect(segs.length).toBeGreaterThan(500)
    // Travelling east: crests run north-south, smeared copies stepping west.
    for (const [x0, y0, x1, y1] of segs) {
      expect(Math.abs(x1 - x0)).toBeLessThan(0.01)
      const length = Math.abs(y1 - y0)
      expect(length).toBeGreaterThan(2 * 2 * 0.7 - 0.01)
      expect(length).toBeLessThan(2 * 2.7 * 1.3 + 0.01)
    }
  })

  it('draws bigger seas with thicker strokes', async () => {
    const small = await run(sea(0.3), 8, 60)
    const big = await run(sea(4), 8, 60)
    expect(new Set(small.strokes.map((s) => s.width))).toEqual(new Set([1.3]))
    expect(new Set(big.strokes.map((s) => s.width))).toEqual(new Set([1.7]))
  })

  it("moves marks on screen at the zoom table's speed", async () => {
    const meanDx = (ps: { dx: number }[]) =>
      ps.reduce((sum, p) => sum + p.dx, 0) / ps.length
    const at8 = meanDx((await run(sea(1.5), 8.5, 30)).particles)
    const at11 = meanDx((await run(sea(1.5), 11, 30)).particles)
    expect(at8).toBeGreaterThan(0)
    expect(at11 / at8).toBeCloseTo(0.6, 1)
  })

  it('keeps marks off land', async () => {
    // Land west of 0°, which sits at the middle of the screen.
    const { strokes } = await run(
      sea(1.5, 7, (lon) => lon > 0),
      8,
      60
    )
    const segs = segments(strokes)
    expect(segs.length).toBeGreaterThan(200)
    // Smears trail a few px back west of a crest on the sea.
    for (const [x0, , x1] of segs)
      expect(Math.min(x0, x1)).toBeGreaterThan(W / 2 - 6)
  })

  it('draws wind as streaks whose tails fade', async () => {
    const wind: ParticleField = {
      ...windStyle,
      spec: undefined,
      sample: () => ({ u: 10, v: 0, value: 10 }),
    }
    const { strokes } = await run(wind, 8, 60)
    const alphas = new Set(
      strokes.map((s) => s.style.match(/,([\d.]+)\)$/)?.[1])
    )
    expect(alphas.size).toBeGreaterThan(3)
    // Streaks lie along the flow: east-west.
    for (const [x0, y0, x1, y1] of segments(strokes))
      expect(Math.abs(y1 - y0)).toBeLessThanOrEqual(Math.abs(x1 - x0) + 0.01)
  })
})

describe('ParticleEngine.destroy', () => {
  it('copes with a map that was removed first', async () => {
    const { ParticleEngine } = await import('@/components/maps/particleEngine')
    const map = fakeMap([0, 0], 8)
    const engine = new ParticleEngine(map as never)
    // What mapbox-gl does once map.remove() has dropped its style.
    map.getLayer = () => {
      throw new TypeError(
        "Cannot read properties of undefined (reading 'getOwnLayer')"
      )
    }
    expect(() => engine.destroy()).not.toThrow()
  })
})
