/**
 * The Favorites and Multiview menus are cmdk lists, which highlight their
 * first row as they open. The account menu (base-ui Menu) only does that when
 * it's opened from the keyboard, so these follow it: a mouse or a tap opens
 * them with nothing highlighted, and the arrow keys or hovering pick a row.
 */

/** A cmdk value no row has: as `defaultValue`, nothing starts highlighted. */
export const NO_ROW_HIGHLIGHTED = 'menu:no-row-highlighted'

/**
 * Whether a popover's open came from the keyboard: a key event, or the click
 * a key press makes on a button (no clicks counted, no pointer type).
 */
export function openedByKeyboard(event: Event | undefined): boolean {
  if (typeof KeyboardEvent !== 'undefined' && event instanceof KeyboardEvent)
    return true
  if (typeof MouseEvent === 'undefined' || !(event instanceof MouseEvent))
    return false
  if (event.detail !== 0) return false
  return !('pointerType' in event) || event.pointerType === ''
}
