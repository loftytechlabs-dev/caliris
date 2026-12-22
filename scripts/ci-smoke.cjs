'use strict';

const path = require('node:path');
const { spawn } = require('node:child_process');
const { findPackagedExecutable } = require('../src/caliris.cjs');

const EXAMPLES = ['examples/plain', 'examples/react-vite', 'examples/express', 'examples/notes'];

function smokeLaunch(executable, cwd) {
  return new Promise((resolve, reject) => {
    const args = process.platform === 'linux' ? ['--no-sandbox'] : [];
    const child = spawn(executable, args, {
      cwd,
      env: { ...process.env, CALIRIS_SMOKE_TEST: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => { out += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk) => { err += chunk.toString('utf8'); });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`Smoke test timed out for ${executable}\n${out}\n${err}`));
    }, 30000);
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      const match = /CALIRIS_SMOKE_OK:(\{[^\n]*\})/.exec(out);
      if (code === 0 && match) {
        resolve(JSON.parse(match[1]));
      } else {
        reject(new Error(`Smoke test failed (exit=${code}) for ${executable}\nSTDOUT:\n${out}\nSTDERR:\n${err}`));
      }
    });
  });
}

async function main() {
  const dirs = process.argv.slice(2);
  const targets = dirs.length ? dirs : EXAMPLES;
  for (const rel of targets) {
    const project = path.resolve(rel);
    const out = path.join(project, 'caliris-dist');
    const exe = await findPackagedExecutable(project, out);
    if (!exe) throw new Error(`Missing packaged executable in ${out}`);
    const info = await smokeLaunch(exe, path.dirname(exe));
    console.log(`SMOKE PASS [${rel}]:`, info);
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
