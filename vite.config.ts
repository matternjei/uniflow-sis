import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { resolveSchoolEnvironment } from './services/schoolBranding.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function schoolMetadata(): Plugin {
    let values: Record<string,string>;
    const manifest = () => JSON.stringify({
      id:'/', name:values.VITE_SCHOOL_SHORT_NAME+' - Student Information System',
      short_name:values.VITE_SCHOOL_SHORT_NAME,
      description:'Student Information System for '+values.VITE_SCHOOL_DISPLAY_NAME,
      start_url:'/',display:'standalone',background_color:'#f8fafc',theme_color:'#15803d',
      icons:[{src:'/logo.jpeg',sizes:'1080x1080',type:'image/jpeg'}],
    });
    return {
      name:'school-metadata',
      config(config,{mode}) {
        values=resolveSchoolEnvironment(loadEnv(mode,config.envDir ?? config.root ?? __dirname,'VITE_'));
        return {define:Object.fromEntries(Object.entries(values).map(([key,value])=>['import.meta.env.'+key,JSON.stringify(value)]))};
      },
      configureServer(server) {
        server.middlewares.use((req,res,next)=>{
          if(req.url?.split('?')[0]!=='/manifest.json') return next();
          res.setHeader('Content-Type','application/manifest+json');res.end(manifest());
        });
      },
      generateBundle() {this.emitFile({type:'asset',fileName:'manifest.json',source:manifest()});},
    };
}

export default defineConfig(() => {
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
      },
      plugins: [
        schoolMetadata(),
        react(),
        VitePWA({
          registerType: 'autoUpdate',
          injectRegister: 'auto',
          workbox: {
            cleanupOutdatedCaches: true,
            clientsClaim: true,
            skipWaiting: true,
            // Keep hashed JS/CSS under Workbox precache control. Runtime CacheFirst
            // can strand old entry chunks that point at deleted lazy-route chunks.
            runtimeCaching: [
              {
                urlPattern: /\.(?:woff2?|png|jpg|jpeg|svg|gif|ico)$/i,
                handler: 'CacheFirst',
                options: {
                  cacheName: 'static-media',
                  expiration: { maxEntries: 200, maxAgeSeconds: 30 * 24 * 60 * 60 },
                },
              },
            ],
            navigateFallbackDenylist: [/^\/api\//],
          },
          manifest: false, // school-metadata serves/emits the stable manifest URL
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
