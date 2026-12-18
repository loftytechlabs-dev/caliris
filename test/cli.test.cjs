'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { existsSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');
const { prepare, build, setup, findPackagedExecutable } = require('../src/mantis.cjs');

const execFileAsync = promisify(execFile);

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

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
  const capability = JSON.parse(await fs.readFile(path.join(result.generated, 'src-tauri', 'capabilities', 'main.json')));
  assert.deepEqual(capability.permissions, []);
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
  assert.equal(existsSync(path.join(result.generated, 'backend-entry.mjs')), false);
});

test('runs buildCommand before checking backend.entry and compiled backend exits on stdin EOF', async (t) => {
  const project = await fixture({
    'public/hello.txt': 'asset-ok',
    'mantis.config.json': JSON.stringify({
      name: 'Built Backend',
      buildCommand: [
        process.execPath,
        '-e',
        'const fs=require("node:fs");fs.mkdirSync("dist",{recursive:true});fs.writeFileSync("dist/server.js","const http=require(\\"node:http\\");const s=http.createServer((q,r)=>r.end(fs.readFileSync(\\"public/hello.txt\\",\\"utf8\\")));s.listen(Number(process.env.PORT),process.env.HOST);");'.replace('fs.readFileSync', 'require(\\"node:fs\\").readFileSync'),
      ],
      backend: { entry: 'dist/server.js', assets: ['public'] },
    }),
  });
  t.after(() => fs.rm(project, { recursive: true, force: true }));

  const result = await prepare(project);
  assert.equal(result.backend.entry, 'dist/server.js');
  assert.equal(existsSync(path.join(result.generated, 'src-tauri', 'mantis-assets', 'public', 'hello.txt')), true);

  const binDir = path.join(result.generated, 'src-tauri', 'binaries');
  const binaries = await fs.readdir(binDir);
  assert.equal(binaries.length, 1);
  const binPath = path.join(binDir, binaries[0]);

  const port = await freePort();
  const child = spawn(binPath, [], {
    cwd: path.join(result.generated, 'src-tauri', 'mantis-assets'),
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), MANTIS_WATCH_STDIN: '1' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  t.after(() => { if (!child.killed) child.kill('SIGKILL'); });

  let body = '';
  for (let i = 0; i < 40; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/`);
      if (response.ok) { body = await response.text(); break; }
    } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  assert.equal(body, 'asset-ok');

  const exited = new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
  child.stdin.end();
  const status = await Promise.race([
    exited,
    new Promise((_, reject) => setTimeout(() => reject(new Error('backend did not exit on stdin EOF')), 3000)),
  ]);
  assert.equal(status.code, 0);
});

test('configures window options, allowedOrigins, devtoolsPort, and bridge.rs', async (t) => {
  const project = await fixture({
    'index.html': '<h1>Bridge</h1>',
    'mantis.config.json': JSON.stringify({
      window: { title: 'Custom Window', width: 1280, height: 800, resizable: false, decorations: true },
      allowedOrigins: ['https://api.example.com/v1'],
      devtoolsPort: 9222,
    }),
  });
  t.after(() => fs.rm(project, { recursive: true, force: true }));

  const result = await prepare(project);
  const tauriConf = JSON.parse(await fs.readFile(path.join(result.generated, 'src-tauri', 'tauri.conf.json'), 'utf8'));
  assert.equal(tauriConf.app.withGlobalTauri, true);
  assert.equal(tauriConf.app.windows[0].title, 'Custom Window');
  assert.equal(tauriConf.app.windows[0].width, 1280);
  assert.equal(tauriConf.app.windows[0].resizable, false);

  const mainRs = await fs.readFile(path.join(result.generated, 'src-tauri', 'src', 'main.rs'), 'utf8');
  assert.match(mainRs, /"https:\/\/api\.example\.com"/);
  assert.match(mainRs, /Some\(9222\)/);
  assert.equal(existsSync(path.join(result.generated, 'src-tauri', 'src', 'bridge.rs')), true);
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

  const result = await prepare(project, { mode: 'dev', devtoolsPort: 9222 });
  assert.equal(result.devUrl, 'http://localhost:5173');
  assert.deepEqual(result.devCommand, ['npm', 'run', 'dev']);
  const tauriConf = JSON.parse(await fs.readFile(path.join(result.generated, 'src-tauri', 'tauri.conf.json'), 'utf8'));
  assert.equal(tauriConf.build.devUrl, 'http://localhost:5173');
});

test('rejects invalid window, allowedOrigins, and devtoolsPort config', async (t) => {
  const project = await fixture({ 'index.html': '<h1>Hi</h1>' });
  t.after(() => fs.rm(project, { recursive: true, force: true }));

  await fs.writeFile(path.join(project, 'mantis.config.json'), JSON.stringify({ window: { width: -10 } }));
  await assert.rejects(prepare(project), /positive integer/);

  await fs.writeFile(path.join(project, 'mantis.config.json'), JSON.stringify({ allowedOrigins: ['ftp://bad.example'] }));
  await assert.rejects(prepare(project), /http or https/);

  await fs.writeFile(path.join(project, 'mantis.config.json'), JSON.stringify({ devtoolsPort: 70000 }));
  await assert.rejects(prepare(project), /devtoolsPort/);
});

test('CLI prints help and reports unknown flags', async () => {
  const cli = path.resolve(__dirname, '..', 'bin', 'mantis.cjs');
  const { stdout } = await execFileAsync(process.execPath, [cli, '--help']);
  assert.match(stdout, /Usage: mantis \[build\|prepare\|dev\|preview\|setup\]/);
  assert.match(stdout, /--bundles/);
  assert.match(stdout, /--rebuild/);
  assert.match(stdout, /--devtools-port/);
  await assert.rejects(execFileAsync(process.execPath, [cli, '--bogus']), /Unknown option/);
});

test('setup skips cleanly when cache is already populated or MANTIS_SKIP_POSTINSTALL=1', async (t) => {
  const prevCache = process.env.MANTIS_CACHE_DIR;
  const prevSkip = process.env.MANTIS_SKIP_POSTINSTALL;
  const cache = await fixture({
    'Cargo.lock': '# cached\n',
    'target/release/.keep': '',
    [`versoview/versoview-${process.platform === 'darwin' ? (process.arch === 'arm64' ? 'aarch64-apple-darwin' : 'x86_64-apple-darwin') : process.platform === 'win32' ? 'x86_64-pc-windows-msvc.exe' : 'x86_64-unknown-linux-gnu'}`]: 'bin',
  });
  t.after(async () => {
    if (prevCache === undefined) delete process.env.MANTIS_CACHE_DIR;
    else process.env.MANTIS_CACHE_DIR = prevCache;
    if (prevSkip === undefined) delete process.env.MANTIS_SKIP_POSTINSTALL;
    else process.env.MANTIS_SKIP_POSTINSTALL = prevSkip;
    await fs.rm(cache, { recursive: true, force: true });
  });

  process.env.MANTIS_CACHE_DIR = cache;
  await setup();

  process.env.MANTIS_SKIP_POSTINSTALL = '1';
  await setup({ bestEffort: true, force: true });
});

test('findPackagedExecutable locates macOS .app binary or release binary', async (t) => {
  const project = await fixture({
    'mantis-dist/macos/Demo.app/Contents/MacOS/mantis_generated': '#!/bin/sh\n',
  });
  const emptyProject = await fixture({ 'index.html': '<h1>No build</h1>' });
  t.after(() => Promise.all([
    fs.rm(project, { recursive: true, force: true }),
    fs.rm(emptyProject, { recursive: true, force: true }),
  ]));
  const found = await findPackagedExecutable(project, path.join(project, 'mantis-dist'));
  if (process.platform === 'darwin') {
    assert.equal(found, path.join(project, 'mantis-dist', 'macos', 'Demo.app', 'Contents', 'MacOS', 'mantis_generated'));
  } else {
    assert.equal(found, null);
  }
  assert.equal(await findPackagedExecutable(emptyProject, path.join(emptyProject, 'mantis-dist')), null);
});

