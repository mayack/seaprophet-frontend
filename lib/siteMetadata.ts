import type { Metadata } from 'next'

/** The title and icons, shared by the signed-in and public root layouts. */
export const siteMetadata: Metadata = {
  title: 'Sea Prophet',
  // White on a black circle, so it reads on light and dark tab bars whatever
  // the system theme. Browsers without SVG favicons (Safari) take the PNG.
  icons: {
    icon: [
      { url: '/icons/icon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/icons/icon.svg', type: 'image/svg+xml' },
    ],
    apple: '/icons/apple-touch-icon.png',
  },
}
