import earcut from 'earcut'
import type mapboxgl from 'mapbox-gl'
import { BASEMAP_LABEL_LAYERS, copyLabelLayer } from './basemapLabels'
import type { WaterMask } from './canvasOverlayLayer'
import { CONFIG } from '@/constants/config'
import { loadSeaOutline, type SeaOutline } from './seaOutline'
import {
  RAMP_SIZE,
  fieldTexture,
  mercatorY,
  rampPixels,
  type FieldSpec,
  type FillStop,
} from './fieldTexture'

export type { FillStop }

/**
 * A layer's colour fill (swell height, wind speed), drawn on the GPU inside
 * the map, the way Windy draws its layers.
 *
 * The frame is uploaded once as a texture (fieldTexture.ts) and coloured per
 * pixel by a shader through a ramp texture. What it's drawn on is geometry
 * in map coordinates: for wind, the whole world; for swell, the sea alone
 * (OpenStreetMap's coastline: estuaries and harbours, no lakes or rivers;
 * CONFIG.mapbox.seaTiles), read from the loaded vector tiles and
 * triangulated. So the land is the basemap's own in either theme, and a pan
 * or zoom only redraws: nothing is painted per view, so nothing goes grey.
 * Where the detailed sea tiles haven't loaded yet (a zoom-out or a fling
 * into tiles never seen), a coarse outline of the world's sea, loaded once
 * (seaOutline.ts), stands in for a moment, as Mapbox shows a parent tile
 * while its children load.
 */

export interface FieldFillStyle {
  colorStops: FillStop[]
  /**
   * Colour only the water (swell). False paints land and sea alike, the way
   * Windy's wind layer does. Default true.
   */
  clipToWater?: boolean
  /**
   * Mapbox Standard slot to draw in. 'bottom' (default) sits under roads;
   * 'middle' covers them too, as Windy's wind layer hides the road web.
   */
  slot?: 'bottom' | 'middle'
  /**
   * Trace the coast over the fill in this colour, as Windy does: a fill
   * over land and sea alike would otherwise hide where one meets the other.
   */
  coastline?: { color: string; width: number }
  /**
   * Draw the place names ourselves while the fill shows, in these colours:
   * countries and towns only, with the basemap's own place labels hidden,
   * which hides its sea and ocean names too (they say nothing over a sea
   * coloured by the forecast). Mapbox Standard's own halo looked embossed
   * over a colour fill. `dark`, if given, replaces the colours on the dark
   * map (setDark). Omitted: the basemap's labels as they are.
   */
  placeLabels?: LabelColors & { dark?: LabelColors }
}

interface LabelColors {
  color: string
  haloColor: string
  haloBlur: number
}

const GPU_LAYER = 'field-fill'
// Mapbox Streets, for the coastline traced over the wind fill and the place
// names we copy (the basemap's own sources sit inside Standard's import).
const WATER_SOURCE = 'field-fill-water'
const WATER_SOURCE_LAYER = 'water'
// The sea alone (CONFIG.mapbox.seaTiles), which the swell fill is drawn on.
// Where its tiles haven't loaded yet, the world outline (seaOutline.ts)
// stands in, as Mapbox shows a parent tile while its children load.
const SEA_SOURCE = 'field-fill-sea'
const SEA_LOADER = 'field-fill-sea'
const SEA_SOURCE_LAYER = 'sea'
// The tileset's deepest zoom; Mapbox scales it up past that.
const SEA_MAX_ZOOM = 10
const COAST_LAYER = 'field-fill-coast'
const LABEL_LAYERS = [
  'field-fill-label-country',
  'field-fill-label-major',
  'field-fill-label-minor',
] as const
const LABEL_SLOT = 'top'
// Smaller towns only from this zoom: zoomed out, countries and cities say
// where you are; a scatter of villages over the colour just adds noise.
const MINOR_LABEL_MIN_ZOOM = 7
const REBUILD_DEBOUNCE_MS = 60
// Loaded detailed tiles the stand-in is cut away from, at most (more is a
// transient mix of zoom levels; the rest just keep the stand-in a moment).
const MAX_TILES = 64

const VERTEX = `
attribute vec2 a_pos;
uniform mat4 u_matrix;
uniform vec2 u_origin;
varying vec2 v_merc;
void main() {
  v_merc = a_pos + u_origin;
  gl_Position = u_matrix * vec4(a_pos, 0.0, 1.0);
}`

const FRAGMENT = `
precision highp float;
uniform sampler2D u_from;
uniform sampler2D u_to;
uniform sampler2D u_ramp;
uniform float u_mix;
// 1: draw the water mask (white where the fill shows) instead of colour.
uniform float u_maskOnly;
// lon0, lat0, step
uniform vec3 u_grid;
// grid width, height
uniform vec2 u_size;
// Mercator x0, y0, x1, y1 of the loaded detailed tiles: the stand-in
// leaves them to the detailed shapes.
uniform vec4 u_tiles[${MAX_TILES}];
uniform int u_tileCount;
varying vec2 v_merc;
const float PI = 3.141592653589793;
void main() {
  for (int i = 0; i < ${MAX_TILES}; i++) {
    if (i >= u_tileCount) break;
    vec4 t = u_tiles[i];
    if (all(greaterThan(v_merc, t.xy)) && all(lessThan(v_merc, t.zw))) {
      discard;
    }
  }
  float lon = v_merc.x * 360.0 - 180.0;
  // Inverse Web Mercator (GLSL ES 1.0 has no sinh).
  float lat = degrees(2.0 * atan(exp(PI * (1.0 - 2.0 * v_merc.y))) - 0.5 * PI);
  vec2 uv = vec2(
    ((lon - u_grid.x) / u_grid.z + 0.5) / u_size.x,
    ((u_grid.y - lat) / u_grid.z + 0.5) / u_size.y
  );
  if (u_maskOnly > 0.5) {
    gl_FragColor = vec4(1.0);
    return;
  }
  float t = mix(texture2D(u_from, uv).r, texture2D(u_to, uv).r, u_mix);
  // Texel centres: 0 → first texel, 1 → last.
  float x = (t * ${RAMP_SIZE - 1}.0 + 0.5) / ${RAMP_SIZE}.0;
  gl_FragColor = vec4(texture2D(u_ramp, vec2(x, 0.5)).rgb, 1.0);
}`

const mercX = (lon: number): number => (lon + 180) / 360
const mercY = (lat: number): number =>
  mercatorY(Math.max(-85.0511, Math.min(85.0511, lat)))

/**
 * The sea tiles' {z}/{x}/{y} URL: CONFIG.mapbox.seaTiles as given, or for a
 * mapbox:// tileset, its tile URL.
 */
function seaTileUrl(): string {
  const tiles = CONFIG.mapbox.seaTiles
  return tiles.startsWith('mapbox://')
    ? `mapbox://tiles/${tiles.slice('mapbox://'.length)}/{z}/{x}/{y}.vector.pbf`
    : tiles
}

/** 4×4 column-major multiply, in float64. */
function multiply(a: ArrayLike<number>, b: ArrayLike<number>): Float32Array {
  const out = new Float32Array(16)
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]
      out[c * 4 + r] = s
    }
  }
  return out
}

function compile(
  gl: WebGL2RenderingContext,
  type: number,
  source: string
): WebGLShader {
  const shader = gl.createShader(type)
  if (!shader) throw new Error('shader unavailable')
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) ?? 'shader compile failed')
  }
  return shader
}

interface Geometry {
  vertices: Float32Array
  indices: Uint32Array
  // Vertices are relative to this (Mercator), for float32 precision.
  origin: [number, number]
  // Indices [0, coarseCount) are the coarse stand-ins.
  coarseCount: number
  // Built when every detailed tile in view had loaded.
  complete: boolean
  // Where the stand-in is cut away, as MAX_TILES Mercator boxes (tileCount
  // used): the view, if complete (its all-land tiles included), and each
  // loaded detailed tile.
  tiles: Float32Array
  tileCount: number
}

type Box = [number, number, number, number]

/**
 * Every detailed sea tile the view needs has loaded. Not while the camera
 * moves: Mapbox's answer flickers then, frame to frame.
 */
function seaLoaded(map: mapboxgl.Map): boolean {
  if (!map.getSource(SEA_SOURCE)) return true
  return !map.isMoving() && map.isSourceLoaded(SEA_SOURCE)
}

/** The view as Mercator boxes in the first world copy (two across ±180°). */
function viewBoxes(map: mapboxgl.Map): Box[] {
  const b = map.getBounds()
  if (!b) return []
  let x0 = mercX(b.getWest())
  let x1 = mercX(b.getEast())
  const y0 = mercY(b.getNorth())
  const y1 = mercY(b.getSouth())
  if (x1 - x0 >= 1) return [[-1, y0, 2, y1]]
  const k = Math.floor(x0)
  x0 -= k
  x1 -= k
  return [
    [x0, y0, x1, y1],
    [x0 - 1, y0, x1 - 1, y1],
  ]
}

/** `first`, then the distinct tiles the features came from, as boxes. */
function cutBoxes(
  first: Box[],
  features: mapboxgl.GeoJSONFeature[]
): { tiles: Float32Array; tileCount: number } {
  const tiles = new Float32Array(MAX_TILES * 4)
  let count = 0
  for (const box of first) tiles.set(box, count++ * 4)
  const seen = new Set<string>()
  for (const f of features) {
    if (count >= MAX_TILES) break
    const t = (f as { tile?: { z: number; x: number; y: number } }).tile
    if (!t) continue
    const key = `${t.z}/${t.x}/${t.y}`
    if (seen.has(key)) continue
    seen.add(key)
    const n = 2 ** t.z
    tiles.set([t.x / n, t.y / n, (t.x + 1) / n, (t.y + 1) / n], count++ * 4)
  }
  return { tiles, tileCount: count }
}

/**
 * The world outline, then the sea shapes of every loaded tile, triangulated
 * around `origin`.
 */
function waterGeometry(
  map: mapboxgl.Map,
  outline: SeaOutline | null
): Geometry {
  const c = map.getCenter()
  const origin: [number, number] = [mercX(c.lng), mercY(c.lat)]
  const vertices: number[] = []
  const indices: number[] = []
  const addPolygon = (rings: GeoJSON.Position[][]): void => {
    const flat: number[] = []
    const holes: number[] = []
    rings.forEach((ring, r) => {
      if (r > 0) holes.push(flat.length / 2)
      for (const [lon, lat] of ring) {
        flat.push(mercX(lon) - origin[0], mercY(lat) - origin[1])
      }
    })
    const base = vertices.length / 2
    for (const i of earcut(flat, holes, 2)) indices.push(base + i)
    for (const v of flat) vertices.push(v)
  }
  // Shapes overlap at tile edges (each tile's copy has a buffer); drawn
  // opaque in one colour, the overlap doesn't show.
  const addAll = (features: mapboxgl.GeoJSONFeature[]): void => {
    for (const f of features) {
      const g = f.geometry
      if (g.type === 'Polygon') addPolygon(g.coordinates)
      else if (g.type === 'MultiPolygon') g.coordinates.forEach(addPolygon)
    }
  }
  // The outline stands in where the detailed tiles haven't loaded: within a
  // loaded tile, or a view whose tiles all had, the detailed shapes are the
  // whole truth, land included (the outline there coloured a town).
  const detailed = map.getSource(SEA_SOURCE)
    ? map.querySourceFeatures(SEA_SOURCE, { sourceLayer: SEA_SOURCE_LAYER })
    : []
  if (outline) {
    for (let i = 0; i < outline.vertices.length; i += 2) {
      vertices.push(
        outline.vertices[i] - origin[0],
        outline.vertices[i + 1] - origin[1]
      )
    }
    for (const i of outline.indices) indices.push(i)
  }
  const coarseCount = indices.length
  const complete = seaLoaded(map)
  const { tiles, tileCount } = cutBoxes(
    complete ? viewBoxes(map) : [],
    detailed
  )
  addAll(detailed)
  return {
    vertices: new Float32Array(vertices),
    indices: new Uint32Array(indices),
    origin,
    coarseCount,
    complete,
    tiles,
    tileCount,
  }
}

/** The whole world, as two triangles. */
const WORLD: Geometry = {
  vertices: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
  indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  origin: [0, 0],
  coarseCount: 0,
  complete: true,
  tiles: new Float32Array(MAX_TILES * 4),
  tileCount: 0,
}

/** The custom layer itself: GL resources and drawing. */
class GpuFill implements mapboxgl.CustomLayerInterface {
  readonly id = GPU_LAYER
  readonly type = 'custom' as const
  readonly renderingMode = '2d' as const
  readonly slot: string

  private map: mapboxgl.Map | null = null
  private program: WebGLProgram | null = null
  private vao: WebGLVertexArrayObject | null = null
  private vertexBuffer: WebGLBuffer | null = null
  private indexBuffer: WebGLBuffer | null = null
  private textures: WebGLTexture[] = []
  private ramp: WebGLTexture | null = null
  // The water mask (WaterMask), and the framebuffer drawing it.
  private mask: WebGLTexture | null = null
  private maskFbo: WebGLFramebuffer | null = null
  private maskSize: [number, number] = [0, 0]
  private mixValue = 0
  private loc: Record<string, WebGLUniformLocation | null> = {}
  private geometry: Geometry | null
  private drawn: Geometry | null = null
  private rebuildTimer: ReturnType<typeof setTimeout> | null = null
  private outline: SeaOutline | null = null
  // The two frames as texture data; front is shown, the other fades in.
  private data: (Uint8Array | null)[] = [null, null]
  private uploaded = [false, false]
  private front = 0
  private fadeStart = 0
  private fadeMs = 0

  constructor(
    private spec: FieldSpec,
    private stops: FillStop[],
    private clipToWater: boolean,
    slot: string
  ) {
    this.slot = slot
    this.geometry = clipToWater ? null : WORLD
  }

  /** Show texture data, cross-fading over `fadeMs` from what shows now. */
  show(texture: Uint8Array, fadeMs: number): void {
    // A frame mid-fade: jump that fade to its end and fade on from there.
    if (this.fadeStart) {
      this.front = 1 - this.front
      this.fadeStart = 0
    }
    const back = 1 - this.front
    this.data[back] = texture
    this.uploaded[back] = false
    if (fadeMs > 0 && this.data[this.front]) {
      this.fadeStart = performance.now()
      this.fadeMs = fadeMs
    } else {
      this.front = back
    }
    this.map?.triggerRepaint()
  }

  onAdd(map: mapboxgl.Map, gl: WebGL2RenderingContext): void {
    this.map = map
    const program = gl.createProgram()
    if (!program) throw new Error('program unavailable')
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX))
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT))
    gl.linkProgram(program)
    this.program = program
    for (const name of [
      'u_matrix',
      'u_origin',
      'u_from',
      'u_to',
      'u_ramp',
      'u_mix',
      'u_maskOnly',
      'u_grid',
      'u_size',
      'u_tiles',
      'u_tileCount',
    ]) {
      this.loc[name] = gl.getUniformLocation(program, name)
    }
    this.vertexBuffer = gl.createBuffer()
    this.indexBuffer = gl.createBuffer()
    this.vao = gl.createVertexArray()
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer)
    const pos = gl.getAttribLocation(program, 'a_pos')
    gl.enableVertexAttribArray(pos)
    gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer)
    gl.bindVertexArray(null)

    const texture = (wrapS: number): WebGLTexture => {
      const t = gl.createTexture()
      if (!t) throw new Error('texture unavailable')
      gl.bindTexture(gl.TEXTURE_2D, t)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapS)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      return t
    }
    // Longitude wraps; latitude doesn't.
    this.textures = [texture(gl.REPEAT), texture(gl.REPEAT)]
    this.uploaded = [false, false]
    this.ramp = texture(gl.CLAMP_TO_EDGE)
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      RAMP_SIZE,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      rampPixels(this.stops)
    )
    // New buffers: upload the geometry again.
    this.drawn = null
    if (this.clipToWater) {
      map.on('sourcedata', this.onSourceData)
      map.on('moveend', this.scheduleRebuild)
      map.on('idle', this.onIdle)
      this.scheduleRebuild()
      void loadSeaOutline().then((outline) => {
        this.outline = outline
        this.scheduleRebuild()
      })
    }
  }

  onRemove(map: mapboxgl.Map, gl: WebGL2RenderingContext): void {
    map.off('sourcedata', this.onSourceData)
    map.off('moveend', this.scheduleRebuild)
    map.off('idle', this.onIdle)
    if (this.rebuildTimer) clearTimeout(this.rebuildTimer)
    if (this.program) gl.deleteProgram(this.program)
    if (this.vao) gl.deleteVertexArray(this.vao)
    for (const b of [this.vertexBuffer, this.indexBuffer]) {
      if (b) gl.deleteBuffer(b)
    }
    for (const t of [...this.textures, this.ramp, this.mask]) {
      if (t) gl.deleteTexture(t)
    }
    if (this.maskFbo) gl.deleteFramebuffer(this.maskFbo)
    this.textures = []
    this.mask = null
    this.maskFbo = null
    this.maskSize = [0, 0]
    this.map = null
  }

  // Everything has loaded, but the shapes were last built before it had:
  // rebuild, so the stand-ins can go.
  private onIdle = (): void => {
    if (this.geometry && !this.geometry.complete) this.scheduleRebuild()
  }

  private onSourceData = (e: mapboxgl.MapSourceDataEvent): void => {
    if (e.sourceId === SEA_SOURCE && e.tile) {
      this.scheduleRebuild()
    }
  }

  private scheduleRebuild = (): void => {
    if (this.rebuildTimer) clearTimeout(this.rebuildTimer)
    this.rebuildTimer = setTimeout(() => {
      if (!this.map) return
      this.geometry = waterGeometry(this.map, this.outline)
      this.map.triggerRepaint()
    }, REBUILD_DEBOUNCE_MS)
  }

  /** The water mask the particles are cut to, drawn each frame. */
  maskTexture(): WebGLTexture | null {
    return this.clipToWater ? this.mask : null
  }

  /**
   * Upload what changed and step the fade. Here, inside Mapbox's render,
   * so its GL state cache isn't fooled by bindings changed elsewhere.
   * False while there's nothing to draw.
   */
  private prepare(gl: WebGL2RenderingContext): boolean {
    const map = this.map
    const geometry = this.geometry
    if (!map || !this.program || !geometry) return false
    if (this.drawn !== geometry) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer)
      gl.bufferData(gl.ARRAY_BUFFER, geometry.vertices, gl.STATIC_DRAW)
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer)
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geometry.indices, gl.STATIC_DRAW)
      this.drawn = geometry
    }
    const { width, height } = this.spec.meta
    for (const k of [0, 1]) {
      const data = this.data[k]
      if (!data || this.uploaded[k]) continue
      gl.bindTexture(gl.TEXTURE_2D, this.textures[k])
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.R8,
        width,
        height,
        0,
        gl.RED,
        gl.UNSIGNED_BYTE,
        data
      )
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4)
      this.uploaded[k] = true
    }
    this.mixValue = 0
    if (this.fadeStart) {
      const t = (performance.now() - this.fadeStart) / this.fadeMs
      if (t >= 1) {
        this.front = 1 - this.front
        this.fadeStart = 0
      } else {
        this.mixValue = t
        map.triggerRepaint()
      }
    }
    return !!this.data[this.front] && geometry.indices.length > 0
  }

  /**
   * Before the map draws: the water mask, into a texture the size of the
   * screen, for the particles (CanvasOverlayLayer.mask) to be cut to.
   */
  prerender(gl: WebGL2RenderingContext, matrix: number[]): void {
    if (!this.clipToWater) return
    const ready = this.prepare(gl)
    const w = gl.drawingBufferWidth
    const h = gl.drawingBufferHeight
    if (!this.mask || this.maskSize[0] !== w || this.maskSize[1] !== h) {
      if (!this.mask) this.mask = gl.createTexture()
      if (!this.maskFbo) this.maskFbo = gl.createFramebuffer()
      gl.bindTexture(gl.TEXTURE_2D, this.mask)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        w,
        h,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null
      )
      this.maskSize = [w, h]
    }
    const framebuffer = gl.getParameter(gl.FRAMEBUFFER_BINDING)
    const viewport = gl.getParameter(gl.VIEWPORT) as Int32Array
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.maskFbo)
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      this.mask,
      0
    )
    gl.viewport(0, 0, w, h)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    if (ready) this.draw(gl, matrix, true)
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.viewport(viewport[0], viewport[1], viewport[2], viewport[3])
  }

  render(gl: WebGL2RenderingContext, matrix: number[]): void {
    // With a mask, prerender has already prepared this frame.
    if (!this.clipToWater && !this.prepare(gl)) return
    if (!this.map || !this.geometry || !this.data[this.front]) return
    this.draw(gl, matrix, false)
  }

  private draw(
    gl: WebGL2RenderingContext,
    matrix: number[],
    maskOnly: boolean
  ): void {
    const map = this.map
    const geometry = this.geometry
    if (!map || !geometry || !geometry.indices.length) return
    const { width, height, lon0, lat0, step } = this.spec.meta
    const mixValue = this.mixValue
    gl.useProgram(this.program)
    gl.bindVertexArray(this.vao)
    const [ox, oy] = geometry.origin
    gl.uniform2f(this.loc.u_origin, ox, oy)
    gl.uniform3f(this.loc.u_grid, lon0, lat0, step)
    gl.uniform2f(this.loc.u_size, width, height)
    gl.uniform1f(this.loc.u_mix, mixValue)
    gl.uniform1f(this.loc.u_maskOnly, maskOnly ? 1 : 0)
    const bind = (
      unit: number,
      tex: WebGLTexture | null,
      name: string
    ): void => {
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.uniform1i(this.loc[name], unit)
    }
    bind(0, this.textures[this.front], 'u_from')
    bind(1, this.textures[mixValue ? 1 - this.front : this.front], 'u_to')
    bind(2, this.ramp, 'u_ramp')
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.STENCIL_TEST)
    gl.disable(gl.CULL_FACE)
    gl.disable(gl.BLEND)

    // Once per world copy in view, so the fill carries on across the
    // antimeridian.
    const bounds = map.getBounds()
    const first = bounds ? Math.floor(mercX(bounds.getWest())) : 0
    const last = bounds ? Math.floor(mercX(bounds.getEast())) : 0
    const total = geometry.indices.length
    for (let copy = first; copy <= last; copy++) {
      const translate = [
        1,
        0,
        0,
        0,
        0,
        1,
        0,
        0,
        0,
        0,
        1,
        0,
        ox + copy,
        oy,
        0,
        1,
      ]
      gl.uniformMatrix4fv(this.loc.u_matrix, false, multiply(matrix, translate))
      // The coarse stand-ins outside the detailed area, then the detailed.
      if (geometry.coarseCount) {
        gl.uniform4fv(this.loc.u_tiles, geometry.tiles)
        gl.uniform1i(this.loc.u_tileCount, geometry.tileCount)
        gl.drawElements(gl.TRIANGLES, geometry.coarseCount, gl.UNSIGNED_INT, 0)
      }
      gl.uniform1i(this.loc.u_tileCount, 0)
      gl.drawElements(
        gl.TRIANGLES,
        total - geometry.coarseCount,
        gl.UNSIGNED_INT,
        geometry.coarseCount * 4
      )
    }
    gl.bindVertexArray(null)
  }
}

/**
 * The fill and what goes with it on the map: the water sources it's cut to,
 * the coastline, and our place names. Re-added after a style swap.
 */
export class FieldFill {
  private map: mapboxgl.Map
  private style: FieldFillStyle
  private spec: FieldSpec
  private rampTop: number
  private gpu: GpuFill
  private dark = false
  // Whether the basemap showed its own place labels before we hid them.
  private savedLabels: { importId: string; value: unknown } | null = null

  constructor(map: mapboxgl.Map, spec: FieldSpec, style: FieldFillStyle) {
    this.map = map
    this.style = style
    this.spec = spec
    this.rampTop = style.colorStops[style.colorStops.length - 1][0]
    const clip = style.clipToWater !== false
    this.gpu = new GpuFill(spec, style.colorStops, clip, style.slot ?? 'bottom')
    this.waterMask = clip ? this.gpu : null
    map.on('style.load', this.onStyleLoad)
    this.install()
  }

  /** Show a frame, cross-fading from the current one over `fadeMs`. */
  setFrame(frame: Uint8Array, fadeMs = 0): void {
    this.gpu.show(fieldTexture(this.spec, frame, this.rampTop), fadeMs)
  }

  /**
   * Where the fill shows, as a screen-sized texture redrawn each frame, for
   * the particles to be cut to (water fills only; null otherwise).
   */
  readonly waterMask: WaterMask | null

  /** The map theme changed: recolour our place labels to match it. */
  setDark(dark: boolean): void {
    if (dark === this.dark) return
    this.dark = dark
    const paint = this.labelPaint()
    if (!paint) return
    for (const id of LABEL_LAYERS) {
      if (!this.map.getLayer(id)) continue
      for (const [key, value] of Object.entries(paint)) {
        this.map.setPaintProperty(id, key as 'text-color', value as string)
      }
    }
  }

  destroy(): void {
    this.map.off('style.load', this.onStyleLoad)
    this.restoreBasemapLabels()
    try {
      for (const id of [...LABEL_LAYERS, COAST_LAYER, GPU_LAYER, SEA_LOADER]) {
        if (this.map.getLayer(id)) this.map.removeLayer(id)
      }
      for (const id of [WATER_SOURCE, SEA_SOURCE]) {
        if (this.map.getSource(id)) this.map.removeSource(id)
      }
    } catch {
      // The map itself is being torn down.
    }
  }

  /** The basemap import (Mapbox Standard), or null while a style loads. */
  private basemap(): mapboxgl.ImportSpecification | null {
    try {
      return this.map.getStyle()?.imports?.[0] ?? null
    } catch {
      // getStyle throws while a style is loading; style.load comes after.
      return null
    }
  }

  // A style swap (theme change) drops our sources and layers, and brings
  // back the basemap's own place labels.
  private onStyleLoad = (): void => {
    this.savedLabels = null
    this.install()
  }

  /** Add whatever of ours the style lacks (first use, or after a swap). */
  private install = (): void => {
    const map = this.map
    const basemap = this.basemap()
    if (!basemap) return
    const slot = this.style.slot ?? 'bottom'
    const clip = this.style.clipToWater !== false
    try {
      this.hideBasemapLabels(basemap.id)
      // The sea tiles load only while a layer uses them: one that draws
      // nothing keeps them coming.
      if (clip && !map.getSource(SEA_SOURCE)) {
        map.addSource(SEA_SOURCE, {
          type: 'vector',
          tiles: [seaTileUrl()],
          maxzoom: SEA_MAX_ZOOM,
        })
      }
      if (clip && !map.getLayer(SEA_LOADER)) {
        map.addLayer({
          id: SEA_LOADER,
          type: 'fill',
          source: SEA_SOURCE,
          'source-layer': SEA_SOURCE_LAYER,
          slot,
          paint: { 'fill-opacity': 0 },
        })
      }
      if (!map.getLayer(GPU_LAYER)) map.addLayer(this.gpu)
      const coast = this.style.coastline
      if (coast && !map.getLayer(COAST_LAYER)) {
        this.addWaterSource()
        map.addLayer({
          id: COAST_LAYER,
          type: 'line',
          source: WATER_SOURCE,
          'source-layer': WATER_SOURCE_LAYER,
          slot,
          paint: {
            'line-color': coast.color,
            'line-width': coast.width,
            'line-emissive-strength': 1,
          },
        })
      }
      this.addLabelLayers(basemap)
    } catch {
      // The style is mid-load; style.load tries again.
    }
  }

  /** Mapbox Streets, for the coastline and the place names. */
  private addWaterSource(): void {
    if (this.map.getSource(WATER_SOURCE)) return
    this.map.addSource(WATER_SOURCE, {
      type: 'vector',
      url: 'mapbox://mapbox.mapbox-streets-v8',
    })
  }

  /** Paint for our place labels in the current theme, if we draw them. */
  private labelPaint(): mapboxgl.SymbolLayerSpecification['paint'] | null {
    const labels = this.style.placeLabels
    if (!labels) return null
    const colors = (this.dark && labels.dark) || labels
    return {
      'text-color': colors.color,
      'text-halo-color': colors.haloColor,
      'text-halo-width': 1,
      'text-halo-blur': colors.haloBlur,
      'text-emissive-strength': 1,
    }
  }

  /** Hide the basemap's place labels for our own (placeLabels). */
  private hideBasemapLabels(importId: string): void {
    if (!this.style.placeLabels || this.savedLabels?.importId === importId) {
      return
    }
    const value = this.map.getConfigProperty(importId, 'showPlaceLabels')
    this.map.setConfigProperty(importId, 'showPlaceLabels', false)
    this.savedLabels = { importId, value }
  }

  private restoreBasemapLabels(): void {
    const saved = this.savedLabels
    this.savedLabels = null
    if (!saved) return
    try {
      this.map.setConfigProperty(
        saved.importId,
        'showPlaceLabels',
        (saved.value as boolean | null) ?? true
      )
    } catch {
      // The map itself is being torn down.
    }
  }

  /**
   * Our place names: Mapbox Standard's country and town label layers,
   * copied from the basemap as loaded (basemapLabels.ts), painted as
   * placeLabels says.
   */
  private addLabelLayers(basemap: mapboxgl.ImportSpecification): void {
    const paint = this.labelPaint()
    const data = basemap.data
    if (!paint || !data || typeof data === 'string') return
    const schema = data.schema ?? {}
    // The basemap's current setting, else its default.
    const lookup = (key: string): unknown => {
      try {
        const value = this.map.getConfigProperty(basemap.id, key)
        if (value !== null && value !== undefined) return value
      } catch {
        // Fall through to the default.
      }
      return schema[key]?.default ?? null
    }
    this.addWaterSource()
    BASEMAP_LABEL_LAYERS.forEach((from, i) => {
      const id = LABEL_LAYERS[i]
      if (this.map.getLayer(id)) return
      const layer = copyLabelLayer(data, from, id, WATER_SOURCE, paint, lookup)
      if (!layer) return
      if (id === 'field-fill-label-minor') {
        layer.minzoom = Math.max(layer.minzoom ?? 0, MINOR_LABEL_MIN_ZOOM)
      }
      this.map.addLayer({ ...layer, slot: LABEL_SLOT })
    })
  }
}
