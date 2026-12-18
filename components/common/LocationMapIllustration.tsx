import { CarFront } from 'lucide-react'
import { CAMERA_PATH, WAVE_PATHS } from '@/components/maps/spotLayerIcons'
import { cn } from '@/lib/utils'

/*
 * A peninsula like Peniche, drawn for this frame rather than traced: the
 * user in its middle, sea on three sides with spots along the coast, and
 * an isthmus to the mainland on the east.
 */

type Point = readonly [x: number, y: number]

/** Where the user is: the middle of the peninsula. */
const YOU: Point = [700, 320]

/** The frame: centred on the user, with room for the whole sweep. */
const VIEW = { x: YOU[0] - 700, y: YOU[1] - 320, width: 1400, height: 640 }

/** The peninsula, its isthmus and the mainland, as one outline (clockwise
 *  from the mainland's north beach). */
const LAND: Point[] = [
  [1500, 40],
  [1450, 80],
  [1350, 112],
  [1250, 150],
  [1150, 182],
  [1065, 200],
  [1005, 196],
  // A small rocky finger off the north-east.
  [975, 178],
  [955, 140],
  [940, 95],
  [922, 78],
  [905, 92],
  [908, 135],
  [895, 160],
  // The north shore, west round the cape, and back along the south.
  [850, 142],
  [800, 128],
  [755, 136],
  [715, 120],
  [665, 116],
  [616, 126],
  [576, 124],
  [545, 142],
  [521, 168],
  [505, 200],
  [490, 238],
  [478, 280],
  [474, 322],
  [484, 362],
  [501, 398],
  [516, 428],
  [533, 452],
  [560, 468],
  [596, 470],
  [632, 490],
  [680, 506],
  [728, 504],
  [772, 494],
  [820, 500],
  [868, 490],
  // The harbour's bay, then the mainland's beach south.
  [905, 470],
  [935, 478],
  [955, 505],
  [985, 532],
  [1020, 575],
  [1050, 630],
  [1075, 700],
  [1090, 760],
  [1500, 760],
]

/** Two islands in the sea west of the cape, just clear of the sweep: a
 *  long one and a smaller one to the south-west. Each
 *  outline is closed. */
const ISLANDS: Point[][] = [
  [
    [311, 176],
    [293, 201],
    [262, 220],
    [231, 229],
    [191, 247],
    [159, 243],
    [163, 221],
    [179, 200],
    [212, 183],
    [247, 172],
    [285, 167],
  ],
  [
    [242, 494],
    [224, 496],
    [202, 494],
    [181, 478],
    [179, 463],
    [198, 463],
    [217, 464],
    [242, 478],
  ],
]

/** The road from the user to the beach south of the harbour: one long,
 *  easy curve, east through the town and sweeping down to the sand. The
 *  route follows it exactly. */
const BEACH_ROAD: Point[] = [
  [700, 320],
  [790, 316],
  [880, 326],
  [945, 358],
  [975, 410],
  [984, 468],
  [1002, 552],
]

/** The highway from the mainland, forking into the beach road. */
const HIGHWAY: Point[] = [
  [1500, 330],
  [1300, 326],
  [1150, 318],
  [1040, 312],
  [950, 318],
  [880, 326],
]

const ROADS: { points: Point[]; width: number }[] = [
  { points: HIGHWAY, width: 16 },
  // A little wider than the route's dots, so they sit inside it.
  { points: BEACH_ROAD, width: 16 },
  // On west towards the cape, stopping short of the shore.
  {
    points: [
      [700, 320],
      [620, 312],
      [560, 318],
      [528, 322],
    ],
    width: 10,
  },
  // North and south along the mainland.
  {
    points: [
      [1150, 318],
      [1215, 240],
      [1320, 178],
      [1500, 120],
    ],
    width: 11,
  },
  {
    points: [
      [1150, 318],
      [1175, 470],
      [1210, 760],
    ],
    width: 11,
  },
  // Round the peninsula, well inside the north and south shores.
  {
    points: [
      [545, 260],
      [585, 202],
      [650, 172],
      [750, 178],
      [840, 200],
      [900, 186],
    ],
    width: 10,
  },
  {
    points: [
      [540, 385],
      [580, 428],
      [640, 448],
      [720, 450],
      [800, 458],
      [880, 447],
      [972, 418],
    ],
    width: 10,
  },
  // Streets across the town, between the shore roads.
  {
    points: [
      [620, 312],
      [650, 172],
    ],
    width: 7,
  },
  {
    points: [
      [620, 312],
      [640, 448],
    ],
    width: 7,
  },
  {
    points: [
      [760, 318],
      [750, 178],
    ],
    width: 7,
  },
  {
    points: [
      [840, 320],
      [860, 455],
    ],
    width: 7,
  },
  // Out to the rocky finger.
  {
    points: [
      [840, 320],
      [870, 240],
      [905, 185],
    ],
    width: 8,
  },
]

/** `target`: the route's spot, always showing; the rest are lit by the
 *  sweep. */
type PinSpec = { at: Point; icon: 'waves' | 'camera'; target?: boolean }

/** Spots along the coast: each just offshore, its disc 12 to 25% over
 *  land. The route's spot is on the mainland's beach, beyond the sweep;
 *  the rest go clockwise round the peninsula from its south shore. */
const PINS: PinSpec[] = [
  { at: [990, 562], icon: 'waves', target: true }, // the route's end
  { at: [728, 519], icon: 'waves' },
  { at: [534, 474], icon: 'camera' },
  { at: [465, 277], icon: 'waves' }, // off the cape
  { at: [617, 102], icon: 'camera' },
  { at: [813, 115], icon: 'waves' },
]

/** Where the drive time sits, beside the route. */
const DRIVE_TIME_AT: Point = [1120, 430]

/** The blue of the user's dot on the map (USER_DOT_COLOR in maps/utils). */
const DOT_BLUE = '#3b82f6'

/** One turn of the radar sweep, in seconds. */
const PERIOD_S = 5

/** The sweep's wedge, in degrees: bright at its leading edge, fading to
 *  nothing at its tail. */
const SWEEP_DEG = 110

/** A pin's size, a little bigger than on the map (its viewBox is 48). */
const PIN = 84

/** The sweep's reach: a pin's width and a little open sea past the
 *  farthest spot it reveals (the route's spot, always showing, is left
 *  outside it). */
const RADAR =
  Math.max(
    ...PINS.filter(({ target }) => !target).map(({ at }) =>
      Math.hypot(at[0] - YOU[0], at[1] - YOU[1])
    )
  ) +
  PIN / 2 +
  24

/** A smooth path through the points (Catmull–Rom, as cubic Béziers). */
function smooth(points: readonly Point[], closed = false): string {
  const n = points.length
  const at = (i: number): Point =>
    closed ? points[(i + n) % n] : points[Math.max(0, Math.min(n - 1, i))]
  const r = (v: number): string => v.toFixed(1)
  let d = `M${r(points[0][0])} ${r(points[0][1])}`
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
    d += `C${r(c1[0])} ${r(c1[1])} ${r(c2[0])} ${r(c2[1])} ${r(p2[0])} ${r(p2[1])}`
  }
  return closed ? `${d}Z` : d
}

const LAND_PATH = smooth(LAND, true)
const ISLAND_PATHS = ISLANDS.map((island) => smooth(island, true))
/** The route: the beach road itself, so the dots sit exactly on it. */
const ROUTE_PATH = smooth(BEACH_ROAD)

const pct = (value: number, from: number, of: number): string =>
  `${((value - from) / of) * 100}%`

/** The sweep as a conic gradient, in `color`: nothing at its tail, rising
 *  evenly to full at its edge, then a hard stop. Its edge points east (CSS's
 *  conic 0deg is north); the layer it's on turns it. */
const sweepGradient = (color: string): string =>
  `conic-gradient(from ${90 - SWEEP_DEG}deg, transparent 0deg, ${color} ${SWEEP_DEG}deg, transparent ${SWEEP_DEG}deg)`

/** The square round the user that the sweep turns in, in the frame. */
const RADAR_BOX = {
  left: pct(YOU[0] - RADAR, VIEW.x, VIEW.width),
  top: pct(YOU[1] - RADAR, VIEW.y, VIEW.height),
  width: pct(2 * RADAR, 0, VIEW.width),
  height: pct(2 * RADAR, 0, VIEW.height),
}

/** How far round the sweep a point is, as a fraction of a turn from east,
 *  clockwise: when in the turn the sweep's edge reaches it. */
const turnAt = ([x, y]: Point): number =>
  (((Math.atan2(y - YOU[1], x - YOU[0]) / (2 * Math.PI)) % 1) + 1) % 1

/** Where in a pin's blip (radarBlip in globals.css) the sweep's edge is on
 *  its centre. Below 0, so a pin stays dark till the edge is a little past
 *  it (5.4deg). */
const BLIP_HIT = -0.015

/**
 * A small flat map of a peninsula, centred on the user's blue dot, with a
 * radar sweep going round, spot pins (as the map draws them) lit by it as
 * it passes, and a route with its drive time. Coloured from the
 * theme, so it follows light and dark mode; still, with every pin showing,
 * for reduced motion. Decorative: the dialog's text says the same.
 */
export function LocationMapIllustration({
  className,
}: {
  className?: string
}): React.JSX.Element {
  const viewBox = `${VIEW.x} ${VIEW.y} ${VIEW.width} ${VIEW.height}`
  return (
    <div aria-hidden className={cn('relative overflow-hidden', className)}>
      {/* The map: sea, land, roads. */}
      <svg viewBox={viewBox} className="block h-auto w-full">
        <rect
          x={VIEW.x}
          y={VIEW.y}
          width={VIEW.width}
          height={VIEW.height}
          className="fill-[oklch(0.9_0_0)] dark:fill-[oklch(0.16_0_0)]"
        />
        <g className="fill-muted">
          <path d={LAND_PATH} />
          {ISLAND_PATHS.map((d) => (
            <path key={d} d={d} />
          ))}
        </g>
        {/* One shape: solid strokes, with the dark theme's faintness on
            the group, so crossings and shared stretches don't show darker
            or lighter than the rest. */}
        <g
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="stroke-background dark:stroke-foreground dark:opacity-12"
        >
          {ROADS.map(({ points, width }) => (
            <path key={points.join()} d={smooth(points)} strokeWidth={width} />
          ))}
        </g>
      </svg>

      {/* The sweep: drawn once, pointing east, and turned by rotating its
          layer, so the compositor runs it. Still with reduced motion. */}
      <div
        className="absolute rounded-full motion-safe:animate-radar-sweep"
        style={{ ...RADAR_BOX, animationDuration: `${PERIOD_S}s` }}
      >
        {/* The fade, stronger towards the rim, and the bright edge. */}
        <div
          className="absolute inset-0 rounded-full"
          style={{
            background: sweepGradient('rgb(59 130 246 / 0.5)'),
            maskImage:
              'radial-gradient(closest-side, rgb(0 0 0 / 0.35), #000 100%, transparent 100%)',
          }}
        />
        <div
          className="absolute left-1/2 h-0.5 w-1/2 rounded-full"
          style={{ top: 'calc(50% - 1px)', backgroundColor: DOT_BLUE }}
        />
      </div>

      {/* The other spots, lit by the sweep like a flashlight: each its own
          layer, fading in as the edge crosses it and out with the sweep's
          own fade, its animation started that far into the turn. Opacity
          only, so the compositor runs these too. With reduced motion they
          all show. */}
      {PINS.filter(({ target }) => !target).map((pin) => (
        <div
          key={pin.at.join()}
          className="absolute motion-safe:animate-radar-blip"
          style={{
            left: pct(pin.at[0] - PIN / 2, VIEW.x, VIEW.width),
            top: pct(pin.at[1] - PIN / 2, VIEW.y, VIEW.height),
            width: pct(PIN, 0, VIEW.width),
            height: pct(PIN, 0, VIEW.height),
            animationDuration: `${PERIOD_S}s`,
            animationDelay: `${((turnAt(pin.at) - BLIP_HIT - 1) * PERIOD_S).toFixed(3)}s`,
          }}
        >
          <Pin {...pin} standalone />
        </div>
      ))}

      {/* A ring growing out from the user, once a turn, thinning as it
          goes. Its own layer, as thinning means repainting: only this
          circle is redrawn, nothing else. None with reduced motion. */}
      <svg viewBox={viewBox} className="absolute inset-0 h-full w-full">
        <circle
          cx={YOU[0]}
          cy={YOU[1]}
          r={RADAR}
          fill="none"
          stroke={DOT_BLUE}
          strokeWidth="2.5"
          vectorEffect="non-scaling-stroke"
          className="origin-center opacity-0 [transform-box:fill-box] motion-safe:animate-radar-pulse"
          style={{ animationDuration: `${PERIOD_S}s` }}
        />
      </svg>

      {/* On top, still: the route, its spot and the user. */}
      <svg viewBox={viewBox} className="absolute inset-0 h-full w-full">
        <path
          d={ROUTE_PATH}
          fill="none"
          stroke={DOT_BLUE}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray="0 24"
        />

        {/* The route's spot: always showing. */}
        {PINS.filter(({ target }) => target).map((pin) => (
          <Pin key={pin.at.join()} {...pin} />
        ))}

        {/* The user's dot, as on the map. */}
        <circle
          cx={YOU[0]}
          cy={YOU[1]}
          r="17"
          fill={DOT_BLUE}
          stroke="#ffffff"
          strokeWidth="7"
        />
      </svg>

      {/* The drive time, as the spot page shows it. */}
      <span
        className="absolute inline-flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-full bg-foreground px-2 py-0.5 text-[10px] leading-4 font-medium whitespace-nowrap text-background tabular-nums shadow-sm"
        style={{
          left: pct(DRIVE_TIME_AT[0], VIEW.x, VIEW.width),
          top: pct(DRIVE_TIME_AT[1], VIEW.y, VIEW.height),
        }}
      >
        <CarFront className="size-3" />8 min
      </span>
    </div>
  )
}

/**
 * A spot pin as the map draws it (see spotLayerIcons): dark disc, light
 * glyph.
 */
function Pin({
  at,
  icon,
  standalone = false,
}: PinSpec & {
  /** Drawn as its own little SVG, filling its box, rather than placed in
   *  the map's. */
  standalone?: boolean
}): React.JSX.Element {
  const glyph = {
    fill: 'none',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className: 'stroke-background',
  }
  return (
    <svg
      {...(standalone
        ? { className: 'block size-full' }
        : { x: at[0] - PIN / 2, y: at[1] - PIN / 2, width: PIN, height: PIN })}
      viewBox="0 0 48 48"
      overflow="visible"
      style={{ filter: 'drop-shadow(0 1px 1px rgb(0 0 0 / 0.25))' }}
    >
      <circle cx="24" cy="24" r="20" className="fill-foreground" />
      <g transform="translate(24 24) scale(0.82) translate(-12 -12)">
        {icon === 'camera' ? (
          <>
            <rect x="2" y="6" width="14" height="12" rx="2" {...glyph} />
            <path d={CAMERA_PATH} {...glyph} />
          </>
        ) : (
          WAVE_PATHS.map((d) => <path key={d} d={d} {...glyph} />)
        )}
      </g>
    </svg>
  )
}
