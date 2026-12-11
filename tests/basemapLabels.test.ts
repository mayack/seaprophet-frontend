import { describe, expect, it } from 'vitest'
import { copyLabelLayer, resolveConfig } from '@/components/maps/basemapLabels'

const config: Record<string, unknown> = {
  font: 'Inter',
  showPlaceLabels: false,
  colorPlaceLabels: 'hsl(0, 0%, 20%)',
  fonts: ['Inter Regular'],
}
const lookup = (key: string) => config[key] ?? null

describe('resolveConfig', () => {
  it('replaces config lookups anywhere in an expression', () => {
    expect(
      resolveConfig(['concat', ['config', 'font'], ' Medium'], lookup)
    ).toEqual(['concat', 'Inter', ' Medium'])
    expect(
      resolveConfig(
        { a: ['case', ['config', 'showPlaceLabels'], 1, 2] },
        lookup
      )
    ).toEqual({
      a: ['case', false, 1, 2],
    })
  })

  it('wraps array and object values as literals, and leaves the rest alone', () => {
    expect(resolveConfig(['config', 'fonts'], lookup)).toEqual([
      'literal',
      ['Inter Regular'],
    ])
    expect(resolveConfig(['get', 'name'], lookup)).toEqual(['get', 'name'])
    expect(resolveConfig(12, lookup)).toBe(12)
    expect(resolveConfig(['config', 'missing'], lookup)).toBeNull()
  })
})

describe('copyLabelLayer', () => {
  const basemap = {
    layers: [
      { id: 'water', type: 'fill', source: 'composite' },
      {
        id: 'settlement-minor-label',
        type: 'symbol',
        source: 'composite',
        'source-layer': 'place_label',
        minzoom: 2,
        maxzoom: 13,
        filter: ['<=', ['get', 'filterrank'], 3],
        layout: {
          visibility: [
            'case',
            ['config', 'showPlaceLabels'],
            'visible',
            'none',
          ],
          'icon-image': 'dot',
          'text-field': ['get', 'name'],
          'text-font': [['concat', ['config', 'font'], ' Regular']],
          'symbol-sort-key': ['get', 'symbolrank'],
        },
        paint: { 'text-color': ['config', 'colorPlaceLabels'] },
      },
    ],
  } as never

  it('copies data, zoom range, filter and text layout onto our source, with our paint', () => {
    const paint = { 'text-color': 'white' }
    expect(
      copyLabelLayer(
        basemap,
        'settlement-minor-label',
        'ours',
        'our-source',
        paint,
        lookup
      )
    ).toEqual({
      id: 'ours',
      type: 'symbol',
      source: 'our-source',
      'source-layer': 'place_label',
      minzoom: 2,
      maxzoom: 13,
      filter: ['<=', ['get', 'filterrank'], 3],
      layout: {
        'text-field': ['get', 'name'],
        'text-font': [['concat', 'Inter', ' Regular']],
        'symbol-sort-key': ['get', 'symbolrank'],
      },
      paint,
    })
  })

  it('answers null for a missing or non-symbol layer', () => {
    expect(
      copyLabelLayer(basemap, 'country-label', 'x', 's', {}, lookup)
    ).toBeNull()
    expect(copyLabelLayer(basemap, 'water', 'x', 's', {}, lookup)).toBeNull()
  })
})
