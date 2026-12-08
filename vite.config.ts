import { cloudflare } from '@cloudflare/vite-plugin'
import tailwind from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig(({ command, isPreview }) => ({
  plugins: [react(), tailwind(), cloudflare({ remoteBindings: command === 'serve' && !isPreview })],
  server: { port: 5173, strictPort: true },
}))
