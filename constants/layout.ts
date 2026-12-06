/**
 * App-shell layout constants. The layers bar floats over the map: centred at
 * the top on desktop, level with the search button and avatar; on mobile it
 * sits a gap above the spot cards or sheet at the bottom.
 */
export const LAYOUT = {
  /** Height of the floating layers bar (px). */
  topBarPx: 40,
  /** Gap between the bar and what it sits next to (px). */
  topBarGapPx: 12,
} as const
