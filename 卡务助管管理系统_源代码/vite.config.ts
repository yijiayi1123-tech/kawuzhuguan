import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // 相对路径，兼容 GitHub Pages 子路径、Netlify、本地子目录部署
  base: './',
  server: {
    port: 5173,
    host: 'localhost',
    open: true,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
