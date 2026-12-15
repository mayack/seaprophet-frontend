import type { Metadata, Viewport } from 'next'
import { Inter } from 'next/font/google'
import '../globals.css'
import { getCurrentUser } from '@/api/sargo/session'
import { UserProvider } from '@/contexts/UserContext'
import { ThemeProvider } from '@/contexts/ThemeContext'
import { SpotIndexPreloader } from '@/components/common/SpotIndexPreloader'
import { BuildRefreshGuard } from '@/components/common/BuildRefreshGuard'
import { PreloadMapStyleThumbs } from '@/components/common/PreloadMapStyleThumbs'
import { Analytics } from '@/components/common/Analytics'
import { redirect } from 'next/navigation'
import { Toaster } from 'sonner'
import React from 'react'
import { cn } from '@/lib/utils'

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'Sea Prophet',
  // Only signed-in pages show the logo; the sign-in page (the public
  // layout) has no favicon. The SVG is black, or white in dark mode.
  // Browsers without SVG favicons (Safari) take the PNG, black with a white
  // edge so it reads on both.
  icons: {
    icon: [
      { url: '/icons/icon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/icons/icon.svg', type: 'image/svg+xml' },
    ],
    apple: '/icons/apple-touch-icon.png',
  },
}

// maximumScale stops iOS auto-zooming into focused fields under 16px (the
// search input is 14px); with pinch blocked by `.no-page-zoom` there'd be no
// way back out. It does not block pinch itself — iOS ignores it for that.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
}

/**
 * Authenticated layout — auth gate.
 *
 * `getCurrentUser()` requires the Sargo JWT cookie, then reads the user
 * from the TOKEN_SARGO_OPTIONS cookie, which is HMAC-signed together with
 * that JWT (api/sargo/cookies.ts), so it can't be hand-written. When that
 * cookie is missing or fails the check it calls Sargo (/users/me), which
 * verifies the token. The edge proxy checks only the JWT's shape and
 * expiry. A token revoked in Sargo still keeps working until the signed
 * snapshot expires (30 min) or the user signs out.
 *
 * The map shell (map + spot panel) lives in the nested `(map)`
 * layout, so it's scoped to the map routes and persists across them.
 */
export default async function AuthenticatedLayout({
  children,
}: {
  children: React.ReactNode
}): Promise<React.JSX.Element> {
  const user = await getCurrentUser()

  if (!user) {
    redirect('/auth/signin')
  }

  return (
    <html
      lang="en"
      className={cn(
        'no-page-zoom h-full min-h-full overflow-hidden overscroll-none font-sans',
        inter.variable
      )}
      suppressHydrationWarning
    >
      <body
        className="h-full min-h-full overflow-hidden overscroll-none antialiased"
        suppressHydrationWarning
      >
        <ThemeProvider>
          <UserProvider initialUserData={user}>
            {children}
            <Toaster />
          </UserProvider>
          <SpotIndexPreloader />
          <BuildRefreshGuard />
          <PreloadMapStyleThumbs />
        </ThemeProvider>
        <Analytics />
      </body>
    </html>
  )
}
