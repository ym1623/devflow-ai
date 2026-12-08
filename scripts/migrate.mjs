#!/usr/bin/env node
/**
 * Apply pending SQL migrations and report what ran.
 * `node scripts/migrate.mjs [--check]` — --check exits 1 when migrations are pending.
 */
import process from 'node:process';
import { migrationResult } from '../backend/src/db.ts';
import { DB_FILE, MIGRATIONS_DIR } from '../backend/src/config.ts';

const checkOnly = process.argv.includes('--check');
const { applied, skipped } = migrationResult;

console.log(`db        : ${DB_FILE}`);
console.log(`migrations: ${MIGRATIONS_DIR}`);
console.log(`applied   : ${applied.length ? applied.join(', ') : 'none'}`);
if (skipped.length) console.log(`pre-existing: ${skipped.join(', ')}`);

if (checkOnly && applied.length) {
  console.error('pending migrations were applied; re-run in a clean checkout');
  process.exit(1);
}
process.exit(0);
