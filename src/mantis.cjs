'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { packager } = require('@electron/packager');
const esbuild = require('esbuild');
const png2icons = require('png2icons');
const { Resvg } = require('@resvg/resvg-js');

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
  throw new Error('No index.html found. Set frontendDist in mantis.config.json for a custom build folder.');
}

function safeName(value) {
  const name = String(value).replace(/^@[^/]+\//, '').replace(/[^a-zA-Z0-9 -]/g, ' ').trim();
  return name || 'Mantis App';
}

function slug(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'app';
}

function platformFolder() {
  if (process.platform === 'darwin') return 'macos';
  if (process.platform === 'win32') return 'win32';
  return 'linux';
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
  console.log(`Mantis: installing project dependencies with ${manager}`);
  await run(manager, args, project);
}

function validateBackendConfig(config) {
  if (config.backend === undefined || config.backend === false) return null;
  const explicit = config.backend;
  if (!explicit || typeof explicit !== 'object' || Array.isArray(explicit)) {
    throw new Error('backend must be an object with an entry file');
  }
  if (!explicit.entry) throw new Error('backend.entry is required');
  validateRelativePath(explicit.entry, 'backend.entry');
  const assets = explicit.assets || ['public', 'views', 'dist', 'build', 'out'];
  if (!Array.isArray(assets) || !assets.every(x => typeof x === 'string')) {
    throw new Error('backend.assets must be an array of project paths');
  }
  assets.forEach(x => validateRelativePath(x, 'backend.assets item'));
  return { entry: explicit.entry, assets, bundle: explicit.bundle !== false };
}

async function detectBackend(project, config, pkg) {
  if (config.backend === false) return null;
  const explicit = validateBackendConfig(config);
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
  return { entry, assets, bundle: explicit ? explicit.bundle : true };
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
  for (const key of ['resizable', 'fullscreen', 'decorations', 'center', 'alwaysOnTop']) {
    if (raw[key] !== undefined) {
      if (typeof raw[key] !== 'boolean') throw new Error(`window.${key} must be a boolean`);
      win[key] = raw[key];
    }
  }
  return win;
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
  return {
    enabled: true,
    tooltip: raw.tooltip || defaultTitle,
    hideOnClose: raw.hideOnClose !== false,
    icon: raw.icon || null,
  };
}

function validateProtocol(raw) {
  if (raw === undefined) return null;
  if (typeof raw !== 'string' || !/^[a-z][a-z0-9+.-]*$/.test(raw)) {
    throw new Error('protocol must be a lowercase URI scheme such as "myapp"');
  }
  return raw;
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
  return {
    github: raw.github || null,
    url: raw.url || null,
    autoCheck: raw.autoCheck !== false,
  };
}

async function copyDirectoryFiltered(source, destination, rootFilter) {
  const blocked = new Set(['node_modules', '.git', '.mantis', 'mantis-dist', 'coverage']);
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
  const blocked = new Set(['node_modules', '.git', '.mantis', 'mantis-dist', 'coverage']);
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
  if (await exists(nodeModules)) {
    await fs.cp(nodeModules, path.join(destination, 'node_modules'), {
      recursive: true,
      dereference: true,
      filter: (file) => path.basename(file) !== '.bin',
    });
  }
  return backend.entry;
}

async function prepareBackend(project, destination, backend) {
  await fs.mkdir(destination, { recursive: true });
  const nodeModules = path.join(project, 'node_modules');
  const nativePkgs = await findNativeAddonPackages(nodeModules);

  if (!backend.bundle) {
    return copyFullBackend(project, destination, backend);
  }

  const outBundle = path.join(destination, 'mantis-server.cjs');
  try {
    await esbuild.build({
      entryPoints: [path.join(project, backend.entry)],
      bundle: true,
      platform: 'node',
      format: 'cjs',
      outfile: outBundle,
      external: ['electron', ...nativePkgs],
      logLevel: 'silent',
    });
  } catch {
    return copyFullBackend(project, destination, backend);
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
  return 'mantis-server.cjs';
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
  const generated = path.join(project, '.mantis', 'generated');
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
    console.log(`Mantis: preparing Node server from ${backend.entry}`);
    bundledEntry = await prepareBackend(project, path.join(generated, 'backend'), backend);
  }

  const runtimeConfig = {
    name,
    version,
    identifier,
    window: options.window || { title: name, width: 1000, height: 700, minWidth: 500, minHeight: 360 },
    allowedOrigins: options.allowedOrigins || [],
    tray: options.tray || null,
    singleInstance: Boolean(options.singleInstance),
    protocol: options.protocol || null,
    updater: options.updater || null,
    devUrl: options.devUrl || null,
    devMode: Boolean(options.devMode),
    backend: bundledEntry ? { entry: bundledEntry } : null,
  };

  const pkgJson = {
    name: slug(name),
    version,
    main: 'main.js',
    private: true,
  };

  const templateDir = path.join(__dirname, '..', 'templates', 'electron');
  await Promise.all([
    fs.copyFile(path.join(templateDir, 'main.js'), path.join(generated, 'main.js')),
    fs.copyFile(path.join(templateDir, 'preload.js'), path.join(generated, 'preload.js')),
    fs.writeFile(path.join(generated, 'package.json'), JSON.stringify(pkgJson, null, 2) + '\n'),
    fs.writeFile(path.join(generated, 'mantis.runtime.json'), JSON.stringify(runtimeConfig, null, 2) + '\n'),
    writeIcons(project, generated, options.icon, options.tray?.icon),
  ]);

  return generated;
}

async function prepare(projectInput, prepareOptions = {}) {
  const project = path.resolve(projectInput);
  const stat = await fs.stat(project).catch(() => null);
  if (!stat?.isDirectory()) throw new Error(`Project directory does not exist: ${project}`);
  const config = await readJson(path.join(project, 'mantis.config.json'));
  const pkg = await readJson(path.join(project, 'package.json'));
  const name = safeName(config.name || pkg.productName || pkg.name || path.basename(project));
  const version = config.version || pkg.version || '0.1.0';
  if (!/^\d+\.\d+\.\d+/.test(version)) throw new Error('App version must start with major.minor.patch');
  const appSegment = slug(name).replace(/-/g, '').replace(/^[^a-zA-Z]+/, '') || 'app';
  const identifier = config.identifier || `app.mantis.${appSegment}`;
  if (!/^[a-zA-Z][a-zA-Z0-9-]*(\.[a-zA-Z0-9-]+)+$/.test(identifier)) throw new Error('Invalid app identifier');
  const windowConfig = validateWindowConfig(config.window, name);
  const allowedOrigins = validateAllowedOrigins(config.allowedOrigins);
  const tray = validateTrayConfig(config.tray, name);
  const protocol = validateProtocol(config.protocol);
  const updater = validateUpdaterConfig(config.updater);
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
      console.log(`Mantis: building frontend with ${config.buildCommand.join(' ')}`);
      await run(config.buildCommand[0], config.buildCommand.slice(1), project);
    } else if (pkg.scripts?.build) {
      console.log(`Mantis: building project with ${manager} run build`);
      await run(manager, ['run', 'build'], project);
    }
  }

  const backend = skipProdBuild && config.backend === undefined && !(pkg.dependencies?.express || pkg.dependencies?.fastify || pkg.dependencies?.koa || pkg.dependencies?.hono || pkg.dependencies?.['@hono/node-server'])
    ? null
    : await detectBackend(project, config, pkg);
  const frontend = backend || skipProdBuild ? null : await findFrontend(project, config);
  if (frontend) console.log(`Mantis: using web files from ${frontend.directory}`);

  const generated = await writeGenerated(project, name, version, identifier, frontend, backend, {
    window: windowConfig,
    allowedOrigins,
    tray,
    singleInstance: Boolean(config.singleInstance),
    protocol,
    updater,
    icon: config.icon,
    devUrl: prepareOptions.mode === 'dev' ? devUrl : undefined,
    devMode: prepareOptions.mode === 'dev',
  });
  console.log(`Mantis: prepared desktop app at ${generated}`);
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
    updater,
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
    throw new Error(`Prebuilt Chromium runtime missing at ${electronBin}. Reinstall mantis-desktop without --ignore-scripts.`);
  }
  console.log(`Mantis: prebuilt Chromium runtime ready (${electronBin})`);
}

async function dev(projectInput, options = {}) {
  const electronBin = getElectronBinary();
  const prepared = await prepare(projectInput, { mode: 'dev', url: options.url });
  let devServer = null;
  if (prepared.devCommand) {
    const [cmd, ...args] = prepared.devCommand;
    const target = resolveSpawn(cmd, args);
    console.log(`Mantis: starting dev server (${prepared.devCommand.join(' ')})`);
    devServer = spawn(target.bin, target.args, { cwd: prepared.project, stdio: 'inherit', shell: false });
  }
  try {
    if (prepared.devCommand && prepared.devUrl) {
      await waitForUrl(prepared.devUrl);
    }
    console.log(`Mantis: launching Chromium dev mode${prepared.devUrl ? ` (${prepared.devUrl})` : ''}`);
    await run(electronBin, [prepared.generated], prepared.project, {
      MANTIS_DEV_MODE: '1',
      ...(options.devtools ? { MANTIS_OPEN_DEVTOOLS: '1' } : {}),
    });
  } finally {
    if (devServer && !devServer.killed) devServer.kill();
  }
}

async function createInstaller(targetPlatformOut, prepared) {
  const baseName = `${slug(prepared.name)}-${prepared.version}`;
  if (process.platform === 'darwin') {
    const entries = await fs.readdir(targetPlatformOut);
    const appBundle = entries.find((e) => e.endsWith('.app'));
    if (!appBundle) return null;
    const dmgStage = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-dmg-'));
    try {
      await fs.cp(path.join(targetPlatformOut, appBundle), path.join(dmgStage, appBundle), { recursive: true, verbatimSymlinks: true });
      await fs.symlink('/Applications', path.join(dmgStage, 'Applications'));
      const dmgOut = path.join(targetPlatformOut, `${baseName}.dmg`);
      console.log(`Mantis: creating macOS DMG installer (${path.basename(dmgOut)})`);
      await run('hdiutil', ['create', '-volname', prepared.name, '-srcfolder', dmgStage, '-ov', '-format', 'UDZO', dmgOut], targetPlatformOut);
      return dmgOut;
    } finally {
      await fs.rm(dmgStage, { recursive: true, force: true });
    }
  }
  if (process.platform === 'win32') {
    const entries = await fs.readdir(targetPlatformOut);
    const appDir = entries[0];
    if (!appDir) return null;
    const zipOut = path.join(targetPlatformOut, `${baseName}-win32-${process.arch}.zip`);
    console.log(`Mantis: creating Windows ZIP archive (${path.basename(zipOut)})`);
    await run('powershell', ['-NoProfile', '-Command', `Compress-Archive -Path '${path.join(targetPlatformOut, appDir)}' -DestinationPath '${zipOut}' -Force`], targetPlatformOut);
    return zipOut;
  }
  const entries = await fs.readdir(targetPlatformOut);
  const appDir = entries[0];
  if (!appDir) return null;
  const tarOut = path.join(targetPlatformOut, `${baseName}-linux-${process.arch}.tar.gz`);
  console.log(`Mantis: creating Linux tar.gz archive (${path.basename(tarOut)})`);
  await run('tar', ['-czf', tarOut, '-C', targetPlatformOut, appDir], targetPlatformOut);
  return tarOut;
}

async function build(projectInput, outOrOptions) {
  const options = typeof outOrOptions === 'string' ? { out: outOrOptions } : (outOrOptions || {});
  const project = path.resolve(projectInput);
  const generated = path.join(project, '.mantis', 'generated');
  const out = path.resolve(options.out || path.join(project, 'mantis-dist'));
  if (out === project || project.startsWith(out + path.sep)) throw new Error('Output directory cannot contain the project');
  if (out === generated || out.startsWith(generated + path.sep) || generated.startsWith(out + path.sep)) {
    throw new Error('Output directory cannot overlap Mantis build files');
  }
  if (await exists(out) && !(await exists(path.join(out, '.mantis-output')))) {
    throw new Error(`Output directory already exists and was not created by Mantis: ${out}`);
  }
  const prepared = await prepare(project);
  const staging = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-pack-'));
  try {
    console.log(`Mantis: packaging ${process.platform} Chromium desktop app`);
    const packOptions = {
      dir: prepared.generated,
      out: staging,
      name: prepared.name,
      appVersion: prepared.version,
      appBundleId: prepared.identifier,
      platform: process.platform,
      arch: process.arch,
      icon: path.join(prepared.generated, 'icon'),
      overwrite: true,
      quiet: true,
      asar: !prepared.backend,
    };
    if (prepared.protocol) {
      packOptions.protocols = [{ name: `${prepared.name} URL`, schemes: [prepared.protocol] }];
    }
    const appPaths = await packager(packOptions);
    if (!appPaths.length) throw new Error('Packaging finished without an app bundle');

    const platformDir = platformFolder();
    await fs.rm(out, { recursive: true, force: true });
    const targetPlatformOut = path.join(out, platformDir);
    await fs.mkdir(targetPlatformOut, { recursive: true });
    for (const builtPath of appPaths) {
      if (process.platform === 'darwin') {
        const entries = await fs.readdir(builtPath);
        const appBundle = entries.find((entry) => entry.endsWith('.app'));
        if (!appBundle) throw new Error(`Expected .app bundle in ${builtPath}`);
        await fs.cp(path.join(builtPath, appBundle), path.join(targetPlatformOut, appBundle), { recursive: true, verbatimSymlinks: true });
      } else {
        await fs.cp(builtPath, path.join(targetPlatformOut, path.basename(builtPath)), { recursive: true, verbatimSymlinks: true });
      }
    }
    if (options.installer || prepared.config.installer) {
      await createInstaller(targetPlatformOut, prepared);
    }
    await fs.writeFile(path.join(out, '.mantis-output'), 'Generated by Mantis.\n');
    console.log(`Mantis: desktop app ready in ${out}`);
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
}

async function findPackagedExecutable(project, out) {
  const platformDir = path.join(out, platformFolder());
  if (!(await exists(platformDir))) return null;
  const entries = await fs.readdir(platformDir);
  if (process.platform === 'darwin') {
    const appName = entries.find((entry) => entry.endsWith('.app'));
    if (!appName) return null;
    const base = appName.slice(0, -4);
    const exe = path.join(platformDir, appName, 'Contents', 'MacOS', base);
    return (await exists(exe)) ? exe : null;
  }
  const appDir = entries.find((entry) => !entry.endsWith('.zip') && !entry.endsWith('.tar.gz') && !entry.endsWith('.deb'));
  if (!appDir) return null;
  const dirPath = path.join(platformDir, appDir);
  const files = await fs.readdir(dirPath);
  if (process.platform === 'win32') {
    const exeName = files.find((f) => f.toLowerCase().endsWith('.exe') && !f.toLowerCase().includes('uninstall'));
    return exeName ? path.join(dirPath, exeName) : null;
  }
  for (const file of files) {
    const full = path.join(dirPath, file);
    const stat = await fs.lstat(full);
    if (stat.isFile() && !file.includes('.') && (stat.mode & 0o111) !== 0) return full;
  }
  return null;
}

async function preview(projectInput, options = {}) {
  const project = path.resolve(projectInput);
  const out = path.resolve(options.out || path.join(project, 'mantis-dist'));
  let executable = options.rebuild ? null : await findPackagedExecutable(project, out);
  if (!executable) {
    await build(project, { out });
    executable = await findPackagedExecutable(project, out);
  }
  if (!executable) throw new Error(`Could not locate packaged app executable in ${out}`);
  console.log(`Mantis: previewing ${executable}`);
  await run(executable, [], path.dirname(executable));
}

async function initCi(projectInput) {
  const project = path.resolve(projectInput);
  const stat = await fs.stat(project).catch(() => null);
  if (!stat?.isDirectory()) throw new Error(`Project directory does not exist: ${project}`);
  const workflowDir = path.join(project, '.github', 'workflows');
  const workflowFile = path.join(workflowDir, 'mantis-release.yml');
  await fs.mkdir(workflowDir, { recursive: true });
  const yaml = `name: Build Mantis Desktop App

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
      - run: npx github:loftytechlabs-dev/mantis build --installer
      # Optional: configure CSC_LINK / CSC_KEY_PASSWORD / APPLE_ID secrets for code signing
      - uses: actions/upload-artifact@v4
        with:
          name: mantis-app-\${{ matrix.os }}
          path: mantis-dist/
`;
  await fs.writeFile(workflowFile, yaml);
  console.log(`Mantis: created release workflow at ${workflowFile}`);
  return workflowFile;
}

module.exports = { prepare, build, dev, preview, setup, initCi, findPackagedExecutable };
