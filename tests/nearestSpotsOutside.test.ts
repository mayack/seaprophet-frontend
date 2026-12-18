import { describe, expect, it } from 'vitest'
import type { SpotSummary } from '@/api/sargo/interfaces/spot'
import { nearestSpotsOutside } from '@/hooks/useMapSpots'

function spot(id: number, lat: number, long: number): SpotSummary {
  return { id, name: `Spot ${id}`, location: { lat, long } } as SpotSummary
}

const center = { latitude: 38.7, longitude: -9.4 }
// ~0 km, ~11 km, ~56 km, ~556 km north of the centre.
const here = spot(1, 38.7, -9.4)
const near = spot(2, 38.8, -9.4)
const farther = spot(3, 39.2, -9.4)
const tooFar = spot(4, 43.7, -9.4)
const all = [tooFar, farther, near, here]

describe('nearestSpotsOutside', () => {
  it('picks the nearest to the centre first, skipping excluded spots', () => {
    expect(nearestSpotsOutside(all, [here], center, 2, 300)).toEqual([
      near,
      farther,
    ])
  })

  it('leaves out spots beyond the radius', () => {
    expect(nearestSpotsOutside(all, [], center, 10, 300)).toEqual([
      here,
      near,
      farther,
    ])
  })

  it('returns nothing when no top-up is needed', () => {
    expect(nearestSpotsOutside(all, [], center, 0, 300)).toEqual([])
    expect(nearestSpotsOutside(all, [], center, -2, 300)).toEqual([])
  })
})
