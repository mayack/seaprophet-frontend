import type mapboxgl from 'mapbox-gl'

/**
 * Copies of Mapbox Standard's place-label layers, for layers that draw the
 * place names themselves (fieldFill.ts): read from the basemap import at
 * runtime, so they follow Standard's data, filters, sizes and fonts as
 * Mapbox updates it, with the caller's own paint and without the
 * settlement dots.
 */

/** Standard's place-label layers copied, bottom to top. */
export const BASEMAP_LABEL_LAYERS = [
  'country-label',
  'settlement-major-label',
  'settlement-minor-label',
] as const

/**
 * `value` with every ["config", key] in it replaced by `lookup(key)`, so an
 * expression written for inside the import works outside it.
 */
export function resolveConfig(
  value: unknown,
  lookup: (key: string) => unknown
): unknown {
  if (!Array.isArray(value)) {
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, resolveConfig(v, lookup)])
      )
    }
    return value
  }
  if (value[0] === 'config' && typeof value[1] === 'string') {
    const resolved = lookup(value[1])
    // Arrays and objects would read as expressions; literal keeps them data.
    return resolved !== null && typeof resolved === 'object'
      ? ['literal', resolved]
      : resolved
  }
  return value.map((v) => resolveConfig(v, lookup))
}

/**
 * A copy of the basemap's symbol layer `from` as layer `id` on `source`:
 * its source layer, zoom range, filter and text layout (config resolved by
 * `lookup`), with `paint`. Null if the basemap has no such symbol layer.
 */
export function copyLabelLayer(
  basemap: Pick<mapboxgl.StyleSpecification, 'layers'>,
  from: string,
  id: string,
  source: string,
  paint: mapboxgl.SymbolLayerSpecification['paint'],
  lookup: (key: string) => unknown
): mapboxgl.SymbolLayerSpecification | null {
  const layer = basemap.layers?.find((l) => l.id === from)
  if (!layer || layer.type !== 'symbol') return null
  const layout = Object.fromEntries(
    Object.entries(layer.layout ?? {})
      // Text only: no icons (the dots), no visibility (Standard's
      // showPlaceLabels, which the caller turns off).
      .filter(([key]) => key.startsWith('text-') || key.startsWith('symbol-'))
      .map(([key, v]) => [key, resolveConfig(v, lookup)])
  )
  return {
    id,
    type: 'symbol',
    source,
    'source-layer': layer['source-layer'],
    ...(layer.minzoom !== undefined ? { minzoom: layer.minzoom } : {}),
    ...(layer.maxzoom !== undefined ? { maxzoom: layer.maxzoom } : {}),
    ...(layer.filter
      ? {
          filter: resolveConfig(
            layer.filter,
            lookup
          ) as mapboxgl.FilterSpecification,
        }
      : {}),
    layout,
    paint,
  }
}
