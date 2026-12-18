#!/usr/bin/env node
'use strict';

const { build, prepare, dev, preview, setup, initCi } = require('../src/mantis.cjs');

async function main() {
  const args = process.argv.slice(2);
  const command = ['build', 'prepare', 'dev', 'preview', 'setup', 'init-ci', 'help'].includes(args[0]) ? args.shift() : 'build';
  if (command === 'help' || args.includes('--help') || args.includes('-h')) {
    console.log('Usage: mantis [build|prepare|dev|preview|setup|init-ci] [project-directory] [options]');
    console.log('  build     Create a desktop app for the current operating system');
    console.log('  prepare   Generate the desktop app project without packaging it');
    console.log('  dev       Run the project in Chromium desktop dev mode');
    console.log('  preview   Launch the built desktop app (builds first if missing)');
    console.log('  setup     Verify the prebuilt Chromium runtime');
    console.log('  init-ci   Generate a cross-platform GitHub Actions release workflow');
    console.log('Options:');
    console.log('  --out <dir>       Output directory for build/preview (default: mantis-dist)');
    console.log('  --installer       Also create an OS installer/archive (.dmg, .deb/.tar.gz, .zip)');
    console.log('  --rebuild         Force rebuild before previewing');
    console.log('  --url <url>       Dev server URL for mantis dev');
    console.log('  --devtools        Open Chromium DevTools automatically in mantis dev');
    return;
  }
  let project = '.';
  let out;
  let rebuild = false;
  let installer = false;
  let url;
  let devtools = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out') {
      if (!args[i + 1]) throw new Error('--out needs a directory');
      out = args[++i];
    } else if (args[i] === '--installer') {
      installer = true;
    } else if (args[i] === '--rebuild') {
      rebuild = true;
    } else if (args[i] === '--url') {
      if (!args[i + 1]) throw new Error('--url needs a URL');
      url = args[++i];
    } else if (args[i] === '--devtools') {
      devtools = true;
    } else if (args[i].startsWith('-')) {
      throw new Error(`Unknown option: ${args[i]}`);
    } else if (project === '.') {
      project = args[i];
    } else {
      throw new Error('Supply one project directory');
    }
  }
  if (command === 'prepare') await prepare(project);
  else if (command === 'dev') await dev(project, { url, devtools });
  else if (command === 'preview') await preview(project, { out, rebuild });
  else if (command === 'setup') await setup();
  else if (command === 'init-ci') await initCi(project);
  else await build(project, { out, installer });
}

main().catch((error) => {
  console.error(`mantis: ${error.message}`);
  process.exitCode = 1;
});
