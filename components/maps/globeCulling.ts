import type mapboxgl from 'mapbox-gl'

/**
 * Hides points on the far side of the globe. Mapbox still projects those
 * onto the disc, so particles there would be drawn over the near side
 * (swell crests over land, a thick fringe along the limb). On a flat
 * projection everything counts as near.
 */

// A point this close to the view's centre (cos of the angle around the
// globe, here 60°) is certainly facing the camera. Beyond 90° it certainly
// isn't; in between, the true horizon is checked per point.
const SURE_VISIBLE_DOT = 0.5
// How far (degrees) a point may drift on a project → unproject round trip
// and still count as the one on screen there, not one hidden behind it.
const ROUND_TRIP_DEG = 0.5

/** Unit vector from the globe's centre through lon/lat (degrees). */
function unitVector(lon: number, lat: number): [number, number, number] {
  const lonR = (lon * Math.PI) / 180
  const latR = (lat * Math.PI) / 180
  const c = Math.cos(latR)
  return [c * Math.cos(lonR), c * Math.sin(lonR), Math.sin(latR)]
}

export class GlobeCulling {
  private map: mapboxgl.Map
  // Unit vector to the view's centre; null on flat projections.
  private center: [number, number, number] | null = null

  constructor(map: mapboxgl.Map) {
    this.map = map
  }

  /** Track the camera; call once per frame before isNearSide. */
  update(): void {
    if (this.map.getProjection().name !== 'globe') {
      this.center = null
      return
    }
    const center = this.map.getCenter()
    this.center = unitVector(center.lng, center.lat)
  }

  /** False for a point on the far side of the globe. */
  isNearSide(lon: number, lat: number): boolean {
    const c = this.center
    if (!c) return true
    const v = unitVector(lon, lat)
    const dot = v[0] * c[0] + v[1] * c[1] + v[2] * c[2]
    if (dot <= 0) return false
    if (dot >= SURE_VISIBLE_DOT) return true
    // Near the limb the camera's horizon falls short of 90°: a hidden point
    // maps back to the visible spot in front of it, not to itself.
    const back = this.map.unproject(this.map.project([lon, lat]))
    const dLon = ((((back.lng - lon) % 360) + 540) % 360) - 180
    return (
      Math.abs(back.lat - lat) < ROUND_TRIP_DEG &&
      Math.abs(dLon) < ROUND_TRIP_DEG
    )
  }
}
