/**
 * No touchscreen at all: the one case a carousel may stop following a finger.
 * A touch laptop or an iPad with a trackpad has a fine main pointer but
 * still wants to swipe, so `(pointer: fine)` alone isn't enough.
 */
export const NO_TOUCH_QUERY = '(pointer: fine) and (not (any-pointer: coarse))'

export function canUseHoverTooltips(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches
}
