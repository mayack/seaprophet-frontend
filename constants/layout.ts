/**
 * App-shell layout constants. The layers bar floats over the map at the
 * bottom, a gap above the spot cards or sheet, with the layer's legend
 * inside it.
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
  /** Gap between the bar and the spot cards or open spot sheet below it
   *  (px). From sm up the cards' arrows sit in it, flush under the bar. */
  barAboveCardsGapPx: 36,
  /** Below sm (no arrows over the cards; they're dragged instead), the
   *  gap above is this instead: the cards' own inset from the screen's
   *  edge (px-4), so the stack reads evenly spaced. */
  compactGapPx: 16,
} as const
