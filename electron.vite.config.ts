import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import pkg from './package.json'

export default defineConfig({
  main: {
    build: {
      // music-metadata is ESM-only: bundle it into the CJS main build
      externalizeDeps: { exclude: ['music-metadata'] }
    }
  },
  preload: {},
  renderer: {
    resolve: {
      alias: { '@': resolve('src/renderer/src') }
    },
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
    plugins: [react()]
  }
})
