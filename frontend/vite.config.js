import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// `vite build --mode web`은 서버 없이 도는 웹 버전을 ../web에 만든다. 어느 주소 아래에 올려도 되게 상대 경로를 쓴다
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: { proxy: { '/api': 'http://127.0.0.1:8000' } },
  ...(mode === 'web' && { base: './', build: { outDir: '../web', emptyOutDir: true } }),
}))
