'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { LAYOUT } from '@/constants/layout'
import { cn } from '@/lib/utils'
import { X } from './icons'
import { LayerLegend } from './LayerLegend'
import { MAP_LAYERS } from './LayerToggles'
import type { UseMapLayerReturn } from './useMapLayer'
import { WindTimeline } from './WindTimeline'

interface LayersBarProps {
  mapLayer: UseMapLayerReturn
  visible: boolean
  /** Keeps the bar empty while the home spot is being placed. */
  isEditing: boolean
  /** Where the bar sits, from the map's bottom (px). */
  bottomPx: number
  /** The desktop spot panel is open on the right: keep left of it. */
  besidePanel: boolean
}

/**
 * The active layer's timeline, with its colour scale under it, shown while a
 * layer is on (picked with the Wind / Swell toggles in the toolbar). It sits
 * at the bottom of the map, centred, just above the spot cards or sheet; with
 * the desktop spot panel open, centred in the map left of it. shadcn Card, so
 * it shares the elevated buttons' surface (bg-card = bg-popover) and ring.
 */
export function LayersBar({
  mapLayer,
  visible,
  isEditing,
  bottomPx,
  besidePanel,
}: LayersBarProps): React.JSX.Element {
  const { activeLayer, setActiveLayer } = mapLayer
  // The bar's layer, held after it's switched off so its label stays put
  // while the bar fades out.
  const [barLayer, setBarLayer] = useState(activeLayer)
  if (activeLayer && activeLayer !== barLayer) setBarLayer(activeLayer)
  const label = MAP_LAYERS.find(({ layer }) => layer === barLayer)?.label
  // Its place, likewise held while it's hidden: the mobile sheet expanding
  // hides it and raises the sheet's top at once, which would otherwise send
  // it flying up the screen as it fades.
  const [barBottomPx, setBarBottomPx] = useState(bottomPx)
  if (visible && bottomPx !== barBottomPx) setBarBottomPx(bottomPx)

  return (
    <Card
      inert={!visible}
      style={
        { '--layers-bar-bottom': `${barBottomPx}px` } as React.CSSProperties
      }
      className={cn(
        // The spot cards' radius (rounded-lg), so the two read as a set.
        'absolute z-10 gap-0 overflow-visible rounded-lg py-0 shadow-sm transition-[opacity,translate,bottom,right] duration-200 ease-out motion-reduce:transition-none',
        // Across the width, up to max-w-md, centred.
        'inset-x-4 bottom-(--layers-bar-bottom) mx-auto max-w-md',
        // Left of the desktop spot panel (SpotBox: lg:w-168 xl:w-200,
        // right-4), a gap clear of it.
        besidePanel &&
          'lg:right-[calc(42rem+1rem+12px)] xl:right-[calc(50rem+1rem+12px)]',
        !visible && 'pointer-events-none translate-y-2 opacity-0'
      )}
    >
      <div
        style={{ height: LAYOUT.topBarPx }}
        className="flex items-center gap-2 px-1"
      >
        <div className="flex min-w-0 flex-1 justify-center">
          {/* Forecast timeline for the active layer — frames from polvo,
              refreshed with the forecast prewarm (wind 3-hourly ECMWF, swell
              6-hourly MFWAM). */}
          {!isEditing && (
            <WindTimeline
              layerLabel={label ?? 'Layer'}
              isPlaying={mapLayer.isPlaying}
              togglePlay={mapLayer.togglePlay}
              bandIndex={mapLayer.bandIndex}
              bandCount={mapLayer.bandCount}
              minBandIndex={mapLayer.minBandIndex}
              setBandIndex={mapLayer.setBandIndex}
              bandTime={mapLayer.bandTime}
              bandTimes={mapLayer.bandTimes}
            />
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-circle-sm"
          onClick={() => setActiveLayer(null)}
          aria-label="Close layers"
          // Muted like the spot panel's close X (SpotPanelHeader).
          className="shrink-0 text-muted-foreground"
        >
          <X />
        </Button>
      </div>
      {/* The colour scale, under the timeline: the bar's bottom edge, full
          width, its bottom corners the bar's. barLayer, so it stays while
          the bar fades out. */}
      {barLayer && !isEditing && (
        <LayerLegend
          layer={barLayer}
          className="w-auto rounded-none rounded-b-lg shadow-none ring-0"
        />
      )}
    </Card>
  )
}
