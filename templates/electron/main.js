'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  Notification,
  powerMonitor,
  powerSaveBlocker,
  protocol,
  safeStorage,
  screen,
  session,
  shell,
  Tray,
} = require('electron');

const runtime = JSON.parse(fs.readFileSync(path.join(__dirname, 'caliris.runtime.json'), 'utf8'));

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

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

const MAX_BACKEND_LOG_BYTES = 2 * 1024 * 1024;
const MAX_RECENT_LOG_LINES = 40;

let mainWindow = null;
let splashWindow = null;
let splashTimer = null;
let backendChild = null;
let backendHost = null;
let backendOrigin = null;
let backendToken = null;
let backendLogStream = null;
let backendWatcher = null;
let isRestartingBackend = false;
let tray = null;
let appOrigin = null;
let isQuitting = false;
let pendingDeepLink = extractDeepLinkFromArgv(process.argv);
let pendingOpenFile = null;
let displaySleepBlockerId = null;
const registeredShortcuts = new Map();
const openDatabases = new Map();
let latestUpdateInfo = null;
let autoUpdaterInstance = null;
let updateDownloaded = false;
const recentBackendLogs = [];
const grantedFiles = new Set();
const grantedDirs = new Set();
const windowRegistry = new Map();
const trustedWebContents = new Set();
let userMainHooks = null;

function windowIdForWebContents(contents) {
  if (!contents) return null;
  if (mainWindow && !mainWindow.isDestroyed() && contents.id === mainWindow.webContents.id) return 'main';
  for (const [id, win] of windowRegistry.entries()) {
    if (!win.isDestroyed() && win.webContents.id === contents.id) return id;
  }
  return null;
}

function attachWindowGuards(win, { allowPopups = false, allowContextMenu = true } = {}) {
  if (allowContextMenu) setupContextMenu(win);
  win.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedNavigationOrigin(url)) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (allowPopups && isAllowedNavigationOrigin(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          parent: win,
          width: 520,
          height: 680,
          autoHideMenuBar: true,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            webviewTag: false,
            allowRunningInsecureContent: false,
            navigateOnDragDrop: false,
          },
        },
      };
    }
    try {
      const parsed = new URL(url);
      if (['http:', 'https:'].includes(parsed.protocol) && !isAllowedNavigationOrigin(url)) {
        shell.openExternal(parsed.toString());
      }
    } catch {}
    return { action: 'deny' };
  });
  win.webContents.on('did-create-window', (childWin) => {
    attachWindowGuards(childWin, { allowPopups: false, allowContextMenu: false });
  });
}

function sendToMain(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function isDevMode() {
  return Boolean(runtime.devMode || process.env.CALIRIS_DEV_MODE === '1');
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function extractDeepLinkFromArgv(argv) {
  if (!runtime.protocol || !Array.isArray(argv)) return null;
  const prefix = `${runtime.protocol}://`;
  return argv.find((arg) => typeof arg === 'string' && arg.startsWith(prefix)) || null;
}

function getAllowedAssociationExtensions() {
  if (!Array.isArray(runtime.fileAssociations)) return new Set();
  const exts = new Set();
  for (const assoc of runtime.fileAssociations) {
    const list = Array.isArray(assoc?.ext) ? assoc.ext : [assoc?.ext];
    for (const raw of list) {
      if (typeof raw !== 'string') continue;
      const cleaned = raw.trim().replace(/^\./, '').toLowerCase();
      if (cleaned) exts.add(`.${cleaned}`);
    }
  }
  return exts;
}

function extractLaunchFileFromArgv(argv) {
  const allowedExts = getAllowedAssociationExtensions();
  if (!allowedExts.size || !Array.isArray(argv)) return null;
  const selfDir = path.resolve(__dirname);
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (typeof arg !== 'string' || !arg || arg.startsWith('-')) continue;
    if (runtime.protocol && arg.startsWith(`${runtime.protocol}://`)) continue;
    const ext = path.extname(arg).toLowerCase();
    if (!allowedExts.has(ext)) continue;
    const resolved = path.resolve(arg);
    if (resolved === selfDir || resolved.startsWith(selfDir + path.sep)) continue;
    try {
      if (fs.statSync(resolved).isFile()) return resolved;
    } catch {}
  }
  return null;
}

function handleOpenFile(filePath) {
  if (typeof filePath !== 'string' || !filePath) return;
  const allowedExts = getAllowedAssociationExtensions();
  if (!allowedExts.size) return;
  const ext = path.extname(filePath).toLowerCase();
  if (!allowedExts.has(ext)) return;
  const resolved = path.resolve(filePath);
  grantDialogPath(resolved, false);
  pendingOpenFile = resolved;
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    mainWindow.webContents.send('caliris:open-file', resolved);
  }
}

function handleDeepLink(url) {
  if (!url) return;
  pendingDeepLink = url;
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    mainWindow.webContents.send('caliris:open-url', url);
  }
}

pendingOpenFile = extractLaunchFileFromArgv(process.argv);
if (pendingOpenFile) {
  grantDialogPath(pendingOpenFile, false);
}

if (runtime.singleInstance || runtime.protocol || getAllowedAssociationExtensions().size) {
  const locked = app.requestSingleInstanceLock();
  if (!locked) {
    app.quit();
    process.exit(0);
  }
  app.on('second-instance', (_event, argv) => {
    const deepLink = extractDeepLinkFromArgv(argv);
    const launchFile = extractLaunchFileFromArgv(argv);
    if (deepLink) {
      handleDeepLink(deepLink);
    } else if (launchFile) {
      handleOpenFile(launchFile);
    } else if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

if (runtime.protocol) {
  app.setAsDefaultProtocolClient(runtime.protocol);
  app.on('open-url', (event, url) => {
    event.preventDefault();
    handleDeepLink(url);
  });
}

if (getAllowedAssociationExtensions().size) {
  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    handleOpenFile(filePath);
  });
}

function isTrustedAppOrigin(targetUrl) {
  if (!targetUrl) return false;
  let parsed;
  try { parsed = new URL(targetUrl); } catch { return false; }
  if (appOrigin === 'app://caliris' && parsed.protocol === 'app:' && parsed.host === 'caliris') return true;
  if (!['http:', 'https:'].includes(parsed.protocol)) return false;
  if (appOrigin && parsed.origin === appOrigin) return true;
  if (backendOrigin && parsed.origin === backendOrigin) return true;
  if (runtime.devUrl) {
    try {
      if (parsed.origin === new URL(runtime.devUrl).origin) return true;
    } catch {}
  }
  return false;
}

function isAllowedNavigationOrigin(targetUrl) {
  if (isTrustedAppOrigin(targetUrl)) return true;
  let parsed;
  try { parsed = new URL(targetUrl); } catch { return false; }
  if (!['http:', 'https:'].includes(parsed.protocol)) return false;
  return Array.isArray(runtime.allowedOrigins) && runtime.allowedOrigins.includes(parsed.origin);
}

function registerSecurityHandlers() {
  const allowedPerms = new Set(Array.isArray(runtime.permissions) ? runtime.permissions : []);
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const originUrl = details?.requestingUrl || webContents?.getURL() || '';
    callback(allowedPerms.has(permission) && isAllowedNavigationOrigin(originUrl));
  });
  session.defaultSession.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
    const originUrl = requestingOrigin || webContents?.getURL() || '';
    return allowedPerms.has(permission) && isAllowedNavigationOrigin(originUrl);
  });
  session.defaultSession.setDevicePermissionHandler(() => false);
}

function sendErrorPage(win, message, details = '') {
  const safeDetails = details
    ? `<pre style="margin-top:1.25rem;padding:1rem;background:#1b1b1b;border:1px solid #333;border-radius:8px;overflow:auto;font:12px/1.5 ui-monospace,monospace;color:#f5b7b1;white-space:pre-wrap">${escapeHtml(details)}</pre>`
    : '';
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(runtime.name)}</title></head><body style="font:15px/1.6 system-ui;padding:2.5rem;background:#111;color:#eee"><h2>Unable to start ${escapeHtml(runtime.name)}</h2><p>${escapeHtml(message)}</p>${safeDetails}</body></html>`;
  win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
}

function registerAppProtocol(rootDir) {
  const rootReal = path.resolve(rootDir);
  protocol.handle('app', async (request) => {
    try {
      const url = new URL(request.url);
      if (url.hostname !== 'caliris') {
        return new Response('Forbidden', { status: 403, headers: { 'Content-Type': 'text/plain' } });
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method Not Allowed', { status: 405, headers: { 'Content-Type': 'text/plain' } });
      }
      const decoded = decodeURIComponent(url.pathname);
      if (decoded.includes('\0') || decoded.includes('\\')) {
        return new Response('Bad Request', { status: 400, headers: { 'Content-Type': 'text/plain' } });
      }
      const rel = decoded.replace(/^\/+/, '');
      const resolved = path.resolve(rootReal, rel);
      if (resolved !== rootReal && !resolved.startsWith(rootReal + path.sep)) {
        return new Response('Forbidden', { status: 403, headers: { 'Content-Type': 'text/plain' } });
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
        return new Response('Not Found', { status: 404, headers: { 'Content-Type': 'text/plain' } });
      }
      const ext = path.extname(target).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const totalSize = targetStat.size;
      const rangeHeader = request.headers.get('range');

      if (rangeHeader && request.method === 'GET') {
        const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
        if (match) {
          const start = match[1] ? Number(match[1]) : 0;
          const end = match[2] ? Math.min(Number(match[2]), totalSize - 1) : totalSize - 1;
          if (!Number.isNaN(start) && !Number.isNaN(end) && start >= 0 && start <= end && end < totalSize) {
            const full = await fsp.readFile(target);
            const slice = full.subarray(start, end + 1);
            return new Response(slice, {
              status: 206,
              headers: {
                'Content-Type': contentType,
                'Content-Length': String(slice.length),
                'Content-Range': `bytes ${start}-${end}/${totalSize}`,
                'Accept-Ranges': 'bytes',
                'X-Content-Type-Options': 'nosniff',
              },
            });
          }
          return new Response(null, {
            status: 416,
            headers: { 'Content-Range': `bytes */${totalSize}` },
          });
        }
      }

      const headers = {
        'Content-Type': contentType,
        'Content-Length': String(totalSize),
        'Accept-Ranges': 'bytes',
        'X-Content-Type-Options': 'nosniff',
      };
      if (request.method === 'HEAD') {
        return new Response(null, { status: 200, headers });
      }
      const body = await fsp.readFile(target);
      return new Response(body, { status: 200, headers });
    } catch {
      return new Response('Internal Error', { status: 500, headers: { 'Content-Type': 'text/plain' } });
    }
  });
}

function getFreePort(preferredPort = 0) {
  const tryListen = (port) => new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.once('error', reject);
    srv.listen(port, '127.0.0.1', () => {
      const { port: bound } = srv.address();
      srv.close(() => resolve(bound));
    });
  });
  if (preferredPort) {
    return tryListen(preferredPort).catch(() => tryListen(0));
  }
  return tryListen(0);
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

function resolveBackendDir() {
  const rawDir = path.join(__dirname, 'backend');
  const unpackedDir = rawDir.replace(/([\\/])app\.asar([\\/]|$)/, '$1app.asar.unpacked$2');
  if (unpackedDir !== rawDir && fs.existsSync(unpackedDir)) return unpackedDir;
  return rawDir;
}

function getBackendLogPath() {
  try {
    return path.join(app.getPath('logs'), 'backend.log');
  } catch {
    return path.join(app.getPath('userData'), 'logs', 'backend.log');
  }
}

function openBackendLogStream() {
  if (backendLogStream) return backendLogStream;
  const logFile = getBackendLogPath();
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  try {
    const stat = fs.statSync(logFile);
    if (stat.size >= MAX_BACKEND_LOG_BYTES) {
      const rotated = `${logFile}.1`;
      try { fs.rmSync(rotated, { force: true }); } catch {}
      fs.renameSync(logFile, rotated);
    }
  } catch {}
  backendLogStream = fs.createWriteStream(logFile, { flags: 'a' });
  return backendLogStream;
}

function recordBackendOutput(chunk, isErr) {
  const text = chunk.toString('utf8');
  if (isDevMode()) {
    if (isErr) process.stderr.write(text);
    else process.stdout.write(text);
  }
  const stream = openBackendLogStream();
  stream.write(text);
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    recentBackendLogs.push(line);
    if (recentBackendLogs.length > MAX_RECENT_LOG_LINES) recentBackendLogs.shift();
  }
}

function appendBackendLog(line) {
  const stamped = `[${new Date().toISOString()}] ${line}\n`;
  openBackendLogStream().write(stamped);
  recentBackendLogs.push(line);
  if (recentBackendLogs.length > MAX_RECENT_LOG_LINES) recentBackendLogs.shift();
}

function stopBackend() {
  if (!backendChild) return Promise.resolve();
  const child = backendChild;
  backendChild = null;
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve();
      return;
    }
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      resolve();
    };
    child.once('exit', done);
    try { child.kill('SIGTERM'); } catch {}
    setTimeout(() => {
      if (!finished && child.exitCode === null && child.signalCode === null) {
        try { child.kill('SIGKILL'); } catch {}
      }
      setTimeout(done, 150).unref();
    }, 1500).unref();
  });
}

function closeBackendLogStream() {
  if (!backendLogStream) return;
  try { backendLogStream.end(); } catch {}
  backendLogStream = null;
}

function tokenizeCommand(command) {
  if (Array.isArray(command)) {
    return command.map((part) => String(part)).filter(Boolean);
  }
  const tokens = [];
  const str = String(command || '').trim();
  let current = '';
  let quote = null;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === '\\' && quote === '"' && i + 1 < str.length) {
        i += 1;
        current += str[i];
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current) tokens.push(current);
  return tokens;
}

function resolveSidecarCommand(commandSpec, backendDir, vars) {
  const rawTokens = tokenizeCommand(commandSpec);
  if (!rawTokens.length) {
    throw new Error('backend.command cannot be empty.');
  }
  const expanded = rawTokens.map((tok) => tok
    .replace(/\$\{?PORT\}?/g, String(vars.port))
    .replace(/\$\{?HOST\}?/g, String(vars.host)));
  let cmd = expanded[0];
  if (cmd.startsWith('./') || cmd.startsWith('../')) {
    cmd = path.resolve(backendDir, cmd);
  }
  return { cmd, args: expanded.slice(1) };
}

async function startBackend() {
  const backendDir = resolveBackendDir();
  const devMode = isDevMode();
  const preferredPort = devMode ? (Number(process.env.CALIRIS_BACKEND_PORT) || runtime.backend.port || 0) : 0;
  const port = await getFreePort(preferredPort);
  if (preferredPort && port !== preferredPort) {
    appendBackendLog(`[caliris] Port ${preferredPort} is in use; switched to port ${port}`);
  }
  const token = crypto.randomBytes(24).toString('hex');
  let child;

  if (runtime.backend.command) {
    const { cmd, args } = resolveSidecarCommand(runtime.backend.command, backendDir, {
      port,
      host: '127.0.0.1',
    });
    appendBackendLog(`[caliris] Starting backend sidecar (${cmd}) on 127.0.0.1:${port}`);
    child = spawn(cmd, args, {
      cwd: backendDir,
      env: {
        ...process.env,
        HOST: '127.0.0.1',
        PORT: String(port),
        CALIRIS_AUTH_TOKEN: token,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } else {
    const entryFile = path.join(backendDir, runtime.backend.entry);
    const guardFile = path.join(backendDir, 'caliris-guard.cjs');
    const useGuard = !devMode && runtime.backend.auth !== false && fs.existsSync(guardFile);
    const args = useGuard ? ['-r', guardFile, entryFile] : [entryFile];

    appendBackendLog(`[caliris] Starting backend (${runtime.backend.entry}) on 127.0.0.1:${port}`);
    child = spawn(process.execPath, args, {
      cwd: backendDir,
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        HOST: '127.0.0.1',
        PORT: String(port),
        CALIRIS_AUTH_TOKEN: token,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  }
  backendChild = child;
  backendHost = `127.0.0.1:${port}`;
  backendOrigin = `http://${backendHost}`;
  backendToken = token;

  child.stdout?.on('data', (chunk) => recordBackendOutput(chunk, false));
  child.stderr?.on('data', (chunk) => recordBackendOutput(chunk, true));

  try {
    await waitForPort(port, child);
  } catch (err) {
    if (backendChild === child) {
      await stopBackend();
    }
    const tail = recentBackendLogs.slice(-15).join('\n');
    const enriched = new Error(err.message);
    enriched.details = tail;
    throw enriched;
  }

  child.on('exit', (code, signal) => {
    if (backendChild !== child) return;
    backendChild = null;
    if (isQuitting || isRestartingBackend) return;
    appendBackendLog(`[caliris] Backend exited unexpectedly (code=${code}, signal=${signal})`);
    if (mainWindow && !mainWindow.isDestroyed()) {
      const tail = recentBackendLogs.slice(-15).join('\n');
      const logHint = `\n\nLog file: ${getBackendLogPath()}`;
      sendErrorPage(
        mainWindow,
        `Backend server exited unexpectedly (code ${code ?? signal}).`,
        (tail || 'No backend output recorded.') + logHint
      );
    }
  });

  return backendOrigin;
}

function setupBackendDevWatcher(backendDir) {
  if (!isDevMode() || !runtime.backend || backendWatcher) return;
  const reloadMarker = path.join(backendDir, '.caliris-reload');
  let timer = null;
  let lastToken = '';
  const handleChange = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      let info = { type: 'server', ts: String(Date.now()) };
      try {
        const raw = await fsp.readFile(reloadMarker, 'utf8');
        info = JSON.parse(raw);
      } catch {}
      const token = `${info.type}:${info.ts}`;
      if (token === lastToken) return;
      lastToken = token;
      if (info.type === 'asset') {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.reloadIgnoringCache();
        }
        return;
      }
      isRestartingBackend = true;
      try {
        await stopBackend();
        const origin = await startBackend();
        if (!runtime.devUrl) appOrigin = origin;
        if (mainWindow && !mainWindow.isDestroyed()) {
          if (runtime.devUrl) mainWindow.webContents.reloadIgnoringCache();
          else await mainWindow.loadURL(`${origin}/`);
        }
      } catch (err) {
        if (mainWindow && !mainWindow.isDestroyed()) {
          sendErrorPage(mainWindow, err.message, err.details || '');
        }
      } finally {
        isRestartingBackend = false;
      }
    }, 120);
  };
  try {
    backendWatcher = fs.watch(backendDir, (_event, filename) => {
      if (!filename || filename === '.caliris-reload') handleChange();
    });
  } catch {}
}

function windowStatePath() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function isBoundsVisibleOnDisplay(bounds) {
  if (typeof bounds.x !== 'number' || typeof bounds.y !== 'number') return false;
  const displays = screen.getAllDisplays();
  return displays.some((display) => {
    const wa = display.workArea;
    const overlapX = Math.max(0, Math.min(bounds.x + bounds.width, wa.x + wa.width) - Math.max(bounds.x, wa.x));
    const overlapY = Math.max(0, Math.min(bounds.y + bounds.height, wa.y + wa.height) - Math.max(bounds.y, wa.y));
    return overlapX >= 100 && overlapY >= 100;
  });
}

function loadWindowState(winCfg) {
  const defaults = {
    width: winCfg.width || 1000,
    height: winCfg.height || 700,
    isMaximized: false,
  };
  if (winCfg.rememberState === false) return defaults;
  try {
    const saved = JSON.parse(fs.readFileSync(windowStatePath(), 'utf8'));
    if (!saved || typeof saved !== 'object') return defaults;
    const resizable = winCfg.resizable !== false;
    let width = resizable && Number.isInteger(saved.width) && saved.width > 0 ? saved.width : defaults.width;
    let height = resizable && Number.isInteger(saved.height) && saved.height > 0 ? saved.height : defaults.height;
    if (winCfg.minWidth) width = Math.max(width, winCfg.minWidth);
    if (winCfg.minHeight) height = Math.max(height, winCfg.minHeight);
    if (winCfg.maxWidth) width = Math.min(width, winCfg.maxWidth);
    if (winCfg.maxHeight) height = Math.min(height, winCfg.maxHeight);
    const result = {
      width,
      height,
      isMaximized: resizable && Boolean(saved.isMaximized),
    };
    if (Number.isInteger(saved.x) && Number.isInteger(saved.y) && isBoundsVisibleOnDisplay({ x: saved.x, y: saved.y, width, height })) {
      result.x = saved.x;
      result.y = saved.y;
    }
    return result;
  } catch {
    return defaults;
  }
}

function persistWindowState(win, normalBounds, winCfg) {
  if (winCfg.rememberState === false || !win || win.isDestroyed()) return;
  try {
    const bounds = !win.isMaximized() && !win.isMinimized() && !win.isFullScreen() ? win.getBounds() : normalBounds;
    if (!bounds) return;
    const state = {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      isMaximized: win.isMaximized(),
    };
    const file = windowStatePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
    fs.renameSync(tmp, file);
  } catch {}
}

function setupContextMenu(win) {
  win.webContents.on('context-menu', (_event, params) => {
    const template = [];
    if (params.isEditable) {
      template.push(
        { role: 'undo', enabled: params.editFlags.canUndo },
        { role: 'redo', enabled: params.editFlags.canRedo },
        { type: 'separator' },
        { role: 'cut', enabled: params.editFlags.canCut },
        { role: 'copy', enabled: params.editFlags.canCopy },
        { role: 'paste', enabled: params.editFlags.canPaste },
        { role: 'selectAll', enabled: params.editFlags.canSelectAll }
      );
    } else if (params.selectionText) {
      template.push({ role: 'copy' });
    }
    if (params.linkURL) {
      try {
        const parsed = new URL(params.linkURL);
        if (['http:', 'https:'].includes(parsed.protocol)) {
          if (template.length) template.push({ type: 'separator' });
          template.push({
            label: 'Open Link in Browser',
            click: () => shell.openExternal(parsed.toString()),
          });
        }
      } catch {}
    }
    if (isDevMode() || process.env.CALIRIS_OPEN_DEVTOOLS === '1') {
      if (template.length) template.push({ type: 'separator' });
      template.push({
        label: 'Inspect Element',
        click: () => win.webContents.inspectElement(params.x, params.y),
      });
    }
    if (template.length) {
      Menu.buildFromTemplate(template).popup({ window: win });
    }
  });
}

function storeFilePath() {
  return path.join(app.getPath('userData'), 'caliris-store.json');
}

async function readStore() {
  try {
    const raw = await fsp.readFile(storeFilePath(), 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

async function writeStore(data) {
  const file = storeFilePath();
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(data, null, 2));
  await fsp.rename(tmp, file);
}

function compareSemver(a, b) {
  const pa = String(a).replace(/^v/i, '').split(/[-+]/)[0].split('.').map(Number);
  const pb = String(b).replace(/^v/i, '').split(/[-+]/)[0].split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function getAutoUpdater() {
  if (autoUpdaterInstance !== null) return autoUpdaterInstance || null;
  if (!runtime.updater) {
    autoUpdaterInstance = false;
    return null;
  }
  const bundledUpdater = path.join(__dirname, 'electron-updater.cjs');
  if (!fs.existsSync(bundledUpdater)) {
    autoUpdaterInstance = false;
    return null;
  }
  try {
    const { autoUpdater } = require(bundledUpdater);
    autoUpdater.autoDownload = runtime.updater.autoDownload !== false;
    autoUpdater.autoInstallOnAppQuit = runtime.updater.autoInstallOnAppQuit !== false;
    const resConfig = path.join(process.resourcesPath || '', 'app-update.yml');
    const localConfig = path.join(__dirname, 'app-update.yml');
    if (fs.existsSync(resConfig)) autoUpdater.updateConfigPath = resConfig;
    else if (fs.existsSync(localConfig)) autoUpdater.updateConfigPath = localConfig;

    autoUpdater.on('update-available', (info) => {
      updateDownloaded = false;
      latestUpdateInfo = {
        configured: true,
        available: true,
        inAppSupported: true,
        currentVersion: runtime.version,
        latestVersion: info.version,
        releaseUrl: runtime.updater.github
          ? `https://github.com/${runtime.updater.github}/releases/tag/v${info.version}`
          : runtime.updater.url,
        notes: typeof info.releaseNotes === 'string' ? info.releaseNotes : '',
      };
      sendToMain('caliris:update-available', latestUpdateInfo);
    });
    autoUpdater.on('update-not-available', (info) => {
      sendToMain('caliris:updater:not-available', {
        configured: true,
        available: false,
        currentVersion: runtime.version,
        latestVersion: info?.version || runtime.version,
      });
    });
    autoUpdater.on('download-progress', (progress) => {
      sendToMain('caliris:updater:progress', {
        percent: progress.percent,
        bytesPerSecond: progress.bytesPerSecond,
        transferred: progress.transferred,
        total: progress.total,
      });
    });
    autoUpdater.on('update-downloaded', (info) => {
      updateDownloaded = true;
      sendToMain('caliris:updater:downloaded', {
        version: info.version,
        notes: typeof info.releaseNotes === 'string' ? info.releaseNotes : '',
      });
    });
    autoUpdater.on('error', (err) => {
      sendToMain('caliris:updater:error', { message: err?.message || String(err) });
    });
    autoUpdaterInstance = autoUpdater;
    return autoUpdater;
  } catch {
    autoUpdaterInstance = false;
    return null;
  }
}

async function checkForUpdatesViaApi() {
  const url = runtime.updater.github
    ? `https://api.github.com/repos/${runtime.updater.github}/releases/latest`
    : runtime.updater.url;
  const res = await fetch(url, {
    headers: { 'User-Agent': `${runtime.name}/${runtime.version}`, Accept: 'application/vnd.github+json' },
  });
  if (!res.ok) throw new Error(`Update check failed with HTTP ${res.status}`);
  const data = await res.json();
  const latestVersion = String(data.tag_name || data.version || '').replace(/^v/i, '');
  const available = Boolean(latestVersion) && compareSemver(latestVersion, runtime.version) > 0;
  latestUpdateInfo = {
    configured: true,
    available,
    inAppSupported: false,
    currentVersion: runtime.version,
    latestVersion: latestVersion || runtime.version,
    releaseUrl: data.html_url || data.url || null,
    notes: data.body || data.notes || '',
  };
  if (available) {
    sendToMain('caliris:update-available', latestUpdateInfo);
  } else {
    sendToMain('caliris:updater:not-available', latestUpdateInfo);
  }
  return latestUpdateInfo;
}

async function checkForUpdates() {
  if (!runtime.updater) {
    return { configured: false, available: false, currentVersion: runtime.version };
  }
  const updater = getAutoUpdater();
  if (updater && (app.isPackaged || process.env.CALIRIS_FORCE_IN_APP_UPDATER === '1')) {
    if (!app.isPackaged) updater.forceDevUpdateConfig = true;
    try {
      const res = await updater.checkForUpdates();
      if (res?.updateInfo) {
        const latestVersion = String(res.updateInfo.version || runtime.version);
        const available = compareSemver(latestVersion, runtime.version) > 0;
        latestUpdateInfo = {
          configured: true,
          available,
          inAppSupported: true,
          currentVersion: runtime.version,
          latestVersion,
          releaseUrl: runtime.updater.github
            ? `https://github.com/${runtime.updater.github}/releases/tag/v${latestVersion}`
            : runtime.updater.url,
          notes: typeof res.updateInfo.releaseNotes === 'string' ? res.updateInfo.releaseNotes : '',
        };
        return latestUpdateInfo;
      }
    } catch {
      // Fall back to release API check if release metadata YAML is absent
    }
  }
  return checkForUpdatesViaApi();
}

function getThemeState() {
  return {
    shouldUseDarkColors: Boolean(nativeTheme.shouldUseDarkColors),
    themeSource: nativeTheme.themeSource || 'system',
  };
}

function buildAppMenuTemplate(items) {
  return items.map((item) => {
    if (!item || typeof item !== 'object') return { type: 'separator' };
    if (item.type === 'separator') return { type: 'separator' };
    if (item.role && !Array.isArray(item.submenu)) {
      const entry = { role: String(item.role) };
      if (item.label) entry.label = String(item.label);
      if (item.accelerator) entry.accelerator = String(item.accelerator);
      return entry;
    }
    const entry = {
      label: String(item.label ?? ''),
      enabled: item.enabled !== false,
      ...(item.accelerator ? { accelerator: String(item.accelerator) } : {}),
    };
    if (item.type === 'checkbox' || item.type === 'radio' || item.type === 'submenu') {
      entry.type = item.type;
      if (item.type === 'checkbox' || item.type === 'radio') {
        entry.checked = Boolean(item.checked);
      }
    }
    if (Array.isArray(item.submenu)) {
      entry.submenu = buildAppMenuTemplate(item.submenu);
    } else if (item.action === 'quit') {
      entry.click = () => { isQuitting = true; app.quit(); };
    } else if (item.action === 'reload') {
      entry.click = () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.reload(); };
    } else if (item.action === 'devtools') {
      entry.click = () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.toggleDevTools(); };
    } else if (item.action === 'toggleFullscreen') {
      entry.click = () => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setFullScreen(!mainWindow.isFullScreen());
      };
    } else if (item.action === 'minimize') {
      entry.click = () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize(); };
    } else if (item.action === 'close') {
      entry.click = () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close(); };
    } else {
      entry.click = (menuItem) => sendToMain('caliris:menu:click', {
        id: item.id || entry.label,
        label: entry.label,
        ...(entry.type === 'checkbox' || entry.type === 'radio' ? { checked: Boolean(menuItem?.checked) } : {}),
      });
    }
    return entry;
  });
}

function setupDefaultMenu() {
  if (Array.isArray(runtime.menu) && runtime.menu.length) {
    Menu.setApplicationMenu(Menu.buildFromTemplate(buildAppMenuTemplate(runtime.menu)));
    return;
  }
  if (process.platform === 'darwin') {
    const template = [
      { role: 'appMenu' },
      { role: 'editMenu' },
      { role: 'windowMenu' },
    ];
    if (isDevMode()) {
      template.splice(2, 0, { role: 'viewMenu' });
    }
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  } else if (!isDevMode()) {
    Menu.setApplicationMenu(null);
  }
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function hideMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.hide();
}

function toggleMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isVisible()) hideMainWindow();
  else showMainWindow();
}

function getDefaultTrayMenuTemplate() {
  return [
    { label: `Show / Hide ${runtime.name}`, click: toggleMainWindow },
    { type: 'separator' },
    { label: 'Quit', click: () => { isQuitting = true; app.quit(); } },
  ];
}

function buildTrayMenuTemplate(items) {
  if (!Array.isArray(items) || !items.length) {
    return getDefaultTrayMenuTemplate();
  }
  return items.map((item) => {
    if (!item || typeof item !== 'object') return { type: 'separator' };
    if (item.type === 'separator') return { type: 'separator' };
    const entry = {
      label: String(item.label ?? ''),
      enabled: item.enabled !== false,
      ...(item.accelerator ? { accelerator: item.accelerator } : {}),
    };
    if (item.type === 'checkbox' || item.type === 'radio' || item.type === 'submenu') {
      entry.type = item.type;
      if (item.type === 'checkbox' || item.type === 'radio') {
        entry.checked = Boolean(item.checked);
      }
    }
    if (Array.isArray(item.submenu)) {
      entry.submenu = buildTrayMenuTemplate(item.submenu);
    } else if (item.action === 'toggle') entry.click = toggleMainWindow;
    else if (item.action === 'show') entry.click = showMainWindow;
    else if (item.action === 'hide') entry.click = hideMainWindow;
    else if (item.action === 'quit') entry.click = () => { isQuitting = true; app.quit(); };
    else {
      entry.click = () => sendToMain('caliris:tray:menu-click', {
        id: item.id || entry.label,
        label: entry.label,
        ...(entry.type === 'checkbox' || entry.type === 'radio' ? { checked: entry.checked } : {}),
      });
    }
    return entry;
  });
}

function setupTray() {
  if (!runtime.tray?.enabled) return;
  const iconFile = path.join(__dirname, runtime.tray.icon ? 'tray-icon.png' : 'icon.png');
  if (!fs.existsSync(iconFile)) return;
  let img = nativeImage.createFromPath(iconFile);
  if (process.platform === 'darwin') {
    img = img.resize({ width: 18, height: 18 });
  }
  tray = new Tray(img);
  tray.setToolTip(runtime.tray.tooltip || runtime.name);
  tray.setContextMenu(Menu.buildFromTemplate(buildTrayMenuTemplate(runtime.tray.menu)));
  tray.on('click', () => {
    sendToMain('caliris:tray:click', {});
    toggleMainWindow();
  });
}

function secureStoreFilePath() {
  return path.join(app.getPath('userData'), 'caliris-secure-store.json');
}

function readSecureStoreData() {
  try {
    const raw = fs.readFileSync(secureStoreFilePath(), 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (err) {
    if (err?.code === 'ENOENT') return {};
    throw err;
  }
}

function writeSecureStoreData(data) {
  const filePath = secureStoreFilePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

function normalizeSecureKey(key) {
  if (typeof key !== 'string' || !key.trim() || key.length > 256) {
    throw new Error('Secure store key must be a non-empty string up to 256 characters.');
  }
  return key;
}

function assertValidDbName(dbName) {
  const resolved = dbName === undefined || dbName === null || dbName === '' ? 'app' : String(dbName);
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(resolved)) {
    throw new Error('Database name must match /^[a-zA-Z0-9_-]{1,64}$/.');
  }
  return resolved;
}

function assertSafeSql(sql) {
  if (typeof sql !== 'string' || !sql.trim()) {
    throw new Error('SQL statement must be a non-empty string.');
  }
  if (/\battach\s+database\b/i.test(sql) || /\bload_extension\s*\(/i.test(sql)) {
    throw new Error('Disallowed SQLite statement (ATTACH DATABASE / load_extension is blocked).');
  }
}

function getDatabase(dbName) {
  const name = assertValidDbName(dbName);
  if (openDatabases.has(name)) {
    return openDatabases.get(name);
  }
  const { DatabaseSync } = require('node:sqlite');
  const dbDir = path.join(app.getPath('userData'), 'caliris-databases');
  fs.mkdirSync(dbDir, { recursive: true });
  const dbPath = path.join(dbDir, `${name}.db`);
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  openDatabases.set(name, db);
  return db;
}

function executeStatement(stmt, method, params) {
  if (params === undefined || params === null) {
    return stmt[method]();
  }
  if (Array.isArray(params)) {
    return stmt[method](...params);
  }
  if (typeof params === 'object') {
    return stmt[method](params);
  }
  return stmt[method](params);
}

function serializeRunResult(result) {
  const rawId = result?.lastInsertRowid;
  let lastInsertRowid = rawId ?? 0;
  if (typeof rawId === 'bigint') {
    lastInsertRowid = (rawId <= BigInt(Number.MAX_SAFE_INTEGER) && rawId >= BigInt(Number.MIN_SAFE_INTEGER))
      ? Number(rawId)
      : rawId.toString();
  }
  return {
    changes: Number(result?.changes ?? 0),
    lastInsertRowid,
  };
}

function runDatabaseMigrations(migrations, dbName) {
  if (!Array.isArray(migrations)) {
    throw new Error('Migrations must be an array of { version, sql, name? }.');
  }
  const normalized = migrations.map((m) => {
    if (!m || typeof m !== 'object') {
      throw new Error('Each migration must be an object { version, sql, name? }.');
    }
    if (!Number.isSafeInteger(m.version) || m.version < 1) {
      throw new Error('Migration version must be a positive safe integer.');
    }
    assertSafeSql(m.sql);
    return { version: m.version, sql: m.sql };
  });
  normalized.sort((a, b) => a.version - b.version);
  for (let i = 1; i < normalized.length; i += 1) {
    if (normalized[i].version === normalized[i - 1].version) {
      throw new Error(`Duplicate migration version: ${normalized[i].version}`);
    }
  }

  const db = getDatabase(dbName);
  const previousVersion = Number(db.prepare('PRAGMA user_version').get()?.user_version ?? 0);
  const pending = normalized.filter((m) => m.version > previousVersion);
  if (!pending.length) {
    return { previousVersion, currentVersion: previousVersion, applied: [] };
  }

  const applied = [];
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const m of pending) {
      db.exec(m.sql);
      db.exec(`PRAGMA user_version = ${m.version};`);
      applied.push(m.version);
    }
    db.exec('COMMIT');
    return { previousVersion, currentVersion: applied[applied.length - 1], applied };
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    throw err;
  }
}

function closeAllDatabases() {
  for (const db of openDatabases.values()) {
    try { db.close(); } catch {}
  }
  openDatabases.clear();
}

function userDataFilesRoot() {
  return path.join(app.getPath('userData'), 'files');
}

function realpathWithNearestAncestor(targetPath) {
  const resolved = path.resolve(targetPath);
  const missing = [];
  let cursor = resolved;
  while (true) {
    try {
      const real = fs.realpathSync(cursor);
      return missing.length ? path.join(real, ...missing.reverse()) : real;
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
      const parent = path.dirname(cursor);
      if (parent === cursor) return resolved;
      missing.push(path.basename(cursor));
      cursor = parent;
    }
  }
}

function grantDialogPath(targetPath, isDir) {
  if (typeof targetPath !== 'string' || !targetPath) return;
  try {
    const real = realpathWithNearestAncestor(targetPath);
    if (isDir) grantedDirs.add(real);
    else grantedFiles.add(real);
  } catch {}
}

function isInsideDir(target, dir) {
  return target === dir || target.startsWith(dir + path.sep);
}

function resolveAuthorizedFsPath(inputPath, options = {}) {
  if (typeof inputPath !== 'string') throw new Error('File path must be a string');
  if (inputPath.includes('\0')) throw new Error('Invalid file path');
  const allowRootDir = Boolean(options.allowRootDir);
  if (!inputPath && !allowRootDir) throw new Error('File path cannot be empty');

  if (path.isAbsolute(inputPath) || /^[a-zA-Z]:[\\/]/.test(inputPath)) {
    const realTarget = realpathWithNearestAncestor(inputPath);
    if (grantedFiles.has(realTarget)) return realTarget;
    for (const dir of grantedDirs) {
      if (isInsideDir(realTarget, dir)) return realTarget;
    }
    throw new Error('Access denied: path has not been granted via file dialog or app storage');
  }

  const segments = inputPath.split(/[\\/]/);
  if (segments.includes('..')) throw new Error('Path traversal ("..") is not allowed');
  const root = userDataFilesRoot();
  fs.mkdirSync(root, { recursive: true });
  const realRoot = fs.realpathSync(root);
  const candidate = inputPath ? path.resolve(realRoot, inputPath) : realRoot;
  if (!isInsideDir(candidate, realRoot)) throw new Error('Path must stay inside app storage');
  const realTarget = realpathWithNearestAncestor(candidate);
  if (!isInsideDir(realTarget, realRoot)) throw new Error('Symlinks cannot escape app storage');
  if (!allowRootDir && realTarget === realRoot) throw new Error('Cannot operate directly on storage root');
  return realTarget;
}

function registerIpc() {
  const assertTrusted = (event) => {
    const frameUrl = event.senderFrame?.url || '';
    if (!trustedWebContents.has(event.sender.id) || !isTrustedAppOrigin(frameUrl)) {
      throw new Error(`Blocked Caliris IPC from untrusted origin: ${frameUrl}`);
    }
  };

  ipcMain.handle('caliris:app:info', (event) => {
    assertTrusted(event);
    return {
      name: runtime.name,
      version: runtime.version,
      platform: process.platform,
      arch: process.arch,
    };
  });

  ipcMain.handle('caliris:app:getLaunchUrl', (event) => {
    assertTrusted(event);
    return pendingDeepLink;
  });

  ipcMain.handle('caliris:app:getLaunchFile', (event) => {
    assertTrusted(event);
    return pendingOpenFile;
  });

  ipcMain.handle('caliris:app:getAutoLaunch', (event) => {
    assertTrusted(event);
    return Boolean(app.getLoginItemSettings().openAtLogin);
  });

  ipcMain.handle('caliris:app:setAutoLaunch', (event, enabled) => {
    assertTrusted(event);
    app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
    return Boolean(app.getLoginItemSettings().openAtLogin);
  });

  ipcMain.handle('caliris:app:quit', (event) => {
    assertTrusted(event);
    isQuitting = true;
    app.quit();
  });

  ipcMain.handle('caliris:window:setTitle', (event, title) => {
    assertTrusted(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) win.setTitle(String(title));
  });

  ipcMain.handle('caliris:window:minimize', (event) => {
    assertTrusted(event);
    BrowserWindow.fromWebContents(event.sender)?.minimize();
  });

  ipcMain.handle('caliris:window:maximize', (event) => {
    assertTrusted(event);
    BrowserWindow.fromWebContents(event.sender)?.maximize();
  });

  ipcMain.handle('caliris:window:unmaximize', (event) => {
    assertTrusted(event);
    BrowserWindow.fromWebContents(event.sender)?.unmaximize();
  });

  ipcMain.handle('caliris:window:toggleMaximize', (event) => {
    assertTrusted(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  });

  ipcMain.handle('caliris:window:close', (event) => {
    assertTrusted(event);
    BrowserWindow.fromWebContents(event.sender)?.close();
  });

  ipcMain.handle('caliris:window:setFullscreen', (event, fullscreen) => {
    assertTrusted(event);
    BrowserWindow.fromWebContents(event.sender)?.setFullScreen(Boolean(fullscreen));
  });

  ipcMain.handle('caliris:window:isMaximized', (event) => {
    assertTrusted(event);
    return Boolean(BrowserWindow.fromWebContents(event.sender)?.isMaximized());
  });

  ipcMain.handle('caliris:window:isFocused', (event) => {
    assertTrusted(event);
    return Boolean(BrowserWindow.fromWebContents(event.sender)?.isFocused());
  });

  ipcMain.handle('caliris:window:isFullscreen', (event) => {
    assertTrusted(event);
    return Boolean(BrowserWindow.fromWebContents(event.sender)?.isFullScreen());
  });

  ipcMain.handle('caliris:windows:open', async (event, options = {}) => {
    assertTrusted(event);
    const id = typeof options.id === 'string' && options.id.trim() ? options.id.trim() : crypto.randomUUID();
    if (id === 'main') throw new Error('Window id "main" is reserved');
    const existing = windowRegistry.get(id);
    if (existing && !existing.isDestroyed()) {
      if (existing.isMinimized()) existing.restore();
      existing.show();
      existing.focus();
      return { id, title: existing.getTitle() };
    }

    let targetUrl;
    if (typeof options.url === 'string' && options.url) {
      if (!isAllowedNavigationOrigin(options.url)) {
        throw new Error(`Blocked window URL outside allowed origins: ${options.url}`);
      }
      targetUrl = options.url;
    } else {
      const base = appOrigin || 'app://caliris';
      const rel = typeof options.path === 'string' && options.path ? options.path : '/';
      const normalized = rel.startsWith('/') ? rel : `/${rel}`;
      targetUrl = `${base}${normalized}`;
    }

    const sameApp = isTrustedAppOrigin(targetUrl);
    const iconPath = path.join(__dirname, 'icon.png');
    const win = new BrowserWindow({
      title: typeof options.title === 'string' && options.title ? options.title : runtime.name,
      width: Number.isInteger(options.width) && options.width > 0 ? options.width : 820,
      height: Number.isInteger(options.height) && options.height > 0 ? options.height : 600,
      minWidth: Number.isInteger(options.minWidth) && options.minWidth > 0 ? options.minWidth : 360,
      minHeight: Number.isInteger(options.minHeight) && options.minHeight > 0 ? options.minHeight : 260,
      resizable: options.resizable !== false,
      frame: options.frame !== false,
      modal: Boolean(options.modal),
      parent: options.modal || options.parent ? mainWindow : undefined,
      backgroundColor: typeof options.backgroundColor === 'string' ? options.backgroundColor : runtime.window?.backgroundColor,
      show: false,
      icon: fs.existsSync(iconPath) ? iconPath : undefined,
      webPreferences: {
        ...(sameApp ? { preload: path.join(__dirname, 'preload.js') } : {}),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webviewTag: false,
        allowRunningInsecureContent: false,
        navigateOnDragDrop: false,
      },
    });

    const wcId = win.webContents.id;
    windowRegistry.set(id, win);
    if (sameApp) trustedWebContents.add(wcId);
    attachWindowGuards(win, { allowPopups: Boolean(runtime.allowPopups), allowContextMenu: true });

    win.once('ready-to-show', () => {
      if (!win.isDestroyed()) win.show();
    });
    win.on('closed', () => {
      windowRegistry.delete(id);
      trustedWebContents.delete(wcId);
    });

    await win.loadURL(targetUrl);
    userMainHooks?.onWindowCreated?.(win, { id, runtime });
    return { id, title: win.getTitle() };
  });

  ipcMain.handle('caliris:windows:list', (event) => {
    assertTrusted(event);
    const list = [];
    if (mainWindow && !mainWindow.isDestroyed()) {
      list.push({ id: 'main', title: mainWindow.getTitle(), focused: mainWindow.isFocused() });
    }
    for (const [id, win] of windowRegistry.entries()) {
      if (!win.isDestroyed()) {
        list.push({ id, title: win.getTitle(), focused: win.isFocused() });
      }
    }
    return list;
  });

  ipcMain.handle('caliris:windows:focus', (event, id) => {
    assertTrusted(event);
    const target = id === 'main' ? mainWindow : windowRegistry.get(String(id));
    if (!target || target.isDestroyed()) return false;
    if (target.isMinimized()) target.restore();
    target.show();
    target.focus();
    return true;
  });

  ipcMain.handle('caliris:windows:close', (event, id) => {
    assertTrusted(event);
    const target = id === 'main' ? mainWindow : windowRegistry.get(String(id));
    if (!target || target.isDestroyed()) return false;
    target.close();
    return true;
  });

  ipcMain.handle('caliris:windows:send', (event, targetId, channel, payload) => {
    assertTrusted(event);
    const fromId = windowIdForWebContents(event.sender) || 'unknown';
    const message = { fromId, channel: String(channel), payload };
    if (targetId === 'all') {
      if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.id !== event.sender.id) {
        mainWindow.webContents.send('caliris:windows:message', message);
      }
      for (const win of windowRegistry.values()) {
        if (!win.isDestroyed() && win.webContents.id !== event.sender.id) {
          win.webContents.send('caliris:windows:message', message);
        }
      }
      return true;
    }
    const target = targetId === 'main' ? mainWindow : windowRegistry.get(String(targetId));
    if (!target || target.isDestroyed()) return false;
    target.webContents.send('caliris:windows:message', message);
    return true;
  });

  ipcMain.handle('caliris:dialog:openFile', async (event, options = {}) => {
    assertTrusted(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    const props = Array.isArray(options.properties)
      ? options.properties.filter((p) => ['openFile', 'openDirectory', 'multiSelections', 'showHiddenFiles'].includes(p))
      : ['openFile'];
    const safeOpts = {
      title: typeof options.title === 'string' ? options.title : undefined,
      properties: props,
      filters: Array.isArray(options.filters) ? options.filters : undefined,
    };
    const result = await dialog.showOpenDialog(win, safeOpts);
    if (!result.canceled && Array.isArray(result.filePaths)) {
      const isDir = props.includes('openDirectory') && !props.includes('openFile');
      for (const filePath of result.filePaths) grantDialogPath(filePath, isDir);
    }
    return result;
  });

  ipcMain.handle('caliris:dialog:saveFile', async (event, options = {}) => {
    assertTrusted(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    const safeOpts = {
      title: typeof options.title === 'string' ? options.title : undefined,
      defaultPath: typeof options.defaultPath === 'string' ? path.basename(options.defaultPath) : undefined,
      filters: Array.isArray(options.filters) ? options.filters : undefined,
    };
    const result = await dialog.showSaveDialog(win, safeOpts);
    if (!result.canceled && result.filePath) {
      grantDialogPath(result.filePath, false);
    }
    return result;
  });

  ipcMain.handle('caliris:dialog:message', async (event, options = {}) => {
    assertTrusted(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    const safeOpts = {
      type: ['none', 'info', 'error', 'question', 'warning'].includes(options.type) ? options.type : 'info',
      title: typeof options.title === 'string' ? options.title : runtime.name,
      message: typeof options.message === 'string' ? options.message : '',
      detail: typeof options.detail === 'string' ? options.detail : undefined,
      buttons: Array.isArray(options.buttons) ? options.buttons.map(String) : ['OK'],
    };
    return dialog.showMessageBox(win, safeOpts);
  });

  ipcMain.handle('caliris:clipboard:readText', (event) => {
    assertTrusted(event);
    return clipboard.readText();
  });

  ipcMain.handle('caliris:clipboard:writeText', (event, text) => {
    assertTrusted(event);
    clipboard.writeText(String(text ?? ''));
  });

  ipcMain.handle('caliris:shell:openExternal', (event, targetUrl) => {
    assertTrusted(event);
    const parsed = new URL(String(targetUrl));
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new Error('Only http and https URLs can be opened externally');
    }
    return shell.openExternal(parsed.toString());
  });

  ipcMain.handle('caliris:store:get', async (event, key) => {
    assertTrusted(event);
    const data = await readStore();
    return Object.prototype.hasOwnProperty.call(data, String(key)) ? data[String(key)] : null;
  });

  ipcMain.handle('caliris:store:set', async (event, key, value) => {
    assertTrusted(event);
    const data = await readStore();
    data[String(key)] = value;
    await writeStore(data);
    return true;
  });

  ipcMain.handle('caliris:store:delete', async (event, key) => {
    assertTrusted(event);
    const data = await readStore();
    delete data[String(key)];
    await writeStore(data);
    return true;
  });

  ipcMain.handle('caliris:store:clear', async (event) => {
    assertTrusted(event);
    await writeStore({});
    return true;
  });

  ipcMain.handle('caliris:store:keys', async (event) => {
    assertTrusted(event);
    return Object.keys(await readStore());
  });

  ipcMain.handle('caliris:store:all', async (event) => {
    assertTrusted(event);
    return readStore();
  });

  ipcMain.handle('caliris:notifications:isSupported', (event) => {
    assertTrusted(event);
    return Notification.isSupported();
  });

  ipcMain.handle('caliris:notifications:show', (event, options = {}) => {
    assertTrusted(event);
    if (!Notification.isSupported()) return { shown: false, id: null };
    const id = typeof options.id === 'string' && options.id ? options.id : crypto.randomUUID();
    const iconPath = path.join(__dirname, 'icon.png');
    const note = new Notification({
      title: typeof options.title === 'string' && options.title.trim() ? options.title : runtime.name,
      body: typeof options.body === 'string' ? options.body : '',
      subtitle: typeof options.subtitle === 'string' ? options.subtitle : undefined,
      silent: Boolean(options.silent),
      icon: fs.existsSync(iconPath) ? iconPath : undefined,
    });
    note.on('click', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
      sendToMain('caliris:notification-click', { id });
    });
    note.show();
    return { shown: true, id };
  });

  ipcMain.handle('caliris:fs:userDataPath', (event) => {
    assertTrusted(event);
    const root = userDataFilesRoot();
    fs.mkdirSync(root, { recursive: true });
    return root;
  });

  ipcMain.handle('caliris:fs:exists', (event, filePath) => {
    assertTrusted(event);
    const target = resolveAuthorizedFsPath(filePath);
    return fs.existsSync(target);
  });

  ipcMain.handle('caliris:fs:readText', async (event, filePath) => {
    assertTrusted(event);
    const target = resolveAuthorizedFsPath(filePath);
    return fsp.readFile(target, 'utf8');
  });

  ipcMain.handle('caliris:fs:writeText', async (event, filePath, content) => {
    assertTrusted(event);
    const target = resolveAuthorizedFsPath(filePath);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.writeFile(target, String(content ?? ''), 'utf8');
    return true;
  });

  ipcMain.handle('caliris:fs:readBytes', async (event, filePath) => {
    assertTrusted(event);
    const target = resolveAuthorizedFsPath(filePath);
    const buf = await fsp.readFile(target);
    return new Uint8Array(buf);
  });

  ipcMain.handle('caliris:fs:writeBytes', async (event, filePath, data) => {
    assertTrusted(event);
    const target = resolveAuthorizedFsPath(filePath);
    let buf;
    if (Buffer.isBuffer(data) || ArrayBuffer.isView(data)) {
      buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    } else if (data instanceof ArrayBuffer) {
      buf = Buffer.from(data);
    } else if (Array.isArray(data)) {
      buf = Buffer.from(data);
    } else {
      throw new Error('Data must be a Uint8Array, ArrayBuffer, or byte array');
    }
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.writeFile(target, buf);
    return true;
  });

  ipcMain.handle('caliris:fs:remove', async (event, filePath) => {
    assertTrusted(event);
    const target = resolveAuthorizedFsPath(filePath);
    if (grantedDirs.has(target)) throw new Error('Cannot remove a granted directory root');
    await fsp.rm(target, { recursive: false, force: true });
    return true;
  });

  ipcMain.handle('caliris:fs:list', async (event, dirPath = '') => {
    assertTrusted(event);
    const target = resolveAuthorizedFsPath(dirPath ?? '', { allowRootDir: true });
    const entries = await fsp.readdir(target, { withFileTypes: true });
    const results = [];
    for (const entry of entries) {
      let size = 0;
      if (!entry.isDirectory()) {
        const st = await fsp.stat(path.join(target, entry.name)).catch(() => null);
        size = st ? st.size : 0;
      }
      results.push({ name: entry.name, isDirectory: entry.isDirectory(), size });
    }
    return results;
  });

  ipcMain.handle('caliris:tray:setTooltip', (event, tooltip) => {
    assertTrusted(event);
    if (!tray) return false;
    tray.setToolTip(String(tooltip ?? ''));
    return true;
  });

  ipcMain.handle('caliris:tray:setMenu', (event, items) => {
    assertTrusted(event);
    if (!tray) return false;
    tray.setContextMenu(Menu.buildFromTemplate(buildTrayMenuTemplate(items)));
    return true;
  });

  ipcMain.handle('caliris:app:setBadgeCount', (event, count) => {
    assertTrusted(event);
    const n = Math.max(0, Math.floor(Number(count) || 0));
    return app.setBadgeCount(n);
  });

  ipcMain.handle('caliris:window:setProgressBar', (event, progress) => {
    assertTrusted(event);
    const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
    if (!win || win.isDestroyed()) return false;
    const value = progress === null || progress === undefined ? -1 : Number(progress);
    win.setProgressBar(Number.isFinite(value) ? value : -1);
    return true;
  });

  ipcMain.handle('caliris:secureStore:isAvailable', (event) => {
    assertTrusted(event);
    return safeStorage.isEncryptionAvailable();
  });

  ipcMain.handle('caliris:secureStore:get', (event, key) => {
    assertTrusted(event);
    const safeKey = normalizeSecureKey(key);
    const store = readSecureStoreData();
    if (!Object.prototype.hasOwnProperty.call(store, safeKey)) return null;
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('OS secure storage encryption is not available in this environment.');
    }
    return safeStorage.decryptString(Buffer.from(store[safeKey], 'base64'));
  });

  ipcMain.handle('caliris:secureStore:set', (event, key, value) => {
    assertTrusted(event);
    const safeKey = normalizeSecureKey(key);
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('OS secure storage encryption is not available in this environment.');
    }
    const encrypted = safeStorage.encryptString(String(value ?? ''));
    const store = readSecureStoreData();
    store[safeKey] = encrypted.toString('base64');
    writeSecureStoreData(store);
    return true;
  });

  ipcMain.handle('caliris:secureStore:delete', (event, key) => {
    assertTrusted(event);
    const safeKey = normalizeSecureKey(key);
    const store = readSecureStoreData();
    if (!Object.prototype.hasOwnProperty.call(store, safeKey)) return false;
    delete store[safeKey];
    writeSecureStoreData(store);
    return true;
  });

  ipcMain.handle('caliris:secureStore:keys', (event) => {
    assertTrusted(event);
    return Object.keys(readSecureStoreData());
  });

  ipcMain.handle('caliris:secureStore:clear', (event) => {
    assertTrusted(event);
    writeSecureStoreData({});
    return true;
  });

  ipcMain.handle('caliris:db:query', (event, sql, params, dbName) => {
    assertTrusted(event);
    assertSafeSql(sql);
    const db = getDatabase(dbName);
    return executeStatement(db.prepare(sql), 'all', params);
  });

  ipcMain.handle('caliris:db:get', (event, sql, params, dbName) => {
    assertTrusted(event);
    assertSafeSql(sql);
    const db = getDatabase(dbName);
    return executeStatement(db.prepare(sql), 'get', params) ?? null;
  });

  ipcMain.handle('caliris:db:run', (event, sql, params, dbName) => {
    assertTrusted(event);
    assertSafeSql(sql);
    const db = getDatabase(dbName);
    return serializeRunResult(executeStatement(db.prepare(sql), 'run', params));
  });

  ipcMain.handle('caliris:db:exec', (event, sql, dbName) => {
    assertTrusted(event);
    assertSafeSql(sql);
    const db = getDatabase(dbName);
    db.exec(sql);
    return true;
  });

  ipcMain.handle('caliris:db:transaction', (event, statements, dbName) => {
    assertTrusted(event);
    if (!Array.isArray(statements)) {
      throw new Error('Transaction statements must be an array of { sql, params }.');
    }
    const db = getDatabase(dbName);
    db.exec('BEGIN IMMEDIATE');
    try {
      const results = [];
      for (const item of statements) {
        if (!item || typeof item !== 'object') {
          throw new Error('Each transaction item must be an object { sql, params }.');
        }
        assertSafeSql(item.sql);
        results.push(serializeRunResult(executeStatement(db.prepare(item.sql), 'run', item.params)));
      }
      db.exec('COMMIT');
      return results;
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch {}
      throw err;
    }
  });

  ipcMain.handle('caliris:db:tables', (event, dbName) => {
    assertTrusted(event);
    const db = getDatabase(dbName);
    const rows = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all();
    return rows.map((row) => row.name);
  });

  ipcMain.handle('caliris:db:migrate', (event, migrations, dbName) => {
    assertTrusted(event);
    return runDatabaseMigrations(migrations, dbName);
  });

  ipcMain.handle('caliris:menu:set', (event, items) => {
    assertTrusted(event);
    if (items === null) {
      setupDefaultMenu();
      return true;
    }
    if (!Array.isArray(items)) {
      throw new Error('Menu items must be an array or null.');
    }
    if (!items.length && process.platform !== 'darwin') {
      Menu.setApplicationMenu(null);
      return true;
    }
    Menu.setApplicationMenu(Menu.buildFromTemplate(buildAppMenuTemplate(items)));
    return true;
  });

  ipcMain.handle('caliris:theme:get', (event) => {
    assertTrusted(event);
    return getThemeState();
  });

  ipcMain.handle('caliris:theme:setSource', (event, source) => {
    assertTrusted(event);
    if (!['system', 'light', 'dark'].includes(source)) {
      throw new Error('Theme source must be "system", "light", or "dark".');
    }
    nativeTheme.themeSource = source;
    return getThemeState();
  });

  ipcMain.handle('caliris:power:preventDisplaySleep', (event, enabled) => {
    assertTrusted(event);
    if (Boolean(enabled)) {
      if (displaySleepBlockerId === null || !powerSaveBlocker.isStarted(displaySleepBlockerId)) {
        displaySleepBlockerId = powerSaveBlocker.start('prevent-display-sleep');
      }
      return true;
    }
    if (displaySleepBlockerId !== null && powerSaveBlocker.isStarted(displaySleepBlockerId)) {
      powerSaveBlocker.stop(displaySleepBlockerId);
      displaySleepBlockerId = null;
    }
    return false;
  });

  ipcMain.handle('caliris:shortcuts:register', (event, accelerator, id) => {
    assertTrusted(event);
    if (typeof accelerator !== 'string' || !accelerator.trim()) {
      throw new Error('Shortcut accelerator must be a non-empty string.');
    }
    if (registeredShortcuts.has(accelerator)) {
      try { globalShortcut.unregister(accelerator); } catch {}
      registeredShortcuts.delete(accelerator);
    }
    const shortcutId = typeof id === 'string' && id ? id : accelerator;
    const ok = globalShortcut.register(accelerator, () => {
      sendToMain('caliris:shortcuts:trigger', { accelerator, id: shortcutId });
    });
    if (ok) {
      registeredShortcuts.set(accelerator, shortcutId);
    }
    return ok;
  });

  ipcMain.handle('caliris:shortcuts:unregister', (event, accelerator) => {
    assertTrusted(event);
    if (typeof accelerator !== 'string' || !accelerator.trim()) return false;
    globalShortcut.unregister(accelerator);
    return registeredShortcuts.delete(accelerator);
  });

  ipcMain.handle('caliris:shortcuts:unregisterAll', (event) => {
    assertTrusted(event);
    globalShortcut.unregisterAll();
    registeredShortcuts.clear();
    return true;
  });

  ipcMain.handle('caliris:shortcuts:isRegistered', (event, accelerator) => {
    assertTrusted(event);
    if (typeof accelerator !== 'string' || !accelerator.trim()) return false;
    return globalShortcut.isRegistered(accelerator);
  });

  ipcMain.handle('caliris:updater:check', async (event) => {
    assertTrusted(event);
    return checkForUpdates();
  });

  ipcMain.handle('caliris:updater:download', async (event) => {
    assertTrusted(event);
    const updater = getAutoUpdater();
    if (!updater) return false;
    await updater.downloadUpdate();
    return true;
  });

  ipcMain.handle('caliris:updater:install', (event) => {
    assertTrusted(event);
    const updater = getAutoUpdater();
    if (!updater || !updateDownloaded) return false;
    isQuitting = true;
    updater.quitAndInstall();
    return true;
  });

  ipcMain.handle('caliris:updater:openDownload', async (event) => {
    assertTrusted(event);
    if (!latestUpdateInfo?.releaseUrl) return false;
    await shell.openExternal(latestUpdateInfo.releaseUrl);
    return true;
  });
}

function registerBackendTokenHook() {
  session.defaultSession.webRequest.onBeforeSendHeaders((details, callback) => {
    if (backendHost && backendToken && trustedWebContents.has(details.webContentsId)) {
      try {
        const u = new URL(details.url);
        if ((u.protocol === 'http:' || u.protocol === 'ws:') && u.host === backendHost) {
          details.requestHeaders['x-caliris-token'] = backendToken;
        }
      } catch {}
    }
    callback({ requestHeaders: details.requestHeaders });
  });
}

function closeSplashWindow() {
  clearTimeout(splashTimer);
  splashTimer = null;
  if (splashWindow && !splashWindow.isDestroyed()) {
    try { splashWindow.close(); } catch {}
  }
  splashWindow = null;
}

function showSplashWindow() {
  if (splashWindow && !splashWindow.isDestroyed()) return;
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) return;
  const s = runtime.splash && typeof runtime.splash === 'object' ? runtime.splash : {};
  const bg = s.backgroundColor || runtime.window?.backgroundColor || '#111418';
  const fg = s.color || '#eef2f6';
  const title = s.title || runtime.name;
  const message = s.message || `Starting ${runtime.name}…`;
  let iconDataUri = '';
  const iconPath = path.join(__dirname, 'icon.png');
  try {
    if (fs.existsSync(iconPath)) {
      const buf = fs.readFileSync(iconPath);
      if (buf.length <= 512 * 1024) {
        iconDataUri = `<img src="data:image/png;base64,${buf.toString('base64')}" alt="" style="width:52px;height:52px;border-radius:12px;margin-bottom:14px" />`;
      }
    }
  } catch {}
  const splash = new BrowserWindow({
    width: 360,
    height: 220,
    frame: false,
    resizable: false,
    center: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    backgroundColor: bg,
    show: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  splashWindow = splash;
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;background:${escapeHtml(bg)};color:${escapeHtml(fg)};font:14px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;-webkit-app-region:drag;user-select:none;padding:24px;text-align:center}
    .title{font-size:16px;font-weight:600;margin-bottom:8px}
    .msg{opacity:.72;font-size:13px;margin-bottom:16px}
    .spin{width:20px;height:20px;border:2px solid rgba(128,128,128,.3);border-top-color:currentColor;border-radius:50%;animation:s .75s linear infinite}
    @keyframes s{to{transform:rotate(360deg)}}
  </style></head><body>${iconDataUri}<div class="title">${escapeHtml(title)}</div><div class="msg">${escapeHtml(message)}</div><div class="spin"></div></body></html>`;
  splash.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch(() => {});
}

async function createWindow() {
  const w = runtime.window || {};
  const state = loadWindowState(w);
  const iconPath = path.join(__dirname, 'icon.png');
  const titleBarStyle = w.titleBarStyle || (w.titleBarOverlay && process.platform !== 'darwin' ? 'hidden' : undefined);
  const win = new BrowserWindow({
    title: w.title || runtime.name,
    width: state.width,
    height: state.height,
    x: state.x,
    y: state.y,
    minWidth: w.minWidth || 500,
    minHeight: w.minHeight || 360,
    maxWidth: w.maxWidth,
    maxHeight: w.maxHeight,
    resizable: w.resizable !== false,
    fullscreen: Boolean(w.fullscreen),
    frame: w.decorations !== false,
    titleBarStyle,
    titleBarOverlay: process.platform !== 'darwin' ? w.titleBarOverlay : undefined,
    backgroundColor: w.backgroundColor,
    vibrancy: process.platform === 'darwin' ? w.vibrancy : undefined,
    backgroundMaterial: process.platform === 'win32' ? w.backgroundMaterial : undefined,
    center: state.x === undefined ? w.center !== false : false,
    alwaysOnTop: Boolean(w.alwaysOnTop),
    show: false,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      allowRunningInsecureContent: false,
      navigateOnDragDrop: false,
    },
  });
  mainWindow = win;
  const mainWcId = win.webContents.id;
  trustedWebContents.add(mainWcId);
  win.on('closed', () => trustedWebContents.delete(mainWcId));

  let normalBounds = win.getBounds();
  let saveTimer = null;
  const scheduleSave = () => {
    if (!win.isMaximized() && !win.isMinimized() && !win.isFullScreen()) {
      normalBounds = win.getBounds();
    }
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => persistWindowState(win, normalBounds, w), 250);
  };
  win.on('resize', scheduleSave);
  win.on('move', scheduleSave);
  win.on('focus', () => sendToMain('caliris:window:focus', { focused: true }));
  win.on('blur', () => sendToMain('caliris:window:blur', { focused: false }));
  win.on('maximize', () => {
    scheduleSave();
    sendToMain('caliris:window:maximize-change', { maximized: true });
  });
  win.on('unmaximize', () => {
    scheduleSave();
    sendToMain('caliris:window:maximize-change', { maximized: false });
  });

  const revealMainWindow = () => {
    closeSplashWindow();
    if (win.isDestroyed()) return;
    if (state.isMaximized && !w.fullscreen) win.maximize();
    if (!win.isVisible()) win.show();
  };

  win.once('ready-to-show', revealMainWindow);

  win.on('close', (event) => {
    clearTimeout(saveTimer);
    closeSplashWindow();
    persistWindowState(win, normalBounds, w);
    if (runtime.tray?.enabled && runtime.tray?.hideOnClose && !isQuitting) {
      event.preventDefault();
      win.hide();
    }
  });

  attachWindowGuards(win, { allowPopups: Boolean(runtime.allowPopups), allowContextMenu: true });

  if (process.env.CALIRIS_OPEN_DEVTOOLS === '1') {
    win.webContents.openDevTools({ mode: 'detach' });
  }

  if (process.env.CALIRIS_SMOKE_TEST === '1') {
    win.webContents.once('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
      console.error(`CALIRIS_SMOKE_FAIL: failed to load ${validatedURL} (${errorCode}: ${errorDescription})`);
      isQuitting = true;
      app.exit(1);
    });
    win.webContents.on('did-finish-load', async () => {
      const currentUrl = win.webContents.getURL();
      if (!currentUrl || currentUrl.startsWith('data:')) return;
      try {
        const bridgeReady = await win.webContents.executeJavaScript('Boolean(window.caliris && window.caliris.isCaliris)');
        if (!bridgeReady) throw new Error('window.caliris bridge missing');
        console.log(`CALIRIS_SMOKE_OK:${JSON.stringify({ origin: appOrigin, hasBackend: Boolean(runtime.backend), title: win.getTitle() })}`);
        isQuitting = true;
        app.quit();
      } catch (smokeErr) {
        console.error(`CALIRIS_SMOKE_FAIL: ${smokeErr.message}`);
        isQuitting = true;
        app.exit(1);
      }
    });
  }

  if (runtime.backend && runtime.splash !== false) {
    const delayMs = typeof runtime.splash?.delayMs === 'number' ? runtime.splash.delayMs : 500;
    splashTimer = setTimeout(() => showSplashWindow(), delayMs);
  }

  try {
    if (runtime.backend) {
      const origin = await startBackend();
      setupBackendDevWatcher(resolveBackendDir());
      if (!runtime.devUrl) {
        appOrigin = origin;
        await win.loadURL(`${origin}/`);
      }
    }
    if (runtime.devUrl) {
      appOrigin = new URL(runtime.devUrl).origin;
      await win.loadURL(runtime.devUrl);
    } else if (!runtime.backend) {
      appOrigin = 'app://caliris';
      await win.loadURL('app://caliris/');
    }
    setTimeout(() => {
      if (!win.isDestroyed() && !win.isVisible()) revealMainWindow();
    }, 1500).unref();
  } catch (error) {
    closeSplashWindow();
    if (process.env.CALIRIS_SMOKE_TEST === '1') {
      console.error(`CALIRIS_SMOKE_FAIL: ${error.message}`);
      isQuitting = true;
      app.exit(1);
      return;
    }
    const logHint = runtime.backend ? `\n\nLog file: ${getBackendLogPath()}` : '';
    sendErrorPage(win, error.message, (error.details || '') + logHint);
    revealMainWindow();
  }
}

app.setName(runtime.name);
if (process.platform === 'win32' && runtime.identifier) {
  app.setAppUserModelId(runtime.identifier);
}

app.whenReady().then(async () => {
  if (process.platform === 'darwin' && fs.existsSync(path.join(__dirname, 'icon.png'))) {
    try { app.dock.setIcon(path.join(__dirname, 'icon.png')); } catch {}
  }
  if (!runtime.devUrl && !runtime.backend) {
    registerAppProtocol(path.join(__dirname, 'frontend'));
  }
  registerSecurityHandlers();
  registerBackendTokenHook();
  setupDefaultMenu();
  setupTray();
  registerIpc();

  if (Array.isArray(runtime.db?.migrations) && runtime.db.migrations.length) {
    runDatabaseMigrations(runtime.db.migrations, runtime.db.name || 'app');
  }
  if (isDevMode()) {
    try {
      fs.writeFileSync(
        path.join(__dirname, '.caliris-dev-state.json'),
        JSON.stringify({ databasesDir: path.join(app.getPath('userData'), 'caliris-databases') })
      );
    } catch {}
  }

  nativeTheme.on('updated', () => sendToMain('caliris:theme:change', getThemeState()));
  powerMonitor.on('suspend', () => sendToMain('caliris:power:suspend', {}));
  powerMonitor.on('resume', () => sendToMain('caliris:power:resume', {}));
  powerMonitor.on('lock-screen', () => sendToMain('caliris:power:lock', {}));
  powerMonitor.on('unlock-screen', () => sendToMain('caliris:power:unlock', {}));

  const userMainPath = path.join(__dirname, 'user-main.cjs');
  const buildUserContext = () => ({
    app,
    BrowserWindow,
    ipcMain,
    Menu,
    dialog,
    Tray,
    nativeImage,
    session,
    shell,
    mainWindow,
    runtime,
    windowRegistry,
  });
  if (runtime.hasUserMain && fs.existsSync(userMainPath)) {
    const loaded = require(userMainPath);
    userMainHooks = typeof loaded === 'function' ? { onReady: loaded } : (loaded || {});
    if (typeof userMainHooks.register === 'function') {
      await userMainHooks.register(buildUserContext());
    }
  }

  await createWindow();
  if (userMainHooks && typeof userMainHooks.onReady === 'function') {
    await userMainHooks.onReady(buildUserContext());
  }
  if (runtime.updater?.autoCheck) {
    checkForUpdates().catch(() => {});
  }
  app.on('activate', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
    } else if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !runtime.tray?.enabled) app.quit();
});
app.on('before-quit', () => {
  isQuitting = true;
  if (backendWatcher) {
    try { backendWatcher.close(); } catch {}
    backendWatcher = null;
  }
  stopBackend();
});
app.on('will-quit', () => {
  isQuitting = true;
  if (displaySleepBlockerId !== null && powerSaveBlocker.isStarted(displaySleepBlockerId)) {
    try { powerSaveBlocker.stop(displaySleepBlockerId); } catch {}
    displaySleepBlockerId = null;
  }
  try { globalShortcut.unregisterAll(); } catch {}
  registeredShortcuts.clear();
  closeAllDatabases();
  stopBackend();
  closeBackendLogStream();
});
process.on('SIGINT', () => { isQuitting = true; stopBackend(); app.quit(); });
process.on('SIGTERM', () => { isQuitting = true; stopBackend(); app.quit(); });
