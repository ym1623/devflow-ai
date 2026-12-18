#!/usr/bin/env node
/**
 * Static check for the whole repo: every backend module and every frontend
 * module must parse. No dependencies, no build step — `node --check` uses the
 * same type-stripping the server does at runtime.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = [];

const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else files.push(full);
  }
};

walk(path.join(root, 'backend', 'src'));
walk(path.join(root, 'frontend', 'public'));
walk(path.join(root, 'scripts'));

const targets = files.filter((file) => /\.(ts|mjs|cjs|js)$/.test(file));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-check-'));
const failures = [];

for (const file of targets) {
  let candidate = file;
  if (file.endsWith('.js')) {
    // ES modules in frontend/ carry .js; --check would parse them as CommonJS
    candidate = path.join(tmp, path.basename(file, '.js') + '-' + files.indexOf(file) + '.mjs');
    fs.copyFileSync(file, candidate);
  }
  try {
    execFileSync(process.execPath, ['--check', candidate], { stdio: 'pipe' });
  } catch (error) {
    failures.push({ file: path.relative(root, file), message: String(error.stderr || error.message).split('\n')[0] });
  }
}

fs.rmSync(tmp, { recursive: true, force: true });

if (failures.length) {
  console.error(`✗ ${failures.length} file(s) failed to parse`);
  for (const item of failures) console.error(`  ${item.file}: ${item.message}`);
  process.exit(1);
}
console.log(`✓ ${targets.length} modules parse`);
