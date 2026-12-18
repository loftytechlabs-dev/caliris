#!/usr/bin/env node
'use strict';

const { build, prepare, dev, preview, setup } = require('../src/mantis.cjs');

async function main() {
  const args = process.argv.slice(2);
  const command = ['build', 'prepare', 'dev', 'preview', 'setup', 'help'].includes(args[0]) ? args.shift() : 'build';
  if (command === 'help' || args.includes('--help') || args.includes('-h')) {
    console.log('Usage: mantis [build|prepare|dev|preview|setup] [project-directory] [options]');
    console.log('  build    Create a desktop app for the current operating system');
    console.log('  prepare  Generate the desktop project without compiling it');
    console.log('  dev      Run the project in desktop dev mode');
    console.log('  preview  Launch the built desktop app (builds first if missing)');
    console.log('  setup    Download Verso and warm the shared native build cache');
    console.log('Options:');
    console.log('  --out <dir>            Output directory for build/preview (default: mantis-dist)');
    console.log('  --bundles <list>       Comma-separated bundle targets (e.g. app,dmg)');
    console.log('  --rebuild              Force rebuild before previewing');
    console.log('  --force                Force re-warming cache in mantis setup');
    console.log('  --url <url>            Dev server URL for mantis dev');
    console.log('  --devtools-port <n>    Verso remote devtools port for mantis dev (default: 9222)');
    return;
  }
  let project = '.';
  let out;
  let bundles;
  let rebuild = false;
  let force = false;
  let bestEffort = false;
  let url;
  let devtoolsPort;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out') {
      if (!args[i + 1]) throw new Error('--out needs a directory');
      out = args[++i];
    } else if (args[i] === '--bundles') {
      if (!args[i + 1]) throw new Error('--bundles needs a comma-separated list');
      bundles = args[++i];
    } else if (args[i] === '--rebuild') {
      rebuild = true;
    } else if (args[i] === '--force') {
      force = true;
    } else if (args[i] === '--best-effort') {
      bestEffort = true;
    } else if (args[i] === '--url') {
      if (!args[i + 1]) throw new Error('--url needs a URL');
      url = args[++i];
    } else if (args[i] === '--devtools-port') {
      if (!args[i + 1]) throw new Error('--devtools-port needs a port number');
      devtoolsPort = Number(args[++i]);
    } else if (args[i].startsWith('-')) {
      throw new Error(`Unknown option: ${args[i]}`);
    } else if (project === '.') {
      project = args[i];
    } else {
      throw new Error('Supply one project directory');
    }
  }
  if (command === 'prepare') await prepare(project);
  else if (command === 'dev') await dev(project, { url, devtoolsPort });
  else if (command === 'preview') await preview(project, { out, bundles, rebuild });
  else if (command === 'setup') await setup({ force, bestEffort });
  else await build(project, { out, bundles });
}

main().catch((error) => {
  console.error(`mantis: ${error.message}`);
  process.exitCode = 1;
});
