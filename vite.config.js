import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: '/Calendrier/',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'inline',
      includeAssets: ['logo.png', 'favicon.svg', 'icon-192.png', 'icon-512.png', 'calendar.ics'],
      workbox: {
        navigateFallbackDenylist: [/calendar\.ics$/],
      },
      manifest: {
        id: '/Calendrier/',
        name: 'Calendrier Municipal & Citoyen Dunières',
        short_name: 'Dunières',
        description: 'Agenda municipal, citoyen et conseil municipal de la ville de Dunières',
        theme_color: '#2563eb',
        background_color: '#ffffff',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/Calendrier/',
        scope: '/Calendrier/',
        prefer_related_applications: false,
        icons: [
          {
            src: 'icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ]
      }
    })
  ],
  define: {
    __BUILD_DATE__: JSON.stringify(
      new Date().toLocaleString('fr-FR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      })
    )
  }
})
