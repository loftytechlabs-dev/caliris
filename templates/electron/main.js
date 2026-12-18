'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, shell, Tray } = require('electron');

const runtime = JSON.parse(fs.readFileSync(path.join(__dirname, 'mantis.runtime.json'), 'utf8'));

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

let mainWindow = null;
let staticServer = null;
let backendChild = null;
let tray = null;
let appOrigin = null;
let isQuitting = false;
let pendingDeepLink = extractDeepLinkFromArgv(process.argv);
let latestUpdateInfo = null;

function extractDeepLinkFromArgv(argv) {
  if (!runtime.protocol || !Array.isArray(argv)) return null;
  const prefix = `${runtime.protocol}://`;
  return argv.find((arg) => typeof arg === 'string' && arg.startsWith(prefix)) || null;
}

function handleDeepLink(url) {
  if (!url) return;
  pendingDeepLink = url;
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    mainWindow.webContents.send('mantis:open-url', url);
  }
}

if (runtime.singleInstance || runtime.protocol) {
  const locked = app.requestSingleInstanceLock();
  if (!locked) {
    app.quit();
    process.exit(0);
  }
  app.on('second-instance', (_event, argv) => {
    const deepLink = extractDeepLinkFromArgv(argv);
    if (deepLink) {
      handleDeepLink(deepLink);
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

function isAllowedOrigin(targetUrl) {
  if (!targetUrl || targetUrl === 'about:blank') return true;
  if (targetUrl.startsWith('data:') || targetUrl.startsWith('blob:')) return true;
  let parsed;
  try { parsed = new URL(targetUrl); } catch { return false; }
  if (!['http:', 'https:'].includes(parsed.protocol)) return false;
  if (appOrigin && parsed.origin === appOrigin) return true;
  if (runtime.devUrl) {
    try {
      if (parsed.origin === new URL(runtime.devUrl).origin) return true;
    } catch {}
  }
  return Array.isArray(runtime.allowedOrigins) && runtime.allowedOrigins.includes(parsed.origin);
}

function sendErrorPage(win, message) {
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${runtime.name}</title></head><body style="font:15px/1.6 system-ui;padding:2.5rem;background:#111;color:#eee"><h2>Unable to start ${runtime.name}</h2><p>${message.replace(/[<>&]/g, '')}</p></body></html>`;
  win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
}

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        const expectedHost = `127.0.0.1:${server.address().port}`;
        if (req.headers.host !== expectedHost) {
          res.writeHead(403, { 'Content-Type': 'text/plain' });
          res.end('Forbidden');
          return;
        }
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.writeHead(405, { 'Content-Type': 'text/plain' });
          res.end('Method Not Allowed');
          return;
        }
        const rawPath = (req.url || '/').split('?')[0];
        const decoded = decodeURIComponent(rawPath);
        if (decoded.includes('\0') || decoded.includes('\\')) {
          res.writeHead(400, { 'Content-Type': 'text/plain' });
          res.end('Bad Request');
          return;
        }
        const rel = decoded.replace(/^\/+/, '');
        const resolved = path.resolve(rootDir, rel);
        const rootReal = path.resolve(rootDir);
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
          target = path.join(rootDir, 'index.html');
          targetStat = await fsp.stat(target).catch(() => null);
        }
        if (!targetStat?.isFile()) {
          res.writeHead(404, { 'Content-Type': 'text/plain' });
          res.end('Not Found');
          return;
        }
        const ext = path.extname(target).toLowerCase();
        const body = await fsp.readFile(target);
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Content-Length': body.length,
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(req.method === 'HEAD' ? undefined : body);
      } catch {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Internal Error');
      }
    });
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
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

function stopBackend() {
  if (!backendChild) return;
  const child = backendChild;
  backendChild = null;
  if (!child.killed) {
    try { child.kill('SIGTERM'); } catch {}
    setTimeout(() => {
      if (!child.killed) {
        try { child.kill('SIGKILL'); } catch {}
      }
    }, 1500).unref();
  }
}

function storeFilePath() {
  return path.join(app.getPath('userData'), 'mantis-store.json');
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

async function checkForUpdates() {
  if (!runtime.updater) {
    return { configured: false, available: false, currentVersion: runtime.version };
  }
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
    currentVersion: runtime.version,
    latestVersion: latestVersion || runtime.version,
    releaseUrl: data.html_url || data.url || null,
    notes: data.body || data.notes || '',
  };
  if (available && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('mantis:update-available', latestUpdateInfo);
  }
  return latestUpdateInfo;
}

function setupDefaultMenu() {
  if (process.platform === 'darwin') {
    const template = [
      { role: 'appMenu' },
      { role: 'editMenu' },
      { role: 'windowMenu' },
    ];
    if (runtime.devMode || process.env.MANTIS_DEV_MODE === '1') {
      template.splice(2, 0, { role: 'viewMenu' });
    }
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  } else if (!runtime.devMode && process.env.MANTIS_DEV_MODE !== '1') {
    Menu.setApplicationMenu(null);
  }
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
  const toggleWindow = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isVisible()) {
      mainWindow.hide();
    } else {
      mainWindow.show();
      mainWindow.focus();
    }
  };
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: `Show / Hide ${runtime.name}`, click: toggleWindow },
    { type: 'separator' },
    { label: 'Quit', click: () => { isQuitting = true; app.quit(); } },
  ]));
  tray.on('click', toggleWindow);
}

function registerIpc() {
  const assertTrusted = (event) => {
    const frameUrl = event.senderFrame?.url || '';
    if (!isAllowedOrigin(frameUrl)) {
      throw new Error(`Blocked Mantis IPC from untrusted origin: ${frameUrl}`);
    }
  };

  ipcMain.handle('mantis:app:info', (event) => {
    assertTrusted(event);
    return {
      name: runtime.name,
      version: runtime.version,
      platform: process.platform,
      arch: process.arch,
    };
  });

  ipcMain.handle('mantis:app:getLaunchUrl', (event) => {
    assertTrusted(event);
    return pendingDeepLink;
  });

  ipcMain.handle('mantis:app:quit', (event) => {
    assertTrusted(event);
    isQuitting = true;
    app.quit();
  });

  ipcMain.handle('mantis:window:setTitle', (event, title) => {
    assertTrusted(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) win.setTitle(String(title));
  });

  ipcMain.handle('mantis:window:minimize', (event) => {
    assertTrusted(event);
    BrowserWindow.fromWebContents(event.sender)?.minimize();
  });

  ipcMain.handle('mantis:window:maximize', (event) => {
    assertTrusted(event);
    BrowserWindow.fromWebContents(event.sender)?.maximize();
  });

  ipcMain.handle('mantis:window:unmaximize', (event) => {
    assertTrusted(event);
    BrowserWindow.fromWebContents(event.sender)?.unmaximize();
  });

  ipcMain.handle('mantis:window:toggleMaximize', (event) => {
    assertTrusted(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  });

  ipcMain.handle('mantis:window:close', (event) => {
    assertTrusted(event);
    BrowserWindow.fromWebContents(event.sender)?.close();
  });

  ipcMain.handle('mantis:window:setFullscreen', (event, fullscreen) => {
    assertTrusted(event);
    BrowserWindow.fromWebContents(event.sender)?.setFullScreen(Boolean(fullscreen));
  });

  ipcMain.handle('mantis:dialog:openFile', async (event, options = {}) => {
    assertTrusted(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    const safeOpts = {
      title: typeof options.title === 'string' ? options.title : undefined,
      properties: Array.isArray(options.properties)
        ? options.properties.filter((p) => ['openFile', 'openDirectory', 'multiSelections', 'showHiddenFiles'].includes(p))
        : ['openFile'],
      filters: Array.isArray(options.filters) ? options.filters : undefined,
    };
    return dialog.showOpenDialog(win, safeOpts);
  });

  ipcMain.handle('mantis:dialog:saveFile', async (event, options = {}) => {
    assertTrusted(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    const safeOpts = {
      title: typeof options.title === 'string' ? options.title : undefined,
      defaultPath: typeof options.defaultPath === 'string' ? path.basename(options.defaultPath) : undefined,
      filters: Array.isArray(options.filters) ? options.filters : undefined,
    };
    return dialog.showSaveDialog(win, safeOpts);
  });

  ipcMain.handle('mantis:dialog:message', async (event, options = {}) => {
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

  ipcMain.handle('mantis:clipboard:readText', (event) => {
    assertTrusted(event);
    return clipboard.readText();
  });

  ipcMain.handle('mantis:clipboard:writeText', (event, text) => {
    assertTrusted(event);
    clipboard.writeText(String(text ?? ''));
  });

  ipcMain.handle('mantis:shell:openExternal', (event, targetUrl) => {
    assertTrusted(event);
    const parsed = new URL(String(targetUrl));
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new Error('Only http and https URLs can be opened externally');
    }
    return shell.openExternal(parsed.toString());
  });

  ipcMain.handle('mantis:store:get', async (event, key) => {
    assertTrusted(event);
    const data = await readStore();
    return Object.prototype.hasOwnProperty.call(data, String(key)) ? data[String(key)] : null;
  });

  ipcMain.handle('mantis:store:set', async (event, key, value) => {
    assertTrusted(event);
    const data = await readStore();
    data[String(key)] = value;
    await writeStore(data);
    return true;
  });

  ipcMain.handle('mantis:store:delete', async (event, key) => {
    assertTrusted(event);
    const data = await readStore();
    delete data[String(key)];
    await writeStore(data);
    return true;
  });

  ipcMain.handle('mantis:store:clear', async (event) => {
    assertTrusted(event);
    await writeStore({});
    return true;
  });

  ipcMain.handle('mantis:store:keys', async (event) => {
    assertTrusted(event);
    return Object.keys(await readStore());
  });

  ipcMain.handle('mantis:store:all', async (event) => {
    assertTrusted(event);
    return readStore();
  });

  ipcMain.handle('mantis:updater:check', async (event) => {
    assertTrusted(event);
    return checkForUpdates();
  });

  ipcMain.handle('mantis:updater:openDownload', async (event) => {
    assertTrusted(event);
    if (!latestUpdateInfo?.releaseUrl) return false;
    await shell.openExternal(latestUpdateInfo.releaseUrl);
    return true;
  });
}

async function createWindow() {
  const w = runtime.window || {};
  const iconPath = path.join(__dirname, 'icon.png');
  const win = new BrowserWindow({
    title: w.title || runtime.name,
    width: w.width || 1000,
    height: w.height || 700,
    minWidth: w.minWidth || 500,
    minHeight: w.minHeight || 360,
    maxWidth: w.maxWidth,
    maxHeight: w.maxHeight,
    resizable: w.resizable !== false,
    fullscreen: Boolean(w.fullscreen),
    frame: w.decorations !== false,
    center: w.center !== false,
    alwaysOnTop: Boolean(w.alwaysOnTop),
    show: false,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow = win;

  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) win.show();
  });
  setTimeout(() => {
    if (!win.isDestroyed() && !win.isVisible()) win.show();
  }, 1500).unref();

  win.on('close', (event) => {
    if (runtime.tray?.enabled && runtime.tray?.hideOnClose && !isQuitting) {
      event.preventDefault();
      win.hide();
    }
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedOrigin(url)) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (['http:', 'https:'].includes(parsed.protocol) && !isAllowedOrigin(url)) {
        shell.openExternal(parsed.toString());
      }
    } catch {}
    return { action: 'deny' };
  });

  if (process.env.MANTIS_OPEN_DEVTOOLS === '1') {
    win.webContents.openDevTools({ mode: 'detach' });
  }

  try {
    if (runtime.devUrl) {
      appOrigin = new URL(runtime.devUrl).origin;
      await win.loadURL(runtime.devUrl);
    } else if (runtime.backend) {
      const port = await getFreePort();
      const backendDir = path.join(__dirname, 'backend');
      const entryFile = path.join(backendDir, runtime.backend.entry);
      backendChild = spawn(process.execPath, [entryFile], {
        cwd: backendDir,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', HOST: '127.0.0.1', PORT: String(port) },
        stdio: ['ignore', 'inherit', 'inherit'],
      });
      await waitForPort(port, backendChild);
      appOrigin = `http://127.0.0.1:${port}`;
      await win.loadURL(`${appOrigin}/`);
    } else {
      staticServer = await startStaticServer(path.join(__dirname, 'frontend'));
      const { port } = staticServer.address();
      appOrigin = `http://127.0.0.1:${port}`;
      await win.loadURL(`${appOrigin}/`);
    }
  } catch (error) {
    sendErrorPage(win, error.message);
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
  setupDefaultMenu();
  setupTray();
  registerIpc();
  await createWindow();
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
  stopBackend();
});
app.on('will-quit', () => {
  isQuitting = true;
  stopBackend();
  if (staticServer) {
    try { staticServer.close(); } catch {}
    staticServer = null;
  }
});
process.on('SIGINT', () => { isQuitting = true; stopBackend(); app.quit(); });
process.on('SIGTERM', () => { isQuitting = true; stopBackend(); app.quit(); });
