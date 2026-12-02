import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { readFileSync } from 'node:fs'

// Content-Security-Policy estricta solo en el build (el servidor de desarrollo necesita scripts inline para HMR).
// La app no hace peticiones de red: connect-src 'self' bloquea cualquier exfiltración de datos.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ')

function cspPlugin(): Plugin {
  return {
    name: 'inject-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`)
    },
  }
}

// Versión de la app: una sola fuente de verdad, el versionName del APK (android/app/build.gradle).
const gradle = readFileSync(new URL('./android/app/build.gradle', import.meta.url), 'utf8')
const APP_VERSION = /versionName\s+"([^"]+)"/.exec(gradle)?.[1] ?? '0.0.0'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), cspPlugin()],
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION) },
  base: './',
  build: { sourcemap: false },
})
