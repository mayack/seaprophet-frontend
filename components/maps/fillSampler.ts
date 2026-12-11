import { sampleFillValues, type Extent, type FillValues } from './fillGrid'
import type { FillRequest, FillResponse } from './fillWorker'
import type { ParticleField } from './particleEngine'

/**
 * Samples the fill's grid values in a worker (fillWorker.ts), so a render costs the
 * main thread only the compositing; on the main thread instead when the
 * field has no spec to rebuild from, or the worker can't start or fails.
 */
export class FillSampler {
  private worker: Worker | null = null
  private nextId = 0
  private pending = new Map<number, (grid: FillValues | null) => void>()

  constructor(private field: ParticleField) {
    if (!field.spec || typeof Worker === 'undefined') return
    try {
      this.worker = new Worker(new URL('./fillWorker.ts', import.meta.url), {
        type: 'module',
      })
      this.worker.onmessage = (event: MessageEvent<FillResponse>) => {
        const done = this.pending.get(event.data.id)
        this.pending.delete(event.data.id)
        done?.('grid' in event.data ? event.data.grid : null)
      }
      this.worker.onerror = () => this.dropWorker()
    } catch {
      this.worker = null
    }
  }

  async sample(
    frame: Uint8Array,
    ext: Extent,
    clips: boolean
  ): Promise<FillValues> {
    const spec = this.field.spec
    if (this.worker && spec) {
      const id = this.nextId++
      const grid = await new Promise<FillValues | null>((resolve) => {
        this.pending.set(id, resolve)
        const request: FillRequest = {
          id,
          spec,
          frame,
          ext,
          clips,
        }
        this.worker?.postMessage(request)
      })
      if (grid) return grid
      // The worker failed this one: from now on, sample here.
      this.dropWorker()
    }
    return sampleFillValues(this.field, frame, ext, clips)
  }

  destroy(): void {
    this.dropWorker()
  }

  private dropWorker(): void {
    this.worker?.terminate()
    this.worker = null
    for (const done of this.pending.values()) done(null)
    this.pending.clear()
  }
}
