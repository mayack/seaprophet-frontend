import type { Spot } from './interfaces/spot'

type Fields = Record<string, unknown>

/**
 * The fields of a Strapi entry or relation, in either response shape: Strapi 4
 * nests them under `data` and `attributes`, Strapi 5 returns them flat.
 */
function fieldsOf(value: unknown): Fields | null {
  if (typeof value !== 'object' || value === null) return null
  const entry = 'data' in value ? value.data : value
  if (typeof entry !== 'object' || entry === null) return null
  return ('attributes' in entry ? entry.attributes : entry) as Fields
}

const text = (value: unknown): string =>
  typeof value === 'string' ? value : ''

/**
 * Read one spot from a Sargo response. `id` is the spot's permanent `spot_id`:
 * Strapi 5 gives the entry itself a new `id` every time it is published.
 */
export function parseSpot(row: unknown): Spot | null {
  const spot = fieldsOf(row)
  if (!spot) return null

  const municipality = fieldsOf(spot.municipality)
  const district = fieldsOf(municipality?.district)
  const region = fieldsOf(district?.region)
  const country = fieldsOf(region?.country)

  return {
    id: Number(spot.spot_id),
    name: text(spot.name),
    location_lat: Number(spot.location_lat),
    location_long: Number(spot.location_long),
    webcam: spot.webcam as Spot['webcam'],
    locationInfo: {
      municipality: text(municipality?.name),
      district: text(district?.name),
      region: text(region?.name),
      country: text(country?.name),
      countryEmoji: text(country?.emoji),
    },
  }
}
