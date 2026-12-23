'use strict';

const { watch: fsWatch, accessSync } = require('node:fs');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const Module = require('node:module');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { packager } = require('@electron/packager');
const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');
const esbuild = require('esbuild');
const png2icons = require('png2icons');
const { Resvg } = require('@resvg/resvg-js');
const { startMobileForwarder } = require('./mobile-server.cjs');

const SOURCE_EXTENSIONS = new Set([
  '.html', '.htm', '.css', '.js', '.mjs', '.cjs', '.json', '.svg', '.png',
  '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.avif', '.woff', '.woff2',
  '.ttf', '.otf', '.wasm', '.webmanifest', '.txt', '.xml', '.mp3', '.mp4', '.pdf',
]);

async function exists(file) {
  try { await fs.access(file); return true; } catch { return false; }
}

async function readJson(file, fallback = {}) {
  if (!(await exists(file))) return fallback;
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

function defineConfig(config) {
  return config;
}

const CONFIG_CANDIDATES = [
  'caliris.config.json',
  'caliris.config.ts',
  'caliris.config.mts',
  'caliris.config.mjs',
  'caliris.config.cjs',
  'caliris.config.js',
];

async function loadProjectConfig(project) {
  for (const fileName of CONFIG_CANDIDATES) {
    const configPath = path.join(project, fileName);
    if (!(await exists(configPath))) continue;
    if (fileName.endsWith('.json')) {
      const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
      if (!config || typeof config !== 'object' || Array.isArray(config)) {
        throw new Error(`${fileName} must export a JSON object`);
      }
      return { config, file: configPath, fileName };
    }
    const result = await esbuild.build({
      entryPoints: [configPath],
      bundle: true,
      write: false,
      format: 'cjs',
      platform: 'node',
      external: ['electron'],
      logLevel: 'silent',
      plugins: [
        {
          name: 'caliris-config-virtual',
          setup(buildApi) {
            buildApi.onResolve({ filter: /^caliris$/ }, () => ({
              path: 'caliris',
              namespace: 'caliris-virtual',
            }));
            buildApi.onLoad({ filter: /.*/, namespace: 'caliris-virtual' }, () => ({
              contents: 'module.exports = { defineConfig: function defineConfig(c) { return c; } };',
              loader: 'js',
            }));
          },
        },
      ],
    });
    const compiled = result.outputFiles[0].text;
    const mod = new Module(configPath, module);
    mod.filename = configPath;
    mod.paths = Module._nodeModulePaths(project);
    mod._compile(compiled, configPath);
    let loaded = mod.exports && mod.exports.__esModule && 'default' in mod.exports
      ? mod.exports.default
      : (mod.exports?.default ?? mod.exports);
    if (typeof loaded === 'function') {
      loaded = await loaded();
    }
    if (!loaded || typeof loaded !== 'object' || Array.isArray(loaded)) {
      throw new Error(`${fileName} must export a configuration object`);
    }
    return { config: loaded, file: configPath, fileName };
  }
  return { config: {}, file: null, fileName: null };
}

const WINDOWS_CMD_TOOLS = new Set(['npm', 'pnpm', 'yarn', 'npx']);

function resolveSpawn(command, args) {
  const useWindowsCmd = process.platform === 'win32' && WINDOWS_CMD_TOOLS.has(command);
  return {
    bin: useWindowsCmd ? (process.env.ComSpec || 'cmd.exe') : command,
    args: useWindowsCmd ? ['/d', '/c', `${command}.cmd`, ...args] : args,
  };
}

function run(command, args, cwd, env) {
  return new Promise((resolve, reject) => {
    const target = resolveSpawn(command, args);
    const options = { cwd, stdio: 'inherit', shell: false };
    if (env) options.env = { ...process.env, ...env };
    const child = spawn(target.bin, target.args, options);
    child.once('error', reject);
    child.once('close', (code) => code === 0 ? resolve() : reject(new Error(`${command} exited with code ${code}`)));
  });
}

function validateRelativePath(value, label) {
  if (typeof value !== 'string' || !value || path.isAbsolute(value) || /^[a-zA-Z]:[\\/]/.test(value) || value.split(/[\\/]/).includes('..')) {
    throw new Error(`${label} must be a path inside the project`);
  }
  return value;
}

async function assertInsideProject(project, file, label) {
  const [root, target] = await Promise.all([fs.realpath(project), fs.realpath(file)]);
  const relative = path.relative(root, target);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`${label} must stay inside the project (symlinks cannot point outside it)`);
  }
  return target;
}

async function findFrontend(project, config) {
  const candidates = config.frontendDist
    ? [validateRelativePath(config.frontendDist, 'frontendDist')]
    : ['dist', 'build', 'out', '.'];
  for (const candidate of candidates) {
    const directory = path.resolve(project, candidate);
    if (await exists(path.join(directory, 'index.html'))) {
      await assertInsideProject(project, directory, 'frontendDist');
      await assertInsideProject(project, path.join(directory, 'index.html'), 'index.html');
      return { directory, root: candidate === '.' };
    }
  }
  throw new Error('No index.html found. Set frontendDist in caliris.config.json for a custom build folder.');
}

function safeName(value) {
  const name = String(value).replace(/^@[^/]+\//, '').replace(/[^a-zA-Z0-9 -]/g, ' ').trim();
  return name || 'Caliris App';
}

function slug(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'app';
}

function platformFolder(platform = process.platform) {
  if (platform === 'darwin') return 'macos';
  if (platform === 'win32') return 'win32';
  return 'linux';
}

function normalizePlatform(input) {
  if (!input) return process.platform;
  const val = String(input).toLowerCase();
  if (val === 'macos' || val === 'mac' || val === 'darwin') return 'darwin';
  if (val === 'windows' || val === 'win' || val === 'win32') return 'win32';
  if (val === 'linux') return 'linux';
  throw new Error(`Unsupported platform: ${input}. Expected darwin (macos), win32 (windows), or linux.`);
}

function validateBuildTarget(platformInput, archInput) {
  const platform = normalizePlatform(platformInput);
  const arch = archInput ? String(archInput).toLowerCase() : process.arch;
  const allowedArchs = new Set(['x64', 'arm64', 'ia32', 'armv7l', 'universal']);
  if (!allowedArchs.has(arch)) {
    throw new Error(`Unsupported arch: ${arch}. Expected one of: x64, arm64, ia32, armv7l, universal.`);
  }
  if (arch === 'universal' && platform !== 'darwin') {
    throw new Error('universal architecture is only supported for macOS (darwin) builds');
  }
  return { platform, arch };
}

function getElectronBinary() {
  const bin = require('electron');
  if (typeof bin !== 'string' || !bin) throw new Error('Prebuilt Chromium runtime (electron) is not installed');
  return bin;
}

async function projectPackageManager(project, pkg) {
  const declared = pkg.packageManager?.split('@')[0];
  if (declared) {
    if (!['npm', 'pnpm', 'yarn', 'bun'].includes(declared)) throw new Error(`Unsupported package manager: ${declared}`);
    return declared;
  }
  if (await exists(path.join(project, 'pnpm-lock.yaml'))) return 'pnpm';
  if (await exists(path.join(project, 'yarn.lock'))) return 'yarn';
  if (await exists(path.join(project, 'bun.lockb')) || await exists(path.join(project, 'bun.lock'))) return 'bun';
  return 'npm';
}

async function ensureProjectDependencies(project, pkg, manager) {
  if (!(pkg.dependencies || pkg.devDependencies) || await exists(path.join(project, 'node_modules'))) return;
  const hasLock = manager === 'npm' && await exists(path.join(project, 'package-lock.json'));
  const args = manager === 'npm'
    ? [hasLock ? 'ci' : 'install']
    : manager === 'pnpm'
      ? ['install', ...(await exists(path.join(project, 'pnpm-lock.yaml')) ? ['--frozen-lockfile'] : [])]
      : ['install'];
  console.log(`Caliris: installing project dependencies with ${manager}`);
  await run(manager, args, project);
}

function validateBackendConfig(config) {
  if (config.backend === undefined || config.backend === false) return null;
  const explicit = config.backend;
  if (!explicit || typeof explicit !== 'object' || Array.isArray(explicit)) {
    throw new Error('backend must be an object with an entry file or command');
  }
  if (explicit.entry && explicit.command) {
    throw new Error('Specify either backend.entry or backend.command, not both');
  }
  if (!explicit.entry && !explicit.command) {
    throw new Error('backend.entry or backend.command is required');
  }
  if (explicit.entry) {
    validateRelativePath(explicit.entry, 'backend.entry');
  }
  if (explicit.command !== undefined) {
    const validStr = typeof explicit.command === 'string' && explicit.command.trim().length > 0;
    const validArr = Array.isArray(explicit.command)
      && explicit.command.length > 0
      && explicit.command.every((x) => typeof x === 'string' && x.trim().length > 0);
    if (!validStr && !validArr) {
      throw new Error('backend.command must be a non-empty string or array of strings');
    }
  }
  const assets = explicit.assets || ['public', 'views', 'dist', 'build', 'out'];
  if (!Array.isArray(assets) || !assets.every(x => typeof x === 'string')) {
    throw new Error('backend.assets must be an array of project paths');
  }
  assets.forEach(x => validateRelativePath(x, 'backend.assets item'));
  let port = null;
  if (explicit.port !== undefined) {
    if (!Number.isInteger(explicit.port) || explicit.port < 1 || explicit.port > 65535) {
      throw new Error('backend.port must be an integer between 1 and 65535');
    }
    port = explicit.port;
  }
  if (explicit.auth !== undefined && typeof explicit.auth !== 'boolean') {
    throw new Error('backend.auth must be a boolean');
  }
  if (explicit.watch !== undefined && typeof explicit.watch !== 'boolean') {
    throw new Error('backend.watch must be a boolean');
  }
  if (explicit.format !== undefined && !['cjs', 'esm'].includes(explicit.format)) {
    throw new Error('backend.format must be "cjs" or "esm"');
  }
  return {
    ...(explicit.entry ? { entry: explicit.entry } : {}),
    ...(explicit.command ? { command: explicit.command } : {}),
    assets,
    bundle: explicit.command ? false : explicit.bundle !== false,
    format: explicit.format || null,
    port,
    watch: explicit.watch !== false,
    auth: explicit.command ? false : explicit.auth !== false,
  };
}

async function detectBackend(project, config, pkg) {
  if (config.backend === false) return null;
  const explicit = validateBackendConfig(config);
  if (explicit?.command) {
    return {
      command: explicit.command,
      assets: explicit.assets,
      bundle: false,
      format: 'sidecar',
      watch: explicit.watch,
      port: explicit.port,
      auth: false,
    };
  }
  let entry = explicit?.entry;
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const hasServerFramework = Boolean(
    pkg.dependencies?.express ||
    pkg.dependencies?.fastify ||
    pkg.dependencies?.koa ||
    pkg.dependencies?.hono ||
    pkg.dependencies?.['@hono/node-server']
  );
  if (!entry && hasServerFramework) {
    for (const candidate of [pkg.main, 'server.js', 'server.mjs', 'server.ts', 'app.js', 'index.js']) {
      if (candidate && await exists(path.join(project, candidate))) { entry = candidate; break; }
    }
  }
  if (!entry && !explicit && deps.next && !(await exists(path.join(project, 'out', 'index.html')))) {
    if (await exists(path.join(project, '.next', 'standalone', 'server.js'))) {
      entry = '.next/standalone/server.js';
    }
  }
  if (!entry) return null;
  validateRelativePath(entry, 'backend.entry');
  if (!(await exists(path.join(project, entry)))) throw new Error(`Backend entry does not exist: ${entry}`);
  await assertInsideProject(project, path.join(project, entry), 'backend.entry');
  const assets = explicit?.assets || ['public', 'views', 'dist', 'build', 'out'];
  const inferredFormat = entry.endsWith('.mjs') || entry.endsWith('.mts') || pkg.type === 'module' ? 'esm' : 'cjs';
  return {
    entry,
    assets,
    bundle: explicit ? explicit.bundle : true,
    format: explicit?.format || inferredFormat,
    explicitFormat: Boolean(explicit?.format),
    watch: explicit ? explicit.watch : true,
    port: explicit ? explicit.port : null,
    auth: explicit ? explicit.auth : true,
  };
}

function detectFrameworkDev(pkg, manager) {
  if (!pkg.scripts?.dev) return null;
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  if (deps.next) return { devCommand: [manager, 'run', 'dev'], devUrl: 'http://localhost:3000' };
  if (deps.astro) return { devCommand: [manager, 'run', 'dev'], devUrl: 'http://localhost:4321' };
  if (deps.vite || deps['@sveltejs/kit'] || deps['@react-router/dev'] || deps['@remix-run/dev']) {
    return { devCommand: [manager, 'run', 'dev'], devUrl: 'http://localhost:5173' };
  }
  return null;
}

const TITLE_BAR_STYLES = new Set(['default', 'hidden', 'hiddenInset', 'customButtonsOnHover']);
const VIBRANCY_MODES = new Set([
  'appearance-based', 'titlebar', 'selection', 'menu', 'popover', 'sidebar',
  'header', 'sheet', 'window', 'hud', 'fullscreen-ui', 'tooltip', 'content',
  'under-window', 'under-page',
]);
const BACKGROUND_MATERIALS = new Set(['auto', 'none', 'mica', 'acrylic', 'tabbed']);
const TRAY_ACTIONS = new Set(['toggle', 'show', 'hide', 'quit', 'event']);

function validateWindowConfig(raw, defaultTitle) {
  if (raw === undefined) return { title: defaultTitle, width: 1000, height: 700, minWidth: 500, minHeight: 360 };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('window must be an object');
  const win = { title: defaultTitle, width: 1000, height: 700, minWidth: 500, minHeight: 360 };
  if (raw.title !== undefined) {
    if (typeof raw.title !== 'string' || !raw.title.trim()) throw new Error('window.title must be a non-empty string');
    win.title = raw.title;
  }
  for (const key of ['width', 'height', 'minWidth', 'minHeight', 'maxWidth', 'maxHeight']) {
    if (raw[key] !== undefined) {
      if (!Number.isInteger(raw[key]) || raw[key] <= 0) throw new Error(`window.${key} must be a positive integer`);
      win[key] = raw[key];
    }
  }
  for (const key of ['resizable', 'fullscreen', 'decorations', 'center', 'alwaysOnTop', 'rememberState']) {
    if (raw[key] !== undefined) {
      if (typeof raw[key] !== 'boolean') throw new Error(`window.${key} must be a boolean`);
      win[key] = raw[key];
    }
  }
  if (raw.backgroundColor !== undefined) {
    if (typeof raw.backgroundColor !== 'string' || !raw.backgroundColor.trim()) {
      throw new Error('window.backgroundColor must be a non-empty color string');
    }
    win.backgroundColor = raw.backgroundColor.trim();
  }
  if (raw.titleBarStyle !== undefined) {
    if (!TITLE_BAR_STYLES.has(raw.titleBarStyle)) {
      throw new Error(`window.titleBarStyle must be one of: ${[...TITLE_BAR_STYLES].join(', ')}`);
    }
    win.titleBarStyle = raw.titleBarStyle;
  }
  if (raw.titleBarOverlay !== undefined) {
    if (typeof raw.titleBarOverlay === 'boolean') {
      win.titleBarOverlay = raw.titleBarOverlay;
    } else if (raw.titleBarOverlay && typeof raw.titleBarOverlay === 'object' && !Array.isArray(raw.titleBarOverlay)) {
      const overlay = {};
      if (raw.titleBarOverlay.color !== undefined) {
        if (typeof raw.titleBarOverlay.color !== 'string') throw new Error('window.titleBarOverlay.color must be a string');
        overlay.color = raw.titleBarOverlay.color;
      }
      if (raw.titleBarOverlay.symbolColor !== undefined) {
        if (typeof raw.titleBarOverlay.symbolColor !== 'string') throw new Error('window.titleBarOverlay.symbolColor must be a string');
        overlay.symbolColor = raw.titleBarOverlay.symbolColor;
      }
      if (raw.titleBarOverlay.height !== undefined) {
        if (!Number.isInteger(raw.titleBarOverlay.height) || raw.titleBarOverlay.height <= 0) {
          throw new Error('window.titleBarOverlay.height must be a positive integer');
        }
        overlay.height = raw.titleBarOverlay.height;
      }
      win.titleBarOverlay = overlay;
    } else {
      throw new Error('window.titleBarOverlay must be a boolean or an object');
    }
  }
  if (raw.vibrancy !== undefined) {
    if (!VIBRANCY_MODES.has(raw.vibrancy)) {
      throw new Error(`window.vibrancy must be a valid macOS vibrancy mode`);
    }
    win.vibrancy = raw.vibrancy;
  }
  if (raw.backgroundMaterial !== undefined) {
    if (!BACKGROUND_MATERIALS.has(raw.backgroundMaterial)) {
      throw new Error(`window.backgroundMaterial must be one of: ${[...BACKGROUND_MATERIALS].join(', ')}`);
    }
    win.backgroundMaterial = raw.backgroundMaterial;
  }
  return win;
}

function validateSplashConfig(raw) {
  if (raw === undefined) return undefined;
  if (typeof raw === 'boolean') return raw ? {} : false;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('splash must be a boolean or an object');
  const out = {};
  for (const key of ['title', 'message', 'backgroundColor', 'color']) {
    if (raw[key] !== undefined) {
      if (typeof raw[key] !== 'string') throw new Error(`splash.${key} must be a string`);
      out[key] = raw[key];
    }
  }
  if (raw.delayMs !== undefined) {
    if (!Number.isInteger(raw.delayMs) || raw.delayMs < 0) throw new Error('splash.delayMs must be a non-negative integer');
    out.delayMs = raw.delayMs;
  }
  return out;
}

function validateAllowedOrigins(raw) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || !raw.every(x => typeof x === 'string')) {
    throw new Error('allowedOrigins must be an array of http/https origin URLs');
  }
  return raw.map((entry) => {
    let parsed;
    try { parsed = new URL(entry); } catch { throw new Error(`Invalid allowedOrigins URL: ${entry}`); }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new Error(`allowedOrigins must use http or https: ${entry}`);
    }
    return parsed.origin;
  });
}

function validateTrayConfig(raw, defaultTitle) {
  if (!raw) return null;
  if (raw === true) return { enabled: true, tooltip: defaultTitle, hideOnClose: true, icon: null };
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('tray must be true or an object');
  if (raw.icon !== undefined) validateRelativePath(raw.icon, 'tray.icon');
  if (raw.tooltip !== undefined && typeof raw.tooltip !== 'string') throw new Error('tray.tooltip must be a string');
  if (raw.hideOnClose !== undefined && typeof raw.hideOnClose !== 'boolean') throw new Error('tray.hideOnClose must be a boolean');
  let menu;
  if (raw.menu !== undefined) {
    if (!Array.isArray(raw.menu)) throw new Error('tray.menu must be an array');
    menu = raw.menu.map((item, idx) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new Error(`tray.menu[${idx}] must be an object`);
      }
      if (item.type === 'separator') return { type: 'separator' };
      if (typeof item.label !== 'string' || !item.label.trim()) {
        throw new Error(`tray.menu[${idx}].label must be a non-empty string`);
      }
      const action = item.action || 'event';
      if (!TRAY_ACTIONS.has(action)) {
        throw new Error(`tray.menu[${idx}].action must be one of: ${[...TRAY_ACTIONS].join(', ')}`);
      }
      const out = { label: item.label, action };
      if (item.id !== undefined) {
        if (typeof item.id !== 'string' || !item.id.trim()) throw new Error(`tray.menu[${idx}].id must be a non-empty string`);
        out.id = item.id;
      }
      if (item.accelerator !== undefined) {
        if (typeof item.accelerator !== 'string') throw new Error(`tray.menu[${idx}].accelerator must be a string`);
        out.accelerator = item.accelerator;
      }
      return out;
    });
  }
  return {
    enabled: true,
    tooltip: raw.tooltip || defaultTitle,
    hideOnClose: raw.hideOnClose !== false,
    icon: raw.icon || null,
    ...(menu ? { menu } : {}),
  };
}

function validateProtocol(raw) {
  if (raw === undefined) return null;
  if (typeof raw !== 'string' || !/^[a-z][a-z0-9+.-]*$/.test(raw)) {
    throw new Error('protocol must be a lowercase URI scheme such as "myapp"');
  }
  return raw;
}

const FILE_ASSOCIATION_ROLES = new Set(['Editor', 'Viewer', 'Shell', 'None']);

function validateFileAssociations(raw) {
  if (raw === undefined) return null;
  if (!Array.isArray(raw)) throw new Error('fileAssociations must be an array');
  if (!raw.length) return null;
  return raw.map((item, idx) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`fileAssociations[${idx}] must be an object`);
    }
    const rawExts = Array.isArray(item.ext) ? item.ext : [item.ext];
    const exts = rawExts
      .map((ext) => (typeof ext === 'string' ? ext.trim().replace(/^\./, '').toLowerCase() : ''))
      .filter(Boolean);
    if (!exts.length || exts.some((e) => !/^[a-z0-9][a-z0-9-]{0,31}$/.test(e))) {
      throw new Error(`fileAssociations[${idx}].ext must be a valid file extension or array of extensions`);
    }
    const role = item.role || 'Editor';
    if (!FILE_ASSOCIATION_ROLES.has(role)) {
      throw new Error(`fileAssociations[${idx}].role must be one of: ${[...FILE_ASSOCIATION_ROLES].join(', ')}`);
    }
    const name = typeof item.name === 'string' && item.name.trim()
      ? item.name.trim()
      : `${exts[0].toUpperCase()} File`;
    return { ext: exts, name, role };
  });
}

const APP_MENU_ACTIONS = new Set(['quit', 'reload', 'devtools', 'toggleFullscreen', 'minimize', 'close', 'event']);
const APP_MENU_TYPES = new Set(['normal', 'separator', 'checkbox', 'radio', 'submenu']);

function validateAppMenuItems(items, pathLabel = 'menu') {
  if (!Array.isArray(items)) throw new Error(`${pathLabel} must be an array`);
  return items.map((item, idx) => {
    const labelPath = `${pathLabel}[${idx}]`;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`${labelPath} must be an object`);
    }
    if (item.type === 'separator') return { type: 'separator' };
    if (item.type !== undefined && !APP_MENU_TYPES.has(item.type)) {
      throw new Error(`${labelPath}.type must be one of: ${[...APP_MENU_TYPES].join(', ')}`);
    }
    if (item.action !== undefined && !APP_MENU_ACTIONS.has(item.action)) {
      throw new Error(`${labelPath}.action must be one of: ${[...APP_MENU_ACTIONS].join(', ')}`);
    }
    if (item.role !== undefined && (typeof item.role !== 'string' || !item.role.trim())) {
      throw new Error(`${labelPath}.role must be a non-empty string`);
    }
    if (!item.role && (typeof item.label !== 'string' || !item.label.trim())) {
      throw new Error(`${labelPath}.label must be a non-empty string`);
    }
    const out = {};
    if (item.type) out.type = item.type;
    if (item.role) out.role = item.role;
    if (item.label) out.label = item.label;
    if (item.id !== undefined) out.id = String(item.id);
    if (item.accelerator !== undefined) out.accelerator = String(item.accelerator);
    if (item.enabled !== undefined) out.enabled = Boolean(item.enabled);
    if (item.checked !== undefined) out.checked = Boolean(item.checked);
    if (item.action) out.action = item.action;
    if (item.submenu !== undefined) {
      out.submenu = validateAppMenuItems(item.submenu, `${labelPath}.submenu`);
    }
    return out;
  });
}

function validateAppMenu(raw) {
  if (raw === undefined) return null;
  const parsed = validateAppMenuItems(raw, 'menu');
  return parsed.length ? parsed : null;
}

function validateDbConfig(raw) {
  if (raw === undefined) return null;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('db must be an object');
  }
  if (raw.name !== undefined) {
    if (typeof raw.name !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(raw.name)) {
      throw new Error('db.name must match /^[a-zA-Z0-9_-]{1,64}$/');
    }
  }
  if (raw.migrationsDir !== undefined) {
    validateRelativePath(raw.migrationsDir, 'db.migrationsDir');
  }
  return {
    name: raw.name || 'app',
    ...(raw.migrationsDir ? { migrationsDir: raw.migrationsDir } : {}),
  };
}

async function loadDbMigrations(project, dbConfig) {
  const dirRel = dbConfig?.migrationsDir || 'migrations';
  const dirAbs = path.join(project, dirRel);
  const existsDir = await exists(dirAbs);
  if (!existsDir) {
    if (dbConfig?.migrationsDir) {
      throw new Error(`db.migrationsDir does not exist: ${dbConfig.migrationsDir}`);
    }
    return dbConfig ? { name: dbConfig.name, migrations: [] } : null;
  }
  await assertInsideProject(project, dirAbs, 'db.migrationsDir');
  const entries = (await fs.readdir(dirAbs)).filter((f) => f.endsWith('.sql')).sort();
  if (!entries.length && !dbConfig?.migrationsDir) {
    return dbConfig ? { name: dbConfig.name, migrations: [] } : null;
  }
  const seen = new Set();
  const migrations = [];
  for (const fileName of entries) {
    const match = /^(\d+)[_-]?([a-zA-Z0-9._-]+)?\.sql$/.exec(fileName);
    if (!match) {
      throw new Error(`Migration filename must start with a positive version number (e.g. 001_init.sql): ${fileName}`);
    }
    const version = Number(match[1]);
    if (!Number.isSafeInteger(version) || version < 1) {
      throw new Error(`Migration version must be >= 1 in ${fileName}`);
    }
    if (seen.has(version)) {
      throw new Error(`Duplicate migration version ${version} in ${fileName}`);
    }
    seen.add(version);
    const sql = await fs.readFile(path.join(dirAbs, fileName), 'utf8');
    if (!sql.trim()) {
      throw new Error(`Migration file cannot be empty: ${fileName}`);
    }
    migrations.push({
      version,
      name: match[2] || fileName,
      sql,
    });
  }
  migrations.sort((a, b) => a.version - b.version);
  return {
    name: dbConfig?.name || 'app',
    migrations,
  };
}

function validateUpdaterConfig(raw) {
  if (!raw) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('updater must be an object');
  if (raw.github !== undefined) {
    if (typeof raw.github !== 'string' || !/^[^/\s]+\/[^/\s]+$/.test(raw.github)) {
      throw new Error('updater.github must be in "owner/repo" format');
    }
  } else if (raw.url !== undefined) {
    let parsed;
    try { parsed = new URL(raw.url); } catch { throw new Error(`Invalid updater.url: ${raw.url}`); }
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('updater.url must use http or https');
  } else {
    throw new Error('updater requires either "github" ("owner/repo") or "url"');
  }
  if (raw.autoDownload !== undefined && typeof raw.autoDownload !== 'boolean') {
    throw new Error('updater.autoDownload must be a boolean');
  }
  if (raw.autoInstallOnAppQuit !== undefined && typeof raw.autoInstallOnAppQuit !== 'boolean') {
    throw new Error('updater.autoInstallOnAppQuit must be a boolean');
  }
  return {
    github: raw.github || null,
    url: raw.url || null,
    autoCheck: raw.autoCheck !== false,
    ...(raw.autoDownload !== undefined ? { autoDownload: raw.autoDownload } : {}),
    ...(raw.autoInstallOnAppQuit !== undefined ? { autoInstallOnAppQuit: raw.autoInstallOnAppQuit } : {}),
  };
}

const ALLOWED_PERMISSIONS = new Set([
  'clipboard-read',
  'clipboard-sanitized-write',
  'media',
  'display-capture',
  'mediaKeySystem',
  'geolocation',
  'notifications',
  'midi',
  'midiSysex',
  'pointerLock',
  'fullscreen',
  'openExternal',
  'idle-detection',
  'window-management',
  'local-fonts',
  'storage-access',
]);

function validatePermissionsConfig(raw) {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || !raw.every((x) => typeof x === 'string')) {
    throw new Error('permissions must be an array of permission names');
  }
  const normalized = [];
  for (const perm of raw) {
    if (!ALLOWED_PERMISSIONS.has(perm)) {
      throw new Error(`Unsupported permission "${perm}". Allowed: ${[...ALLOWED_PERMISSIONS].join(', ')}`);
    }
    if (!normalized.includes(perm)) normalized.push(perm);
  }
  return normalized;
}

function validateLocalesConfig(raw) {
  if (raw === undefined) return ['en'];
  if (raw === '*') return '*';
  if (!Array.isArray(raw) || !raw.length || !raw.every((x) => typeof x === 'string' && x.trim())) {
    throw new Error('locales must be "*" or a non-empty array of locale codes (e.g. ["en", "es"])');
  }
  const normalized = raw.map((x) => x.trim());
  return normalized.includes('*') ? '*' : normalized;
}

function validateElectronConfig(raw) {
  if (raw === undefined) return null;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('electron must be an object with optional main/preload paths');
  }
  const out = {};
  if (raw.main !== undefined) {
    validateRelativePath(raw.main, 'electron.main');
    out.main = raw.main;
  }
  if (raw.preload !== undefined) {
    validateRelativePath(raw.preload, 'electron.preload');
    out.preload = raw.preload;
  }
  return out.main || out.preload ? out : null;
}

function validateSigningConfig(raw) {
  if (raw === undefined || raw === false) return null;
  if (raw === true) return { enabled: true };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('signing must be a boolean or an object');
  }
  const out = { enabled: raw.enabled !== false };
  if (raw.identity !== undefined) {
    if (typeof raw.identity !== 'string' || !raw.identity.trim()) throw new Error('signing.identity must be a non-empty string');
    out.identity = raw.identity.trim();
  }
  if (raw.entitlements !== undefined) {
    validateRelativePath(raw.entitlements, 'signing.entitlements');
    out.entitlements = raw.entitlements;
  }
  if (raw.hardenedRuntime !== undefined) {
    if (typeof raw.hardenedRuntime !== 'boolean') throw new Error('signing.hardenedRuntime must be a boolean');
    out.hardenedRuntime = raw.hardenedRuntime;
  }
  return out;
}

async function copyDirectoryFiltered(source, destination, rootFilter) {
  const blocked = new Set(['node_modules', '.git', '.caliris', 'caliris-dist', 'coverage']);
  const options = {
    recursive: true,
    filter: async (file) => {
      if (file === source) return true;
      const base = path.basename(file);
      if (base.startsWith('.') || blocked.has(base)) return false;
      const stat = await fs.lstat(file);
      if (stat.isSymbolicLink()) return false;
      return !rootFilter || stat.isDirectory() || SOURCE_EXTENSIONS.has(path.extname(base).toLowerCase());
    },
  };
  if (rootFilter) {
    await fs.mkdir(destination, { recursive: true });
    for (const entry of await fs.readdir(source)) {
      await fs.cp(path.join(source, entry), path.join(destination, entry), options);
    }
  } else {
    await fs.cp(source, destination, options);
  }
}

async function findNativeAddonPackages(nodeModulesDir) {
  const nativePkgs = new Set();
  if (!(await exists(nodeModulesDir))) return nativePkgs;
  async function walk(dir, pkgName) {
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (entry.name === '.bin') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        const nextPkg = pkgName || (entry.name.startsWith('@') ? null : entry.name);
        if (!pkgName && entry.name.startsWith('@')) {
          const scoped = await fs.readdir(full, { withFileTypes: true }).catch(() => []);
          for (const sub of scoped) {
            if (sub.isDirectory()) await walk(path.join(full, sub.name), `${entry.name}/${sub.name}`);
          }
        } else {
          await walk(full, nextPkg);
        }
      } else if (entry.name.endsWith('.node') && pkgName) {
        nativePkgs.add(pkgName);
      }
    }
  }
  await walk(nodeModulesDir, null);
  return nativePkgs;
}

async function copyFullBackend(project, destination, backend) {
  const blocked = new Set(['node_modules', '.git', '.caliris', 'caliris-dist', 'coverage', '__pycache__']);
  await fs.mkdir(destination, { recursive: true });
  for (const entry of await fs.readdir(project)) {
    if (entry.startsWith('.') || blocked.has(entry)) continue;
    const src = path.join(project, entry);
    const stat = await fs.lstat(src);
    if (stat.isSymbolicLink()) continue;
    await copyDirectoryFiltered(src, path.join(destination, entry), false);
  }
  for (const asset of backend.assets) {
    const source = path.join(project, asset);
    if (await exists(source)) {
      await assertInsideProject(project, source, 'backend.assets item');
      await copyDirectoryFiltered(source, path.join(destination, asset), false);
    }
  }
  const nodeModules = path.join(project, 'node_modules');
  if (!backend.command && await exists(nodeModules)) {
    await fs.cp(nodeModules, path.join(destination, 'node_modules'), {
      recursive: true,
      dereference: true,
      filter: (file) => path.basename(file) !== '.bin',
    });
  }
  return backend.entry || null;
}

function backendEsbuildOptions(project, backend, format, outfile, nativePkgs, plugins) {
  return {
    entryPoints: [path.join(project, backend.entry)],
    bundle: true,
    platform: 'node',
    format,
    outfile,
    external: ['electron', ...nativePkgs],
    logLevel: 'silent',
    ...(format === 'esm'
      ? {
          banner: {
            js: 'import { createRequire as __calirisCreateRequire } from "node:module"; const require = __calirisCreateRequire(import.meta.url);',
          },
        }
      : {}),
    ...(plugins ? { plugins } : {}),
  };
}

async function prepareBackend(project, destination, backend) {
  await fs.mkdir(destination, { recursive: true });
  if (backend.command) {
    await copyFullBackend(project, destination, backend);
    return null;
  }
  const nodeModules = path.join(project, 'node_modules');
  const nativePkgs = await findNativeAddonPackages(nodeModules);
  const templateDir = path.join(__dirname, '..', 'templates', 'electron');

  const copyGuardIfNeeded = async () => {
    if (backend.auth !== false) {
      await fs.copyFile(path.join(templateDir, 'caliris-guard.cjs'), path.join(destination, 'caliris-guard.cjs'));
    }
  };

  if (!backend.bundle) {
    const entry = await copyFullBackend(project, destination, backend);
    await copyGuardIfNeeded();
    return entry;
  }

  let usedFormat = backend.format === 'esm' ? 'esm' : 'cjs';
  let outFileName = usedFormat === 'esm' ? 'caliris-server.mjs' : 'caliris-server.cjs';
  let outBundle = path.join(destination, outFileName);
  try {
    await esbuild.build(backendEsbuildOptions(project, backend, usedFormat, outBundle, nativePkgs));
  } catch (err) {
    if (usedFormat === 'cjs' && !backend.explicitFormat) {
      try {
        usedFormat = 'esm';
        outFileName = 'caliris-server.mjs';
        outBundle = path.join(destination, outFileName);
        await esbuild.build(backendEsbuildOptions(project, backend, 'esm', outBundle, nativePkgs));
      } catch (esmErr) {
        await fs.rm(path.join(destination, 'caliris-server.cjs'), { force: true });
        await fs.rm(outBundle, { force: true });
        console.warn(`Caliris: esbuild backend bundling failed (${esmErr.message}); copying backend files directly`);
        const entry = await copyFullBackend(project, destination, backend);
        await copyGuardIfNeeded();
        return entry;
      }
    } else {
      console.warn(`Caliris: esbuild backend bundling failed (${err.message}); copying backend files directly`);
      const entry = await copyFullBackend(project, destination, backend);
      await copyGuardIfNeeded();
      return entry;
    }
  }

  for (const asset of backend.assets) {
    const source = path.join(project, asset);
    if (await exists(source)) {
      await assertInsideProject(project, source, 'backend.assets item');
      await copyDirectoryFiltered(source, path.join(destination, asset), false);
    }
  }
  if (await exists(path.join(project, 'package.json'))) {
    await fs.copyFile(path.join(project, 'package.json'), path.join(destination, 'package.json'));
  }
  for (const pkgName of nativePkgs) {
    const srcPkg = path.join(nodeModules, pkgName);
    if (await exists(srcPkg)) {
      await fs.cp(srcPkg, path.join(destination, 'node_modules', pkgName), { recursive: true, dereference: true });
    }
  }
  await copyGuardIfNeeded();
  return outFileName;
}

async function renderPngBuffer(project, filePath, label) {
  const resolved = path.resolve(project, validateRelativePath(filePath, label));
  await assertInsideProject(project, resolved, label);
  const ext = path.extname(resolved).toLowerCase();
  if (ext === '.png') return fs.readFile(resolved);
  if (ext === '.svg') {
    const svg = await fs.readFile(resolved, 'utf8');
    const rendered = new Resvg(svg, { fitTo: { mode: 'width', value: 1024 } }).render();
    return Buffer.from(rendered.asPng());
  }
  throw new Error(`${label} must be a .png or .svg file`);
}

async function writeIcons(project, generated, iconPathConfig, trayIconConfig) {
  const defaultsDir = path.resolve(__dirname, '..', 'assets', 'default-icons');
  if (!iconPathConfig) {
    await Promise.all([
      fs.copyFile(path.join(defaultsDir, 'icon.png'), path.join(generated, 'icon.png')),
      fs.copyFile(path.join(defaultsDir, 'icon.icns'), path.join(generated, 'icon.icns')),
      fs.copyFile(path.join(defaultsDir, 'icon.ico'), path.join(generated, 'icon.ico')),
    ]);
  } else {
    const pngBuffer = await renderPngBuffer(project, iconPathConfig, 'icon');
    await fs.writeFile(path.join(generated, 'icon.png'), pngBuffer);
    const icns = png2icons.createICNS(pngBuffer, png2icons.BILINEAR, 0);
    const ico = png2icons.createICO(pngBuffer, png2icons.BILINEAR, 0, false);
    if (icns) await fs.writeFile(path.join(generated, 'icon.icns'), icns);
    else await fs.copyFile(path.join(defaultsDir, 'icon.icns'), path.join(generated, 'icon.icns'));
    if (ico) await fs.writeFile(path.join(generated, 'icon.ico'), ico);
    else await fs.copyFile(path.join(defaultsDir, 'icon.ico'), path.join(generated, 'icon.ico'));
  }
  if (trayIconConfig) {
    const trayPng = await renderPngBuffer(project, trayIconConfig, 'tray.icon');
    await fs.writeFile(path.join(generated, 'tray-icon.png'), trayPng);
  }
}

async function writeGenerated(project, name, version, identifier, frontend, backend, options = {}) {
  const generated = path.join(project, '.caliris', 'generated');
  await fs.rm(generated, { recursive: true, force: true });
  await fs.mkdir(generated, { recursive: true });

  if (frontend) {
    await copyDirectoryFiltered(frontend.directory, path.join(generated, 'frontend'), frontend.root);
  } else {
    await fs.mkdir(path.join(generated, 'frontend'), { recursive: true });
    await fs.writeFile(
      path.join(generated, 'frontend', 'index.html'),
      '<!doctype html><html><head><meta charset="utf-8"><title>Starting app</title></head><body style="font:16px system-ui;padding:2rem">Starting your app…</body></html>'
    );
  }

  let bundledEntry = null;
  if (backend) {
    const label = backend.command
      ? `sidecar (${Array.isArray(backend.command) ? backend.command.join(' ') : backend.command})`
      : `Node server from ${backend.entry}`;
    console.log(`Caliris: preparing ${label}`);
    bundledEntry = await prepareBackend(project, path.join(generated, 'backend'), backend);
  }

  const runtimeConfig = {
    name,
    version,
    identifier,
    window: options.window || { title: name, width: 1000, height: 700, minWidth: 500, minHeight: 360 },
    allowedOrigins: options.allowedOrigins || [],
    ...(options.allowPopups ? { allowPopups: true } : {}),
    ...(options.permissions !== undefined ? { permissions: options.permissions } : {}),
    ...(options.electron?.main ? { hasUserMain: true } : {}),
    tray: options.tray || null,
    singleInstance: Boolean(options.singleInstance),
    protocol: options.protocol || null,
    ...(options.fileAssociations?.length ? { fileAssociations: options.fileAssociations } : {}),
    ...(options.menu?.length ? { menu: options.menu } : {}),
    ...(options.db ? { db: options.db } : {}),
    updater: options.updater || null,
    ...(options.splash !== undefined ? { splash: options.splash } : {}),
    devUrl: options.devUrl || null,
    devMode: Boolean(options.devMode),
    backend: backend
      ? (backend.command
          ? {
              command: backend.command,
              ...(backend.port ? { port: backend.port } : {}),
            }
          : {
              entry: bundledEntry,
              ...(backend.port ? { port: backend.port } : {}),
              ...(backend.auth === false ? { auth: false } : {}),
            })
      : null,
  };

  const pkgJson = {
    name: slug(name),
    version,
    main: 'main.js',
    private: true,
  };

  const templateDir = path.join(__dirname, '..', 'templates', 'electron');
  const preloadOut = path.join(generated, 'preload.js');
  const preloadTask = options.electron?.preload
    ? esbuild.build({
        stdin: {
          contents: `${JSON.stringify(path.join(templateDir, 'preload.js')).replace(/^/, 'require(')});\nrequire(${JSON.stringify(path.join(project, options.electron.preload))});\n`,
          resolveDir: project,
          loader: 'js',
        },
        bundle: true,
        platform: 'node',
        format: 'cjs',
        outfile: preloadOut,
        external: ['electron'],
        logLevel: 'silent',
      })
    : fs.copyFile(path.join(templateDir, 'preload.js'), preloadOut);

  const writeTasks = [
    fs.copyFile(path.join(templateDir, 'main.js'), path.join(generated, 'main.js')),
    preloadTask,
    fs.writeFile(path.join(generated, 'package.json'), JSON.stringify(pkgJson, null, 2) + '\n'),
    fs.writeFile(path.join(generated, 'caliris.runtime.json'), JSON.stringify(runtimeConfig, null, 2) + '\n'),
    writeIcons(project, generated, options.icon, options.tray?.icon),
  ];

  if (options.electron?.main) {
    const nativePkgs = await findNativeAddonPackages(path.join(project, 'node_modules'));
    writeTasks.push(
      esbuild.build({
        entryPoints: [path.join(project, options.electron.main)],
        bundle: true,
        platform: 'node',
        format: 'cjs',
        outfile: path.join(generated, 'user-main.cjs'),
        external: ['electron', ...nativePkgs],
        logLevel: 'silent',
      })
    );
  }

  if (options.updater) {
    const cacheDirName = `${slug(name)}-updater`;
    let updateYaml = '';
    if (options.updater.github) {
      const [owner, repo] = options.updater.github.split('/');
      updateYaml = `provider: github\nowner: ${owner}\nrepo: ${repo}\nupdaterCacheDirName: ${cacheDirName}\n`;
    } else {
      updateYaml = `provider: generic\nurl: ${options.updater.url}\nupdaterCacheDirName: ${cacheDirName}\n`;
    }
    writeTasks.push(
      fs.writeFile(path.join(generated, 'app-update.yml'), updateYaml),
      esbuild.build({
        entryPoints: [require.resolve('electron-updater')],
        bundle: true,
        platform: 'node',
        format: 'cjs',
        outfile: path.join(generated, 'electron-updater.cjs'),
        external: ['electron'],
        logLevel: 'silent',
      })
    );
  }

  await Promise.all(writeTasks);

  return generated;
}

async function prepare(projectInput, prepareOptions = {}) {
  const project = path.resolve(projectInput);
  const stat = await fs.stat(project).catch(() => null);
  if (!stat?.isDirectory()) throw new Error(`Project directory does not exist: ${project}`);
  const { config } = await loadProjectConfig(project);
  const pkg = await readJson(path.join(project, 'package.json'));
  const name = safeName(config.name || pkg.productName || pkg.name || path.basename(project));
  const version = config.version || pkg.version || '0.1.0';
  if (!/^\d+\.\d+\.\d+/.test(version)) throw new Error('App version must start with major.minor.patch');
  const appSegment = slug(name).replace(/-/g, '').replace(/^[^a-zA-Z]+/, '') || 'app';
  const identifier = config.identifier || `app.caliris.${appSegment}`;
  if (!/^[a-zA-Z][a-zA-Z0-9-]*(\.[a-zA-Z0-9-]+)+$/.test(identifier)) throw new Error('Invalid app identifier');
  const windowConfig = validateWindowConfig(config.window, name);
  const splash = validateSplashConfig(config.splash);
  const allowedOrigins = validateAllowedOrigins(config.allowedOrigins);
  const tray = validateTrayConfig(config.tray, name);
  const protocol = validateProtocol(config.protocol);
  const fileAssociations = validateFileAssociations(config.fileAssociations);
  const appMenu = validateAppMenu(config.menu);
  const dbConfig = validateDbConfig(config.db);
  const dbResolved = await loadDbMigrations(project, dbConfig);
  const updater = validateUpdaterConfig(config.updater);
  const locales = validateLocalesConfig(config.locales);
  const signing = validateSigningConfig(config.signing);
  const permissions = validatePermissionsConfig(config.permissions);
  const electronConfig = validateElectronConfig(config.electron);
  if (electronConfig?.main) {
    const mainFile = path.join(project, electronConfig.main);
    if (!(await exists(mainFile))) throw new Error(`electron.main does not exist: ${electronConfig.main}`);
    await assertInsideProject(project, mainFile, 'electron.main');
  }
  if (electronConfig?.preload) {
    const preloadFile = path.join(project, electronConfig.preload);
    if (!(await exists(preloadFile))) throw new Error(`electron.preload does not exist: ${electronConfig.preload}`);
    await assertInsideProject(project, preloadFile, 'electron.preload');
  }
  if (config.allowPopups !== undefined && typeof config.allowPopups !== 'boolean') {
    throw new Error('allowPopups must be a boolean');
  }
  if (config.singleInstance !== undefined && typeof config.singleInstance !== 'boolean') {
    throw new Error('singleInstance must be a boolean');
  }
  validateBackendConfig(config);
  const manager = await projectPackageManager(project, pkg);
  await ensureProjectDependencies(project, pkg, manager);

  let devUrl = prepareOptions.url || config.devUrl;
  let devCommand = null;
  if (devUrl) {
    let parsed;
    try { parsed = new URL(devUrl); } catch { throw new Error(`Invalid devUrl: ${devUrl}`); }
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error(`devUrl must use http or https: ${devUrl}`);
    if (!allowedOrigins.includes(parsed.origin)) allowedOrigins.push(parsed.origin);
  }
  if (prepareOptions.mode === 'dev' && !prepareOptions.url) {
    if (config.devCommand) {
      if (!Array.isArray(config.devCommand) || !config.devCommand.length || !config.devCommand.every(x => typeof x === 'string')) {
        throw new Error('devCommand must be an array, for example ["npm", "run", "dev"]');
      }
      devCommand = config.devCommand;
      if (!devUrl) devUrl = 'http://localhost:5173';
    } else if (!devUrl) {
      const detected = detectFrameworkDev(pkg, manager);
      if (detected) {
        devCommand = detected.devCommand;
        devUrl = detected.devUrl;
      }
    }
  }

  const skipProdBuild = prepareOptions.mode === 'dev' && Boolean(devUrl);
  if (!skipProdBuild) {
    if (config.buildCommand) {
      if (!Array.isArray(config.buildCommand) || !config.buildCommand.length || !config.buildCommand.every(x => typeof x === 'string')) {
        throw new Error('buildCommand must be an array, for example ["npm", "run", "build"]');
      }
      console.log(`Caliris: building frontend with ${config.buildCommand.join(' ')}`);
      await run(config.buildCommand[0], config.buildCommand.slice(1), project);
    } else if (pkg.scripts?.build) {
      console.log(`Caliris: building project with ${manager} run build`);
      await run(manager, ['run', 'build'], project);
    }
  }

  const backend = skipProdBuild && config.backend === undefined && !(pkg.dependencies?.express || pkg.dependencies?.fastify || pkg.dependencies?.koa || pkg.dependencies?.hono || pkg.dependencies?.['@hono/node-server'])
    ? null
    : await detectBackend(project, config, pkg);
  const frontend = backend || skipProdBuild ? null : await findFrontend(project, config);
  if (frontend) console.log(`Caliris: using web files from ${frontend.directory}`);

  const generated = await writeGenerated(project, name, version, identifier, frontend, backend, {
    window: windowConfig,
    splash,
    allowedOrigins,
    allowPopups: Boolean(config.allowPopups),
    permissions,
    electron: electronConfig,
    tray,
    singleInstance: Boolean(config.singleInstance),
    protocol,
    fileAssociations,
    menu: appMenu,
    db: dbResolved,
    updater,
    icon: config.icon,
    devUrl: prepareOptions.mode === 'dev' ? devUrl : undefined,
    devMode: prepareOptions.mode === 'dev',
  });
  console.log(`Caliris: prepared desktop app at ${generated}`);
  return {
    generated,
    project,
    name,
    version,
    identifier,
    backend,
    frontend,
    config,
    window: windowConfig,
    allowedOrigins,
    tray,
    protocol,
    fileAssociations,
    menu: appMenu,
    db: dbResolved,
    updater,
    locales,
    signing,
    devUrl,
    devCommand,
  };
}

async function waitForUrl(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.status < 500) return;
    } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for dev server at ${url}`);
}

async function setup() {
  const electronBin = getElectronBinary();
  if (!(await exists(electronBin))) {
    throw new Error(`Prebuilt Chromium runtime missing at ${electronBin}. Reinstall caliris without --ignore-scripts.`);
  }
  console.log(`Caliris: prebuilt Chromium runtime ready (${electronBin})`);
}

async function startBackendDevWatch(prepared) {
  if (!prepared.backend || prepared.backend.watch === false) return () => {};
  const backendDir = path.join(prepared.generated, 'backend');
  const reloadMarker = path.join(backendDir, '.caliris-reload');
  const writeReload = async (type) => {
    await fs.writeFile(reloadMarker, JSON.stringify({ type, ts: Date.now() })).catch(() => {});
  };
  const watchers = [];
  let esbuildCtx = null;

  const hasEsmBundle = await exists(path.join(backendDir, 'caliris-server.mjs'));
  const hasCjsBundle = await exists(path.join(backendDir, 'caliris-server.cjs'));
  if (prepared.backend.bundle && (hasEsmBundle || hasCjsBundle)) {
    const nativePkgs = await findNativeAddonPackages(path.join(prepared.project, 'node_modules'));
    const format = hasEsmBundle ? 'esm' : 'cjs';
    const outfile = path.join(backendDir, hasEsmBundle ? 'caliris-server.mjs' : 'caliris-server.cjs');
    let buildCount = 0;
    try {
      esbuildCtx = await esbuild.context(
        backendEsbuildOptions(prepared.project, prepared.backend, format, outfile, nativePkgs, [
          {
            name: 'caliris-dev-reload',
            setup(buildApi) {
              buildApi.onEnd((result) => {
                buildCount += 1;
                if (buildCount === 1) return;
                if (result.errors.length) {
                  console.error('Caliris: backend rebuild error:', result.errors[0].text);
                  return;
                }
                console.log('Caliris: backend updated, restarting server');
                writeReload('server');
              });
            },
          },
        ])
      );
      await esbuildCtx.watch();
    } catch {
      esbuildCtx = null;
    }
  }

  for (const asset of prepared.backend.assets || []) {
    const srcAsset = path.join(prepared.project, asset);
    if (!(await exists(srcAsset))) continue;
    let timer = null;
    try {
      const watcher = fsWatch(srcAsset, { recursive: true }, () => {
        clearTimeout(timer);
        timer = setTimeout(async () => {
          try {
            await copyDirectoryFiltered(srcAsset, path.join(backendDir, asset), false);
            await writeReload('asset');
          } catch {}
        }, 120);
      });
      watchers.push(watcher);
    } catch {}
  }

  if (!esbuildCtx) {
    const blocked = new Set(['node_modules', '.git', '.caliris', 'caliris-dist', 'coverage', '__pycache__']);
    let timer = null;
    try {
      const watcher = fsWatch(prepared.project, { recursive: true }, (_event, filename) => {
        if (filename) {
          const top = String(filename).split(/[\\/]/)[0];
          if (top.startsWith('.') || blocked.has(top)) return;
        }
        clearTimeout(timer);
        timer = setTimeout(async () => {
          try {
            await prepareBackend(prepared.project, backendDir, prepared.backend);
            console.log('Caliris: backend files updated, restarting server');
            await writeReload('server');
          } catch {}
        }, 150);
      });
      watchers.push(watcher);
    } catch {}
  }

  return async () => {
    for (const w of watchers) {
      try { w.close(); } catch {}
    }
    if (esbuildCtx) {
      await esbuildCtx.dispose().catch(() => {});
    }
  };
}

async function getAvailablePort(preferredPort = 0) {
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

async function dev(projectInput, options = {}) {
  const electronBin = getElectronBinary();
  const prepared = await prepare(projectInput, { mode: 'dev', url: options.url });
  let devServer = null;
  let mobileForwarder = null;
  const stopBackendWatch = await startBackendDevWatch(prepared);
  let backendPort = null;
  if (prepared.backend && (prepared.backend.port || options.mobile)) {
    backendPort = await getAvailablePort(prepared.backend.port || 0);
    if (prepared.backend.port && backendPort !== prepared.backend.port) {
      console.log(`Caliris: port ${prepared.backend.port} is in use; using port ${backendPort}`);
    }
  }
  const backendEnv = backendPort
    ? {
        CALIRIS_BACKEND_PORT: String(backendPort),
        CALIRIS_BACKEND_URL: `http://127.0.0.1:${backendPort}`,
      }
    : {};
  if (prepared.devCommand) {
    const [cmd, ...args] = prepared.devCommand;
    const target = resolveSpawn(cmd, args);
    console.log(`Caliris: starting dev server (${prepared.devCommand.join(' ')})`);
    devServer = spawn(target.bin, target.args, {
      cwd: prepared.project,
      env: { ...process.env, ...backendEnv },
      stdio: 'inherit',
      shell: false,
    });
  }
  try {
    if (prepared.devCommand && prepared.devUrl) {
      await waitForUrl(prepared.devUrl);
    }
    if (options.mobile) {
      mobileForwarder = await startMobileForwarder(prepared, {
        port: options.port,
        tunnel: Boolean(options.tunnel),
        backendPort,
        manageBackend: Boolean(options.noDesktop),
        electronBin,
      });
    }
    if (options.noDesktop) {
      console.log('Caliris Mobile: press Ctrl+C to stop forwarding.');
      await new Promise((resolve) => {
        const stop = () => {
          process.removeListener('SIGINT', stop);
          process.removeListener('SIGTERM', stop);
          resolve();
        };
        process.once('SIGINT', stop);
        process.once('SIGTERM', stop);
      });
    } else {
      console.log(`Caliris: launching Chromium dev mode${prepared.devUrl ? ` (${prepared.devUrl})` : ''}`);
      await run(electronBin, [prepared.generated], prepared.project, {
        CALIRIS_DEV_MODE: '1',
        ...backendEnv,
        ...(options.devtools ? { CALIRIS_OPEN_DEVTOOLS: '1' } : {}),
      });
    }
  } finally {
    if (mobileForwarder) await mobileForwarder.close().catch(() => {});
    await stopBackendWatch();
    if (devServer && !devServer.killed) devServer.kill();
  }
}

async function mobile(projectInput, options = {}) {
  return dev(projectInput, {
    ...options,
    mobile: true,
    noDesktop: options.desktop ? false : (options.noDesktop !== false),
  });
}

function shouldKeepLocale(entryBase, keepList) {
  const lower = entryBase.toLowerCase();
  const baseLang = lower.split(/[-_]/)[0];
  return keepList.some((item) => {
    const k = item.toLowerCase().replace('_', '-');
    const norm = lower.replace('_', '-');
    return norm === k || baseLang === k || norm.startsWith(`${k}-`);
  });
}

async function pruneDirEntries(dir, suffix, keepList) {
  if (!(await exists(dir))) return 0;
  const entries = await fs.readdir(dir);
  let removed = 0;
  for (const entry of entries) {
    if (!entry.endsWith(suffix)) continue;
    const base = entry.slice(0, -suffix.length);
    if (!shouldKeepLocale(base, keepList)) {
      await fs.rm(path.join(dir, entry), { recursive: true, force: true });
      removed += 1;
    }
  }
  return removed;
}

async function pruneElectronLocales({ buildPath, platform }, locales = ['en']) {
  if (locales === '*') return 0;
  const keepList = Array.isArray(locales) && locales.length ? locales : ['en'];
  let removed = 0;
  if (platform === 'darwin') {
    removed += await pruneDirEntries(path.join(buildPath, 'Electron.app', 'Contents', 'Resources'), '.lproj', keepList);
    removed += await pruneDirEntries(
      path.join(buildPath, 'Electron.app', 'Contents', 'Frameworks', 'Electron Framework.framework', 'Versions', 'A', 'Resources'),
      '.lproj',
      keepList
    );
  } else {
    removed += await pruneDirEntries(path.join(buildPath, 'locales'), '.pak', keepList);
  }
  return removed;
}

async function commandExists(cmd) {
  const checker = process.platform === 'win32' ? 'where' : 'which';
  try {
    await new Promise((resolve, reject) => {
      const child = spawn(checker, [cmd], { stdio: 'ignore', shell: false });
      child.once('error', reject);
      child.once('close', (code) => (code === 0 ? resolve() : reject(new Error('not found'))));
    });
    return true;
  } catch {
    return false;
  }
}

function debArchitecture(arch) {
  if (arch === 'x64') return 'amd64';
  if (arch === 'arm64') return 'arm64';
  if (arch === 'ia32') return 'i386';
  if (arch === 'armv7l') return 'armhf';
  return arch;
}

function buildNsisScript(prepared, fullAppDir, exeName, iconPath, setupOut) {
  const assocInstall = [];
  const assocUninstall = [];
  const progIdBase = (prepared.identifier || `app.caliris.${slug(prepared.name)}`).replace(/[^a-zA-Z0-9.]/g, '');
  if (Array.isArray(prepared.fileAssociations)) {
    for (const assoc of prepared.fileAssociations) {
      for (const ext of assoc.ext) {
        const progId = `${progIdBase}.${ext}`;
        assocInstall.push(
          `  WriteRegStr HKCU "Software\\Classes\\.${ext}" "" "${progId}"`,
          `  WriteRegStr HKCU "Software\\Classes\\${progId}" "" "${assoc.name}"`,
          `  WriteRegStr HKCU "Software\\Classes\\${progId}\\DefaultIcon" "" "$INSTDIR\\${exeName},0"`,
          `  WriteRegStr HKCU "Software\\Classes\\${progId}\\shell\\open\\command" "" '"$INSTDIR\\${exeName}" "%1"'`
        );
        assocUninstall.push(
          `  DeleteRegKey HKCU "Software\\Classes\\${progId}"`
        );
      }
    }
  }
  return [
    `!include "MUI2.nsh"`,
    `Name "${prepared.name}"`,
    `OutFile "${setupOut}"`,
    `InstallDir "$LOCALAPPDATA\\Programs\\${slug(prepared.name)}"`,
    `RequestExecutionLevel user`,
    `!define MUI_ICON "${iconPath}"`,
    `!insertmacro MUI_PAGE_DIRECTORY`,
    `!insertmacro MUI_PAGE_INSTFILES`,
    `!insertmacro MUI_UNPAGE_CONFIRM`,
    `!insertmacro MUI_UNPAGE_INSTFILES`,
    `!insertmacro MUI_LANGUAGE "English"`,
    `Section "Install"`,
    `  SetOutPath "$INSTDIR"`,
    `  File /r "${fullAppDir}\\*.*"`,
    `  WriteUninstaller "$INSTDIR\\Uninstall.exe"`,
    `  CreateDirectory "$SMPROGRAMS\\${prepared.name}"`,
    `  CreateShortcut "$SMPROGRAMS\\${prepared.name}\\${prepared.name}.lnk" "$INSTDIR\\${exeName}"`,
    `  CreateShortcut "$DESKTOP\\${prepared.name}.lnk" "$INSTDIR\\${exeName}"`,
    ...assocInstall,
    `SectionEnd`,
    `Section "Uninstall"`,
    ...assocUninstall,
    `  Delete "$DESKTOP\\${prepared.name}.lnk"`,
    `  RMDir /r "$SMPROGRAMS\\${prepared.name}"`,
    `  RMDir /r "$INSTDIR"`,
    `SectionEnd`,
  ].join('\n');
}

const LINUX_KNOWN_MIME_TYPES = {
  md: 'text/markdown',
  markdown: 'text/markdown',
  txt: 'text/plain',
  json: 'application/json',
  csv: 'text/csv',
  html: 'text/html',
  htm: 'text/html',
  xml: 'application/xml',
  yml: 'application/yaml',
  yaml: 'application/yaml',
  pdf: 'application/pdf',
};

function buildLinuxDesktopEntry(prepared, appSlug) {
  const mimeTypes = [];
  if (prepared.protocol) mimeTypes.push(`x-scheme-handler/${prepared.protocol}`);
  const customExts = [];
  if (Array.isArray(prepared.fileAssociations)) {
    for (const assoc of prepared.fileAssociations) {
      for (const ext of assoc.ext) {
        const mime = LINUX_KNOWN_MIME_TYPES[ext] || `application/x-${appSlug}-${ext}`;
        if (!mimeTypes.includes(mime)) mimeTypes.push(mime);
        if (!LINUX_KNOWN_MIME_TYPES[ext]) customExts.push({ ext, mime, comment: assoc.name });
      }
    }
  }
  const desktopLines = [
    '[Desktop Entry]',
    'Type=Application',
    `Name=${prepared.name}`,
    `Exec=/usr/bin/${appSlug} %U`,
    `Icon=${appSlug}`,
    'Categories=Utility;',
    'Terminal=false',
  ];
  if (mimeTypes.length) desktopLines.push(`MimeType=${mimeTypes.join(';')};`);
  const mimeXml = customExts.length
    ? [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">',
        ...customExts.map((item) => `  <mime-type type="${item.mime}">\n    <comment>${item.comment}</comment>\n    <glob pattern="*.${item.ext}"/>\n  </mime-type>`),
        '</mime-info>',
      ].join('\n') + '\n'
    : null;
  return { desktop: desktopLines.join('\n') + '\n', mimeXml };
}

async function createWindowsInstaller(targetPlatformOut, prepared, targetArch) {
  const baseName = `${slug(prepared.name)}-${prepared.version}`;
  const entries = await fs.readdir(targetPlatformOut);
  const appDir = entries.find((e) => !e.endsWith('.zip') && !e.endsWith('.exe'));
  if (!appDir) return null;
  const fullAppDir = path.join(targetPlatformOut, appDir);

  if (await commandExists('makensis')) {
    const setupOut = path.join(targetPlatformOut, `${baseName}-setup-${targetArch}.exe`);
    const nsisDir = await fs.mkdtemp(path.join(os.tmpdir(), 'caliris-nsis-'));
    try {
      const files = await fs.readdir(fullAppDir);
      const exeName = files.find((f) => f.toLowerCase().endsWith('.exe') && !f.toLowerCase().includes('uninstall')) || `${prepared.name}.exe`;
      const iconPath = path.join(prepared.generated, 'icon.ico');
      const nsiScript = buildNsisScript(prepared, fullAppDir, exeName, iconPath, setupOut);
      const nsiFile = path.join(nsisDir, 'installer.nsi');
      await fs.writeFile(nsiFile, nsiScript);
      console.log(`Caliris: creating Windows NSIS installer (${path.basename(setupOut)})`);
      await run('makensis', [nsiFile], targetPlatformOut);
      return setupOut;
    } finally {
      await fs.rm(nsisDir, { recursive: true, force: true });
    }
  }

  const zipOut = path.join(targetPlatformOut, `${baseName}-win32-${targetArch}.zip`);
  console.log(`Caliris: makensis not found; creating Windows ZIP archive (${path.basename(zipOut)})`);
  await run('powershell', ['-NoProfile', '-Command', `Compress-Archive -Path '${fullAppDir}' -DestinationPath '${zipOut}' -Force`], targetPlatformOut);
  return zipOut;
}

const LINUX_HELPER_BINARIES = new Set(['chrome-sandbox', 'chrome_crashpad_handler', 'xdg-open', 'xdg-settings']);

async function findLinuxExecutable(dirPath, preferredNames = []) {
  const files = await fs.readdir(dirPath);
  const isExecutableFile = (st) => Boolean(st?.isFile() && (process.platform === 'win32' || (st.mode & 0o111) !== 0));
  for (const name of preferredNames) {
    if (!name || !files.includes(name)) continue;
    const st = await fs.lstat(path.join(dirPath, name)).catch(() => null);
    if (isExecutableFile(st)) return name;
  }
  for (const file of files) {
    if (LINUX_HELPER_BINARIES.has(file) || file.startsWith('lib') || file.endsWith('.so') || file.includes('.')) continue;
    const st = await fs.lstat(path.join(dirPath, file)).catch(() => null);
    if (isExecutableFile(st)) return file;
  }
  return null;
}

async function createLinuxInstallers(targetPlatformOut, prepared, targetArch) {
  const baseName = `${slug(prepared.name)}-${prepared.version}`;
  const entries = await fs.readdir(targetPlatformOut);
  const appDir = entries.find((e) => !e.endsWith('.tar.gz') && !e.endsWith('.deb'));
  if (!appDir) return null;
  const fullAppDir = path.join(targetPlatformOut, appDir);

  let debOut = null;
  if (await commandExists('dpkg-deb')) {
    const appSlug = slug(prepared.name);
    const debArch = debArchitecture(targetArch);
    debOut = path.join(targetPlatformOut, `${baseName}-linux-${debArch}.deb`);
    const debStage = await fs.mkdtemp(path.join(os.tmpdir(), 'caliris-deb-'));
    try {
      const execName = (await findLinuxExecutable(fullAppDir, [prepared.name, appSlug])) || appSlug;
      const installOptDir = path.join(debStage, 'opt', appSlug);
      await fs.mkdir(path.join(debStage, 'DEBIAN'), { recursive: true });
      await fs.mkdir(path.join(debStage, 'usr', 'bin'), { recursive: true });
      await fs.mkdir(path.join(debStage, 'usr', 'share', 'applications'), { recursive: true });
      await fs.mkdir(path.join(debStage, 'usr', 'share', 'icons', 'hicolor', '512x512', 'apps'), { recursive: true });
      await fs.cp(fullAppDir, installOptDir, { recursive: true, verbatimSymlinks: true });
      await fs.symlink(`/opt/${appSlug}/${execName}`, path.join(debStage, 'usr', 'bin', appSlug));
      await fs.copyFile(
        path.join(prepared.generated, 'icon.png'),
        path.join(debStage, 'usr', 'share', 'icons', 'hicolor', '512x512', 'apps', `${appSlug}.png`)
      );
      const { desktop, mimeXml } = buildLinuxDesktopEntry(prepared, appSlug);
      await fs.writeFile(
        path.join(debStage, 'usr', 'share', 'applications', `${appSlug}.desktop`),
        desktop
      );
      if (mimeXml) {
        await fs.mkdir(path.join(debStage, 'usr', 'share', 'mime', 'packages'), { recursive: true });
        await fs.writeFile(
          path.join(debStage, 'usr', 'share', 'mime', 'packages', `${appSlug}.xml`),
          mimeXml
        );
      }
      const control = [
        `Package: ${appSlug}`,
        `Version: ${prepared.version}`,
        `Section: utils`,
        `Priority: optional`,
        `Architecture: ${debArch}`,
        `Maintainer: ${prepared.name} <noreply@localhost>`,
        `Description: ${prepared.name} desktop application packaged with Caliris`,
      ].join('\n') + '\n';
      await fs.writeFile(path.join(debStage, 'DEBIAN', 'control'), control);
      console.log(`Caliris: creating Linux .deb package (${path.basename(debOut)})`);
      await run('dpkg-deb', ['--build', debStage, debOut], targetPlatformOut);
    } finally {
      await fs.rm(debStage, { recursive: true, force: true });
    }
  }

  const tarOut = path.join(targetPlatformOut, `${baseName}-linux-${targetArch}.tar.gz`);
  console.log(`Caliris: creating Linux tar.gz archive (${path.basename(tarOut)})`);
  await run('tar', ['-czf', tarOut, '-C', targetPlatformOut, appDir], targetPlatformOut);
  return debOut || tarOut;
}

async function createInstaller(targetPlatformOut, prepared, targetPlatform = process.platform, targetArch = process.arch) {
  const baseName = `${slug(prepared.name)}-${prepared.version}`;
  if (targetPlatform === 'darwin') {
    if (process.platform !== 'darwin') {
      console.warn('Caliris: skipping .dmg creation (hdiutil requires macOS host)');
      return null;
    }
    const entries = await fs.readdir(targetPlatformOut);
    const appBundle = entries.find((e) => e.endsWith('.app'));
    if (!appBundle) return null;
    const dmgStage = await fs.mkdtemp(path.join(os.tmpdir(), 'caliris-dmg-'));
    try {
      await fs.cp(path.join(targetPlatformOut, appBundle), path.join(dmgStage, appBundle), { recursive: true, verbatimSymlinks: true });
      await fs.symlink('/Applications', path.join(dmgStage, 'Applications'));
      const dmgOut = path.join(targetPlatformOut, `${baseName}.dmg`);
      console.log(`Caliris: creating macOS DMG installer (${path.basename(dmgOut)})`);
      await run('hdiutil', ['create', '-volname', prepared.name, '-srcfolder', dmgStage, '-ov', '-format', 'UDZO', dmgOut], targetPlatformOut);
      return dmgOut;
    } finally {
      await fs.rm(dmgStage, { recursive: true, force: true });
    }
  }
  if (targetPlatform === 'win32') {
    if (process.platform !== 'win32') {
      console.warn('Caliris: skipping Windows installer creation (requires Windows host)');
      return null;
    }
    return createWindowsInstaller(targetPlatformOut, prepared, targetArch);
  }
  if (process.platform === 'win32') {
    console.warn('Caliris: skipping Linux package creation (requires macOS/Linux host)');
    return null;
  }
  return createLinuxInstallers(targetPlatformOut, prepared, targetArch);
}

function configurePackSigning(packOptions, prepared, targetPlatform) {
  const signing = prepared.signing;
  if (targetPlatform === 'darwin' && process.platform === 'darwin') {
    const identity = signing?.identity || process.env.CALIRIS_MAC_IDENTITY || process.env.CSC_NAME;
    const shouldSign = Boolean(signing?.enabled || identity);
    if (shouldSign) {
      packOptions.osxSign = {
        ...(identity ? { identity } : {}),
        ...(signing?.entitlements
          ? {
              optionsForFile: () => ({
                entitlements: path.join(prepared.project, signing.entitlements),
                hardenedRuntime: signing.hardenedRuntime !== false,
              }),
            }
          : {}),
      };
      if (process.env.APPLE_ID && process.env.APPLE_APP_SPECIFIC_PASSWORD && process.env.APPLE_TEAM_ID) {
        packOptions.osxNotarize = {
          appleId: process.env.APPLE_ID,
          appleIdPassword: process.env.APPLE_APP_SPECIFIC_PASSWORD,
          teamId: process.env.APPLE_TEAM_ID,
        };
      } else if (process.env.APPLE_API_KEY && process.env.APPLE_API_KEY_ID && process.env.APPLE_API_ISSUER) {
        packOptions.osxNotarize = {
          appleApiKey: process.env.APPLE_API_KEY,
          appleApiKeyId: process.env.APPLE_API_KEY_ID,
          appleApiIssuer: process.env.APPLE_API_ISSUER,
        };
      }
    }
  } else if (targetPlatform === 'win32' && process.platform === 'win32') {
    const certFile = process.env.CALIRIS_WIN_CERT_FILE || process.env.CSC_LINK;
    const certPass = process.env.CALIRIS_WIN_CERT_PASSWORD || process.env.CSC_KEY_PASSWORD;
    if (certFile) {
      packOptions.windowsSign = {
        certificateFile: certFile,
        ...(certPass ? { certificatePassword: certPass } : {}),
      };
    } else if (signing?.enabled) {
      packOptions.windowsSign = true;
    }
  }
}

async function applyElectronFuses({ buildPath, platform }, prepared) {
  const electronTarget = platform === 'darwin'
    ? path.join(buildPath, 'Electron.app')
    : platform === 'win32'
      ? path.join(buildPath, 'electron.exe')
      : path.join(buildPath, 'electron');
  if (!existsSyncSafe(electronTarget)) return;

  // Node backends launch via ELECTRON_RUN_AS_NODE=1; frontend-only & sidecar apps lock it off.
  const allowRunAsNode = Boolean(prepared.backend && !prepared.backend.command);
  await flipFuses(electronTarget, {
    version: FuseVersion.V1,
    resetAdHocDarwinSignature: platform === 'darwin',
    [FuseV1Options.RunAsNode]: allowRunAsNode,
    [FuseV1Options.EnableCookieEncryption]: true,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
  });
}

async function generateUpdateManifest(targetPlatformOut, prepared, targetPlatform = process.platform) {
  const entries = await fs.readdir(targetPlatformOut);
  const artifactExts = targetPlatform === 'darwin'
    ? ['.dmg', '.zip']
    : targetPlatform === 'win32'
      ? ['.exe', '.zip']
      : ['.AppImage', '.deb', '.tar.gz'];

  const artifacts = [];
  for (const ext of artifactExts) {
    for (const entry of entries) {
      if (entry.endsWith(ext) && !artifacts.includes(entry)) {
        const full = path.join(targetPlatformOut, entry);
        const st = await fs.stat(full).catch(() => null);
        if (st?.isFile()) {
          const buf = await fs.readFile(full);
          const sha512 = crypto.createHash('sha512').update(buf).digest('base64');
          artifacts.push({ url: entry, sha512, size: st.size });
        }
      }
    }
  }
  if (!artifacts.length) return null;

  const primary = artifacts[0];
  const manifestName = targetPlatform === 'darwin'
    ? 'latest-mac.yml'
    : targetPlatform === 'win32'
      ? 'latest.yml'
      : 'latest-linux.yml';
  const manifestPath = path.join(targetPlatformOut, manifestName);
  const lines = [
    `version: ${prepared.version}`,
    'files:',
    ...artifacts.flatMap((file) => [
      `  - url: ${file.url}`,
      `    sha512: ${file.sha512}`,
      `    size: ${file.size}`,
    ]),
    `path: ${primary.url}`,
    `sha512: ${primary.sha512}`,
    `releaseDate: '${new Date().toISOString()}'`,
  ];
  await fs.writeFile(manifestPath, lines.join('\n') + '\n');
  console.log(`Caliris: wrote update manifest (${manifestName})`);
  return manifestPath;
}

async function build(projectInput, outOrOptions) {
  const options = typeof outOrOptions === 'string' ? { out: outOrOptions } : (outOrOptions || {});
  const { platform: targetPlatform, arch: targetArch } = validateBuildTarget(options.platform, options.arch);
  const project = path.resolve(projectInput);
  const generated = path.join(project, '.caliris', 'generated');
  const out = path.resolve(options.out || path.join(project, 'caliris-dist'));
  if (out === project || project.startsWith(out + path.sep)) throw new Error('Output directory cannot contain the project');
  if (out === generated || out.startsWith(generated + path.sep) || generated.startsWith(out + path.sep)) {
    throw new Error('Output directory cannot overlap Caliris build files');
  }
  if (await exists(out) && !(await exists(path.join(out, '.caliris-output')))) {
    throw new Error(`Output directory already exists and was not created by Caliris: ${out}`);
  }
  const prepared = await prepare(project);
  if (prepared.backend && (targetPlatform !== process.platform || (targetArch !== process.arch && targetArch !== 'universal'))) {
    const nativePkgs = await findNativeAddonPackages(path.join(project, 'node_modules'));
    if (nativePkgs.size) {
      console.warn(
        `Caliris: warning — cross-building (${targetPlatform}/${targetArch}) with native addons (${[...nativePkgs].join(', ')}) compiled on ${process.platform}/${process.arch}`
      );
    }
  }
  const staging = await fs.mkdtemp(path.join(os.tmpdir(), 'caliris-pack-'));
  try {
    console.log(`Caliris: packaging ${targetPlatform}/${targetArch} Chromium desktop app`);
    const packOptions = {
      dir: prepared.generated,
      out: staging,
      name: prepared.name,
      appVersion: prepared.version,
      appBundleId: prepared.identifier,
      electronVersion: require('electron/package.json').version,
      platform: targetPlatform,
      arch: targetArch,
      icon: path.join(prepared.generated, 'icon'),
      overwrite: true,
      quiet: true,
      asar: prepared.backend ? { unpackDir: 'backend' } : true,
      afterExtract: [async (extractOpts) => {
        await pruneElectronLocales(extractOpts, prepared.locales);
        await applyElectronFuses(extractOpts, prepared);
      }],
    };
    configurePackSigning(packOptions, prepared, targetPlatform);
    if (prepared.protocol) {
      packOptions.protocols = [{ name: `${prepared.name} URL`, schemes: [prepared.protocol] }];
    }
    if (prepared.fileAssociations?.length && targetPlatform === 'darwin') {
      packOptions.extendInfo = {
        ...(packOptions.extendInfo || {}),
        CFBundleDocumentTypes: prepared.fileAssociations.map((assoc) => ({
          CFBundleTypeName: assoc.name,
          CFBundleTypeExtensions: assoc.ext,
          CFBundleTypeRole: assoc.role,
        })),
      };
    }
    if (prepared.updater) {
      packOptions.extraResource = [path.join(prepared.generated, 'app-update.yml')];
    }
    const appPaths = await packager(packOptions);
    if (!appPaths.length) throw new Error('Packaging finished without an app bundle');

    const platformDir = platformFolder(targetPlatform);
    await fs.rm(out, { recursive: true, force: true });
    const targetPlatformOut = path.join(out, platformDir);
    await fs.mkdir(targetPlatformOut, { recursive: true });
    for (const builtPath of appPaths) {
      if (targetPlatform === 'darwin') {
        const entries = await fs.readdir(builtPath);
        const appBundle = entries.find((entry) => entry.endsWith('.app'));
        if (!appBundle) throw new Error(`Expected .app bundle in ${builtPath}`);
        await fs.cp(path.join(builtPath, appBundle), path.join(targetPlatformOut, appBundle), { recursive: true, verbatimSymlinks: true });
      } else {
        await fs.cp(builtPath, path.join(targetPlatformOut, path.basename(builtPath)), { recursive: true, verbatimSymlinks: true });
      }
    }
    if (options.installer || prepared.config.installer) {
      await createInstaller(targetPlatformOut, prepared, targetPlatform, targetArch);
      if (prepared.updater) {
        await generateUpdateManifest(targetPlatformOut, prepared, targetPlatform);
      }
    }
    await fs.writeFile(path.join(out, '.caliris-output'), 'Generated by Caliris.\n');
    console.log(`Caliris: desktop app ready in ${out}`);
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
}

async function findPackagedExecutable(project, out, platform = process.platform) {
  const platformDir = path.join(out, platformFolder(platform));
  if (!(await exists(platformDir))) return null;
  const entries = await fs.readdir(platformDir);
  if (platform === 'darwin') {
    const appName = entries.find((entry) => entry.endsWith('.app'));
    if (!appName) return null;
    const base = appName.slice(0, -4);
    const exe = path.join(platformDir, appName, 'Contents', 'MacOS', base);
    return (await exists(exe)) ? exe : null;
  }
  const appDir = entries.find((entry) => (
    !entry.endsWith('.zip') &&
    !entry.endsWith('.tar.gz') &&
    !entry.endsWith('.deb') &&
    !entry.endsWith('.exe') &&
    !entry.endsWith('.dmg')
  ));
  if (!appDir) return null;
  const dirPath = path.join(platformDir, appDir);
  if (platform === 'win32') {
    const files = await fs.readdir(dirPath);
    const exeName = files.find((f) => f.toLowerCase().endsWith('.exe') && !f.toLowerCase().includes('uninstall'));
    return exeName ? path.join(dirPath, exeName) : null;
  }
  const appBaseName = appDir.replace(/-linux-[^-]+$/, '');
  const binName = await findLinuxExecutable(dirPath, [appBaseName, path.basename(project)]);
  return binName ? path.join(dirPath, binName) : null;
}

async function preview(projectInput, options = {}) {
  const project = path.resolve(projectInput);
  const out = path.resolve(options.out || path.join(project, 'caliris-dist'));
  let executable = options.rebuild ? null : await findPackagedExecutable(project, out);
  if (!executable) {
    await build(project, { out });
    executable = await findPackagedExecutable(project, out);
  }
  if (!executable) throw new Error(`Could not locate packaged app executable in ${out}`);
  console.log(`Caliris: previewing ${executable}`);
  await run(executable, [], path.dirname(executable));
}

async function initCi(projectInput) {
  const project = path.resolve(projectInput);
  const stat = await fs.stat(project).catch(() => null);
  if (!stat?.isDirectory()) throw new Error(`Project directory does not exist: ${project}`);
  const workflowDir = path.join(project, '.github', 'workflows');
  const workflowFile = path.join(workflowDir, 'caliris-release.yml');
  await fs.mkdir(workflowDir, { recursive: true });
  const yaml = `name: Build Caliris Desktop App

on:
  push:
    tags: ['v*']
  workflow_dispatch:

jobs:
  build:
    strategy:
      fail-fast: false
      matrix:
        os: [macos-latest, windows-latest, ubuntu-latest]
    runs-on: \${{ matrix.os }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
      - run: npx github:loftytechlabs-dev/caliris doctor
      - run: npx github:loftytechlabs-dev/caliris build --installer
        env:
          CSC_LINK: \${{ secrets.CSC_LINK }}
          CSC_KEY_PASSWORD: \${{ secrets.CSC_KEY_PASSWORD }}
          CALIRIS_MAC_IDENTITY: \${{ secrets.CALIRIS_MAC_IDENTITY }}
          APPLE_ID: \${{ secrets.APPLE_ID }}
          APPLE_APP_SPECIFIC_PASSWORD: \${{ secrets.APPLE_APP_SPECIFIC_PASSWORD }}
          APPLE_TEAM_ID: \${{ secrets.APPLE_TEAM_ID }}
      - uses: actions/upload-artifact@v4
        with:
          name: caliris-app-\${{ matrix.os }}
          path: caliris-dist/
`;
  await fs.writeFile(workflowFile, yaml);
  console.log(`Caliris: created release workflow at ${workflowFile}`);
  return workflowFile;
}

async function init(projectInput, options = {}) {
  const project = path.resolve(projectInput);
  const stat = await fs.stat(project).catch(() => null);
  if (!stat?.isDirectory()) throw new Error(`Project directory does not exist: ${project}`);
  const configPath = path.join(project, 'caliris.config.json');
  if (!options.force && (await exists(configPath))) {
    throw new Error(`caliris.config.json already exists at ${configPath} (pass --force to overwrite)`);
  }

  const pkg = await readJson(path.join(project, 'package.json'));
  const name = safeName(pkg.productName || pkg.name || path.basename(project));
  const version = typeof pkg.version === 'string' && /^\d+\.\d+\.\d+/.test(pkg.version) ? pkg.version : '0.1.0';
  const appSegment = slug(name).replace(/-/g, '').replace(/^[^a-zA-Z]+/, '') || 'app';
  const identifier = `app.caliris.${appSegment}`;

  const config = {
    name,
    version,
    identifier,
  };

  for (const candidate of ['assets/icon.svg', 'assets/icon.png', 'icon.svg', 'icon.png', 'public/favicon.svg']) {
    if (await exists(path.join(project, candidate))) {
      config.icon = candidate;
      break;
    }
  }

  const backend = await detectBackend(project, {}, pkg).catch(() => null);
  if (backend) {
    config.backend = {
      entry: backend.entry,
      assets: backend.assets.filter((a) => existsSyncSafe(path.join(project, a))),
      ...(backend.format === 'esm' ? { format: 'esm' } : {}),
    };
    if (!config.backend.assets.length) delete config.backend.assets;
  } else {
    for (const candidate of ['dist', 'build', 'out']) {
      if (await exists(path.join(project, candidate, 'index.html'))) {
        config.frontendDist = candidate;
        break;
      }
    }
  }

  config.window = {
    title: name,
    width: 1200,
    height: 800,
  };

  await fs.writeFile(configPath, JSON.stringify(config, null, 2) + '\n');
  console.log(`Caliris: created ${configPath}`);

  let typesPath = null;
  const hasTs = Boolean(
    (await exists(path.join(project, 'tsconfig.json'))) ||
    pkg.dependencies?.typescript ||
    pkg.devDependencies?.typescript
  );
  if (hasTs) {
    const destDir = (await exists(path.join(project, 'src'))) ? path.join(project, 'src') : project;
    typesPath = path.join(destDir, 'caliris-env.d.ts');
    if (options.force || !(await exists(typesPath))) {
      await fs.copyFile(path.join(__dirname, '..', 'types', 'caliris.d.ts'), typesPath);
      console.log(`Caliris: created TypeScript definitions at ${typesPath}`);
    }
  }

  return { configPath, config, typesPath };
}

function existsSyncSafe(file) {
  try {
    accessSync(file);
    return true;
  } catch {
    return false;
  }
}

function compareNodeVersion(current, required) {
  const c = current.split('.').map(Number);
  const r = required.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((c[i] || 0) > (r[i] || 0)) return 1;
    if ((c[i] || 0) < (r[i] || 0)) return -1;
  }
  return 0;
}

async function doctor(projectInput = '.') {
  const project = path.resolve(projectInput);
  const checks = [];
  const add = (name, status, message) => checks.push({ name, status, message });

  if (compareNodeVersion(process.versions.node, '22.12.0') >= 0) {
    add('node', 'pass', `Node.js v${process.versions.node} (>= 22.12.0)`);
  } else {
    add('node', 'fail', `Node.js v${process.versions.node} is below required >= 22.12.0`);
  }

  try {
    const electronBin = getElectronBinary();
    if (await exists(electronBin)) {
      const electronVersion = require('electron/package.json').version;
      add('runtime', 'pass', `Electron ${electronVersion} ready at ${electronBin}`);
    } else {
      add('runtime', 'fail', `Electron binary missing at ${electronBin}`);
    }
  } catch (err) {
    add('runtime', 'fail', err.message);
  }

  const stat = await fs.stat(project).catch(() => null);
  if (!stat?.isDirectory()) {
    add('project', 'fail', `Project directory does not exist: ${project}`);
    return { ok: false, checks };
  }

  let config = {};
  let configLabel = null;
  const pkg = await readJson(path.join(project, 'package.json')).catch((err) => {
    add('packageJson', 'fail', `Invalid package.json: ${err.message}`);
    return {};
  });
  const name = safeName(pkg.productName || pkg.name || path.basename(project));

  try {
    const loaded = await loadProjectConfig(project);
    config = loaded.config;
    configLabel = loaded.fileName;
  } catch (err) {
    add('config', 'fail', `caliris config error: ${err.message}`);
  }

  if (configLabel) {
    try {
      if (config.version && !/^\d+\.\d+\.\d+/.test(config.version)) throw new Error('App version must start with major.minor.patch');
      if (config.identifier && !/^[a-zA-Z][a-zA-Z0-9-]*(\.[a-zA-Z0-9-]+)+$/.test(config.identifier)) throw new Error('Invalid app identifier');
      validateWindowConfig(config.window, name);
      validateSplashConfig(config.splash);
      validateAllowedOrigins(config.allowedOrigins);
      validateTrayConfig(config.tray, name);
      validateProtocol(config.protocol);
      validateFileAssociations(config.fileAssociations);
      validateAppMenu(config.menu);
      const dbCfg = validateDbConfig(config.db);
      await loadDbMigrations(project, dbCfg);
      validateUpdaterConfig(config.updater);
      validateLocalesConfig(config.locales);
      validateSigningConfig(config.signing);
      validatePermissionsConfig(config.permissions);
      validateElectronConfig(config.electron);
      if (config.allowPopups !== undefined && typeof config.allowPopups !== 'boolean') {
        throw new Error('allowPopups must be a boolean');
      }
      validateBackendConfig(config);
      add('config', 'pass', `${configLabel} is valid`);
    } catch (err) {
      add('config', 'fail', `${configLabel} error: ${err.message}`);
    }
  } else if (!checks.some((c) => c.name === 'config')) {
    add('config', 'pass', 'No caliris config file (using zero-config defaults)');
  }

  for (const [label, iconRel] of [['icon', config.icon], ['tray.icon', config.tray?.icon]]) {
    if (!iconRel) continue;
    try {
      await renderPngBuffer(project, iconRel, label);
      add(label, 'pass', `${label} (${iconRel}) rendered cleanly`);
    } catch (err) {
      add(label, 'fail', `${label} (${iconRel}) invalid: ${err.message}`);
    }
  }

  try {
    const backend = await detectBackend(project, config, pkg);
    if (backend) {
      add(
        'appEntry',
        'pass',
        backend.command
          ? `Backend sidecar configured: ${Array.isArray(backend.command) ? backend.command.join(' ') : backend.command}`
          : `Backend entry detected: ${backend.entry} (${backend.format})`
      );
    } else {
      try {
        const frontend = await findFrontend(project, config);
        add('appEntry', 'pass', `Frontend entry found: ${path.join(frontend.directory, 'index.html')}`);
      } catch (err) {
        if (pkg.scripts?.build || pkg.scripts?.dev) {
          add('appEntry', 'warn', `No built index.html yet (${err.message}); run build or caliris dev`);
        } else {
          add('appEntry', 'fail', err.message);
        }
      }
    }
  } catch (err) {
    add('appEntry', 'fail', err.message);
  }

  const nativePkgs = await findNativeAddonPackages(path.join(project, 'node_modules'));
  if (nativePkgs.size) {
    add('nativeAddons', 'warn', `Native .node addons detected (${[...nativePkgs].join(', ')}); verify ABI compatibility on target OS/arch`);
  } else {
    add('nativeAddons', 'pass', 'No native .node addons detected');
  }

  if (process.env.CSC_LINK || process.env.APPLE_ID) {
    add('signing', 'pass', 'Code signing environment variables detected');
  } else {
    add('signing', 'warn', 'No code signing credentials set (CSC_LINK / APPLE_ID); builds will be unsigned');
  }

  for (const c of checks) {
    const tag = c.status === 'pass' ? 'PASS' : c.status === 'warn' ? 'WARN' : 'FAIL';
    console.log(`[${tag}] ${c.name}: ${c.message}`);
  }
  return { ok: checks.every((c) => c.status !== 'fail'), checks };
}

const CREATE_TEMPLATES = ['plain', 'react-vite', 'express-sqlite', 'python'];

function templateFiles(templateName, appName, appSlug) {
  const pkgBase = {
    name: appSlug,
    version: '0.1.0',
    private: true,
    scripts: {
      dev: 'caliris dev',
      build: 'caliris build',
    },
  };

  if (templateName === 'plain') {
    return {
      files: {
        'package.json': JSON.stringify(pkgBase, null, 2) + '\n',
        'caliris.config.json': JSON.stringify({
          name: appName,
          version: '0.1.0',
          window: {
            title: appName,
            width: 1080,
            height: 720,
            backgroundColor: '#0f172a',
          },
        }, null, 2) + '\n',
        'index.html': `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${appName}</title>
  <style>
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #f8fafc; display: grid; place-items: center; min-height: 100vh; }
    main { max-width: 520px; padding: 2rem; border-radius: 14px; background: #1e293b; border: 1px solid #334155; }
    button { background: #38bdf8; color: #0f172a; border: 0; border-radius: 8px; padding: 0.6rem 1rem; font-weight: 600; cursor: pointer; }
  </style>
</head>
<body>
  <main>
    <h1>${appName}</h1>
    <p id="status">Built-in SQLite & encrypted keychain ready.</p>
    <button id="save-btn">Save Sample Note</button>
  </main>
  <script src="renderer.js"></script>
</body>
</html>
`,
        'renderer.js': `const statusEl = document.getElementById('status');
async function init() {
  await window.caliris.db.exec('CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL, created_at TEXT NOT NULL)');
  const rows = await window.caliris.db.query('SELECT * FROM notes ORDER BY id DESC LIMIT 5');
  statusEl.textContent = \`Stored notes in SQLite: \${rows.length}\`;
}
document.getElementById('save-btn').addEventListener('click', async () => {
  await window.caliris.db.run('INSERT INTO notes (body, created_at) VALUES (?, ?)', ['Hello from Caliris', new Date().toISOString()]);
  await init();
});
init();
`,
      },
      needsNpmInstall: false,
    };
  }

  if (templateName === 'react-vite') {
    return {
      files: {
        'package.json': JSON.stringify({
          name: appSlug,
          version: '0.1.0',
          private: true,
          type: 'module',
          scripts: {
            dev: 'vite',
            build: 'vite build',
          },
          dependencies: {
            react: '^19.0.0',
            'react-dom': '^19.0.0',
          },
          devDependencies: {
            '@vitejs/plugin-react': '^4.3.4',
            vite: '^6.0.0',
          },
        }, null, 2) + '\n',
        'caliris.config.ts': `import { defineConfig } from 'caliris';

export default defineConfig({
  name: ${JSON.stringify(appName)},
  version: '0.1.0',
  frontendDist: 'dist',
  devCommand: ['npm', 'run', 'dev'],
  devUrl: 'http://localhost:5173',
  window: {
    title: ${JSON.stringify(appName)},
    width: 1120,
    height: 760,
    backgroundColor: '#0b1120',
  },
});
`,
        'vite.config.js': `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
});
`,
        'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${appName}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
`,
        'src/main.jsx': `import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';

createRoot(document.getElementById('root')).render(<App />);
`,
        'src/App.jsx': `import React, { useEffect, useState } from 'react';

export default function App() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    window.caliris?.app?.setBadgeCount(count);
  }, [count]);
  return (
    <main style={{ fontFamily: 'system-ui', padding: '2rem', color: '#f8fafc', background: '#0b1120', minHeight: '100vh' }}>
      <h1>${appName}</h1>
      <p>React + Vite + Caliris TypeScript config ready.</p>
      <button onClick={() => setCount((c) => c + 1)}>Badge Count: {count}</button>
    </main>
  );
}
`,
      },
      needsNpmInstall: true,
    };
  }

  if (templateName === 'express-sqlite') {
    return {
      files: {
        'package.json': JSON.stringify({
          name: appSlug,
          version: '0.1.0',
          private: true,
          main: 'server.js',
          scripts: {
            start: 'node server.js',
          },
          dependencies: {
            express: '^4.21.2',
          },
        }, null, 2) + '\n',
        'caliris.config.json': JSON.stringify({
          name: appName,
          version: '0.1.0',
          backend: {
            entry: 'server.js',
            assets: ['public'],
          },
          window: {
            title: appName,
            width: 1100,
            height: 740,
            backgroundColor: '#0f172a',
          },
        }, null, 2) + '\n',
        'server.js': `const path = require('node:path');
const express = require('express');

const app = express();
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, app: ${JSON.stringify(appName)} });
});

app.listen(port, host, () => {
  console.log(\`Express server listening on http://\${host}:\${port}\`);
});
`,
        'public/index.html': `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${appName}</title>
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; background: #0f172a; color: #f8fafc; padding: 2rem; }
    .card { max-width: 600px; margin: 2rem auto; padding: 1.5rem; background: #1e293b; border-radius: 12px; }
    input { padding: 0.5rem; border-radius: 6px; border: 1px solid #475569; background: #0f172a; color: #f8fafc; width: 70%; }
    button { padding: 0.5rem 1rem; border-radius: 6px; border: 0; background: #22d3ee; color: #0f172a; font-weight: 600; cursor: pointer; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${appName}</h1>
    <p id="api-status">Checking Express API…</p>
    <form id="note-form">
      <input id="note-input" placeholder="Save note to local SQLite..." required />
      <button type="submit">Save</button>
    </form>
    <ul id="notes"></ul>
  </div>
  <script>
    async function load() {
      const health = await fetch('/api/health').then((r) => r.json());
      document.getElementById('api-status').textContent = 'Express API: ' + (health.ok ? 'Online' : 'Offline');
      if (window.caliris?.db) {
        await window.caliris.db.exec('CREATE TABLE IF NOT EXISTS items (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL)');
        const rows = await window.caliris.db.query('SELECT * FROM items ORDER BY id DESC');
        document.getElementById('notes').innerHTML = rows.map((r) => '<li>' + r.text.replace(/</g, '&lt;') + '</li>').join('');
      }
    }
    document.getElementById('note-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = document.getElementById('note-input');
      if (window.caliris?.db) {
        await window.caliris.db.run('INSERT INTO items (text) VALUES (?)', [input.value]);
      }
      input.value = '';
      await load();
    });
    load();
  </script>
</body>
</html>
`,
      },
      needsNpmInstall: true,
    };
  }

  return {
    files: {
      'caliris.config.json': JSON.stringify({
        name: appName,
        version: '0.1.0',
        backend: {
          command: ['python3', 'server.py', '--port', '$PORT'],
          assets: ['public'],
        },
        window: {
          title: appName,
          width: 1040,
          height: 700,
          backgroundColor: '#111827',
        },
      }, null, 2) + '\n',
      'server.py': `import argparse
import http.server
import json
import os
import pathlib

ROOT = pathlib.Path(__file__).parent / "public"

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        if self.path == "/api/health":
            payload = json.dumps({"ok": True, "runtime": "python"}).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return
        super().do_GET()

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", "8000")))
    args = parser.parse_args()
    host = os.environ.get("HOST", "127.0.0.1")
    server = http.server.ThreadingHTTPServer((host, args.port), Handler)
    print(f"Python sidecar listening on http://{host}:{args.port}", flush=True)
    server.serve_forever()
`,
      'public/index.html': `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${appName}</title>
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; background: #111827; color: #f9fafb; display: grid; place-items: center; min-height: 100vh; }
    main { max-width: 520px; padding: 2rem; background: #1f2937; border-radius: 14px; border: 1px solid #374151; }
  </style>
</head>
<body>
  <main>
    <h1>${appName}</h1>
    <p id="status">Connecting to Python sidecar…</p>
  </main>
  <script>
    fetch('/api/health').then((r) => r.json()).then((data) => {
      document.getElementById('status').textContent = 'Sidecar connected: ' + JSON.stringify(data);
    });
  </script>
</body>
</html>
`,
    },
    needsNpmInstall: false,
  };
}

async function create(targetDirInput, options = {}) {
  const templateName = options.template || 'plain';
  if (!CREATE_TEMPLATES.includes(templateName)) {
    throw new Error(`Unknown template "${templateName}". Choose one of: ${CREATE_TEMPLATES.join(', ')}`);
  }
  const directory = path.resolve(targetDirInput);
  if (await exists(directory)) {
    const entries = await fs.readdir(directory);
    if (entries.length && !options.force) {
      throw new Error(`Target directory is not empty: ${directory} (pass --force to overwrite)`);
    }
  }
  await fs.mkdir(directory, { recursive: true });
  const appName = safeName(path.basename(directory));
  const appSlug = slug(appName);
  const spec = templateFiles(templateName, appName, appSlug);
  const createdFiles = [];
  for (const [relPath, contents] of Object.entries(spec.files)) {
    const fullPath = path.join(directory, relPath);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, contents, 'utf8');
    createdFiles.push(relPath);
  }
  console.log(`Caliris: created ${templateName} app at ${directory}`);
  console.log(`Next steps:\n  cd ${directory}${spec.needsNpmInstall ? '\n  npm install' : ''}\n  caliris dev`);
  return { directory, template: templateName, files: createdFiles };
}

async function eject(projectInput, options = {}) {
  const project = path.resolve(projectInput);
  const out = path.resolve(options.out || path.join(project, 'caliris-ejected'));
  if (out === project || project.startsWith(out + path.sep)) {
    throw new Error('Eject output directory cannot contain the project');
  }
  if ((await exists(out)) && !options.force && !(await exists(path.join(out, '.caliris-ejected')))) {
    throw new Error(`Eject directory already exists: ${out} (pass --force to overwrite)`);
  }
  const prepared = await prepare(project);
  await fs.rm(out, { recursive: true, force: true });
  await fs.cp(prepared.generated, out, { recursive: true, verbatimSymlinks: true });

  const electronVersion = require('electron/package.json').version;
  const ejectedPkg = {
    name: slug(prepared.name),
    version: prepared.version,
    main: 'main.js',
    private: true,
    scripts: {
      start: 'electron .',
    },
    devDependencies: {
      electron: `^${electronVersion}`,
    },
  };
  await fs.writeFile(path.join(out, 'package.json'), JSON.stringify(ejectedPkg, null, 2) + '\n');
  await fs.writeFile(path.join(out, '.caliris-ejected'), 'Ejected from Caliris.\n');
  console.log(`Caliris: ejected standalone Electron project to ${out}`);
  console.log(`Next steps:\n  cd ${out}\n  npm install\n  npm start`);
  return out;
}

module.exports = {
  defineConfig,
  loadProjectConfig,
  prepare,
  build,
  dev,
  mobile,
  preview,
  setup,
  init,
  create,
  doctor,
  eject,
  initCi,
  buildNsisScript,
  buildLinuxDesktopEntry,
  generateUpdateManifest,
  findLinuxExecutable,
  findPackagedExecutable,
  getAvailablePort,
  pruneElectronLocales,
};
