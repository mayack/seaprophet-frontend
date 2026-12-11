/// <reference lib="webworker" />
import { loadLandMask } from '@/lib/landMask'
import {
  buildLut,
  sampleFillGrid,
  type Extent,
  type FillGrid,
  type FillStop,
  type SampledField,
} from './fillGrid'
import type { FieldSpec } from './particleEngine'
import { createSwellField } from './swellData'
import { createWindField } from './windData'

/**
 * The fill's grid sampling off the main thread (fillSampler.ts): rebuilds
 * the field from its spec, as the page does, and samples each request.
 */

export interface FillRequest {
  id: number
  spec: FieldSpec
  frame: Uint8Array
  ext: Extent
  stops: FillStop[]
  clips: boolean
}

export type FillResponse =
  | { id: number; grid: FillGrid }
  | { id: number; error: string }

let field: { key: string; built: Promise<SampledField> } | null = null
let lut: { key: string; table: Float32Array } | null = null

function fieldFor(spec: FieldSpec): Promise<SampledField> {
  const key = `${spec.kind}:${spec.meta.generatedAt}:${spec.kind === 'swell' && spec.masked}`
  if (field?.key !== key) {
    const built: Promise<SampledField> =
      spec.kind === 'swell'
        ? (spec.masked ? loadLandMask() : Promise.resolve(null)).then((mask) =>
            createSwellField(spec.meta, mask)
          )
        : Promise.resolve(createWindField(spec.meta))
    field = { key, built }
  }
  return field.built
}

self.onmessage = async (event: MessageEvent<FillRequest>): Promise<void> => {
  const { id, spec, frame, ext, stops, clips } = event.data
  try {
    const key = JSON.stringify(stops)
    if (lut?.key !== key) lut = { key, table: buildLut(stops) }
    const grid = sampleFillGrid(
      await fieldFor(spec),
      frame,
      ext,
      stops,
      clips,
      lut.table
    )
    const reply: FillResponse = { id, grid }
    self.postMessage(reply, [grid.rgba.buffer, grid.maskSea.buffer])
  } catch (error) {
    const reply: FillResponse = { id, error: String(error) }
    self.postMessage(reply)
  }
}
