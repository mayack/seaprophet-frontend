import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { MapLayerLab } from '@/components/maps/dev/MapLayerLab'

export const metadata: Metadata = { title: 'Map layers (dev)' }

/**
 * Dev only: the map layers at several zooms side by side, for tuning them
 * (see MapLayerLab). A 404 in production builds.
 */
export default function Page(): React.JSX.Element {
  if (process.env.NODE_ENV !== 'development') notFound()
  return (
    <Suspense>
      <MapLayerLab />
    </Suspense>
  )
}
