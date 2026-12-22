'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const tls = require('node:tls');
const { spawn } = require('node:child_process');
const qrcode = require('qrcode-terminal');
const QRCode = require('qrcode-terminal/vendor/QRCode');
const QRErrorCorrectLevel = require('qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.pdf': 'application/pdf',
};

function getLanAddresses() {
  const interfaces = os.networkInterfaces();
  const candidates = [];
  for (const [ifaceName, addrs] of Object.entries(interfaces)) {
    if (!Array.isArray(addrs)) continue;
    for (const addr of addrs) {
      if (addr.family !== 'IPv4' || addr.internal) continue;
      const ip = addr.address;
      const isPrivate =
        ip.startsWith('192.168.') ||
        ip.startsWith('10.') ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(ip);
      const priority = (ifaceName.startsWith('en') || ifaceName.startsWith('eth') || ifaceName.startsWith('wlan') ? 2 : 0) + (isPrivate ? 1 : 0);
      candidates.push({ ip, priority });
    }
  }
  candidates.sort((a, b) => b.priority - a.priority);
  return [...new Set(candidates.map((c) => c.ip))];
}

function printQr(url, label) {
  console.log(`\nCaliris Mobile (${label}): ${url}`);
  qrcode.generate(url, { small: true }, (qr) => {
    for (const line of qr.split('\n')) {
      if (line.trim()) console.log(`  ${line}`);
    }
  });
}

function buildMobileClientScript(appInfo, enableLiveReload) {
  const safeInfo = JSON.stringify({
    name: appInfo.name,
    version: appInfo.version,
    platform: 'mobile-web',
    arch: 'browser',
  });
  return `(() => {
  if (window.__calirisMobileInit) return;
  window.__calirisMobileInit = true;

  function sendLog(level, args) {
    try {
      const payload = JSON.stringify({
        level,
        args: args.map((a) => {
          if (typeof a === 'string') return a;
          if (a instanceof Error) return a.stack || a.message;
          try { return JSON.stringify(a); } catch { return String(a); }
        }),
      });
      if (navigator.sendBeacon) {
        navigator.sendBeacon('/__caliris/log', new Blob([payload], { type: 'application/json' }));
      } else {
        fetch('/__caliris/log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, keepalive: true }).catch(() => {});
      }
    } catch {}
  }

  for (const level of ['log', 'info', 'warn', 'error']) {
    const orig = console[level];
    console[level] = function (...args) {
      sendLog(level, args);
      return orig ? orig.apply(console, args) : undefined;
    };
  }
  window.addEventListener('error', (event) => {
    sendLog('error', [event.message + (event.filename ? ' (' + event.filename + ':' + event.lineno + ')' : '')]);
  });
  window.addEventListener('unhandledrejection', (event) => {
    sendLog('error', ['Unhandled rejection:', event.reason]);
  });

  ${enableLiveReload ? `try {
    const es = new EventSource('/__caliris/events');
    es.onmessage = (ev) => {
      if (ev.data === 'reload') location.reload();
    };
  } catch {}` : ''}

  if (!window.caliris) {
    const STORE_KEY = '__caliris_mobile_store__';
    const readStore = () => {
      try { return JSON.parse(localStorage.getItem(STORE_KEY) || '{}'); } catch { return {}; }
    };
    const writeStore = (obj) => {
      try { localStorage.setItem(STORE_KEY, JSON.stringify(obj)); } catch {}
    };
    const noop = () => Promise.resolve();
    const unsub = () => () => {};
    window.caliris = Object.freeze({
      isCaliris: true,
      engine: 'mobile-web',
      app: Object.freeze({
        info: () => Promise.resolve(${safeInfo}),
        getLaunchUrl: () => Promise.resolve(location.href),
        onOpenUrl: unsub,
        quit: noop,
      }),
      window: Object.freeze({
        setTitle: (t) => { document.title = String(t); return Promise.resolve(); },
        minimize: noop,
        maximize: noop,
        unmaximize: noop,
        toggleMaximize: noop,
        close: noop,
        setFullscreen: noop,
        isMaximized: () => Promise.resolve(false),
        isFocused: () => Promise.resolve(document.hasFocus()),
        isFullscreen: () => Promise.resolve(Boolean(document.fullscreenElement)),
        onFocus: unsub,
        onBlur: unsub,
        onMaximizeChange: unsub,
        startDragging: noop,
      }),
      windows: Object.freeze({
        open: () => Promise.reject(new Error('Multi-window is only supported on Desktop')),
        list: () => Promise.resolve([{ id: 'main', title: document.title, focused: document.hasFocus() }]),
        focus: () => Promise.resolve(false),
        close: () => Promise.resolve(false),
        send: () => Promise.resolve(false),
        onMessage: unsub,
      }),
      dialog: Object.freeze({
        openFile: () => Promise.resolve({ canceled: true, filePaths: [] }),
        saveFile: () => Promise.resolve({ canceled: true }),
        message: (opts) => { alert((opts?.title ? opts.title + '\\n\\n' : '') + (opts?.message || '')); return Promise.resolve({ response: 0, checkboxChecked: false }); },
      }),
      clipboard: Object.freeze({
        readText: () => navigator.clipboard?.readText ? navigator.clipboard.readText() : Promise.resolve(''),
        writeText: (text) => navigator.clipboard?.writeText ? navigator.clipboard.writeText(String(text ?? '')) : Promise.resolve(),
      }),
      shell: Object.freeze({
        openExternal: (url) => { window.open(url, '_blank', 'noopener'); return Promise.resolve(); },
      }),
      store: Object.freeze({
        get: (k) => Promise.resolve(Object.prototype.hasOwnProperty.call(readStore(), String(k)) ? readStore()[String(k)] : null),
        set: (k, v) => { const d = readStore(); d[String(k)] = v; writeStore(d); return Promise.resolve(true); },
        delete: (k) => { const d = readStore(); delete d[String(k)]; writeStore(d); return Promise.resolve(true); },
        clear: () => { writeStore({}); return Promise.resolve(true); },
        keys: () => Promise.resolve(Object.keys(readStore())),
        all: () => Promise.resolve(readStore()),
      }),
      notifications: Object.freeze({
        isSupported: () => Promise.resolve('Notification' in window),
        show: async (opts) => {
          if (!('Notification' in window)) return { shown: false, id: null };
          if (Notification.permission === 'default') await Notification.requestPermission();
          if (Notification.permission === 'granted') {
            new Notification(opts?.title || document.title, { body: opts?.body || '' });
            return { shown: true, id: 'web' };
          }
          return { shown: false, id: null };
        },
        onClick: unsub,
      }),
      tray: Object.freeze({
        setTooltip: () => Promise.resolve(false),
        onClick: unsub,
        onMenuClick: unsub,
      }),
      updater: Object.freeze({
        check: () => Promise.resolve({ configured: false, available: false, currentVersion: ${JSON.stringify(appInfo.version)} }),
        download: () => Promise.resolve(false),
        install: () => Promise.resolve(false),
        openDownload: () => Promise.resolve(false),
        onAvailable: unsub,
        onNotAvailable: unsub,
        onProgress: unsub,
        onDownloaded: unsub,
        onError: unsub,
      }),
    });
  }
})();`;
}

function injectScriptIntoHtml(htmlBuffer) {
  const html = htmlBuffer.toString('utf8');
  const tag = '<script src="/__caliris/mobile.js"></script>';
  if (html.includes('/__caliris/mobile.js')) return htmlBuffer;
  if (/<\/body>/i.test(html)) {
    return Buffer.from(html.replace(/<\/body>/i, `${tag}</body>`), 'utf8');
  }
  if (/<\/head>/i.test(html)) {
    return Buffer.from(html.replace(/<\/head>/i, `${tag}</head>`), 'utf8');
  }
  return Buffer.from(`${html}\n${tag}`, 'utf8');
}

function waitForPort(port, child, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    let settled = false;
    const onExit = (code) => {
      if (settled) return;
      settled = true;
      reject(new Error(`Backend server exited early with code ${code}`));
    };
    child.once('exit', onExit);
    const probe = () => {
      if (settled) return;
      const socket = net.connect(port, '127.0.0.1');
      socket.once('connect', () => {
        socket.destroy();
        settled = true;
        child.removeListener('exit', onExit);
        resolve();
      });
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() >= deadline) {
          settled = true;
          child.removeListener('exit', onExit);
          reject(new Error('Timed out waiting for backend server to listen on PORT'));
        } else {
          setTimeout(probe, 150);
        }
      });
    };
    probe();
  });
}

function bindServer(server, preferredPort) {
  const tryListen = (port) => new Promise((resolve, reject) => {
    const onErr = (err) => {
      server.removeListener('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.removeListener('error', onErr);
      resolve(server.address().port);
    };
    server.once('error', onErr);
    server.once('listening', onListening);
    server.listen(port, '0.0.0.0');
  });
  if (preferredPort) {
    return tryListen(preferredPort).catch(() => tryListen(0));
  }
  return tryListen(0);
}

async function commandExists(cmd) {
  const checker = process.platform === 'win32' ? 'where' : 'which';
  return new Promise((resolve) => {
    const child = spawn(checker, [cmd], { stdio: 'ignore', shell: false });
    child.once('error', () => resolve(false));
    child.once('close', (code) => resolve(code === 0));
  });
}

function startTunnel(localPort) {
  return new Promise(async (resolve) => {
    let child = null;
    let settled = false;
    const finish = (info) => {
      if (settled) return;
      settled = true;
      resolve(info);
    };

    if (await commandExists('cloudflared')) {
      console.log('Caliris Mobile: starting Cloudflare quick tunnel...');
      child = spawn('cloudflared', ['tunnel', '--url', `http://127.0.0.1:${localPort}`], {
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: false,
      });
      const onData = (chunk) => {
        const text = chunk.toString('utf8');
        const match = /(https:\/\/[a-z0-9-]+\.trycloudflare\.com)/i.exec(text);
        if (match) {
          finish({ url: match[1], provider: 'cloudflared', close: () => { if (!child.killed) child.kill(); } });
        }
      };
      child.stdout.on('data', onData);
      child.stderr.on('data', onData);
    } else if (await commandExists('ngrok')) {
      console.log('Caliris Mobile: starting ngrok tunnel...');
      child = spawn('ngrok', ['http', String(localPort), '--log=stdout'], {
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: false,
      });
      const onData = (chunk) => {
        const text = chunk.toString('utf8');
        const match = /url=(https:\/\/[^\s]+)/i.exec(text);
        if (match) {
          finish({ url: match[1], provider: 'ngrok', close: () => { if (!child.killed) child.kill(); } });
        }
      };
      child.stdout.on('data', onData);
      child.stderr.on('data', onData);
    } else {
      console.warn('Caliris Mobile: --tunnel requested, but neither "cloudflared" nor "ngrok" is installed.');
      console.warn('Caliris Mobile: install cloudflared (e.g. "brew install cloudflared") for off-LAN HTTPS tunnels.');
      finish(null);
      return;
    }

    child.once('exit', () => finish(null));
    setTimeout(() => finish(null), 15000).unref();
  });
}

function proxyHttpRequest(req, res, targetBaseUrl) {
  const upstream = new URL(targetBaseUrl);
  const client = upstream.protocol === 'https:' ? https : http;
  const headers = { ...req.headers, host: upstream.host };
  if (headers.origin) headers.origin = upstream.origin;
  if (headers.referer) headers.referer = upstream.origin + '/';
  if (req.method === 'GET' || req.method === 'HEAD') {
    headers['accept-encoding'] = 'identity';
  }
  const proxyReq = client.request(
    {
      hostname: upstream.hostname,
      port: upstream.port || (upstream.protocol === 'https:' ? 443 : 80),
      path: req.url,
      method: req.method,
      headers,
    },
    (proxyRes) => {
      const contentType = String(proxyRes.headers['content-type'] || '');
      const isHtml = contentType.includes('text/html') && req.method !== 'HEAD';
      if (!isHtml) {
        res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
        proxyRes.pipe(res);
        return;
      }
      const chunks = [];
      proxyRes.on('data', (c) => chunks.push(c));
      proxyRes.on('end', () => {
        const modified = injectScriptIntoHtml(Buffer.concat(chunks));
        const outHeaders = { ...proxyRes.headers };
        delete outHeaders['content-length'];
        delete outHeaders['content-encoding'];
        delete outHeaders['transfer-encoding'];
        outHeaders['content-length'] = String(modified.length);
        res.writeHead(proxyRes.statusCode || 200, outHeaders);
        res.end(modified);
      });
    }
  );
  proxyReq.on('error', (err) => {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    res.end(`Caliris Mobile proxy error: ${err.message}`);
  });
  req.pipe(proxyReq);
}

function proxyUpgrade(req, socket, head, targetBaseUrl) {
  const upstream = new URL(targetBaseUrl);
  const port = Number(upstream.port) || (upstream.protocol === 'https:' ? 443 : 80);
  const connectOpts = { host: upstream.hostname, port };
  const upstreamSocket = upstream.protocol === 'https:'
    ? tls.connect({ ...connectOpts, servername: upstream.hostname })
    : net.connect(connectOpts);

  const cleanup = () => {
    if (!socket.destroyed) socket.destroy();
    if (!upstreamSocket.destroyed) upstreamSocket.destroy();
  };
  socket.on('error', cleanup);
  upstreamSocket.on('error', cleanup);

  upstreamSocket.on('connect', () => {
    const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
    for (const [k, v] of Object.entries(req.headers)) {
      if (v === undefined) continue;
      const lower = k.toLowerCase();
      const val = lower === 'host'
        ? upstream.host
        : lower === 'origin'
          ? upstream.origin
          : Array.isArray(v) ? v.join(', ') : v;
      lines.push(`${k}: ${val}`);
    }
    lines.push('', '');
    upstreamSocket.write(lines.join('\r\n'));
    if (head && head.length) upstreamSocket.write(head);
    upstreamSocket.pipe(socket);
    socket.pipe(upstreamSocket);
  });
}

async function serveStaticRequest(req, res, rootDir) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain' });
    res.end('Method Not Allowed');
    return;
  }
  const rawPath = (req.url || '/').split('?')[0];
  let decoded;
  try { decoded = decodeURIComponent(rawPath); } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain' });
    res.end('Bad Request');
    return;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) {
    res.writeHead(400, { 'Content-Type': 'text/plain' });
    res.end('Bad Request');
    return;
  }
  const rel = decoded.replace(/^\/+/, '');
  const rootReal = path.resolve(rootDir);
  const resolved = path.resolve(rootReal, rel);
  if (resolved !== rootReal && !resolved.startsWith(rootReal + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Forbidden');
    return;
  }
  let target = resolved;
  const stat = await fsp.stat(target).catch(() => null);
  if (!rel || stat?.isDirectory()) target = path.join(target, 'index.html');
  let targetStat = await fsp.stat(target).catch(() => null);
  if (!targetStat?.isFile() && !path.extname(rel)) {
    target = path.join(rootReal, 'index.html');
    targetStat = await fsp.stat(target).catch(() => null);
  }
  if (!targetStat?.isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');
    return;
  }
  const ext = path.extname(target).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  let body = await fsp.readFile(target);
  if (ext === '.html' || ext === '.htm') {
    body = injectScriptIntoHtml(body);
  }
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': String(body.length),
    'Cache-Control': 'no-store',
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

async function startMobileForwarder(prepared, options = {}) {
  const sseClients = new Set();
  const watchers = [];
  const recentLogs = [];
  const MAX_LOGS = 100;
  let backendChild = null;
  let tunnel = null;
  let backendOrigin = options.backendPort ? `http://127.0.0.1:${options.backendPort}` : null;
  let boundPort = 0;

  const escapeHtml = (s) => String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

  const buildQrSvg = (text) => {
    try {
      const qr = new QRCode(-1, QRErrorCorrectLevel.M);
      qr.addData(text);
      qr.make();
      const count = qr.getModuleCount();
      const pad = 2;
      const size = count + pad * 2;
      const rects = [];
      for (let r = 0; r < count; r += 1) {
        for (let c = 0; c < count; c += 1) {
          if (qr.isDark(r, c)) {
            rects.push(`<rect x="${c + pad}" y="${r + pad}" width="1" height="1"/>`);
          }
        }
      }
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="180" height="180" style="background:#fff;border-radius:10px"><g fill="#0f172a">${rects.join('')}</g></svg>`;
    } catch {
      return '';
    }
  };

  const broadcastReload = () => {
    for (const client of sseClients) {
      try { client.write('data: reload\n\n'); } catch {}
    }
  };

  const broadcastLog = (entry) => {
    recentLogs.push(entry);
    if (recentLogs.length > MAX_LOGS) recentLogs.shift();
    const payload = JSON.stringify(entry);
    for (const client of sseClients) {
      try { client.write(`event: log\ndata: ${payload}\n\n`); } catch {}
    }
  };

  const isLoopbackRequest = (req) => {
    const addr = req.socket?.remoteAddress || '';
    return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
  };

  const resolveDatabasesDir = () => {
    if (options.databasesDir) return options.databasesDir;
    const stateFile = path.join(prepared.generated, '.caliris-dev-state.json');
    try {
      const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
      if (parsed?.databasesDir) return parsed.databasesDir;
    } catch {}
    if (process.platform === 'darwin') {
      return path.join(os.homedir(), 'Library', 'Application Support', prepared.name, 'caliris-databases');
    }
    if (process.platform === 'win32') {
      const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
      return path.join(appData, prepared.name, 'caliris-databases');
    }
    const configHome = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
    return path.join(configHome, prepared.name, 'caliris-databases');
  };

  const inspectDatabases = (reqUrl) => {
    const urlObj = new URL(reqUrl || '/__caliris/api/db', 'http://127.0.0.1');
    const requestedDb = urlObj.searchParams.get('db') || '';
    const requestedTable = urlObj.searchParams.get('table') || '';
    const dbDir = resolveDatabasesDir();
    if (!fs.existsSync(dbDir)) {
      return { databasesDir: dbDir, dbs: [], db: null, tables: [], table: null, schemaVersion: 0, totalRows: 0, columns: [], rows: [] };
    }
    const dbs = fs.readdirSync(dbDir)
      .filter((f) => /^[a-zA-Z0-9_-]{1,64}\.db$/.test(f))
      .map((f) => f.slice(0, -3))
      .sort();
    if (!dbs.length) {
      return { databasesDir: dbDir, dbs: [], db: null, tables: [], table: null, schemaVersion: 0, totalRows: 0, columns: [], rows: [] };
    }
    const selectedDb = dbs.includes(requestedDb) ? requestedDb : dbs[0];
    const dbPath = path.join(dbDir, `${selectedDb}.db`);
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(dbPath, { readOnly: true });
    try {
      const schemaVersion = Number(db.prepare('PRAGMA user_version').get()?.user_version ?? 0);
      const tables = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
        .all()
        .map((r) => r.name);
      const selectedTable = tables.includes(requestedTable) ? requestedTable : (tables[0] || null);
      let rows = [];
      let columns = [];
      let totalRows = 0;
      if (selectedTable) {
        const quoted = `"${selectedTable.replace(/"/g, '""')}"`;
        totalRows = Number(db.prepare(`SELECT COUNT(*) AS cnt FROM ${quoted}`).get()?.cnt ?? 0);
        rows = db.prepare(`SELECT * FROM ${quoted} LIMIT 100`).all();
        columns = rows.length
          ? Object.keys(rows[0])
          : db.prepare(`PRAGMA table_info(${quoted})`).all().map((c) => c.name);
      }
      return { databasesDir: dbDir, dbs, db: selectedDb, tables, table: selectedTable, schemaVersion, totalRows, columns, rows };
    } finally {
      db.close();
    }
  };

  const resolveSidecarArgs = (commandSpec, backendDir, port) => {
    const tokens = Array.isArray(commandSpec)
      ? commandSpec.map(String)
      : String(commandSpec).trim().match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g)?.map((t) => t.replace(/^["']|["']$/g, '')) || [];
    const expanded = tokens.map((tok) => tok
      .replace(/\$\{?PORT\}?/g, String(port))
      .replace(/\$\{?HOST\}?/g, '127.0.0.1'));
    let cmd = expanded[0];
    if (cmd && (cmd.startsWith('./') || cmd.startsWith('../'))) {
      cmd = path.resolve(backendDir, cmd);
    }
    return { cmd, args: expanded.slice(1) };
  };

  const stopBackend = () => new Promise((resolve) => {
    if (!backendChild) return resolve();
    const child = backendChild;
    backendChild = null;
    if (child.exitCode !== null || child.signalCode !== null) return resolve();
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    child.once('exit', finish);
    try { child.kill('SIGTERM'); } catch {}
    setTimeout(() => {
      if (!done && child.exitCode === null && child.signalCode === null) {
        try { child.kill('SIGKILL'); } catch {}
      }
      setTimeout(finish, 100).unref();
    }, 1500).unref();
  });

  const startStandaloneBackend = async () => {
    const backendDir = path.join(prepared.generated, 'backend');
    const runtimeJson = JSON.parse(await fsp.readFile(path.join(prepared.generated, 'caliris.runtime.json'), 'utf8'));
    const port = options.backendPort;
    backendOrigin = `http://127.0.0.1:${port}`;
    let child;
    if (runtimeJson.backend?.command) {
      const { cmd, args } = resolveSidecarArgs(runtimeJson.backend.command, backendDir, port);
      child = spawn(cmd, args, {
        cwd: backendDir,
        env: { ...process.env, HOST: '127.0.0.1', PORT: String(port) },
        stdio: 'inherit',
        shell: false,
      });
    } else {
      const entryFile = path.join(backendDir, runtimeJson.backend.entry);
      child = spawn(options.electronBin, [entryFile], {
        cwd: backendDir,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', HOST: '127.0.0.1', PORT: String(port) },
        stdio: 'inherit',
        shell: false,
      });
    }
    backendChild = child;
    await waitForPort(port, child);
  };

  if (options.manageBackend && prepared.backend) {
    await startStandaloneBackend();
    const backendDir = path.join(prepared.generated, 'backend');
    const reloadMarker = path.join(backendDir, '.caliris-reload');
    let lastToken = '';
    let timer = null;
    try {
      const watcher = fs.watch(backendDir, (_ev, filename) => {
        if (filename && filename !== '.caliris-reload') return;
        clearTimeout(timer);
        timer = setTimeout(async () => {
          try {
            const info = JSON.parse(await fsp.readFile(reloadMarker, 'utf8'));
            const tok = `${info.type}:${info.ts}`;
            if (tok === lastToken) return;
            lastToken = tok;
            if (info.type !== 'asset') {
              await stopBackend();
              await startStandaloneBackend();
            }
            broadcastReload();
          } catch {}
        }, 120);
      });
      watchers.push(watcher);
    } catch {}
  } else if (!prepared.devUrl && !prepared.backend && prepared.frontend) {
    let timer = null;
    try {
      const watcher = fs.watch(prepared.frontend.directory, { recursive: true }, () => {
        clearTimeout(timer);
        timer = setTimeout(broadcastReload, 120);
      });
      watchers.push(watcher);
    } catch {}
  }

  const clientScript = buildMobileClientScript(
    { name: prepared.name, version: prepared.version },
    !prepared.devUrl
  );

  const server = http.createServer(async (req, res) => {
    try {
      if (req.url?.startsWith('/__caliris/api/db')) {
        if (!isLoopbackRequest(req)) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end('{"error":"DB inspector is restricted to localhost"}');
          return;
        }
        const snapshot = inspectDatabases(req.url);
        const body = JSON.stringify(snapshot, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(body);
        return;
      }
      if (req.url === '/__caliris' || req.url === '/__caliris/') {
        const lanUrlsNow = getLanAddresses().map((ip) => `http://${ip}:${boundPort}`);
        const qrTarget = tunnel?.url || lanUrlsNow[0] || `http://127.0.0.1:${boundPort}`;
        const qrSvg = buildQrSvg(qrTarget);
        const urlsHtml = [
          `<li><strong>Local:</strong> <code>http://127.0.0.1:${boundPort}</code></li>`,
          ...lanUrlsNow.map((u) => `<li><strong>LAN:</strong> <a href="${escapeHtml(u)}">${escapeHtml(u)}</a></li>`),
          ...(tunnel?.url ? [`<li><strong>Tunnel:</strong> <a href="${escapeHtml(tunnel.url)}">${escapeHtml(tunnel.url)}</a></li>`] : []),
        ].join('');
        const initialLogsJson = JSON.stringify(recentLogs).replace(/</g, '\\u003c');
        const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Caliris Dev Dashboard - ${escapeHtml(prepared.name)}</title>
  <style>
    body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: #0b1120; color: #e2e8f0; padding: 1.5rem; }
    .wrap { max-width: 960px; margin: 0 auto; display: grid; gap: 1rem; }
    .card { background: #111827; border: 1px solid #1f2937; border-radius: 12px; padding: 1.25rem; }
    .top { display: flex; gap: 1.5rem; flex-wrap: wrap; align-items: center; justify-content: space-between; }
    .row { display: flex; gap: 0.75rem; flex-wrap: wrap; align-items: center; margin-bottom: 0.75rem; }
    h1 { margin: 0 0 0.25rem; font-size: 1.25rem; }
    a { color: #38bdf8; }
    select { background: #020617; color: #e2e8f0; border: 1px solid #334155; border-radius: 6px; padding: 0.4rem 0.6rem; }
    button { background: #38bdf8; color: #0f172a; border: 0; padding: 0.5rem 0.95rem; border-radius: 8px; font-weight: 600; cursor: pointer; }
    pre { background: #020617; border: 1px solid #1e293b; border-radius: 8px; padding: 0.85rem; height: 220px; overflow: auto; font-size: 12px; line-height: 1.45; margin: 0; }
    .table-wrap { max-height: 260px; overflow: auto; border: 1px solid #1e293b; border-radius: 8px; background: #020617; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { text-align: left; padding: 0.45rem 0.65rem; border-bottom: 1px solid #1e293b; }
    th { background: #0f172a; position: sticky; top: 0; color: #94a3b8; }
    .meta { color: #94a3b8; font-size: 12px; }
    .err { color: #f87171; } .warn { color: #fbbf24; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card top">
      <div>
        <h1>Caliris Dev Dashboard &middot; ${escapeHtml(prepared.name)} v${escapeHtml(prepared.version)}</h1>
        <ul>${urlsHtml}</ul>
        <button id="reload-btn">Trigger Phone Reload</button>
      </div>
      <div>${qrSvg}</div>
    </div>
    <div class="card">
      <div class="row">
        <h2 style="margin:0;font-size:1rem;margin-right:auto">SQLite Inspector (<code>window.caliris.db</code>)</h2>
        <select id="db-select" aria-label="Database"></select>
        <select id="table-select" aria-label="Table"></select>
        <button id="db-refresh">Refresh DB</button>
      </div>
      <div id="db-meta" class="meta" style="margin-bottom:0.5rem">Loading databases...</div>
      <div class="table-wrap"><table id="db-table"></table></div>
    </div>
    <div class="card">
      <h2 style="margin-top:0;font-size:1rem">Live Phone &amp; Console Logs</h2>
      <pre id="logs"></pre>
    </div>
  </div>
  <script>
    const logsEl = document.getElementById('logs');
    function appendLog(entry) {
      const span = document.createElement('div');
      span.className = entry.level === 'error' ? 'err' : entry.level === 'warn' ? 'warn' : '';
      span.textContent = '[' + (entry.ts || '') + '] ' + entry.line;
      logsEl.appendChild(span);
      logsEl.scrollTop = logsEl.scrollHeight;
    }
    (${initialLogsJson}).forEach(appendLog);
    const es = new EventSource('/__caliris/events');
    es.addEventListener('log', (ev) => {
      try { appendLog(JSON.parse(ev.data)); } catch {}
    });
    document.getElementById('reload-btn').addEventListener('click', () => {
      fetch('/__caliris/reload', { method: 'POST' });
    });

    const dbSelect = document.getElementById('db-select');
    const tableSelect = document.getElementById('table-select');
    const dbMeta = document.getElementById('db-meta');
    const dbTable = document.getElementById('db-table');
    async function loadDb(db, table) {
      const params = new URLSearchParams();
      if (db) params.set('db', db);
      if (table) params.set('table', table);
      try {
        const res = await fetch('/__caliris/api/db?' + params.toString());
        if (!res.ok) {
          dbMeta.textContent = 'DB inspector is available on localhost only.';
          return;
        }
        const data = await res.json();
        dbSelect.replaceChildren(...(data.dbs || []).map((name) => {
          const opt = document.createElement('option');
          opt.value = name; opt.textContent = name + '.db';
          opt.selected = name === data.db;
          return opt;
        }));
        tableSelect.replaceChildren(...(data.tables || []).map((name) => {
          const opt = document.createElement('option');
          opt.value = name; opt.textContent = name;
          opt.selected = name === data.table;
          return opt;
        }));
        if (!data.db) {
          dbMeta.textContent = 'No SQLite databases created yet in ' + data.databasesDir;
          dbTable.replaceChildren();
          return;
        }
        dbMeta.textContent = data.db + '.db (user_version=' + data.schemaVersion + ') · ' + (data.table ? data.table + ' (' + data.totalRows + ' rows, showing up to 100)' : 'no tables');
        const thead = document.createElement('thead');
        const hr = document.createElement('tr');
        for (const col of (data.columns || [])) {
          const th = document.createElement('th');
          th.textContent = col;
          hr.appendChild(th);
        }
        thead.appendChild(hr);
        const tbody = document.createElement('tbody');
        for (const row of (data.rows || [])) {
          const tr = document.createElement('tr');
          for (const col of (data.columns || [])) {
            const td = document.createElement('td');
            const val = row[col];
            td.textContent = val === null || val === undefined ? 'NULL' : String(val);
            tr.appendChild(td);
          }
          tbody.appendChild(tr);
        }
        dbTable.replaceChildren(thead, tbody);
      } catch (err) {
        dbMeta.textContent = 'Failed to load DB snapshot: ' + err.message;
      }
    }
    dbSelect.addEventListener('change', () => loadDb(dbSelect.value, ''));
    tableSelect.addEventListener('change', () => loadDb(dbSelect.value, tableSelect.value));
    document.getElementById('db-refresh').addEventListener('click', () => loadDb(dbSelect.value, tableSelect.value));
    loadDb('', '');
  </script>
</body>
</html>`;
        const buf = Buffer.from(html, 'utf8');
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Length': String(buf.length),
          'Cache-Control': 'no-store',
        });
        res.end(buf);
        return;
      }
      if (req.url === '/__caliris/reload' && req.method === 'POST') {
        broadcastReload();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
        return;
      }
      if (req.url === '/__caliris/mobile.js') {
        const buf = Buffer.from(clientScript, 'utf8');
        res.writeHead(200, {
          'Content-Type': 'text/javascript; charset=utf-8',
          'Content-Length': String(buf.length),
          'Cache-Control': 'no-store',
        });
        res.end(buf);
        return;
      }
      if (req.url === '/__caliris/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        res.write('retry: 1000\n\n');
        sseClients.add(res);
        req.on('close', () => sseClients.delete(res));
        return;
      }
      if (req.url === '/__caliris/log' && req.method === 'POST') {
        const chunks = [];
        let total = 0;
        req.on('data', (chunk) => {
          total += chunk.length;
          if (total <= 65536) chunks.push(chunk);
        });
        req.on('end', () => {
          try {
            const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            const lvl = ['log', 'info', 'warn', 'error'].includes(payload.level) ? payload.level : 'log';
            const msg = Array.isArray(payload.args) ? payload.args.join(' ') : String(payload.args || '');
            const line = `[phone:${lvl}] ${msg}`;
            broadcastLog({ ts: new Date().toISOString().slice(11, 19), level: lvl, line });
            if (lvl === 'error' || lvl === 'warn') console.error(line);
            else console.log(line);
          } catch {}
          res.writeHead(204);
          res.end();
        });
        return;
      }

      if (prepared.devUrl && backendOrigin && req.url?.startsWith('/api')) {
        proxyHttpRequest(req, res, backendOrigin);
      } else if (prepared.devUrl) {
        proxyHttpRequest(req, res, prepared.devUrl);
      } else if (backendOrigin) {
        proxyHttpRequest(req, res, backendOrigin);
      } else if (prepared.frontend) {
        await serveStaticRequest(req, res, prepared.frontend.directory);
      } else {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not Found');
      }
    } catch (err) {
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end(err.message);
    }
  });

  server.on('upgrade', (req, socket, head) => {
    const target = prepared.devUrl && backendOrigin && req.url?.startsWith('/api')
      ? backendOrigin
      : (prepared.devUrl || backendOrigin);
    if (!target) {
      socket.destroy();
      return;
    }
    proxyUpgrade(req, socket, head, target);
  });

  const preferredPort = options.port || 4173;
  boundPort = await bindServer(server, preferredPort);
  if (options.port && boundPort !== options.port) {
    console.log(`Caliris Mobile: port ${options.port} is in use; using port ${boundPort}`);
  }

  const lanIps = getLanAddresses();
  const lanUrls = lanIps.map((ip) => `http://${ip}:${boundPort}`);
  console.log(`\nCaliris Mobile forwarding active:`);
  console.log(`  Local:     http://127.0.0.1:${boundPort}`);
  console.log(`  Dashboard: http://127.0.0.1:${boundPort}/__caliris`);
  for (const url of lanUrls) {
    console.log(`  Network: ${url}`);
  }
  if (lanUrls[0]) {
    printQr(lanUrls[0], 'LAN');
  } else {
    console.log('Caliris Mobile: no external LAN IPv4 detected; use --tunnel for remote access.');
  }

  if (options.tunnel) {
    tunnel = await startTunnel(boundPort);
    if (tunnel?.url) {
      printQr(tunnel.url, `Tunnel via ${tunnel.provider}`);
    }
  }

  return {
    port: boundPort,
    localUrl: `http://127.0.0.1:${boundPort}`,
    lanUrls,
    tunnelUrl: tunnel?.url || null,
    close: async () => {
      if (tunnel) tunnel.close();
      for (const w of watchers) {
        try { w.close(); } catch {}
      }
      for (const client of sseClients) {
        try { client.end(); } catch {}
      }
      sseClients.clear();
      await stopBackend();
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

module.exports = { startMobileForwarder, getLanAddresses, injectScriptIntoHtml };
