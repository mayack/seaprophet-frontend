/**
 * App-shell layout constants. The layers bar floats over the map: from sm up
 * at the top, clear of the search button and the top-right buttons; on
 * phones at the bottom, a gap above the spot cards or sheet, with the
 * layer's legend inside it.
 */
export const LAYOUT = {
  /** The map's corner controls' inset from its edges (px; top-4 / left-4). */
  edgePx: 16,
  /** Size of a round map control, such as the search button (px; size-10). */
  controlPx: 40,
  /** Height of the floating layers bar's timeline row (px). */
  topBarPx: 40,
  /** Gap between the bar and what it sits next to (px). */
  topBarGapPx: 12,
} as const
