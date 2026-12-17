'use client'

import { useEffect } from 'react'
import { getImageProps } from 'next/image'
import thumbMinimalLight from '@/app/thumbnail-minimal-light.webp'
import thumbMinimalDark from '@/app/thumbnail-minimal-dark.webp'
import thumbSatelliteLight from '@/app/thumbnail-satellite-light.webp'
import thumbSatelliteDark from '@/app/thumbnail-satellite-dark.webp'

const THUMBS = [
  thumbMinimalLight,
  thumbMinimalDark,
  thumbSatelliteLight,
  thumbSatelliteDark,
]

/** How long to wait for an idle moment before loading them anyway. */
const IDLE_TIMEOUT_MS = 5000

/**
 * Warms the browser cache for the settings dialog's map-style thumbnails so
 * they render instantly when settings opens (they otherwise only start
 * loading on dialog mount). `getImageProps` with the SAME static imports the
 * dialog uses (see GeneralSettings) yields identical optimized URLs and srcset,
 * so the browser picks the same candidate the dialog will.
 *
 * Loaded with `new Image()` once the page is idle, not <link rel="preload">:
 * a preload is meant for the current page, so Chrome warns when the dialog
 * doesn't use it within seconds of load, and idle loading keeps them clear
 * of map tiles on first paint.
 */
export function PreloadMapStyleThumbs(): null {
  useEffect(() => {
    const load = (): void => {
      for (const src of THUMBS) {
        const { props } = getImageProps({ src, alt: '' })
        const img = new Image()
        img.decoding = 'async'
        if (props.srcSet) img.srcset = props.srcSet
        img.src = props.src
      }
    }
    if ('requestIdleCallback' in window) {
      const id = window.requestIdleCallback(load, { timeout: IDLE_TIMEOUT_MS })
      return () => window.cancelIdleCallback(id)
    }
    const id = setTimeout(load, IDLE_TIMEOUT_MS)
    return () => clearTimeout(id)
  }, [])

  return null
}
