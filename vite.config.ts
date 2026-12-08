import { cloudflare } from '@cloudflare/vite-plugin'
import tailwind from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { defineConfig } from 'vite'
import { configuredOrigins } from './worker/origins'

function developmentHosts() {
  let localVars: string
  try { localVars = readFileSync('.dev.vars', 'utf8') } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  return configuredOrigins(parseEnv(localVars), true).map(url => url.hostname)
}

export default defineConfig(({ command, isPreview }) => ({
  plugins: [react(), tailwind(), cloudflare({ remoteBindings: command === 'serve' && !isPreview })],
  server: { port: 5173, strictPort: true, allowedHosts: command === 'serve' && !isPreview ? developmentHosts() : [] },
}))
