/**
 * Which browser's settings to point at when location is blocked. Coarse on
 * purpose: Chromium browsers (Brave, Opera, Arc…) share Chrome's address-bar
 * controls, and every iOS browser is WebKit underneath, so non-Safari iOS
 * browsers take their location permission from iOS Settings.
 */
export type BrowserKind =
  | 'chrome'
  | 'edge'
  | 'firefox'
  | 'safari-mac'
  | 'safari-ios'
  | 'safari-ios-legacy'
  | 'ios-other'
  | 'chrome-android'
  | 'other'

export function detectBrowser(
  userAgent: string,
  maxTouchPoints: number = 0
): BrowserKind {
  const ua = userAgent
  // iPadOS reports itself as a Mac; touch gives it away.
  const isIOS =
    /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1)
  if (isIOS) {
    if (/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua)) return 'ios-other'
    // Safari 26 swapped the "aA" button for a page menu. Read Safari's own
    // version: iOS 26 keeps reporting "iPhone OS 18_6" in the user agent.
    const safariVersion = Number(/Version\/(\d+)/.exec(ua)?.[1] ?? 0)
    return safariVersion >= 26 ? 'safari-ios' : 'safari-ios-legacy'
  }

  if (/Android/.test(ua)) {
    const otherAndroid = /SamsungBrowser|EdgA|Firefox|OPR|UCBrowser|wv\)/
    return /Chrome\//.test(ua) && !otherAndroid.test(ua)
      ? 'chrome-android'
      : 'other'
  }

  if (/Edg\//.test(ua)) return 'edge'
  if (/Firefox\//.test(ua)) return 'firefox'
  if (/Chrome\/|Chromium\//.test(ua)) return 'chrome'
  if (/Macintosh/.test(ua) && /Safari\//.test(ua)) return 'safari-mac'
  return 'other'
}
