import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      manifest: {
        id: '/',
        name: 'VintedWatcher',
        short_name: 'VintedWatcher',
        lang: 'de',
        start_url: '/',
        display: 'standalone',
        background_color: '#fafaf9',
        theme_color: '#fafaf9',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // Only the program itself is stored on the device, never answers of the API.
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg}'],
        // A new version takes over at once. Otherwise an installed app that is never closed keeps the old one.
        skipWaiting: true,
        clientsClaim: true,
        navigateFallbackDenylist: [/^\/api\//, /^\/healthz/],
      },
    }),
  ],
  // The server's content security policy blocks inline data fonts and scripts.
  build: { assetsInlineLimit: 0 },
  server: { proxy: { '/api': { target: 'http://localhost:3000' } } },
})
