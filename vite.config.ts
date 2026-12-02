import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // GitHub Pages 项目站点的资源前缀，必须与仓库名一致。
  base: '/kawuzhuguan/',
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
