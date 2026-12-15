import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  return {
    plugins: [vue(), tailwindcss()],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: {
      port: 5173,
      // /api goes to the Express backend (see backend/.env PORT)
      // Preserve the browser Host so the API can check same-origin requests.
      proxy: { '/api': { target: env.VITE_API_TARGET || 'http://127.0.0.1:3000', changeOrigin: false } },
    },
  }
})
