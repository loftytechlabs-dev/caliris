'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { existsSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { startMobileForwarder } = require('../src/mobile-server.cjs');
const {
  prepare,
  build,
  setup,
  init,
  create,
  doctor,
  eject,
  initCi,
  buildNsisScript,
  buildLinuxDesktopEntry,
  generateUpdateManifest,
  findPackagedExecutable,
  getAvailablePort,
  pruneElectronLocales,
} = require('../src/caliris.cjs');

const execFileAsync = promisify(execFile);

async function fixture(files) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'caliris-test-'));
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(root, name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content);
  }
  return root;
}

test('a plain web folder needs no package.json or Caliris config', async (t) => {
  const project = await fixture({
    'index.html': '<!doctype html><title>Sample</title><h1>Ready</h1>',
    'style.css': 'h1 { color: green; }',
    '.env': 'SECRET=do-not-copy',
  });
  t.after(() => fs.rm(project, { recursive: true, force: true }));
  const result = await prepare(project);
  assert.equal(result.frontend.root, true);
  assert.equal(existsSync(path.join(project, 'package.json')), false);
  assert.equal(existsSync(path.join(result.generated, 'frontend', 'index.html')), true);
  assert.equal(existsSync(path.join(result.generated, 'frontend', 'style.css')), true);
  assert.equal(existsSync(path.join(result.generated, 'frontend', '.env')), false);
  assert.equal(existsSync(path.join(result.generated, 'main.js')), true);
  assert.equal(existsSync(path.join(result.generated, 'preload.js')), true);
  const runtime = JSON.parse(await fs.readFile(path.join(result.generated, 'caliris.runtime.json'), 'utf8'));
  assert.equal(runtime.backend, null);
});

test('rejects a frontend symlink outside the project', { skip: process.platform === 'win32' }, async (t) => {
  const project = await fixture({ 'caliris.config.json': JSON.stringify({ frontendDist: 'output' }) });
  const external = await fixture({ 'index.html': '<h1>Outside</h1>' });
  t.after(() => Promise.all([fs.rm(project, { recursive: true, force: true }), fs.rm(external, { recursive: true, force: true })]));
  await fs.symlink(external, path.join(project, 'output'));
  await assert.rejects(prepare(project), /frontendDist must stay inside the project/);
});

test('does not overwrite an unrelated output directory', async (t) => {
  const project = await fixture({ 'index.html': '<h1>Ready</h1>' });
  const out = path.join(project, 'user-output');
  await fs.mkdir(out);
  await fs.writeFile(path.join(out, 'important.txt'), 'keep');
  t.after(() => fs.rm(project, { recursive: true, force: true }));
  await assert.rejects(build(project, out), /was not created by Caliris/);
  assert.equal(await fs.readFile(path.join(out, 'important.txt'), 'utf8'), 'keep');
});

test('supports custom caliris.config.json and sanitizes numeric project names', async (t) => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'caliris-num-'));
  const project = path.join(parent, '2048');
  await fs.mkdir(path.join(project, 'web-output'), { recursive: true });
  await fs.writeFile(path.join(project, 'web-output', 'index.html'), '<h1>2048</h1>');
  await fs.writeFile(
    path.join(project, 'caliris.config.json'),
    JSON.stringify({
      frontendDist: 'web-output',
      buildCommand: [process.execPath, '-e', 'require("node:fs").writeFileSync("web-output/built.txt", "ok")'],
    })
  );
  t.after(() => fs.rm(parent, { recursive: true, force: true }));
  const result = await prepare(project);
  assert.equal(result.identifier, 'app.caliris.app');
  assert.equal(existsSync(path.join(result.generated, 'frontend', 'built.txt')), true);
});

test('rejects invalid config values and path traversal', async (t) => {
  const project = await fixture({ 'index.html': '<h1>Hi</h1>' });
  t.after(() => fs.rm(project, { recursive: true, force: true }));

  await fs.writeFile(path.join(project, 'caliris.config.json'), JSON.stringify({ version: 'v1' }));
  await assert.rejects(prepare(project), /major\.minor\.patch/);

  await fs.writeFile(path.join(project, 'caliris.config.json'), JSON.stringify({ identifier: 'app..bad' }));
  await assert.rejects(prepare(project), /Invalid app identifier/);

  await fs.writeFile(path.join(project, 'caliris.config.json'), JSON.stringify({ frontendDist: '../outside' }));
  await assert.rejects(prepare(project), /inside the project/);
});

test('allows backend: false to skip Express auto-detection', async (t) => {
  const project = await fixture({
    'package.json': JSON.stringify({ name: 'hybrid', version: '1.0.0', dependencies: { express: '^5.0.0' } }),
    'node_modules/.keep': '',
    'server.js': 'console.log("unused");',
    'index.html': '<h1>Static UI</h1>',
    'caliris.config.json': JSON.stringify({ backend: false }),
  });
  t.after(() => fs.rm(project, { recursive: true, force: true }));
  const result = await prepare(project);
  assert.equal(result.backend, null);
  assert.equal(existsSync(path.join(result.generated, 'frontend', 'index.html')), true);
  assert.equal(existsSync(path.join(result.generated, 'backend')), false);
});

test('runs buildCommand before checking backend.entry, bundles JS with esbuild, and keeps native addons', async (t) => {
  const project = await fixture({
    'public/hello.txt': 'asset-ok',
    'node_modules/pure-js/index.js': 'module.exports = "bundled";',
    'node_modules/native-addon/build/Release/addon.node': 'binary',
    'node_modules/native-addon/package.json': '{"name":"native-addon"}',
    'caliris.config.json': JSON.stringify({
      name: 'Built Backend',
      buildCommand: [
        process.execPath,
        '-e',
        'const fs=require("node:fs");fs.mkdirSync("dist",{recursive:true});fs.writeFileSync("dist/server.js","const p=require(\\"pure-js\\");console.log(p);");',
      ],
      backend: { entry: 'dist/server.js', assets: ['public'] },
    }),
  });
  t.after(() => fs.rm(project, { recursive: true, force: true }));

  const result = await prepare(project);
  assert.equal(result.backend.entry, 'dist/server.js');
  assert.equal(existsSync(path.join(result.generated, 'backend', 'caliris-server.cjs')), true);
  assert.equal(existsSync(path.join(result.generated, 'backend', 'public', 'hello.txt')), true);
  assert.equal(existsSync(path.join(result.generated, 'backend', 'node_modules', 'pure-js')), false);
  assert.equal(existsSync(path.join(result.generated, 'backend', 'node_modules', 'native-addon', 'build', 'Release', 'addon.node')), true);
  const runtime = JSON.parse(await fs.readFile(path.join(result.generated, 'caliris.runtime.json'), 'utf8'));
  assert.deepEqual(runtime.backend, { entry: 'caliris-server.cjs' });
});

test('supports SVG icons, tray, singleInstance, protocol, and updater config', async (t) => {
  const project = await fixture({
    'index.html': '<h1>Pro</h1>',
    'logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#3ddc97"/></svg>',
    'caliris.config.json': JSON.stringify({
      icon: 'logo.svg',
      tray: { icon: 'logo.svg', tooltip: 'My Tray', hideOnClose: true },
      singleInstance: true,
      protocol: 'myapp',
      updater: { github: 'loftytechlabs-dev/caliris', autoCheck: false },
    }),
  });
  t.after(() => fs.rm(project, { recursive: true, force: true }));

  const result = await prepare(project);
  assert.equal(existsSync(path.join(result.generated, 'icon.png')), true);
  assert.equal(existsSync(path.join(result.generated, 'icon.icns')), true);
  assert.equal(existsSync(path.join(result.generated, 'icon.ico')), true);
  assert.equal(existsSync(path.join(result.generated, 'tray-icon.png')), true);
  const runtime = JSON.parse(await fs.readFile(path.join(result.generated, 'caliris.runtime.json'), 'utf8'));
  assert.equal(runtime.singleInstance, true);
  assert.equal(runtime.protocol, 'myapp');
  assert.deepEqual(runtime.tray, { enabled: true, tooltip: 'My Tray', hideOnClose: true, icon: 'logo.svg' });
  assert.deepEqual(runtime.updater, { github: 'loftytechlabs-dev/caliris', url: null, autoCheck: false });
});

test('auto-detects Next.js and Astro dev commands and initCi generates workflow', async (t) => {
  const nextProject = await fixture({
    'package.json': JSON.stringify({ name: 'next-app', scripts: { dev: 'next dev' }, dependencies: { next: '15.0.0' } }),
    'node_modules/.keep': '',
  });
  const astroProject = await fixture({
    'package.json': JSON.stringify({ name: 'astro-app', scripts: { dev: 'astro dev' }, dependencies: { astro: '5.0.0' } }),
    'node_modules/.keep': '',
  });
  t.after(() => Promise.all([
    fs.rm(nextProject, { recursive: true, force: true }),
    fs.rm(astroProject, { recursive: true, force: true }),
  ]));

  const nextRes = await prepare(nextProject, { mode: 'dev' });
  assert.equal(nextRes.devUrl, 'http://localhost:3000');

  const astroRes = await prepare(astroProject, { mode: 'dev' });
  assert.equal(astroRes.devUrl, 'http://localhost:4321');

  const workflow = await initCi(nextProject);
  assert.equal(existsSync(workflow), true);
  const yaml = await fs.readFile(workflow, 'utf8');
  assert.match(yaml, /caliris doctor/);
  assert.match(yaml, /caliris build --installer/);
  assert.match(yaml, /CALIRIS_MAC_IDENTITY/);
});

test('configures window options and allowedOrigins in caliris.runtime.json', async (t) => {
  const project = await fixture({
    'index.html': '<h1>Bridge</h1>',
    'caliris.config.json': JSON.stringify({
      window: { title: 'Custom Window', width: 1280, height: 800, resizable: false, decorations: true },
      allowedOrigins: ['https://api.example.com/v1'],
    }),
  });
  t.after(() => fs.rm(project, { recursive: true, force: true }));

  const result = await prepare(project);
  const runtime = JSON.parse(await fs.readFile(path.join(result.generated, 'caliris.runtime.json'), 'utf8'));
  assert.equal(runtime.window.title, 'Custom Window');
  assert.equal(runtime.window.width, 1280);
  assert.equal(runtime.window.resizable, false);
  assert.deepEqual(runtime.allowedOrigins, ['https://api.example.com']);
});

test('prepares dev mode for Vite projects without running production build', async (t) => {
  const project = await fixture({
    'package.json': JSON.stringify({
      name: 'vite-dev-test',
      version: '1.0.0',
      scripts: { dev: 'vite', build: 'exit 1' },
      devDependencies: { vite: '^7.0.0' },
    }),
    'node_modules/.keep': '',
    'index.html': '<div id="root"></div>',
  });
  t.after(() => fs.rm(project, { recursive: true, force: true }));

  const result = await prepare(project, { mode: 'dev' });
  assert.equal(result.devUrl, 'http://localhost:5173');
  assert.deepEqual(result.devCommand, ['npm', 'run', 'dev']);
  const runtime = JSON.parse(await fs.readFile(path.join(result.generated, 'caliris.runtime.json'), 'utf8'));
  assert.equal(runtime.devUrl, 'http://localhost:5173');
  assert.equal(runtime.devMode, true);
});

test('rejects invalid window and allowedOrigins config', async (t) => {
  const project = await fixture({ 'index.html': '<h1>Hi</h1>' });
  t.after(() => fs.rm(project, { recursive: true, force: true }));

  await fs.writeFile(path.join(project, 'caliris.config.json'), JSON.stringify({ window: { width: -10 } }));
  await assert.rejects(prepare(project), /positive integer/);

  await fs.writeFile(path.join(project, 'caliris.config.json'), JSON.stringify({ allowedOrigins: ['ftp://bad.example'] }));
  await assert.rejects(prepare(project), /http or https/);
});

test('CLI prints help, reports unknown flags, and setup verifies runtime', async () => {
  const cli = path.resolve(__dirname, '..', 'bin', 'caliris.cjs');
  const { stdout } = await execFileAsync(process.execPath, [cli, '--help']);
  assert.match(stdout, /Usage: caliris \[build\|prepare\|dev\|mobile\|preview\|setup\|init\|create\|doctor\|eject\|init-ci\]/);
  assert.match(stdout, /--mobile/);
  assert.match(stdout, /--port/);
  assert.match(stdout, /--tunnel/);
  assert.match(stdout, /--platform/);
  assert.match(stdout, /--arch/);
  assert.match(stdout, /--installer/);
  assert.match(stdout, /--devtools/);
  assert.match(stdout, /--rebuild/);
  await assert.rejects(execFileAsync(process.execPath, [cli, '--bogus']), /Unknown option/);
  await setup();
});

test('findPackagedExecutable locates macOS, Windows, and Linux binaries without picking chrome-sandbox', async (t) => {
  const project = await fixture({
    'caliris-dist/macos/Demo.app/Contents/MacOS/Demo': '#!/bin/sh\n',
    'caliris-dist/linux/plain-linux-x64/chrome-sandbox': '#!/bin/sh\n',
    'caliris-dist/linux/plain-linux-x64/chrome_crashpad_handler': '#!/bin/sh\n',
    'caliris-dist/linux/plain-linux-x64/plain': '#!/bin/sh\n',
    'caliris-dist/win32/Demo-win32-x64/Demo.exe': 'exe',
  });
  await fs.chmod(path.join(project, 'caliris-dist/linux/plain-linux-x64/chrome-sandbox'), 0o755);
  await fs.chmod(path.join(project, 'caliris-dist/linux/plain-linux-x64/chrome_crashpad_handler'), 0o755);
  await fs.chmod(path.join(project, 'caliris-dist/linux/plain-linux-x64/plain'), 0o755);

  const emptyProject = await fixture({ 'index.html': '<h1>No build</h1>' });
  t.after(() => Promise.all([
    fs.rm(project, { recursive: true, force: true }),
    fs.rm(emptyProject, { recursive: true, force: true }),
  ]));
  const distDir = path.join(project, 'caliris-dist');
  assert.equal(
    await findPackagedExecutable(project, distDir, 'darwin'),
    path.join(distDir, 'macos', 'Demo.app', 'Contents', 'MacOS', 'Demo')
  );
  assert.equal(
    await findPackagedExecutable(project, distDir, 'linux'),
    path.join(distDir, 'linux', 'plain-linux-x64', 'plain')
  );
  assert.equal(
    await findPackagedExecutable(project, distDir, 'win32'),
    path.join(distDir, 'win32', 'Demo-win32-x64', 'Demo.exe')
  );
  assert.equal(await findPackagedExecutable(emptyProject, path.join(emptyProject, 'caliris-dist')), null);
});

test('supports hybrid Vite + Express dev mode, backend.port/auth, and window.rememberState', async (t) => {
  const project = await fixture({
    'package.json': JSON.stringify({
      name: 'hybrid-dev',
      version: '1.0.0',
      scripts: { dev: 'vite' },
      dependencies: { express: '^5.0.0' },
      devDependencies: { vite: '^7.0.0' },
    }),
    'node_modules/.keep': '',
    'server.js': 'console.log("backend");',
    'caliris.config.json': JSON.stringify({
      window: { rememberState: false },
      backend: { entry: 'server.js', port: 4312, auth: false },
    }),
  });
  t.after(() => fs.rm(project, { recursive: true, force: true }));

  const result = await prepare(project, { mode: 'dev' });
  assert.equal(result.devUrl, 'http://localhost:5173');
  const runtime = JSON.parse(await fs.readFile(path.join(result.generated, 'caliris.runtime.json'), 'utf8'));
  assert.equal(runtime.devMode, true);
  assert.equal(runtime.devUrl, 'http://localhost:5173');
  assert.equal(runtime.window.rememberState, false);
  assert.deepEqual(runtime.backend, { entry: 'caliris-server.cjs', port: 4312, auth: false });
  assert.equal(existsSync(path.join(result.generated, 'backend', 'caliris-guard.cjs')), false);

  await fs.writeFile(
    path.join(project, 'caliris.config.json'),
    JSON.stringify({ backend: { entry: 'server.js', port: 70000 } })
  );
  await assert.rejects(prepare(project), /between 1 and 65535/);

  await fs.writeFile(
    path.join(project, 'caliris.config.json'),
    JSON.stringify({ window: { rememberState: 'yes' } })
  );
  await assert.rejects(prepare(project), /rememberState must be a boolean/);
});

test('caliris-guard.cjs enforces x-caliris-token on external requests while allowing token and self-fetch', async (t) => {
  const guardPath = path.resolve(__dirname, '..', 'templates', 'electron', 'caliris-guard.cjs');
  const project = await fixture({
    'server.js': `
      const http = require('node:http');
      const server = http.createServer(async (req, res) => {
        if (req.url === '/self') {
          const r = await fetch('http://127.0.0.1:' + server.address().port + '/ping');
          const data = await r.json();
          res.writeHead(r.status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ selfStatus: r.status, ping: data }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });
      server.listen(0, '127.0.0.1', () => {
        process.env.PORT = String(server.address().port);
        console.log('PORT:' + server.address().port);
      });
    `,
  });

  const { spawn } = require('node:child_process');
  const token = 'test-secret-token';
  const child = spawn(process.execPath, ['-r', guardPath, path.join(project, 'server.js')], {
    env: { ...process.env, CALIRIS_AUTH_TOKEN: token },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    await new Promise((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) {
        resolve();
        return;
      }
      const timer = setTimeout(resolve, 2000);
      timer.unref();
      child.once('close', () => {
        clearTimeout(timer);
        resolve();
      });
      try { child.kill('SIGKILL'); } catch { resolve(); }
    });
    await fs.rm(project, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  const port = await new Promise((resolve, reject) => {
    let buf = '';
    child.stdout.on('data', (chunk) => {
      buf += chunk.toString();
      const m = /PORT:(\d+)/.exec(buf);
      if (m) resolve(Number(m[1]));
    });
    child.once('exit', (code) => reject(new Error(`Server exited early: ${code}`)));
  });

  const unauth = await fetch(`http://127.0.0.1:${port}/ping`);
  assert.equal(unauth.status, 403);

  const auth = await fetch(`http://127.0.0.1:${port}/ping`, { headers: { 'x-caliris-token': token } });
  assert.equal(auth.status, 200);
  assert.deepEqual(await auth.json(), { ok: true });

  const selfRes = await fetch(`http://127.0.0.1:${port}/self`, { headers: { 'x-caliris-token': token } });
  assert.equal(selfRes.status, 200);
  assert.deepEqual(await selfRes.json(), { selfStatus: 200, ping: { ok: true } });
});

test('getAvailablePort returns preferred port when free and switches when occupied', async (t) => {
  const net = require('node:net');
  const blocker = net.createServer();
  await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => blocker.close(() => resolve())));

  const occupiedPort = blocker.address().port;
  const fallbackPort = await getAvailablePort(occupiedPort);
  assert.notEqual(fallbackPort, occupiedPort);
  assert.ok(fallbackPort > 0);

  const freePort = await getAvailablePort(0);
  assert.equal(await getAvailablePort(freePort), freePort);
});

test('supports window chrome, splash, custom tray menu, and bundles electron-updater', async (t) => {
  const project = await fixture({
    'index.html': '<h1>Modern</h1>',
    'caliris.config.json': JSON.stringify({
      name: 'Modern App',
      window: {
        backgroundColor: '#101418',
        titleBarStyle: 'hiddenInset',
        titleBarOverlay: { color: '#101418', symbolColor: '#ffffff', height: 36 },
        vibrancy: 'under-window',
        backgroundMaterial: 'mica',
      },
      splash: {
        message: 'Booting engine...',
        backgroundColor: '#0c0f14',
        color: '#e5e7eb',
        delayMs: 300,
      },
      tray: {
        tooltip: 'Modern Tray',
        menu: [
          { label: 'Show App', action: 'show' },
          { label: 'Sync Now', action: 'event', id: 'sync' },
          { type: 'separator' },
          { label: 'Quit', action: 'quit' },
        ],
      },
      updater: {
        github: 'loftytechlabs-dev/caliris',
        autoCheck: false,
        autoDownload: false,
        autoInstallOnAppQuit: true,
      },
    }),
  });
  t.after(() => fs.rm(project, { recursive: true, force: true }));

  const result = await prepare(project);
  const runtime = JSON.parse(await fs.readFile(path.join(result.generated, 'caliris.runtime.json'), 'utf8'));
  assert.equal(runtime.window.backgroundColor, '#101418');
  assert.equal(runtime.window.titleBarStyle, 'hiddenInset');
  assert.deepEqual(runtime.window.titleBarOverlay, { color: '#101418', symbolColor: '#ffffff', height: 36 });
  assert.equal(runtime.window.vibrancy, 'under-window');
  assert.equal(runtime.window.backgroundMaterial, 'mica');
  assert.deepEqual(runtime.splash, {
    message: 'Booting engine...',
    backgroundColor: '#0c0f14',
    color: '#e5e7eb',
    delayMs: 300,
  });
  assert.equal(runtime.tray.menu.length, 4);
  assert.deepEqual(runtime.tray.menu[1], { label: 'Sync Now', action: 'event', id: 'sync' });
  assert.equal(runtime.updater.autoDownload, false);
  assert.equal(runtime.updater.autoInstallOnAppQuit, true);
  assert.equal(existsSync(path.join(result.generated, 'electron-updater.cjs')), true);

  const yml = await fs.readFile(path.join(result.generated, 'app-update.yml'), 'utf8');
  assert.match(yml, /provider: github/);
  assert.match(yml, /owner: loftytechlabs-dev/);
  assert.match(yml, /repo: caliris/);
  assert.match(yml, /updaterCacheDirName: modern-app-updater/);

  await fs.writeFile(
    path.join(project, 'caliris.config.json'),
    JSON.stringify({ window: { titleBarStyle: 'bogus' } })
  );
  await assert.rejects(prepare(project), /titleBarStyle must be one of/);

  await fs.writeFile(
    path.join(project, 'caliris.config.json'),
    JSON.stringify({ tray: { menu: [{ label: 'Bad', action: 'explode' }] } })
  );
  await assert.rejects(prepare(project), /action must be one of/);
});

test('init scaffolds caliris.config.json and TS types, and doctor validates project health', async (t) => {
  const project = await fixture({
    'package.json': JSON.stringify({ name: 'ts-desktop', version: '1.2.3', devDependencies: { typescript: '^5.0.0' } }),
    'tsconfig.json': '{}',
    'src/main.ts': '',
    'assets/icon.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#3ddc97"/></svg>',
    'dist/index.html': '<h1>Built</h1>',
  });
  t.after(() => fs.rm(project, { recursive: true, force: true }));

  const initRes = await init(project);
  assert.equal(existsSync(initRes.configPath), true);
  assert.equal(initRes.config.icon, 'assets/icon.svg');
  assert.equal(initRes.config.frontendDist, 'dist');
  assert.equal(existsSync(path.join(project, 'src', 'caliris-env.d.ts')), true);

  await assert.rejects(init(project), /already exists/);
  await init(project, { force: true });

  const goodReport = await doctor(project);
  assert.equal(goodReport.ok, true);

  await fs.writeFile(path.join(project, 'caliris.config.json'), JSON.stringify({ icon: 'missing.svg' }));
  const badReport = await doctor(project);
  assert.equal(badReport.ok, false);
  assert.equal(badReport.checks.find((c) => c.name === 'icon')?.status, 'fail');
});

test('bundles ESM backends (top-level await + import.meta.url) and validates build target flags', async (t) => {
  const project = await fixture({
    'package.json': JSON.stringify({ name: 'esm-app', version: '1.0.0', type: 'module', dependencies: { express: '^5.0.0' } }),
    'node_modules/cjs-helper/package.json': JSON.stringify({ name: 'cjs-helper', type: 'commonjs' }),
    'node_modules/cjs-helper/index.js': 'module.exports = { greeting: "from-cjs" };',
    'server.mjs': `
      import helper from 'cjs-helper';
      const msg = await Promise.resolve(helper.greeting);
      console.log('ESM_READY:' + msg + ':' + Boolean(import.meta.url));
    `,
  });
  t.after(() => fs.rm(project, { recursive: true, force: true }));

  const prepared = await prepare(project);
  assert.equal(existsSync(path.join(prepared.generated, 'backend', 'caliris-server.mjs')), true);
  const runtime = JSON.parse(await fs.readFile(path.join(prepared.generated, 'caliris.runtime.json'), 'utf8'));
  assert.equal(runtime.backend.entry, 'caliris-server.mjs');

  const electronBin = require('electron');
  const { stdout } = await execFileAsync(
    electronBin,
    ['-r', path.join(prepared.generated, 'backend', 'caliris-guard.cjs'), path.join(prepared.generated, 'backend', 'caliris-server.mjs')],
    { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', CALIRIS_AUTH_TOKEN: 'tok' } }
  );
  assert.match(stdout, /ESM_READY:from-cjs:true/);

  await assert.rejects(build(project, { platform: 'linux', arch: 'universal' }), /only supported for macOS/);
  await assert.rejects(build(project, { platform: 'solaris' }), /Unsupported platform/);
});

test('validates locales/signing config and prunes unused Electron locales', async (t) => {
  const macDir = await fixture({
    'Electron.app/Contents/Resources/en.lproj/loc.strings': 'ok',
    'Electron.app/Contents/Resources/en_GB.lproj/loc.strings': 'ok',
    'Electron.app/Contents/Resources/fr.lproj/loc.strings': 'remove',
    'Electron.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Resources/en.lproj/loc': 'ok',
    'Electron.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Resources/ja.lproj/loc': 'remove',
  });
  const winDir = await fixture({
    'locales/en-US.pak': 'ok',
    'locales/en-GB.pak': 'ok',
    'locales/es.pak': 'remove',
    'locales/de.pak': 'remove',
  });
  const project = await fixture({
    'index.html': '<h1>Trimmed</h1>',
    'caliris.config.json': JSON.stringify({
      locales: ['en', 'es'],
      signing: { identity: 'Developer ID Application: Test', hardenedRuntime: true },
    }),
  });
  t.after(() => Promise.all([
    fs.rm(macDir, { recursive: true, force: true }),
    fs.rm(winDir, { recursive: true, force: true }),
    fs.rm(project, { recursive: true, force: true }),
  ]));

  const macRemoved = await pruneElectronLocales({ buildPath: macDir, platform: 'darwin' }, ['en']);
  assert.equal(macRemoved, 2);
  assert.equal(existsSync(path.join(macDir, 'Electron.app/Contents/Resources/en.lproj')), true);
  assert.equal(existsSync(path.join(macDir, 'Electron.app/Contents/Resources/en_GB.lproj')), true);
  assert.equal(existsSync(path.join(macDir, 'Electron.app/Contents/Resources/fr.lproj')), false);
  assert.equal(existsSync(path.join(macDir, 'Electron.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Resources/ja.lproj')), false);

  const winRemoved = await pruneElectronLocales({ buildPath: winDir, platform: 'win32' }, ['en']);
  assert.equal(winRemoved, 2);
  assert.equal(existsSync(path.join(winDir, 'locales/en-US.pak')), true);
  assert.equal(existsSync(path.join(winDir, 'locales/es.pak')), false);

  const starRemoved = await pruneElectronLocales({ buildPath: winDir, platform: 'win32' }, '*');
  assert.equal(starRemoved, 0);

  const prepared = await prepare(project);
  assert.deepEqual(prepared.locales, ['en', 'es']);
  assert.deepEqual(prepared.signing, { enabled: true, identity: 'Developer ID Application: Test', hardenedRuntime: true });

  await fs.writeFile(path.join(project, 'caliris.config.json'), JSON.stringify({ locales: [] }));
  await assert.rejects(prepare(project), /locales must be/);
});

test('validates permissions and allowPopups config', async (t) => {
  const project = await fixture({
    'index.html': '<h1>Secure</h1>',
    'caliris.config.json': JSON.stringify({
      allowedOrigins: ['https://auth.example.com'],
      allowPopups: true,
      permissions: ['geolocation', 'media', 'geolocation'],
    }),
  });
  t.after(() => fs.rm(project, { recursive: true, force: true }));

  const prepared = await prepare(project);
  const runtime = JSON.parse(await fs.readFile(path.join(prepared.generated, 'caliris.runtime.json'), 'utf8'));
  assert.equal(runtime.allowPopups, true);
  assert.deepEqual(runtime.permissions, ['geolocation', 'media']);

  await fs.writeFile(path.join(project, 'caliris.config.json'), JSON.stringify({ permissions: ['camera-hack'] }));
  await assert.rejects(prepare(project), /Unsupported permission/);

  await fs.writeFile(path.join(project, 'caliris.config.json'), JSON.stringify({ allowPopups: 'yes' }));
  await assert.rejects(prepare(project), /allowPopups must be a boolean/);
});

test('mobile port forwarder serves static app with mobile shim, port fallback, and remote log endpoint', async (t) => {
  const net = require('node:net');
  const blocker = net.createServer();
  await new Promise((resolve) => blocker.listen(0, '0.0.0.0', resolve));
  t.after(() => new Promise((resolve) => blocker.close(() => resolve())));
  const busyPort = blocker.address().port;

  const project = await fixture({
    'index.html': '<!doctype html><html><body><h1>Phone Ready</h1></body></html>',
  });

  const prepared = await prepare(project);
  const forwarder = await startMobileForwarder(prepared, { port: busyPort });
  t.after(async () => {
    await forwarder.close();
    await fs.rm(project, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  assert.notEqual(forwarder.port, busyPort);
  const html = await fetch(`${forwarder.localUrl}/`).then((r) => r.text());
  assert.match(html, /<h1>Phone Ready<\/h1>/);
  assert.match(html, /\/__caliris\/mobile\.js/);

  const script = await fetch(`${forwarder.localUrl}/__caliris/mobile.js`).then((r) => r.text());
  assert.match(script, /mobile-web/);
  assert.match(script, /__caliris\/log/);

  const logRes = await fetch(`${forwarder.localUrl}/__caliris/log`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ level: 'log', args: ['hello from phone'] }),
  });
  assert.equal(logRes.status, 204);
});

test('mobile port forwarder proxies backend + devUrl HTTP and WebSocket upgrades', async (t) => {
  const http = require('node:http');
  const net = require('node:net');

  const upstreamDev = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(`<!doctype html><html><body><p>Dev:${req.headers.host}</p></body></html>`);
  });
  upstreamDev.on('upgrade', (_req, socket) => {
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
    socket.write('WS_OK');
    socket.end();
  });
  await new Promise((resolve) => upstreamDev.listen(0, '127.0.0.1', resolve));

  const project = await fixture({
    'package.json': JSON.stringify({
      name: 'hybrid-mobile',
      version: '1.0.0',
      dependencies: { express: '^5.0.0' },
    }),
    'node_modules/.keep': '',
    'server.js': `
      const http = require('node:http');
      const srv = http.createServer((req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ api: true, url: req.url }));
      });
      srv.listen(Number(process.env.PORT), '127.0.0.1');
    `,
  });

  const devUrl = `http://127.0.0.1:${upstreamDev.address().port}`;
  const prepared = await prepare(project, { mode: 'dev', url: devUrl });
  const backendPort = await getAvailablePort(0);
  const forwarder = await startMobileForwarder(prepared, {
    port: 0,
    backendPort,
    manageBackend: true,
    electronBin: require('electron'),
  });
  t.after(async () => {
    await forwarder.close();
    http.globalAgent.destroy();
    upstreamDev.closeAllConnections?.();
    await new Promise((resolve) => upstreamDev.close(() => resolve()));
    await fs.rm(project, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  const html = await fetch(`${forwarder.localUrl}/`).then((r) => r.text());
  assert.match(html, new RegExp(`Dev:127\\.0\\.0\\.1:${upstreamDev.address().port}`));
  assert.match(html, /\/__caliris\/mobile\.js/);

  const apiJson = await fetch(`${forwarder.localUrl}/api/ping`).then((r) => r.json());
  assert.deepEqual(apiJson, { api: true, url: '/api/ping' });

  const wsPayload = await new Promise((resolve, reject) => {
    const client = net.connect(forwarder.port, '127.0.0.1', () => {
      client.write(`GET /hmr HTTP/1.1\r\nHost: 127.0.0.1:${forwarder.port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n`);
    });
    let buf = '';
    client.on('data', (chunk) => { buf += chunk.toString('utf8'); });
    client.on('end', () => {
      client.destroy();
      resolve(buf);
    });
    client.on('error', (err) => {
      client.destroy();
      reject(err);
    });
  });
  assert.match(wsPayload, /101 Switching Protocols/);
  assert.match(wsPayload, /WS_OK/);
});

test('bundles custom electron.main/preload hooks and ejects standalone project', async (t) => {
  const project = await fixture({
    'index.html': '<h1>Custom Hooks</h1>',
    'electron/main.js': 'exports.register = ({ ipcMain }) => { ipcMain.handle("custom:echo", (_e, v) => v); };',
    'electron/preload.js': 'const { contextBridge, ipcRenderer } = require("electron"); contextBridge.exposeInMainWorld("customApi", { echo: (v) => ipcRenderer.invoke("custom:echo", v) });',
    'caliris.config.json': JSON.stringify({
      name: 'Hooks App',
      electron: { main: 'electron/main.js', preload: 'electron/preload.js' },
    }),
  });
  t.after(() => fs.rm(project, { recursive: true, force: true }));

  const prepared = await prepare(project);
  assert.equal(existsSync(path.join(prepared.generated, 'user-main.cjs')), true);
  const runtime = JSON.parse(await fs.readFile(path.join(prepared.generated, 'caliris.runtime.json'), 'utf8'));
  assert.equal(runtime.hasUserMain, true);
  const preloadCode = await fs.readFile(path.join(prepared.generated, 'preload.js'), 'utf8');
  assert.match(preloadCode, /customApi/);
  assert.match(preloadCode, /exposeInMainWorld/);

  const ejectedDir = await eject(project);
  assert.equal(existsSync(path.join(ejectedDir, 'main.js')), true);
  assert.equal(existsSync(path.join(ejectedDir, '.caliris-ejected')), true);
  const ejectedPkg = JSON.parse(await fs.readFile(path.join(ejectedDir, 'package.json'), 'utf8'));
  assert.equal(ejectedPkg.scripts.start, 'electron .');
  assert.ok(ejectedPkg.devDependencies.electron);
  await eject(project);

  const nonCalirisDir = path.join(project, 'keep-dir');
  await fs.mkdir(nonCalirisDir);
  await assert.rejects(eject(project, { out: nonCalirisDir }), /already exists/);

  await fs.writeFile(path.join(project, 'caliris.config.json'), JSON.stringify({ electron: { main: 'electron/missing.js' } }));
  await assert.rejects(prepare(project), /does not exist/);
});

test('loads caliris.config.ts with defineConfig helper and validates backend.command sidecar', async (t) => {
  const project = await fixture({
    'public/index.html': '<h1>Sidecar App</h1>',
    'server.py': 'print("ok")',
    'caliris.config.ts': `
      import { defineConfig } from 'caliris';
      export default defineConfig({
        name: 'Typed Sidecar',
        version: '0.2.0',
        backend: {
          command: ['python3', 'server.py', '--port', '$PORT'],
          assets: ['public'],
        },
      });
    `,
  });
  t.after(() => fs.rm(project, { recursive: true, force: true }));

  const prepared = await prepare(project);
  assert.equal(prepared.name, 'Typed Sidecar');
  assert.equal(prepared.backend.format, 'sidecar');
  assert.deepEqual(prepared.backend.command, ['python3', 'server.py', '--port', '$PORT']);

  const runtime = JSON.parse(await fs.readFile(path.join(prepared.generated, 'caliris.runtime.json'), 'utf8'));
  assert.deepEqual(runtime.backend.command, ['python3', 'server.py', '--port', '$PORT']);
  assert.equal(existsSync(path.join(prepared.generated, 'backend', 'server.py')), true);

  const report = await doctor(project);
  assert.equal(report.ok, true);
  assert.ok(report.checks.some((c) => c.name === 'config' && c.message.includes('caliris.config.ts')));

  await fs.writeFile(
    path.join(project, 'caliris.config.ts'),
    `export default { backend: { entry: 'server.py', command: 'python3 server.py' } };`
  );
  await assert.rejects(prepare(project), /not both/);
});

test('scaffolds starter templates via caliris create', async (t) => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'caliris-create-'));
  t.after(() => fs.rm(base, { recursive: true, force: true }));

  const expressDir = path.join(base, 'notes-app');
  const res1 = await create(expressDir, { template: 'express-sqlite' });
  assert.equal(res1.template, 'express-sqlite');
  assert.equal(existsSync(path.join(expressDir, 'server.js')), true);
  assert.equal(existsSync(path.join(expressDir, 'caliris.config.json')), true);

  const pyDir = path.join(base, 'py-app');
  const res2 = await create(pyDir, { template: 'python' });
  assert.equal(res2.template, 'python');
  const pyCfg = JSON.parse(await fs.readFile(path.join(pyDir, 'caliris.config.json'), 'utf8'));
  assert.ok(Array.isArray(pyCfg.backend.command));

  const reactDir = path.join(base, 'vite-app');
  const res3 = await create(reactDir, { template: 'react-vite' });
  assert.equal(res3.template, 'react-vite');
  assert.equal(existsSync(path.join(reactDir, 'caliris.config.ts')), true);

  await assert.rejects(create(reactDir, { template: 'react-vite' }), /not empty/);
  await assert.rejects(create(path.join(base, 'bad'), { template: 'unknown-stack' }), /Unknown template/);
});

test('generates SHA-512 auto-update manifest and serves /__caliris dashboard', async (t) => {
  const crypto = require('node:crypto');
  const project = await fixture({
    'index.html': '<h1>Dashboard Test</h1>',
    'caliris.config.json': JSON.stringify({
      name: 'DashApp',
      version: '1.2.3',
      updater: { github: 'acme/dashapp' },
    }),
  });

  const outDir = path.join(project, 'out-mac');
  await fs.mkdir(outDir, { recursive: true });
  const dmgPayload = Buffer.from('fake-dmg-binary-contents');
  await fs.writeFile(path.join(outDir, 'dashapp-1.2.3.dmg'), dmgPayload);
  const manifestPath = await generateUpdateManifest(outDir, { version: '1.2.3' }, 'darwin');
  assert.ok(manifestPath.endsWith('latest-mac.yml'));
  const yaml = await fs.readFile(manifestPath, 'utf8');
  const expectedSha = crypto.createHash('sha512').update(dmgPayload).digest('base64');
  assert.match(yaml, /version: 1\.2\.3/);
  assert.match(yaml, /path: dashapp-1\.2\.3\.dmg/);
  assert.ok(yaml.includes(expectedSha));

  const prepared = await prepare(project);
  const forwarder = await startMobileForwarder(prepared, { port: 0 });
  t.after(async () => {
    await forwarder.close();
    await fs.rm(project, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  const dashHtml = await fetch(`${forwarder.localUrl}/__caliris`).then((r) => r.text());
  assert.match(dashHtml, /Caliris Dev Dashboard/);
  assert.match(dashHtml, /<svg /);
  const reloadRes = await fetch(`${forwarder.localUrl}/__caliris/reload`, { method: 'POST' });
  assert.equal(reloadRes.status, 200);
});

test('validates fileAssociations and declarative application menu in runtime config', async (t) => {
  const project = await fixture({
    'index.html': '<h1>Menu & Associations</h1>',
    'caliris.config.json': JSON.stringify({
      name: 'EditorApp',
      fileAssociations: [
        { ext: ['.MD', 'markdown'], name: 'Markdown Note', role: 'Editor' },
      ],
      menu: [
        {
          label: 'File',
          submenu: [
            { label: 'New Note', id: 'new-note', accelerator: 'CmdOrCtrl+N' },
            { type: 'separator' },
            { label: 'Quit', action: 'quit' },
          ],
        },
        { role: 'editMenu' },
      ],
    }),
  });
  t.after(() => fs.rm(project, { recursive: true, force: true }));

  const prepared = await prepare(project);
  assert.deepEqual(prepared.fileAssociations, [
    { ext: ['md', 'markdown'], name: 'Markdown Note', role: 'Editor' },
  ]);
  assert.equal(prepared.menu.length, 2);

  const runtime = JSON.parse(await fs.readFile(path.join(prepared.generated, 'caliris.runtime.json'), 'utf8'));
  assert.deepEqual(runtime.fileAssociations, [
    { ext: ['md', 'markdown'], name: 'Markdown Note', role: 'Editor' },
  ]);
  assert.equal(runtime.menu[0].submenu[0].id, 'new-note');

  const report = await doctor(project);
  assert.equal(report.ok, true);

  await fs.writeFile(path.join(project, 'caliris.config.json'), JSON.stringify({
    fileAssociations: [{ ext: 'bad ext!' }],
  }));
  await assert.rejects(prepare(project), /valid file extension/);

  await fs.writeFile(path.join(project, 'caliris.config.json'), JSON.stringify({
    menu: [{ label: 'Bad', action: 'unknownAction' }],
  }));
  await assert.rejects(prepare(project), /action must be one of/);
});

test('loads migrations/*.sql, emits Windows/Linux fileAssociations installer entries, and serves /__caliris/api/db', async (t) => {
  const { DatabaseSync } = require('node:sqlite');
  const project = await fixture({
    'index.html': '<h1>DB + Associations</h1>',
    'migrations/002_tags.sql': 'ALTER TABLE notes ADD COLUMN tag TEXT DEFAULT \'none\';',
    'migrations/001_init.sql': 'CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL);',
    'caliris.config.json': JSON.stringify({
      name: 'NotesDbApp',
      identifier: 'app.caliris.notesdb',
      protocol: 'notesdb',
      fileAssociations: [
        { ext: ['md', 'mynote'], name: 'Notes Document', role: 'Editor' },
      ],
      db: { name: 'notesdb', migrationsDir: 'migrations' },
    }),
  });

  const prepared = await prepare(project);
  assert.equal(prepared.db.name, 'notesdb');
  assert.deepEqual(prepared.db.migrations.map((m) => m.version), [1, 2]);
  const runtime = JSON.parse(await fs.readFile(path.join(prepared.generated, 'caliris.runtime.json'), 'utf8'));
  assert.equal(runtime.db.migrations.length, 2);

  const nsis = buildNsisScript(prepared, 'C:\\app', 'NotesDbApp.exe', 'icon.ico', 'setup.exe');
  assert.match(nsis, /Software\\Classes\\\.md/);
  assert.match(nsis, /Software\\Classes\\app\.caliris\.notesdb\.mynote/);

  const linux = buildLinuxDesktopEntry(prepared, 'notesdbapp');
  assert.match(linux.desktop, /MimeType=x-scheme-handler\/notesdb;text\/markdown;application\/x-notesdbapp-mynote;/);
  assert.match(linux.mimeXml, /<glob pattern="\*\.mynote"\/>/);

  const dbDir = await fs.mkdtemp(path.join(os.tmpdir(), 'caliris-db-insp-'));
  const db = new DatabaseSync(path.join(dbDir, 'notesdb.db'));
  db.exec('PRAGMA user_version = 2; CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT); INSERT INTO notes (body) VALUES (\'hello db inspector\');');
  db.close();

  const forwarder = await startMobileForwarder(prepared, { port: 0, databasesDir: dbDir });
  t.after(async () => {
    await forwarder.close();
    await fs.rm(dbDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    await fs.rm(project, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  const insp = await fetch(`${forwarder.localUrl}/__caliris/api/db?db=notesdb&table=notes`).then((r) => r.json());
  assert.deepEqual(insp.dbs, ['notesdb']);
  assert.deepEqual(insp.tables, ['notes']);
  assert.equal(insp.schemaVersion, 2);
  assert.equal(insp.totalRows, 1);
  assert.equal(insp.rows[0].body, 'hello db inspector');
});

test('rejects invalid migration filenames and duplicate versions', async (t) => {
  const project = await fixture({
    'index.html': '<h1>Bad Migration</h1>',
    'migrations/bad_name.sql': 'SELECT 1;',
  });
  t.after(() => fs.rm(project, { recursive: true, force: true }));
  await assert.rejects(prepare(project), /positive version number/);

  await fs.rm(path.join(project, 'migrations', 'bad_name.sql'));
  await fs.writeFile(path.join(project, 'migrations', '001_a.sql'), 'SELECT 1;');
  await fs.writeFile(path.join(project, 'migrations', '1_b.sql'), 'SELECT 2;');
  await assert.rejects(prepare(project), /Duplicate migration version/);
});

test.after(() => {
  const dumpTimer = setTimeout(() => {
    const handles = process._getActiveHandles().map((h) => ({
      type: h?.constructor?.name || typeof h,
      fd: h?.fd,
      localPort: h?.localPort,
      remotePort: h?.remotePort,
      spawnfile: h?.spawnfile,
      pid: h?.pid,
    }));
    const reqs = process._getActiveRequests().map((r) => r?.constructor?.name || typeof r);
    console.error('DANGLING_HANDLES_AFTER_TESTS:', JSON.stringify({ handles, reqs }));
    process.exit(1);
  }, 15000);
  dumpTimer.unref();
});
