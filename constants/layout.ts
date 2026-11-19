/**
 * App-shell layout constants. The top bar's height is set once here and
 * exposed to CSS as `--top-bar-h` (on MapShellFrame), so Tailwind classes
 * and JS layout math read the same number.
 */
export const LAYOUT = {
  /** Height of the bar above the map while it's shown (px). */
  topBarPx: 44,
} as const
