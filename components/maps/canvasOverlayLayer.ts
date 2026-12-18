import type mapboxgl from 'mapbox-gl'

/** The particle overlay's GL layer id (see mapLayerStack.ts). */
export const PARTICLES_LAYER_ID = 'map-particles'

const VERTEX_SHADER = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  // Full-viewport quad; canvas row 0 is the top of the screen.
  v_uv = vec2((a_pos.x + 1.0) * 0.5, (1.0 - a_pos.y) * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`

const FRAGMENT_SHADER = `
precision mediump float;
uniform sampler2D u_texture;
uniform sampler2D u_mask;
uniform float u_masked;
uniform float u_gain;
varying vec2 v_uv;
void main() {
  vec4 colour = texture2D(u_texture, v_uv) * u_gain;
  if (u_masked > 0.5) {
    // The mask is drawn GL-side up: row 0 at the bottom.
    colour *= texture2D(u_mask, vec2(v_uv.x, 1.0 - v_uv.y)).r;
  }
  gl_FragColor = colour;
}`

/**
 * Overlay-style blending for light marks (CanvasOverlayLayer.overlay),
 * each strength at a mark's full alpha.
 */
export interface OverlayBlend {
  /** Brightens the map under a mark, keeping its hue: colour × (1 + this). */
  strength: number
  /** Then lifts it toward white, as Photoshop's screen: + this × (1 − colour). */
  whiten: number
}

/**
 * A screen-sized texture, white where marks may show (the swell fill's
 * water, fieldFill.ts), redrawn by its owner each frame before the map.
 */
export interface WaterMask {
  maskTexture(): WebGLTexture | null
}

function compile(
  gl: WebGLRenderingContext,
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

/**
 * Draws a 2D canvas over the whole viewport as a Mapbox custom layer, so it
 * takes a place in the map's own layer order (under the pins and clusters)
 * instead of floating above the whole map as a DOM overlay. The canvas is
 * screen-space.
 *
 * Call `map.triggerRepaint()` after drawing to the canvas; each render
 * uploads its current contents.
 */
export class CanvasOverlayLayer implements mapboxgl.CustomLayerInterface {
  readonly id = PARTICLES_LAYER_ID
  readonly type = 'custom' as const
  readonly renderingMode = '2d' as const
  /** False skips drawing (e.g. while the particles are paused). */
  visible = true
  /**
   * How the canvas lands on the map. Null: painted over it. Otherwise close
   * to Photoshop's overlay for light marks: each a lighter, slightly whiter
   * shade of the fill under it rather than white paint (OverlayBlend).
   */
  overlay: OverlayBlend | null = null
  /** Cut the canvas to this, if set: marks show only where it's white. */
  mask: WaterMask | null = null

  private canvas: HTMLCanvasElement
  private program: WebGLProgram | null = null
  private buffer: WebGLBuffer | null = null
  private texture: WebGLTexture | null = null
  private posLocation = -1
  private gainLocation: WebGLUniformLocation | null = null
  private maskLocation: WebGLUniformLocation | null = null
  private maskedLocation: WebGLUniformLocation | null = null

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
  }

  onAdd(_map: mapboxgl.Map, gl: WebGLRenderingContext): void {
    const program = gl.createProgram()
    if (!program) throw new Error('program unavailable')
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER))
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER))
    gl.linkProgram(program)
    this.program = program
    this.posLocation = gl.getAttribLocation(program, 'a_pos')
    this.gainLocation = gl.getUniformLocation(program, 'u_gain')
    this.maskLocation = gl.getUniformLocation(program, 'u_mask')
    this.maskedLocation = gl.getUniformLocation(program, 'u_masked')

    this.buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer)
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    )

    this.texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  }

  render(gl: WebGLRenderingContext): void {
    if (!this.visible || !this.program || !this.texture) return
    if (this.canvas.width === 0 || this.canvas.height === 0) return
    gl.useProgram(this.program)

    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    // Premultiplied on upload, to blend as ONE, ONE_MINUS_SRC_ALPHA.
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      this.canvas
    )
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.uniform1i(gl.getUniformLocation(this.program, 'u_texture'), 0)
    const mask = this.mask?.maskTexture() ?? null
    // Cut to a mask that isn't drawn yet: nothing shows.
    if (this.mask && !mask) return
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, mask)
    gl.uniform1i(this.maskLocation, 1)
    gl.uniform1f(this.maskedLocation, mask ? 1 : 0)
    gl.activeTexture(gl.TEXTURE0)

    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer)
    gl.enableVertexAttribArray(this.posLocation)
    gl.vertexAttribPointer(this.posLocation, 2, gl.FLOAT, false, 0, 0)

    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.STENCIL_TEST)
    gl.enable(gl.BLEND)
    if (this.overlay) {
      // Premultiplied white at alpha a is (a, a, a), scaled by u_gain = g.
      // Pass 1, rgb = dst + dst·g·a; pass 2, rgb = dst + g·a·(1 − dst).
      // The map's alpha is left as it is.
      gl.blendFuncSeparate(gl.DST_COLOR, gl.ONE, gl.ZERO, gl.ONE)
      gl.uniform1f(this.gainLocation, this.overlay.strength)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      gl.blendFuncSeparate(gl.ONE_MINUS_DST_COLOR, gl.ONE, gl.ZERO, gl.ONE)
      gl.uniform1f(this.gainLocation, this.overlay.whiten)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    } else {
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      gl.uniform1f(this.gainLocation, 1)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
  }

  onRemove(_map: mapboxgl.Map, gl: WebGLRenderingContext): void {
    if (this.program) gl.deleteProgram(this.program)
    if (this.buffer) gl.deleteBuffer(this.buffer)
    if (this.texture) gl.deleteTexture(this.texture)
    this.program = null
    this.buffer = null
    this.texture = null
  }
}
