import { defineConfig, type Plugin } from 'vite';
import { attachMultiplayerRelay } from './server/mpRoomRelay.mjs';
import { startHttpsTwin } from './server/httpsTwin.mjs';

function multiplayerWsPlugin(): Plugin {
  return {
    name: 'terra-multiplayer-ws',
    configureServer(server) {
      if (server.httpServer) {
        attachMultiplayerRelay(server.httpServer, '/mp');
        startHttpsTwin(server.httpServer, server.middlewares);
      }
    },
    configurePreviewServer(server) {
      if (server.httpServer) {
        attachMultiplayerRelay(server.httpServer, '/mp');
        startHttpsTwin(server.httpServer, server.middlewares);
      }
    }
  };
}

export default defineConfig({
  plugins: [multiplayerWsPlugin()],
  server: {
    host: true,
    port: 5173
  },
  build: {
    target: 'es2022',
    sourcemap: false
  }
});
