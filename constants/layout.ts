/**
 * App-shell layout constants. The layers bar floats over the map: from sm up
 * at the top, in the gap between the search button and the top-right
 * buttons; on phones it sits at the bottom, over the legend, which sits a
 * gap above the spot cards or sheet.
 */
export const LAYOUT = {
  /** The map's corner controls' inset from its edges (px; top-4 / left-4). */
  edgePx: 16,
  /** Size of a round map control, such as the search button (px; size-10). */
  controlPx: 40,
  /** Height of the floating layers bar (px). */
  topBarPx: 40,
  /** Gap between the bar and what it sits next to (px). */
  topBarGapPx: 12,
  /** Height of the layer legend (px; h-5). */
  legendPx: 20,
  /** Gap between the legend and the layers bar over it on phones (px). */
  legendGapPx: 12,
} as const
