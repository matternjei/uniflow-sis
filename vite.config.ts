import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(() => {
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
      },
      plugins: [
        react(),
        VitePWA({
          registerType: 'autoUpdate',
          workbox: {
            // Cache first for static assets (JS, CSS, images, fonts)
            runtimeCaching: [
              {
                urlPattern: /\.(?:js|css|woff2?|png|jpg|jpeg|svg|gif|ico)$/i,
                handler: 'CacheFirst',
                options: {
                  cacheName: 'static-assets',
                  expiration: { maxEntries: 200, maxAgeSeconds: 30 * 24 * 60 * 60 },
                },
              },
              {
                // Network first for API calls (Firebase REST, Django backend)
                urlPattern: /^https:\/\/(firestore\.googleapis\.com|.*\/api\/v1\/)/i,
                handler: 'NetworkFirst',
                options: {
                  cacheName: 'api-cache',
                  networkTimeoutSeconds: 10,
                  expiration: { maxEntries: 100, maxAgeSeconds: 24 * 60 * 60 },
                },
              },
            ],
          },
          manifest: false, // Use public/manifest.json directly
        }),
      ],
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      },
      build: {
        rollupOptions: {
          output: {
            manualChunks(id: string) {
              if (id.includes('node_modules/react') ||
                  id.includes('node_modules/react-dom') ||
                  id.includes('node_modules/react-router')) {
                return 'vendor-react';
              }
              if (id.includes('node_modules/firebase')) {
                return 'vendor-firebase';
              }
              if (id.includes('node_modules/recharts') ||
                  id.includes('node_modules/d3-') ||
                  id.includes('node_modules/victory-vendor')) {
                return 'vendor-charts';
              }
              if (id.includes('node_modules/@react-pdf') ||
                  id.includes('node_modules/pdfkit') ||
                  id.includes('node_modules/fontkit') ||
                  id.includes('node_modules/linebreak')) {
                return 'vendor-pdf';
              }
            },
          },
        },
      },
    };
});
