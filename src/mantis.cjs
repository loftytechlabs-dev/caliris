'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const VERSO_REV = 'dc1c1bfeadf65f3f4e38a4a3c6c960a70b749337';
const SOURCE_EXTENSIONS = new Set([
  '.html', '.htm', '.css', '.js', '.mjs', '.cjs', '.json', '.svg', '.png',
  '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.avif', '.woff', '.woff2',
  '.ttf', '.otf', '.wasm', '.webmanifest', '.txt', '.xml', '.mp3', '.mp4',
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

function hostTriple() {
  const host = `${process.platform}-${process.arch}`;
  const triples = {
    'darwin-x64': 'x86_64-apple-darwin',
    'darwin-arm64': 'aarch64-apple-darwin',
    'win32-x64': 'x86_64-pc-windows-msvc',
    'linux-x64': 'x86_64-unknown-linux-gnu',
  };
  if (!triples[host]) throw new Error(`Unsupported desktop target: ${host}`);
  return triples[host];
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

function managerCommand(manager) {
  return manager === 'bun' ? require.resolve('bun/bin/bun.exe') : manager;
}

async function ensureProjectDependencies(project, pkg, manager) {
  if (!(pkg.dependencies || pkg.devDependencies) || await exists(path.join(project, 'node_modules'))) return;
  const hasLock = manager === 'npm' && await exists(path.join(project, 'package-lock.json'));
  const args = manager === 'npm'
    ? [hasLock ? 'ci' : 'install']
    : manager === 'pnpm'
      ? ['install', ...(await exists(path.join(project, 'pnpm-lock.yaml')) ? ['--frozen-lockfile'] : [])]
      : manager === 'yarn'
        ? ['install']
        : ['install'];
  console.log(`Mantis: installing project dependencies with ${manager}`);
  await run(managerCommand(manager), args, project);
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

async function copyFrontend(source, destination, root) {
  const blocked = new Set(['node_modules', '.git', '.mantis', 'mantis-dist', 'coverage']);
  const options = {
    recursive: true,
    filter: async (file) => {
      if (file === source) return true;
      const base = path.basename(file);
      if (base.startsWith('.') || blocked.has(base)) return false;
      const stat = await fs.lstat(file);
      if (stat.isSymbolicLink()) return false;
      return !root || stat.isDirectory() || SOURCE_EXTENSIONS.has(path.extname(base).toLowerCase());
    },
  };
  if (root) {
    await fs.mkdir(destination, { recursive: true });
    for (const entry of await fs.readdir(source)) {
      await fs.cp(path.join(source, entry), path.join(destination, entry), options);
    }
  } else {
    await fs.cp(source, destination, options);
  }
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

function validateDevtoolsPort(raw) {
  if (raw === undefined || raw === null) return null;
  if (!Number.isInteger(raw) || raw < 0 || raw > 65535) {
    throw new Error('devtoolsPort must be an integer between 0 and 65535');
  }
  return raw;
}

function resolveBundles(optionBundles, configBundles) {
  const defaultBundle = process.platform === 'darwin' ? 'app' : process.platform === 'win32' ? 'nsis' : 'deb';
  const raw = optionBundles ?? configBundles ?? defaultBundle;
  const list = Array.isArray(raw) ? raw : String(raw).split(',').map(s => s.trim()).filter(Boolean);
  if (!list.length || !list.every(b => /^[a-z0-9-]+$/i.test(b))) {
    throw new Error('bundles must be a comma-separated list or array of valid Tauri bundle targets');
  }
  return list.join(',');
}

async function writeGenerated(project, name, version, identifier, frontend, backend, options = {}) {
  const generated = path.join(project, '.mantis', 'generated');
  await fs.rm(path.join(generated, 'frontend'), { recursive: true, force: true });
  await fs.rm(path.join(generated, 'backend-entry.mjs'), { force: true });
  await fs.rm(path.join(generated, 'src-tauri', 'icons'), { recursive: true, force: true });
  await fs.rm(path.join(generated, 'src-tauri', 'mantis-assets'), { recursive: true, force: true });
  await fs.rm(path.join(generated, 'src-tauri', 'binaries'), { recursive: true, force: true });
  await fs.mkdir(path.join(generated, 'src-tauri', 'src'), { recursive: true });
  await fs.mkdir(path.join(generated, 'src-tauri', 'capabilities'), { recursive: true });
  if (frontend) {
    await copyFrontend(frontend.directory, path.join(generated, 'frontend'), frontend.root);
  } else {
    await fs.mkdir(path.join(generated, 'frontend'), { recursive: true });
    await fs.writeFile(path.join(generated, 'frontend', 'index.html'), '<!doctype html><html><head><meta charset="utf-8"><title>Starting app</title></head><body style="font:16px system-ui;padding:2rem">Starting your app…</body></html>');
  }

  if (backend) {
    const assetDir = path.join(generated, 'src-tauri', 'mantis-assets');
    await fs.mkdir(assetDir, { recursive: true });
    await fs.writeFile(path.join(assetDir, 'README.txt'), 'Resources bundled by Mantis.');
    for (const asset of backend.assets) {
      const source = path.join(project, asset);
      if (await exists(source)) {
        await assertInsideProject(project, source, 'backend.assets item');
        await copyFrontend(source, path.join(assetDir, asset), false);
      }
    }
    await fs.mkdir(path.join(generated, 'src-tauri', 'binaries'), { recursive: true });
    const triple = hostTriple();
    const binary = path.join(generated, 'src-tauri', 'binaries', `mantis-backend-${triple}${process.platform === 'win32' ? '.exe' : ''}`);
    const relativeEntry = path.relative(generated, path.join(project, backend.entry)).split(path.sep).join('/');
    const importSpecifier = relativeEntry.startsWith('.') ? relativeEntry : `./${relativeEntry}`;
    const backendWrapper = path.join(generated, 'backend-entry.mjs');
    await fs.writeFile(
      backendWrapper,
      `if (process.env.MANTIS_WATCH_STDIN === '1') {\n  process.stdin.resume();\n  const shutdown = () => process.exit(0);\n  process.stdin.once('end', shutdown);\n  process.stdin.once('close', shutdown);\n}\nawait import(${JSON.stringify(importSpecifier)});\n`
    );
    console.log(`Mantis: bundling Node server from ${backend.entry}`);
    await run(require.resolve('bun/bin/bun.exe'), ['build', '--compile', backendWrapper, '--outfile', binary], project);
  }

  const buildConfig = { frontendDist: '../frontend' };
  if (options.devUrl) buildConfig.devUrl = options.devUrl;

  const cargo = `[package]\nname = "mantis_generated"\nversion = ${JSON.stringify(version)}\nedition = "2024"\n\n[build-dependencies]\ntauri-build = "=2.3.1"\ntauri-runtime-verso-build = { git = "https://github.com/versotile-org/tauri-runtime-verso", rev = "${VERSO_REV}" }\n\n[dependencies]\ntauri = { version = "=2.7.0", default-features = false, features = ["common-controls-v6"] }\ntauri-runtime-verso = { git = "https://github.com/versotile-org/tauri-runtime-verso", rev = "${VERSO_REV}" }\n`;
  const config = {
    $schema: 'https://schema.tauri.app/config/2',
    productName: name,
    version,
    identifier,
    build: buildConfig,
    app: { withGlobalTauri: true, windows: [options.window || { title: name, width: 1000, height: 700, minWidth: 500, minHeight: 360 }] },
    bundle: {
      active: true,
      icon: ['icons/icon.icns', 'icons/icon.ico', 'icons/icon.png'],
      externalBin: backend ? ['versoview/versoview', 'binaries/mantis-backend'] : ['versoview/versoview'],
    },
  };
  if (backend) config.bundle.resources = ['mantis-assets/'];
  const allowedOrigins = options.allowedOrigins || [];
  const originsLiteral = allowedOrigins.map(x => JSON.stringify(x)).join(', ');
  const devtoolsLiteral = options.devtoolsPort === null || options.devtoolsPort === undefined ? 'None' : `Some(${options.devtoolsPort})`;
  const templateName = backend ? 'server-main.rs' : 'app-main.rs';
  const mainTemplate = await fs.readFile(path.join(__dirname, '..', 'templates', templateName), 'utf8');
  const main = mainTemplate
    .replace('/*MANTIS_ALLOWED_ORIGINS*/', originsLiteral)
    .replace('/*MANTIS_DEVTOOLS_PORT*/', devtoolsLiteral);
  const bridge = await fs.readFile(path.join(__dirname, '..', 'templates', 'bridge.rs'), 'utf8');
  await Promise.all([
    fs.writeFile(path.join(generated, 'src-tauri', 'Cargo.toml'), cargo),
    fs.writeFile(path.join(generated, 'src-tauri', 'build.rs'), 'fn main() {\n    tauri_runtime_verso_build::get_verso_as_external_bin().expect("download Verso");\n    tauri_build::build();\n}\n'),
    fs.writeFile(path.join(generated, 'src-tauri', 'src', 'bridge.rs'), bridge),
    fs.writeFile(path.join(generated, 'src-tauri', 'src', 'main.rs'), main),
    fs.writeFile(path.join(generated, 'src-tauri', 'tauri.conf.json'), JSON.stringify(config, null, 2) + '\n'),
    fs.writeFile(path.join(generated, 'src-tauri', 'capabilities', 'main.json'), JSON.stringify({ identifier: 'main', windows: ['main'], permissions: [] }, null, 2) + '\n'),
  ]);
  return generated;
}

async function prepare(projectInput, prepareOptions = {}) {
  hostTriple();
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
  const devtoolsPort = validateDevtoolsPort(prepareOptions.devtoolsPort ?? config.devtoolsPort);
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
      devCommand = [managerCommand(manager), 'run', 'dev'];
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
      await run(managerCommand(manager), ['run', 'build'], project);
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
    devtoolsPort,
    devUrl: prepareOptions.mode === 'dev' ? devUrl : undefined,
  });
  const cli = require.resolve('@tauri-apps/cli/tauri.js');
  const iconDir = path.join(generated, 'src-tauri', 'icons');
  if (config.icon) {
    const icon = path.resolve(project, validateRelativePath(config.icon, 'icon'));
    await assertInsideProject(project, icon, 'icon');
    await run(process.execPath, [cli, 'icon', icon, '--output', iconDir], generated);
  } else {
    await fs.cp(path.resolve(__dirname, '..', 'assets', 'default-icons'), iconDir, { recursive: true });
  }
  console.log(`Mantis: generated desktop project at ${generated}`);
  return { generated, project, name, version, identifier, backend, frontend, config, window: windowConfig, allowedOrigins, devtoolsPort, devUrl, devCommand };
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

function cacheDir() {
  return path.resolve(process.env.MANTIS_CACHE_DIR || path.join(os.homedir(), '.mantis', 'cache'));
}

function cargoTargetDir() {
  return path.resolve(process.env.CARGO_TARGET_DIR || path.join(cacheDir(), 'target'));
}

async function prepareNativeCache(generated, profile) {
  const root = cacheDir();
  const target = cargoTargetDir();
  await fs.mkdir(root, { recursive: true });
  await fs.mkdir(target, { recursive: true });

  const lockDest = path.join(generated, 'src-tauri', 'Cargo.lock');
  const lockCache = path.join(root, 'Cargo.lock');
  if (!(await exists(lockDest)) && await exists(lockCache)) {
    await fs.copyFile(lockCache, lockDest);
  }

  const triple = hostTriple();
  const ext = process.platform === 'win32' ? '.exe' : '';
  const versoName = `versoview-${triple}${ext}`;
  const versoDestDir = path.join(generated, 'src-tauri', 'versoview');
  const versoCacheDir = path.join(root, 'versoview');
  if (!(await exists(path.join(versoDestDir, versoName))) && await exists(path.join(versoCacheDir, versoName))) {
    await fs.mkdir(versoDestDir, { recursive: true });
    await fs.copyFile(path.join(versoCacheDir, versoName), path.join(versoDestDir, versoName));
    if (await exists(path.join(versoCacheDir, 'versoview-version.txt'))) {
      await fs.copyFile(path.join(versoCacheDir, 'versoview-version.txt'), path.join(versoDestDir, 'versoview-version.txt'));
    }
  }

  if (!(await exists(path.join(target, profile)))) {
    console.log(`Mantis: warming ${profile} native cache in ${target} (reused across projects)`);
  }
  return target;
}

async function persistNativeCache(generated) {
  const root = cacheDir();
  await fs.mkdir(root, { recursive: true });

  const lockSrc = path.join(generated, 'src-tauri', 'Cargo.lock');
  const lockCache = path.join(root, 'Cargo.lock');
  if (await exists(lockSrc) && !(await exists(lockCache))) {
    await fs.copyFile(lockSrc, lockCache);
  }

  const triple = hostTriple();
  const ext = process.platform === 'win32' ? '.exe' : '';
  const versoName = `versoview-${triple}${ext}`;
  const versoSrcDir = path.join(generated, 'src-tauri', 'versoview');
  const versoCacheDir = path.join(root, 'versoview');
  if (await exists(path.join(versoSrcDir, versoName)) && !(await exists(path.join(versoCacheDir, versoName)))) {
    await fs.mkdir(versoCacheDir, { recursive: true });
    await fs.copyFile(path.join(versoSrcDir, versoName), path.join(versoCacheDir, versoName));
    if (await exists(path.join(versoSrcDir, 'versoview-version.txt'))) {
      await fs.copyFile(path.join(versoSrcDir, 'versoview-version.txt'), path.join(versoCacheDir, 'versoview-version.txt'));
    }
  }
}

async function hasCommand(command) {
  return new Promise((resolve) => {
    const target = resolveSpawn(command, ['--version']);
    const child = spawn(target.bin, target.args, { stdio: 'ignore', shell: false });
    child.once('error', () => resolve(false));
    child.once('close', (code) => resolve(code === 0));
  });
}

async function setup(options = {}) {
  if (options.bestEffort && process.env.MANTIS_SKIP_POSTINSTALL === '1') return;
  hostTriple();
  const root = cacheDir();
  const target = cargoTargetDir();
  const triple = hostTriple();
  const ext = process.platform === 'win32' ? '.exe' : '';
  const versoCached = path.join(root, 'versoview', `versoview-${triple}${ext}`);
  const releaseTarget = path.join(target, 'release');
  const lockCached = path.join(root, 'Cargo.lock');

  if (!options.force && await exists(versoCached) && await exists(releaseTarget) && await exists(lockCached)) {
    console.log(`Mantis: Verso and native cache already ready in ${root}`);
    return;
  }

  if (!(await hasCommand('cargo'))) {
    const msg = 'Mantis: Rust/Cargo not found. Install Rust from https://rustup.rs and run "mantis setup".';
    if (options.bestEffort) {
      console.warn(msg);
      return;
    }
    throw new Error(msg);
  }

  const warmup = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-setup-'));
  try {
    await fs.writeFile(path.join(warmup, 'index.html'), '<!doctype html><html><title>Mantis</title><h1>Ready</h1></html>');
    const prepared = await prepare(warmup);
    const targetDir = await prepareNativeCache(prepared.generated, 'release');
    const cli = require.resolve('@tauri-apps/cli/tauri.js');
    console.log('Mantis: downloading Verso and building shared native cache (one-time setup)');
    await run(process.execPath, [cli, 'build', '--no-bundle'], prepared.generated, { CARGO_TARGET_DIR: targetDir });
    await persistNativeCache(prepared.generated);
    console.log(`Mantis: Verso and native cache ready in ${root}`);
  } catch (error) {
    if (options.bestEffort) {
      console.warn(`Mantis: skipped automatic native setup (${error.message}). Run "mantis setup" later.`);
      return;
    }
    throw error;
  } finally {
    await fs.rm(warmup, { recursive: true, force: true });
  }
}

async function dev(projectInput, options = {}) {
  const devtoolsPort = validateDevtoolsPort(options.devtoolsPort ?? 9222);
  const prepared = await prepare(projectInput, { mode: 'dev', url: options.url, devtoolsPort });
  const targetDir = await prepareNativeCache(prepared.generated, 'release');
  const cli = require.resolve('@tauri-apps/cli/tauri.js');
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
    console.log(`Mantis: starting desktop dev mode${prepared.devUrl ? ` (${prepared.devUrl})` : ''} with devtools port ${devtoolsPort}`);
    await run(process.execPath, [cli, 'dev', '--release', '--no-watch'], prepared.generated, {
      MANTIS_DEVTOOLS_PORT: String(devtoolsPort),
      CARGO_TARGET_DIR: targetDir,
    });
  } finally {
    await persistNativeCache(prepared.generated).catch(() => {});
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
  const targetDir = await prepareNativeCache(generated, 'release');
  const bundleDir = path.join(targetDir, 'release', 'bundle');
  await fs.rm(bundleDir, { recursive: true, force: true });
  const cli = require.resolve('@tauri-apps/cli/tauri.js');
  const bundle = resolveBundles(options.bundles, prepared.config.bundles);
  console.log(`Mantis: packaging ${process.platform} desktop app (${bundle})`);
  await run(process.execPath, [cli, 'build', '--bundles', bundle], generated, { CARGO_TARGET_DIR: targetDir });
  await persistNativeCache(generated);
  const fallbackBundleDir = path.join(generated, 'src-tauri', 'target', 'release', 'bundle');
  const source = (await exists(bundleDir)) ? bundleDir : fallbackBundleDir;
  if (!(await exists(source))) throw new Error(`Build finished without a bundle at ${source}`);
  if (await exists(out) && !(await exists(path.join(out, '.mantis-output')))) {
    throw new Error(`Output directory already exists and was not created by Mantis: ${out}`);
  }
  await fs.rm(out, { recursive: true, force: true });
  await fs.cp(source, out, { recursive: true });
  await fs.writeFile(path.join(out, '.mantis-output'), 'Generated by Mantis.\n');
  console.log(`Mantis: desktop app ready in ${out}`);
}

async function findPackagedExecutable(project, out) {
  if (process.platform === 'darwin') {
    const macosDir = path.join(out, 'macos');
    if (await exists(macosDir)) {
      const entries = await fs.readdir(macosDir);
      const appName = entries.find((entry) => entry.endsWith('.app'));
      if (appName) {
        const exe = path.join(macosDir, appName, 'Contents', 'MacOS', 'mantis_generated');
        if (await exists(exe)) return exe;
      }
    }
  }
  const exeName = process.platform === 'win32' ? 'mantis_generated.exe' : 'mantis_generated';
  const localReleaseExe = path.join(project, '.mantis', 'generated', 'src-tauri', 'target', 'release', exeName);
  if (await exists(localReleaseExe)) return localReleaseExe;
  return null;
}

async function preview(projectInput, options = {}) {
  const project = path.resolve(projectInput);
  const out = path.resolve(options.out || path.join(project, 'mantis-dist'));
  let executable = options.rebuild ? null : await findPackagedExecutable(project, out);
  if (!executable) {
    await build(project, { out, bundles: options.bundles });
    executable = await findPackagedExecutable(project, out);
  }
  if (!executable) throw new Error(`Could not locate packaged app executable in ${out}`);
  console.log(`Mantis: previewing ${executable}`);
  await run(executable, [], path.dirname(executable));
}

module.exports = { prepare, build, dev, preview, setup, findPackagedExecutable };
