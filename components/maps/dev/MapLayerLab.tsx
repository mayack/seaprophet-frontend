'use client'

import 'mapbox-gl/dist/mapbox-gl.css'
import type mapboxgl from 'mapbox-gl'
import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { loadLandMask } from '@/lib/landMask'
import { FieldFill } from '../fieldFill'
import { nowFrameIndex } from '../frameTimes'
import { ParticleEngine, type ParticleField } from '../particleEngine'
import { zoomLook } from '../particleZoom'
import { createSwellField, fetchSwellFrame, fetchSwellMeta } from '../swellData'
import { createMap, useMapTheme } from '../utils'
import { createWindField, fetchWindFrame, fetchWindMeta } from '../windData'

/**
 * Dev page (/dev/map-layers): one spot at several zooms side by side, each
 * with the real fill and particles and its row of the layer's zoom table,
 * so a layer can be tuned against Windy without screenshot round-trips.
 *
 * URL: ?layer=swell|wind&lat=&lon=&zooms=6,9,11,14. Panning one panel pans
 * the others (each keeps its zoom); the slider steps through the frames.
 */

type Layer = 'swell' | 'wind'

interface Loaded {
  field: ParticleField
  times: string[]
  fetchFrame: (index: number) => Promise<Uint8Array | null>
}

const DEFAULT_ZOOMS = [6, 9, 11, 14]

async function loadLayer(layer: Layer): Promise<Loaded | null> {
  if (layer === 'wind') {
    const meta = await fetchWindMeta()
    if (!meta) return null
    return {
      field: createWindField(meta),
      times: meta.times,
      fetchFrame: (i) => fetchWindFrame(i, meta.generatedAt),
    }
  }
  const [meta, mask] = await Promise.all([fetchSwellMeta(), loadLandMask()])
  if (!meta) return null
  return {
    field: createSwellField(meta, mask),
    times: meta.times,
    fetchFrame: (i) => fetchSwellFrame(i, meta.generatedAt),
  }
}

const num = (value: string | null, fallback: number): number => {
  const n = Number(value)
  return value !== null && Number.isFinite(n) ? n : fallback
}

export function MapLayerLab(): React.JSX.Element {
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const layer: Layer = params.get('layer') === 'wind' ? 'wind' : 'swell'
  const lat = num(params.get('lat'), 37.2)
  const lon = num(params.get('lon'), -8.9)
  const zoomsParam = params.get('zooms')
  const zooms = (zoomsParam?.split(',').map(Number) ?? DEFAULT_ZOOMS)
    .filter((z) => Number.isFinite(z))
    .slice(0, 6)
  const { isDark, isThemeReady } = useMapTheme()

  // Tagged with what they're for, so a stale result is simply ignored.
  const [result, setResult] = useState<{
    layer: Layer
    loaded: Loaded | null
    error: string | null
  } | null>(null)
  const loaded = result?.layer === layer ? result.loaded : null
  const error = result?.layer === layer ? result.error : null
  const [picked, setPicked] = useState<{
    loaded: Loaded
    index: number
  } | null>(null)
  const frameIndex =
    picked && picked.loaded === loaded
      ? picked.index
      : loaded
        ? nowFrameIndex(loaded.times)
        : 0
  const [shownFrame, setShownFrame] = useState<{
    loaded: Loaded
    bytes: Uint8Array
  } | null>(null)
  const frame = shownFrame?.loaded === loaded ? shownFrame.bytes : null
  const maps = useRef(new Set<mapboxgl.Map>())

  const setParams = useCallback(
    (changes: Record<string, string>) => {
      const next = new URLSearchParams(params.toString())
      for (const [k, v] of Object.entries(changes)) next.set(k, v)
      router.replace(`${pathname}?${next.toString()}`)
    },
    [params, pathname, router]
  )

  useEffect(() => {
    let cancelled = false
    loadLayer(layer)
      .then((done) => {
        if (cancelled) return
        setResult({
          layer,
          loaded: done,
          error: done ? null : `No ${layer} field from polvo`,
        })
      })
      .catch((e: unknown) => {
        if (!cancelled) setResult({ layer, loaded: null, error: String(e) })
      })
    return () => {
      cancelled = true
    }
  }, [layer])

  useEffect(() => {
    if (!loaded) return
    let cancelled = false
    void loaded.fetchFrame(frameIndex).then((bytes) => {
      if (!cancelled && bytes) setShownFrame({ loaded, bytes })
    })
    return () => {
      cancelled = true
    }
  }, [loaded, frameIndex])

  // Panning one panel pans the others to the same centre.
  const follow = useCallback((source: mapboxgl.Map) => {
    const center = source.getCenter()
    for (const map of maps.current) {
      if (map !== source) map.jumpTo({ center })
    }
  }, [])

  return (
    <div className="flex h-full flex-col bg-neutral-100 text-sm text-neutral-900 dark:bg-neutral-900 dark:text-neutral-100">
      <div className="flex flex-wrap items-center gap-3 px-3 py-2">
        <strong>Map layers</strong>
        {(['swell', 'wind'] as const).map((l) => (
          <button
            key={l}
            type="button"
            onClick={() => setParams({ layer: l })}
            className={
              l === layer
                ? 'rounded bg-neutral-900 px-2 py-0.5 text-white dark:bg-white dark:text-neutral-900'
                : 'rounded px-2 py-0.5 underline'
            }
          >
            {l}
          </button>
        ))}
        <label className="flex items-center gap-1">
          zooms
          <input
            key={zooms.join(',')}
            defaultValue={zooms.join(',')}
            onBlur={(e) => setParams({ zooms: e.currentTarget.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') setParams({ zooms: e.currentTarget.value })
            }}
            className="w-32 rounded border px-1 dark:bg-neutral-800"
          />
        </label>
        {loaded && (
          <label className="flex items-center gap-2">
            <input
              type="range"
              min={0}
              max={loaded.times.length - 1}
              value={frameIndex}
              onChange={(e) =>
                setPicked({ loaded, index: Number(e.currentTarget.value) })
              }
            />
            {loaded.times[frameIndex]} UTC
          </label>
        )}
        {error && <span className="text-red-600">{error}</span>}
      </div>
      <div
        className="grid min-h-0 flex-1 gap-1 p-1"
        style={{
          gridTemplateColumns: `repeat(${Math.min(zooms.length, 3)}, 1fr)`,
        }}
      >
        {isThemeReady &&
          loaded &&
          zooms.map((zoom, i) => (
            <LabPanel
              key={`${layer}-${isDark}-${i}-${zoom}`}
              field={loaded.field}
              frame={frame}
              center={[lon, lat]}
              zoom={zoom}
              dark={isDark}
              maps={maps}
              onPanned={follow}
              onSettled={(map) => {
                const c = map.getCenter()
                setParams({ lat: c.lat.toFixed(3), lon: c.lng.toFixed(3) })
              }}
            />
          ))}
      </div>
    </div>
  )
}

function LabPanel({
  field,
  frame,
  center,
  zoom,
  dark,
  maps,
  onPanned,
  onSettled,
}: {
  field: ParticleField
  frame: Uint8Array | null
  center: [number, number]
  zoom: number
  dark: boolean
  maps: React.RefObject<Set<mapboxgl.Map>>
  onPanned: (map: mapboxgl.Map) => void
  onSettled: (map: mapboxgl.Map) => void
}): React.JSX.Element {
  const container = useRef<HTMLDivElement>(null)
  const engine = useRef<ParticleEngine | null>(null)
  const fill = useRef<FieldFill | null>(null)
  const shown = useRef(false)
  const [ready, setReady] = useState(false)
  const [view, setView] = useState(zoom)
  // Mount-time values; later changes remount the panel (see its key).
  const initial = useRef({ center, zoom, onPanned, onSettled })

  useEffect(() => {
    if (!container.current) return
    const { center, zoom, onPanned, onSettled } = initial.current
    const map = createMap({
      container: container.current,
      center,
      zoom,
      theme: dark ? 'dark' : 'light',
    })
    const all = maps.current
    all.add(map)
    map.on('load', () => {
      const created = new ParticleEngine(map)
      created.setLight(!dark)
      engine.current = created
      if (field.fill) {
        const f = new FieldFill(map, field, field.fill)
        f.setDark(dark)
        created.setVisibility((lon, lat) => f.opacityAt(lon, lat))
        fill.current = f
      }
      setReady(true)
    })
    map.on('zoom', () => setView(map.getZoom()))
    // Only the user's own pans (with an originalEvent) lead the others.
    map.on('move', (e) => {
      if ('originalEvent' in e && e.originalEvent) onPanned(map)
    })
    map.on('moveend', (e) => {
      if ('originalEvent' in e && e.originalEvent) onSettled(map)
    })
    return () => {
      all.delete(map)
      engine.current?.destroy()
      fill.current?.destroy()
      engine.current = null
      fill.current = null
      shown.current = false
      map.remove()
    }
  }, [field, dark, maps])

  useEffect(() => {
    if (!ready || !frame || !engine.current) return
    if (!shown.current) {
      engine.current.setField(field, frame)
      fill.current?.setFrame(frame)
      shown.current = true
    } else {
      engine.current.setFrame(frame, 350)
      fill.current?.setFrame(frame, 350)
    }
  }, [ready, frame, field])

  const look = field.style ? zoomLook(field.style.zoom, view) : null
  return (
    <div className="relative h-full min-h-0 overflow-hidden rounded">
      {/* Mapbox's own .mapboxgl-map sets position: relative, so size it
          by height and width rather than absolute insets. */}
      <div ref={container} className="h-full w-full" />
      <div className="pointer-events-none absolute top-1 left-1 rounded bg-white/85 px-1.5 py-0.5 font-mono text-xs text-neutral-900">
        z{view.toFixed(2)}
        {look &&
          ` · size ${look.size.toFixed(2)} · width ${look.width.toFixed(2)} · count ${look.count.toFixed(2)} · speed ${look.speed.toFixed(2)}` +
            (look.smear[1]
              ? ` · trail ${look.smear[0].toFixed(1)}–${look.smear[1].toFixed(1)}`
              : '')}
      </div>
    </div>
  )
}
