#!/usr/bin/env node
/**
 * Build the full combined manifest for T-57 V-01g evidence:
 * - v3 files NOT covered by v3/manifest.json (the previously missed attach files)
 * - every v4 file (excluding this combined manifest itself)
 * Writes v4/manifest-v3-v4-full.json with relative path + bytes + sha256,
 * plus v4/manifest-v4-full.json for the v4 bundle alone.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const v4Dir = path.dirname(fileURLToPath(import.meta.url));
const evidenceRoot = path.resolve(v4Dir, '..');
const v3Dir = path.join(evidenceRoot, '2026-12-23-ppt-visual-upgrade-v3');

const walk = (dir, base = dir) => {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, base));
    else {
      const rel = path.relative(base, full).replace(/\\/g, '/');
      const buf = fs.readFileSync(full);
      out.push({ path: rel, bytes: buf.length, sha256: createHash('sha256').update(buf).digest('hex') });
    }
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
};

const v3Manifest = fs.existsSync(path.join(v3Dir, 'manifest.json'))
  ? JSON.parse(fs.readFileSync(path.join(v3Dir, 'manifest.json'), 'utf8'))
  : { files: [] };
const coveredV3 = new Set(v3Manifest.files.map((f) => String(f.path).replace(/\\/g, '/')));
const v3All = walk(v3Dir).filter((f) => f.path !== 'manifest.json');
const v3Extra = v3All.filter((f) => !coveredV3.has(f.path)).map((f) => ({ ...f, path: `v3/${f.path}` }));
const v4All = walk(v4Dir).filter((f) => !['manifest-v3-v4-full.json', 'manifest-v4-full.json'].includes(f.path));
const now = new Date().toISOString();
const combined = {
  generatedAt: now,
  scope: 'T-57 V-01g v4 full evidence: all v4 files + v3 attach files not covered by v3/manifest.json',
  counts: { v4: v4All.length, v3NotInV3Manifest: v3Extra.length, v3ManifestCovered: coveredV3.size, total: v4All.length + v3Extra.length },
  files: [
    ...v3Extra.map((f) => ({ ...f, bundle: 'v3-attach' })),
    ...v4All.map((f) => ({ ...f, bundle: 'v4' })),
  ],
};
fs.writeFileSync(path.join(v4Dir, 'manifest-v3-v4-full.json'), `${JSON.stringify(combined, null, 2)}\n`, 'utf8');
const v4Only = {
  generatedAt: now,
  scope: 'T-57 V-01g v4 evidence bundle (all files under v4/)',
  counts: { files: v4All.length },
  files: v4All.map((f) => ({ ...f, bundle: 'v4' })),
};
fs.writeFileSync(path.join(v4Dir, 'manifest-v4-full.json'), `${JSON.stringify(v4Only, null, 2)}\n`, 'utf8');
console.log(JSON.stringify(combined.counts, null, 2));
