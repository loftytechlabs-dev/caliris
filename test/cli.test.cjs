'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { existsSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { prepare, build, setup, initCi, findPackagedExecutable } = require('../src/mantis.cjs');

const execFileAsync = promisify(execFile);

async function fixture(files) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-test-'));
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(root, name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content);
  }
  return root;
}

test('a plain web folder needs no package.json or Mantis config', async (t) => {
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
  const runtime = JSON.parse(await fs.readFile(path.join(result.generated, 'mantis.runtime.json'), 'utf8'));
  assert.equal(runtime.backend, null);
});

test('rejects a frontend symlink outside the project', { skip: process.platform === 'win32' }, async (t) => {
  const project = await fixture({ 'mantis.config.json': JSON.stringify({ frontendDist: 'output' }) });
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
  await assert.rejects(build(project, out), /was not created by Mantis/);
  assert.equal(await fs.readFile(path.join(out, 'important.txt'), 'utf8'), 'keep');
});

test('supports custom mantis.config.json and sanitizes numeric project names', async (t) => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-num-'));
  const project = path.join(parent, '2048');
  await fs.mkdir(path.join(project, 'web-output'), { recursive: true });
  await fs.writeFile(path.join(project, 'web-output', 'index.html'), '<h1>2048</h1>');
  await fs.writeFile(
    path.join(project, 'mantis.config.json'),
    JSON.stringify({
      frontendDist: 'web-output',
      buildCommand: [process.execPath, '-e', 'require("node:fs").writeFileSync("web-output/built.txt", "ok")'],
    })
  );
  t.after(() => fs.rm(parent, { recursive: true, force: true }));
  const result = await prepare(project);
  assert.equal(result.identifier, 'app.mantis.app');
  assert.equal(existsSync(path.join(result.generated, 'frontend', 'built.txt')), true);
});

test('rejects invalid config values and path traversal', async (t) => {
  const project = await fixture({ 'index.html': '<h1>Hi</h1>' });
  t.after(() => fs.rm(project, { recursive: true, force: true }));

  await fs.writeFile(path.join(project, 'mantis.config.json'), JSON.stringify({ version: 'v1' }));
  await assert.rejects(prepare(project), /major\.minor\.patch/);

  await fs.writeFile(path.join(project, 'mantis.config.json'), JSON.stringify({ identifier: 'app..bad' }));
  await assert.rejects(prepare(project), /Invalid app identifier/);

  await fs.writeFile(path.join(project, 'mantis.config.json'), JSON.stringify({ frontendDist: '../outside' }));
  await assert.rejects(prepare(project), /inside the project/);
});

test('allows backend: false to skip Express auto-detection', async (t) => {
  const project = await fixture({
    'package.json': JSON.stringify({ name: 'hybrid', version: '1.0.0', dependencies: { express: '^5.0.0' } }),
    'node_modules/.keep': '',
    'server.js': 'console.log("unused");',
    'index.html': '<h1>Static UI</h1>',
    'mantis.config.json': JSON.stringify({ backend: false }),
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
    'mantis.config.json': JSON.stringify({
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
  assert.equal(existsSync(path.join(result.generated, 'backend', 'mantis-server.cjs')), true);
  assert.equal(existsSync(path.join(result.generated, 'backend', 'public', 'hello.txt')), true);
  assert.equal(existsSync(path.join(result.generated, 'backend', 'node_modules', 'pure-js')), false);
  assert.equal(existsSync(path.join(result.generated, 'backend', 'node_modules', 'native-addon', 'build', 'Release', 'addon.node')), true);
  const runtime = JSON.parse(await fs.readFile(path.join(result.generated, 'mantis.runtime.json'), 'utf8'));
  assert.deepEqual(runtime.backend, { entry: 'mantis-server.cjs' });
});

test('supports SVG icons, tray, singleInstance, protocol, and updater config', async (t) => {
  const project = await fixture({
    'index.html': '<h1>Pro</h1>',
    'logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#3ddc97"/></svg>',
    'mantis.config.json': JSON.stringify({
      icon: 'logo.svg',
      tray: { icon: 'logo.svg', tooltip: 'My Tray', hideOnClose: true },
      singleInstance: true,
      protocol: 'myapp',
      updater: { github: 'loftytechlabs-dev/mantis', autoCheck: false },
    }),
  });
  t.after(() => fs.rm(project, { recursive: true, force: true }));

  const result = await prepare(project);
  assert.equal(existsSync(path.join(result.generated, 'icon.png')), true);
  assert.equal(existsSync(path.join(result.generated, 'icon.icns')), true);
  assert.equal(existsSync(path.join(result.generated, 'icon.ico')), true);
  assert.equal(existsSync(path.join(result.generated, 'tray-icon.png')), true);
  const runtime = JSON.parse(await fs.readFile(path.join(result.generated, 'mantis.runtime.json'), 'utf8'));
  assert.equal(runtime.singleInstance, true);
  assert.equal(runtime.protocol, 'myapp');
  assert.deepEqual(runtime.tray, { enabled: true, tooltip: 'My Tray', hideOnClose: true, icon: 'logo.svg' });
  assert.deepEqual(runtime.updater, { github: 'loftytechlabs-dev/mantis', url: null, autoCheck: false });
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
  assert.match(yaml, /mantis build --installer/);
});

test('configures window options and allowedOrigins in mantis.runtime.json', async (t) => {
  const project = await fixture({
    'index.html': '<h1>Bridge</h1>',
    'mantis.config.json': JSON.stringify({
      window: { title: 'Custom Window', width: 1280, height: 800, resizable: false, decorations: true },
      allowedOrigins: ['https://api.example.com/v1'],
    }),
  });
  t.after(() => fs.rm(project, { recursive: true, force: true }));

  const result = await prepare(project);
  const runtime = JSON.parse(await fs.readFile(path.join(result.generated, 'mantis.runtime.json'), 'utf8'));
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
  const runtime = JSON.parse(await fs.readFile(path.join(result.generated, 'mantis.runtime.json'), 'utf8'));
  assert.equal(runtime.devUrl, 'http://localhost:5173');
  assert.equal(runtime.devMode, true);
});

test('rejects invalid window and allowedOrigins config', async (t) => {
  const project = await fixture({ 'index.html': '<h1>Hi</h1>' });
  t.after(() => fs.rm(project, { recursive: true, force: true }));

  await fs.writeFile(path.join(project, 'mantis.config.json'), JSON.stringify({ window: { width: -10 } }));
  await assert.rejects(prepare(project), /positive integer/);

  await fs.writeFile(path.join(project, 'mantis.config.json'), JSON.stringify({ allowedOrigins: ['ftp://bad.example'] }));
  await assert.rejects(prepare(project), /http or https/);
});

test('CLI prints help, reports unknown flags, and setup verifies runtime', async () => {
  const cli = path.resolve(__dirname, '..', 'bin', 'mantis.cjs');
  const { stdout } = await execFileAsync(process.execPath, [cli, '--help']);
  assert.match(stdout, /Usage: mantis \[build\|prepare\|dev\|preview\|setup\|init-ci\]/);
  assert.match(stdout, /--installer/);
  assert.match(stdout, /--devtools/);
  assert.match(stdout, /--rebuild/);
  await assert.rejects(execFileAsync(process.execPath, [cli, '--bogus']), /Unknown option/);
  await setup();
});

test('findPackagedExecutable locates macOS .app binary and returns null when missing', async (t) => {
  const project = await fixture({
    'mantis-dist/macos/Demo.app/Contents/MacOS/Demo': '#!/bin/sh\n',
  });
  const emptyProject = await fixture({ 'index.html': '<h1>No build</h1>' });
  t.after(() => Promise.all([
    fs.rm(project, { recursive: true, force: true }),
    fs.rm(emptyProject, { recursive: true, force: true }),
  ]));
  const found = await findPackagedExecutable(project, path.join(project, 'mantis-dist'));
  if (process.platform === 'darwin') {
    assert.equal(found, path.join(project, 'mantis-dist', 'macos', 'Demo.app', 'Contents', 'MacOS', 'Demo'));
  }
  assert.equal(await findPackagedExecutable(emptyProject, path.join(emptyProject, 'mantis-dist')), null);
});
