'use client'

import { useEffect, useState } from 'react'
import type mapboxgl from 'mapbox-gl'
import { coastFadeScreenPx } from './fieldFill'

/**
 * TEMPORARY tuning aid for the swell fill's coast fade: the live zoom level
 * and the fade width it produces. Development builds only. Remove once the
 * fade is tuned.
 */
export function ZoomDebugBadge({
  map,
}: {
  map: mapboxgl.Map | null
}): React.JSX.Element | null {
  const [zoom, setZoom] = useState<number | null>(null)

  useEffect(() => {
    if (!map) return
    const update = (): void => setZoom(map.getZoom())
    update()
    map.on('zoom', update)
    return (): void => {
      map.off('zoom', update)
    }
  }, [map])

  if (process.env.NODE_ENV === 'production' || zoom === null) return null
  const fadePx = coastFadeScreenPx(zoom)

  return (
    <div className="pointer-events-none absolute top-4 left-1/2 z-10 -translate-x-1/2 rounded-md bg-black/70 px-2.5 py-1 font-mono text-xs text-white tabular-nums shadow-sm">
      zoom {zoom.toFixed(2)} · fade {Math.round(fadePx)} px
    </div>
  )
}
