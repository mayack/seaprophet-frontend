import { describe, expect, it } from 'vitest'
import { parseSpot } from '@/api/sargo/parseSpot'

// The entry's own `id` differs from `spot_id` on purpose: Strapi 5 changes it
// on every publish, so the app must never read it.
const webcam = [{ id: 7, url: 'https://cams.test/a.m3u8' }]
const strapi4 = {
  id: 900,
  attributes: {
    spot_id: 59,
    name: 'Supertubos',
    location_lat: 39.3428,
    location_long: -9.3645,
    webcam,
    municipality: {
      data: {
        id: 1,
        attributes: {
          name: 'Peniche',
          district: {
            data: {
              id: 2,
              attributes: {
                name: 'Leiria',
                region: {
                  data: {
                    id: 3,
                    attributes: {
                      name: 'Centro',
                      country: {
                        data: {
                          id: 4,
                          attributes: { name: 'Portugal', emoji: '🇵🇹' },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
}
const strapi5 = {
  id: 900,
  documentId: 'abc',
  spot_id: 59,
  name: 'Supertubos',
  location_lat: 39.3428,
  location_long: -9.3645,
  webcam,
  municipality: {
    id: 1,
    name: 'Peniche',
    district: {
      id: 2,
      name: 'Leiria',
      region: {
        id: 3,
        name: 'Centro',
        country: { id: 4, name: 'Portugal', emoji: '🇵🇹' },
      },
    },
  },
}

describe('parseSpot', () => {
  it.each([
    ['Strapi 4', strapi4],
    ['Strapi 5', strapi5],
  ])('reads a %s spot by its spot_id', (_version, row) => {
    expect(parseSpot(row)).toEqual({
      id: 59,
      name: 'Supertubos',
      location_lat: 39.3428,
      location_long: -9.3645,
      webcam,
      locationInfo: {
        municipality: 'Peniche',
        district: 'Leiria',
        region: 'Centro',
        country: 'Portugal',
        countryEmoji: '🇵🇹',
      },
    })
  })

  it.each([
    ['Strapi 4', { attributes: { spot_id: 1, municipality: { data: null } } }],
    ['Strapi 5', { spot_id: 1, municipality: null }],
  ])('leaves the location empty without a %s municipality', (_version, row) => {
    expect(parseSpot(row)?.locationInfo).toEqual({
      municipality: '',
      district: '',
      region: '',
      country: '',
      countryEmoji: '',
    })
  })

  it('returns null when there is no spot', () => {
    expect(parseSpot(undefined)).toBeNull()
  })
})
