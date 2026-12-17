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
  /** Where the bar sits on phones, from the map's bottom (px). */
  bottomPx: number
  /** Width of the map's top-right buttons, which it keeps clear of (px). */
  topRightPx: number
}

/**
 * The active layer's timeline, shown while a layer is on (picked with the
 * Wind / Swell toggles in the toolbar). From sm up it's a pill floating at the
 * top, level with the search button; on phones it spans the width at the
 * bottom, just above the spot cards or sheet, with the layer's colour scale
 * inside it under the timeline. shadcn Card, so it shares the elevated
 * buttons' surface (bg-card = bg-popover) and ring.
 */
export function LayersBar({
  mapLayer,
  visible,
  isEditing,
  bottomPx,
  topRightPx,
}: LayersBarProps): React.JSX.Element {
  const { activeLayer, setActiveLayer } = mapLayer
  // The bar's layer, held after it's switched off so its label stays put
  // while the bar fades out.
  const [barLayer, setBarLayer] = useState(activeLayer)
  if (activeLayer && activeLayer !== barLayer) setBarLayer(activeLayer)
  const label = MAP_LAYERS.find(({ layer }) => layer === barLayer)?.label

  return (
    <Card
      inert={!visible}
      style={
        {
          '--layers-bar-bottom': `${bottomPx}px`,
          // Clear of the search button and the top-right buttons.
          '--layers-bar-left': `${LAYOUT.edgePx + LAYOUT.controlPx + LAYOUT.topBarGapPx}px`,
          '--layers-bar-right': `${LAYOUT.edgePx + topRightPx + LAYOUT.topBarGapPx}px`,
          // The same inset both sides, centring it on the screen: the
          // room the wider side needs, the top-right buttons as a rule.
          '--layers-bar-inset': `${LAYOUT.edgePx + Math.max(LAYOUT.controlPx, topRightPx) + LAYOUT.topBarGapPx}px`,
        } as React.CSSProperties
      }
      className={cn(
        // Radius half the timeline row's height, so the row's ends are
        // round as the pill's; the legend, inset by 8px, nests inside.
        'absolute z-10 gap-0 overflow-visible rounded-[20px] py-0 shadow-sm transition-[opacity,translate,bottom] duration-200 ease-out motion-reduce:transition-none',
        // Phones: across the width (up to max-w-sm, centred), just above
        // the spot cards / sheet.
        'inset-x-4 bottom-(--layers-bar-bottom) mx-auto max-w-sm',
        // sm and up: at the search button's level, a gap clear of the
        // buttons on both sides, so nothing has to move for it. Centred
        // between the search and Multiview buttons on tablets (three
        // spot cards across), on the screen from lg (four across).
        'sm:top-4 sm:right-(--layers-bar-right) sm:bottom-auto sm:left-(--layers-bar-left) lg:inset-x-(--layers-bar-inset)',
        !visible &&
          'pointer-events-none translate-y-2 opacity-0 sm:-translate-y-2'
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
          className="shrink-0"
        >
          <X />
        </Button>
      </div>
      {/* Phones: the colour scale, under the timeline. From sm up it stands
          apart (see MapNavigator). barLayer, so it stays while the bar fades
          out. */}
      {barLayer && !isEditing && (
        <LayerLegend
          layer={barLayer}
          className="mx-2 mb-2 w-auto shadow-none ring-0 sm:hidden"
        />
      )}
    </Card>
  )
}
