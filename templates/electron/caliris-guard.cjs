'use strict';

const http = require('node:http');

const token = process.env.CALIRIS_AUTH_TOKEN;

if (token) {
  const origEmit = http.Server.prototype.emit;
  http.Server.prototype.emit = function patchedEmit(event, ...args) {
    if (event === 'request') {
      const [req, res] = args;
      if (req?.headers?.['x-caliris-token'] !== token) {
        if (res && !res.headersSent) {
          res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Forbidden');
        }
        return true;
      }
    } else if (event === 'upgrade') {
      const [req, socket] = args;
      if (req?.headers?.['x-caliris-token'] !== token) {
        if (socket && !socket.destroyed) {
          socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
          socket.destroy();
        }
        return true;
      }
    }
    return origEmit.apply(this, [event, ...args]);
  };

  // Forward the token on same-origin loopback self-requests (e.g. Next.js SSR internal fetch)
  const isLocalBackendUrl = (target) => {
    const port = String(process.env.PORT || '');
    if (!port || !target) return false;
    try {
      const url = typeof target === 'string' || target instanceof URL ? new URL(String(target)) : null;
      return Boolean(url && (url.hostname === '127.0.0.1' || url.hostname === 'localhost') && url.port === port);
    } catch {
      return false;
    }
  };

  if (typeof globalThis.fetch === 'function') {
    const origFetch = globalThis.fetch;
    globalThis.fetch = function calirisPatchedFetch(input, init) {
      const rawUrl = typeof input === 'string' || input instanceof URL ? String(input) : input?.url;
      if (isLocalBackendUrl(rawUrl)) {
        const headers = new Headers(init?.headers || (typeof input !== 'string' && !(input instanceof URL) ? input?.headers : undefined));
        if (!headers.has('x-caliris-token')) headers.set('x-caliris-token', token);
        return origFetch.call(this, input, { ...init, headers });
      }
      return origFetch.call(this, input, init);
    };
  }
}
