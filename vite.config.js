import {defineConfig} from 'vite';

const proxy = {
  '/bridge': {
    target: 'http://127.0.0.1:55641',
    changeOrigin: true,
    rewrite: path => path.slice('/bridge'.length),
  },
};

export default defineConfig({
  server: {host: '127.0.0.1', port: 5174, strictPort: true, proxy},
  preview: {host: '127.0.0.1', port: 5174, strictPort: true, proxy},
  esbuild: {jsx: 'automatic'},
});
