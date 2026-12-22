#!/usr/bin/env node
'use strict';

const { build, prepare, dev, mobile, preview, setup, init, create, doctor, eject, initCi } = require('../src/caliris.cjs');

async function main() {
  const args = process.argv.slice(2);
  const commands = ['build', 'prepare', 'dev', 'mobile', 'preview', 'setup', 'init', 'create', 'doctor', 'eject', 'init-ci', 'help'];
  const command = commands.includes(args[0]) ? args.shift() : 'build';
  if (command === 'help' || args.includes('--help') || args.includes('-h')) {
    console.log('Usage: caliris [build|prepare|dev|mobile|preview|setup|init|create|doctor|eject|init-ci] [project-directory] [options]');
    console.log('  build     Create a desktop app for the target operating system');
    console.log('  prepare   Generate the desktop app project without packaging it');
    console.log('  dev       Run the project in Chromium desktop dev mode');
    console.log('  mobile    Forward the app over LAN (with QR code) to view on your phone');
    console.log('  preview   Launch the built desktop app (builds first if missing)');
    console.log('  setup     Verify the prebuilt Chromium runtime');
    console.log('  init      Create caliris.config.json (and caliris-env.d.ts for TypeScript)');
    console.log('  create    Scaffold a new Caliris app (--template plain|react-vite|express-sqlite|python)');
    console.log('  doctor    Verify Node, Electron runtime, config, icons, and project setup');
    console.log('  eject     Export standalone Electron project into ./caliris-ejected/');
    console.log('  init-ci   Generate a cross-platform GitHub Actions release workflow');
    console.log('Options:');
    console.log('  --out <dir>           Output directory for build/preview (default: caliris-dist)');
    console.log('  --platform <os>       Target platform for build: darwin (macos), win32 (windows), linux');
    console.log('  --arch <arch>         Target arch for build: x64, arm64, ia32, armv7l, universal');
    console.log('  --installer           Also create an OS installer/archive (.dmg, .deb/.tar.gz, .zip)');
    console.log('  --rebuild             Force rebuild before previewing');
    console.log('  --url <url>           Dev server URL for caliris dev / mobile');
    console.log('  --devtools            Open Chromium DevTools automatically in caliris dev');
    console.log('  --mobile              Also start LAN port forwarding + QR code in caliris dev');
    console.log('  --port <port>         Preferred port for mobile forwarding (default: 4173)');
    console.log('  --tunnel              Start an HTTPS tunnel (cloudflared/ngrok) for off-LAN access');
    console.log('  --no-desktop          Skip launching the Electron desktop window in dev/mobile');
    console.log('  --desktop             Also launch the Electron desktop window in caliris mobile');
    console.log('  --template <name>     Starter template for caliris create (plain|react-vite|express-sqlite|python)');
    console.log('  --force               Overwrite existing caliris.config.json or target directory');
    return;
  }
  let project = '.';
  let out;
  let platform;
  let arch;
  let rebuild = false;
  let installer = false;
  let url;
  let devtools = false;
  let mobileFlag = false;
  let port;
  let tunnel = false;
  let noDesktop = false;
  let desktop = false;
  let template;
  let force = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out') {
      if (!args[i + 1]) throw new Error('--out needs a directory');
      out = args[++i];
    } else if (args[i] === '--platform') {
      if (!args[i + 1]) throw new Error('--platform needs a target OS');
      platform = args[++i];
    } else if (args[i] === '--arch') {
      if (!args[i + 1]) throw new Error('--arch needs a target architecture');
      arch = args[++i];
    } else if (args[i] === '--installer') {
      installer = true;
    } else if (args[i] === '--rebuild') {
      rebuild = true;
    } else if (args[i] === '--url') {
      if (!args[i + 1]) throw new Error('--url needs a URL');
      url = args[++i];
    } else if (args[i] === '--devtools') {
      devtools = true;
    } else if (args[i] === '--mobile') {
      mobileFlag = true;
    } else if (args[i] === '--port') {
      if (!args[i + 1]) throw new Error('--port needs a port number');
      const parsedPort = Number(args[++i]);
      if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
        throw new Error('--port must be an integer between 1 and 65535');
      }
      port = parsedPort;
    } else if (args[i] === '--tunnel') {
      tunnel = true;
    } else if (args[i] === '--no-desktop') {
      noDesktop = true;
    } else if (args[i] === '--desktop') {
      desktop = true;
    } else if (args[i] === '--template') {
      if (!args[i + 1]) throw new Error('--template needs a template name');
      template = args[++i];
    } else if (args[i] === '--force') {
      force = true;
    } else if (args[i].startsWith('-')) {
      throw new Error(`Unknown option: ${args[i]}`);
    } else if (project === '.') {
      project = args[i];
    } else {
      throw new Error('Supply one project directory');
    }
  }
  if (command === 'prepare') await prepare(project);
  else if (command === 'dev') await dev(project, { url, devtools, mobile: mobileFlag, port, tunnel, noDesktop });
  else if (command === 'mobile') await mobile(project, { url, devtools, port, tunnel, desktop, noDesktop: !desktop });
  else if (command === 'preview') await preview(project, { out, rebuild });
  else if (command === 'setup') await setup();
  else if (command === 'init') await init(project, { force });
  else if (command === 'create') {
    if (project === '.') throw new Error('Specify a target directory: caliris create <dir> [--template plain|react-vite|express-sqlite|python]');
    await create(project, { template, force });
  } else if (command === 'doctor') {
    const report = await doctor(project);
    if (!report.ok) process.exitCode = 1;
  } else if (command === 'eject') await eject(project, { out, force });
  else if (command === 'init-ci') await initCi(project);
  else await build(project, { out, installer, platform, arch });
}

main().catch((error) => {
  console.error(`caliris: ${error.message}`);
  process.exitCode = 1;
});
