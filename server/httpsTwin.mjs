import https from 'node:https';
import { lanAddresses, loadCertificate } from './selfSignedCert.mjs';

/** http port + this = https port of the same game (3000 -> 3443, 5173 -> 5616). The client counts on it too. */
export const HTTPS_OFFSET = 443;

/**
 * Serves the same pages and the same rooms over https next to `httpServer`. Failing to start only costs the radio's
 * microphone on other computers, so it never stops the game.
 */
export function startHttpsTwin(httpServer, handler, log = console.log) {
  httpServer.once('listening', () => {
    const port = httpServer.address()?.port;
    if (!port) return;
    let twin;
    try {
      twin = https.createServer(loadCertificate(), handler);
    } catch (e) {
      log(`[TERRA 4x4 MP] https açılamadı: ${e.message}`);
      return;
    }
    // Room and hot-reload sockets are handled by the listeners of the plain server
    twin.on('upgrade', (req, socket, head) => httpServer.emit('upgrade', req, socket, head));
    twin.on('error', (e) => log(`[TERRA 4x4 MP] https açılamadı: ${e.message}`));
    twin.listen(port + HTTPS_OFFSET, () => {
      const ip = lanAddresses()[0];
      if (ip) log(`[TERRA 4x4 MP] Arkadaşların için (telsizde konuşabilmek https ister): https://${ip}:${port + HTTPS_OFFSET}`);
    });
    httpServer.once('close', () => { twin.close(); twin.closeAllConnections(); });
  });
}
