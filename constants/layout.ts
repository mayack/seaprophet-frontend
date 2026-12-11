/**
 * App-shell layout constants. The layers bar floats over the map: from sm up
 * at the top, in the gap between the search button and the top-right
 * buttons; on phones it sits a gap above the spot cards or sheet at the
 * bottom.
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
  /**
   * How far the timeline's time tooltip overhangs the top of the bar on
   * mobile (px): the thumb's tooltip is 23px tall and its bottom sits 6px
   * inside the 40px bar (12px thumb centred, 9px gap), so 17px pokes out.
   * Anything stacked above the bar clears this as well as a gap.
   */
  timelineTooltipOverhangPx: 17,
} as const
