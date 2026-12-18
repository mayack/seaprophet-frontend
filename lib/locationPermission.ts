/**
 * WebKit (desktop Safari + every iOS browser, since they're all WebKit) reports
 * the geolocation permission state unreliably via the Permissions API: it says
 * `prompt` on every page load until the page has used geolocation (WebKit bug
 * 293089), even for a remembered Deny, and `change` is "not fully supported"
 * (bug 275268). So on WebKit we ignore the Permissions API and drive
 * permission state from actual getCurrentPosition results instead.
 */
export function isWebKitBrowser(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const isDesktopSafari =
    /safari/i.test(ua) && !/chrome|chromium|crios|edg|fxios|android/i.test(ua)
  return isIOS || isDesktopSafari
}

/**
 * The site's geolocation PermissionStatus, or null when the Permissions API is
 * missing, rejects or throws (iOS in-app browsers can do any of these). Null
 * means "unknown": callers must not read it as granted or as denied.
 */
export async function queryGeolocationPermission(): Promise<PermissionStatus | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
      return null
    }
    return await navigator.permissions.query({
      name: 'geolocation' as PermissionName,
    })
  } catch {
    return null
  }
}
