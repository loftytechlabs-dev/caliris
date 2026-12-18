'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { packager } = require('@electron/packager');
const png2icons = require('png2icons');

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
  return { entry: explicit.entry, assets };
}

async function detectBackend(project, config, pkg) {
  if (config.backend === false) return null;
  const explicit = validateBackendConfig(config);
  let entry = explicit?.entry;
  if (!entry && (pkg.dependencies?.express || pkg.dependencies?.fastify || pkg.dependencies?.koa)) {
    for (const candidate of [pkg.main, 'server.js', 'server.mjs', 'server.ts', 'app.js', 'index.js']) {
      if (candidate && await exists(path.join(project, candidate))) { entry = candidate; break; }
    }
  }
  if (!entry) return null;
  validateRelativePath(entry, 'backend.entry');
  if (!(await exists(path.join(project, entry)))) throw new Error(`Backend entry does not exist: ${entry}`);
  await assertInsideProject(project, path.join(project, entry), 'backend.entry');
  const assets = explicit?.assets || ['public', 'views', 'dist', 'build', 'out'];
  return { entry, assets };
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

async function copyBackendFiles(project, destination, backend) {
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
}

async function writeIcons(project, generated, iconPathConfig) {
  const defaultsDir = path.resolve(__dirname, '..', 'assets', 'default-icons');
  if (!iconPathConfig) {
    await Promise.all([
      fs.copyFile(path.join(defaultsDir, 'icon.png'), path.join(generated, 'icon.png')),
      fs.copyFile(path.join(defaultsDir, 'icon.icns'), path.join(generated, 'icon.icns')),
      fs.copyFile(path.join(defaultsDir, 'icon.ico'), path.join(generated, 'icon.ico')),
    ]);
    return;
  }
  const iconFile = path.resolve(project, validateRelativePath(iconPathConfig, 'icon'));
  await assertInsideProject(project, iconFile, 'icon');
  if (path.extname(iconFile).toLowerCase() !== '.png') {
    throw new Error('icon must be a square .png file');
  }
  const pngBuffer = await fs.readFile(iconFile);
  await fs.writeFile(path.join(generated, 'icon.png'), pngBuffer);
  const icns = png2icons.createICNS(pngBuffer, png2icons.BILINEAR, 0);
  const ico = png2icons.createICO(pngBuffer, png2icons.BILINEAR, 0, false);
  if (icns) await fs.writeFile(path.join(generated, 'icon.icns'), icns);
  else await fs.copyFile(path.join(defaultsDir, 'icon.icns'), path.join(generated, 'icon.icns'));
  if (ico) await fs.writeFile(path.join(generated, 'icon.ico'), ico);
  else await fs.copyFile(path.join(defaultsDir, 'icon.ico'), path.join(generated, 'icon.ico'));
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

  if (backend) {
    console.log(`Mantis: preparing Node server from ${backend.entry}`);
    await copyBackendFiles(project, path.join(generated, 'backend'), backend);
  }

  const runtimeConfig = {
    name,
    version,
    identifier,
    window: options.window || { title: name, width: 1000, height: 700, minWidth: 500, minHeight: 360 },
    allowedOrigins: options.allowedOrigins || [],
    devUrl: options.devUrl || null,
    devMode: Boolean(options.devMode),
    backend: backend ? { entry: backend.entry } : null,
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
    writeIcons(project, generated, options.icon),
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
    } else if (!devUrl && pkg.scripts?.dev && (pkg.devDependencies?.vite || pkg.dependencies?.vite)) {
      devCommand = [manager, 'run', 'dev'];
      devUrl = 'http://localhost:5173';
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

  const backend = skipProdBuild && config.backend === undefined && !(pkg.dependencies?.express || pkg.dependencies?.fastify || pkg.dependencies?.koa)
    ? null
    : await detectBackend(project, config, pkg);
  const frontend = backend || skipProdBuild ? null : await findFrontend(project, config);
  if (frontend) console.log(`Mantis: using web files from ${frontend.directory}`);

  const generated = await writeGenerated(project, name, version, identifier, frontend, backend, {
    window: windowConfig,
    allowedOrigins,
    icon: config.icon,
    devUrl: prepareOptions.mode === 'dev' ? devUrl : undefined,
    devMode: prepareOptions.mode === 'dev',
  });
  console.log(`Mantis: prepared desktop app at ${generated}`);
  return { generated, project, name, version, identifier, backend, frontend, config, window: windowConfig, allowedOrigins, devUrl, devCommand };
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
    const appPaths = await packager({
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
    });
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
  const appDir = entries[0];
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

module.exports = { prepare, build, dev, preview, setup, findPackagedExecutable };
