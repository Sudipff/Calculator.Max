import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Calculator Max',
    short_name: 'CalcMax',
    description:
      'Calculator Max with Scientific Calculator, EMI Calculator, Wishlist Savings Goal Planner, Notes, and Tasks Manager',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    display_override: ['window-controls-overlay', 'standalone', 'fullscreen', 'minimal-ui'],
    orientation: 'any',
    prefer_related_applications: false,
    background_color: '#eaf0f8',
    theme_color: '#eaf0f8',
    lang: 'en',
    dir: 'ltr',
    categories: ['utilities', 'finance', 'productivity'],
    icons: [
      {
        src: '/pwa-192x192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/pwa-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/pwa-maskable-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
    shortcuts: [
      {
        name: 'Scientific Calculator',
        short_name: 'Calculator',
        description: 'Open Scientific Calculator',
        url: '/?tab=calculator',
        icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
      },
      {
        name: 'Notes',
        short_name: 'Notes',
        description: 'Open Notes Workspace',
        url: '/?tab=notes',
        icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
      },
      {
        name: 'Tasks',
        short_name: 'Tasks',
        description: 'Open Tasks Manager',
        url: '/?tab=tasks',
        icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
      },
    ],
  };
}
