/**
 * iOS only raises the keyboard for a focus made during the user's tap, and
 * a dialog's field may not be on the page (or focusable) yet at that moment.
 * So the tap focuses this hidden input instead, which raises the keyboard,
 * and focus moves to the real field once it's there: iOS keeps the keyboard
 * up when focus goes from one field to another.
 *
 * Returns a function that removes the input; call it once the real field has
 * focus, or the dialog didn't open.
 */
export function holdKeyboardWithProxy(): () => void {
  const proxy = document.createElement('input')
  proxy.setAttribute('aria-hidden', 'true')
  proxy.tabIndex = -1
  proxy.autocomplete = 'off'
  // 16px, or iOS would zoom to it. On the page (not display:none), or it
  // can't take focus; invisible and out of the way.
  Object.assign(proxy.style, {
    position: 'fixed',
    top: '0',
    left: '0',
    width: '1px',
    height: '1px',
    opacity: '0',
    fontSize: '16px',
    border: '0',
    padding: '0',
    pointerEvents: 'none',
  })
  document.body.appendChild(proxy)
  proxy.focus({ preventScroll: true })
  return () => proxy.remove()
}
