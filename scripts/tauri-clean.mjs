import { spawn } from 'node:child_process';
import path from 'node:path';

function run(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: 'inherit' });

    child.once('error', (error) => {
      console.error(`Failed to start ${command}:`, error.message);
      resolve(1);
    });
    child.once('exit', (code, signal) => {
      resolve(code ?? (signal ? 1 : 0));
    });
  });
}

const args = process.argv.slice(2);
let exitCode;
if (args[0] === 'clean') {
  if (args.length > 1) {
    console.error('The clean command does not accept additional arguments.');
    exitCode = 1;
  } else {
    exitCode = await run('cargo', [
      'clean',
      '--manifest-path',
      path.join('src-tauri', 'Cargo.toml'),
    ]);
  }
} else {
  exitCode = await run(
    process.execPath,
    [path.resolve('node_modules/@tauri-apps/cli/tauri.js'), ...args],
  );
}

process.exitCode = exitCode;
