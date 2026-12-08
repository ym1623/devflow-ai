#!/usr/bin/env node
/**
 * Export the built-in avatars and voices to database/seeds/*.json.
 * Run after editing the fallback arrays in backend/src/seed.ts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AVATARS, VOICES } from '../backend/src/seed.ts';
import { SEEDS_DIR } from '../backend/src/config.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
void here;

fs.mkdirSync(SEEDS_DIR, { recursive: true });
const write = (name, value) => {
  const file = path.join(SEEDS_DIR, name);
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', 'utf8');
  console.log(`${name}: ${value.length} rows -> ${file}`);
};

write('avatars.json', AVATARS);
write('voices.json', VOICES);
process.exit(0);
