import { defineConfig, loadEnv } from 'vite'
import { resolve } from 'node:path'
import { foreignTongueApi } from './server/api-plugin.js'

export default defineConfig(({ mode }) => {
  // Vite は .env を process.env へは載せない（クライアントへの漏洩防止）。
  // 解読機構はサーバ側ミドルウェアで動くので、ここで明示的に載せ替える。
  // ANTHROPIC_ 接頭辞のみを対象にし、クライアントバンドルには一切渡さない。
  const env = loadEnv(mode, process.cwd(), 'ANTHROPIC_')
  for (const [key, value] of Object.entries(env)) {
    if (!process.env[key]) process.env[key] = value
  }

  return {
    plugins: [foreignTongueApi()],
    build: {
      rollupOptions: {
        input: {
          codex: resolve(import.meta.dirname, 'index.html'),
          reader: resolve(import.meta.dirname, 'reader/index.html'),
        },
      },
    },
  }
})
