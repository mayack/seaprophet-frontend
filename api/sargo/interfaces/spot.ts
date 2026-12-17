import { WebcamConfig } from './webcam'

export interface LocationInfo {
  municipality: string
  district: string
  region: string
  country: string
  countryEmoji: string
}

/** A spot as the app uses it, read from Sargo's response by `parseSpot`. */
export interface Spot {
  /** Sargo's permanent `spot_id`, not the Strapi entry's own `id`. */
  id: number
  name: string
  location_lat: number
  location_long: number
  webcam?: WebcamConfig | WebcamConfig[] | null
  locationInfo: LocationInfo
}

export interface SpotSummary {
  id: number
  name: string
  distance?: number
  location: {
    lat: number
    long: number
  }
  municipality?: string
  webcam?: WebcamConfig
}
