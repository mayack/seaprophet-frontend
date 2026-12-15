import type { Metadata } from 'next'

/** The title and icons, shared by the signed-in and public root layouts. */
export const siteMetadata: Metadata = {
  title: 'Sea Prophet',
  // The SVG is black, or white in dark mode. Browsers without SVG favicons
  // (Safari) take the PNG, black with a white edge so it reads on both.
  icons: {
    icon: [
      { url: '/icons/icon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/icons/icon.svg', type: 'image/svg+xml' },
    ],
    apple: '/icons/apple-touch-icon.png',
  },
}
