import {defineConfig} from 'vite';
import {fileURLToPath} from 'node:url';
import {startBridge} from './RunAndBunStatus/bridge/server.mjs';

const BRIDGE_PORT = 55641;
const proxy = {
  '/bridge': {
    target: 'http://127.0.0.1:' + BRIDGE_PORT,
    changeOrigin: true,
    rewrite: path => path.slice('/bridge'.length),
  },
};

// Starts the game bridge together with the website, so `npm run dev` / `npm start` is all it takes.
// The bridge only reads RunAndBunStatus/live-state.json written by the mGBA Lua script.
function liveBridge() {
  let bridge;
  const start = async server => {
    try {
      bridge = await startBridge({
        file: fileURLToPath(new URL('./RunAndBunStatus/live-state.json', import.meta.url)),
        port: BRIDGE_PORT,
        origins: ['http://127.0.0.1:5174', 'http://localhost:5174'],
      });
      server.httpServer?.once('close', () => bridge?.close());
    } catch (error) {
      const busy = error?.code === 'EADDRINUSE';
      console.warn(busy
        ? `\n  Game bridge: port ${BRIDGE_PORT} is already in use (another bridge or the old Pokémon Line may be running). Live data comes from that one.\n`
        : `\n  Game bridge could not start: ${error.message}\n`);
    }
  };
  return {
    name: 'pokemon-lyne-live-bridge',
    configureServer: start,
    configurePreviewServer: start,
  };
}

const luaPath = fileURLToPath(new URL('./RunAndBunStatus/RunAndBunLive.lua', import.meta.url)).replaceAll('\\', '/');

export default defineConfig({
  plugins: [liveBridge()],
  define: {__LUA_COMMAND__: JSON.stringify(`dofile(${JSON.stringify(luaPath)})`)},
  server: {host: '127.0.0.1', port: 5174, strictPort: true, proxy},
  preview: {host: '127.0.0.1', port: 5174, strictPort: true, proxy},
  esbuild: {jsx: 'automatic'},
  build: {
    // The remaining large files are game data and the damage calculator; they load once and stay cached.
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        // Libraries change rarely, so they get their own files and stay cached between app updates.
        manualChunks(id) {
          if (id.endsWith('.css')) return undefined;
          if (id.includes('/vendor/run-and-bun/')) return 'calc';
          if (/\/src\/data\/[^/]+\.json$/.test(id) && !id.endsWith('learnsets.json')) return 'game-data';
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('@smogon/calc')) return 'calc';
          if (id.includes('@xyflow') || id.includes('/d3-') || id.includes('zustand') || id.includes('classcat')) return 'flow';
          if (id.includes('/react') || id.includes('/scheduler/')) return 'react';
          return undefined;
        },
      },
    },
  },
});
