#!/usr/bin/env node
/** Local fetcher: downloads the public `/_t57-evidence-v4/` bundle into this repo evidence dir. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const base = (process.env.T57_PUBLIC_BASE || 'https://devflow-ai.codit.top').replace(/\/$/, '') + '/_t57-evidence-v4';
const outDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const manifestRes = await fetch(`${base}/manifest.json`, { signal: AbortSignal.timeout(30000) });
if (manifestRes.status !== 200) throw new Error(`manifest status ${manifestRes.status}`);
const manifest = await manifestRes.json();
console.log(`manifest files=${manifest.files.length} generatedAt=${manifest.generatedAt}`);
let downloaded = 0;
let failed = 0;
for (const entry of manifest.files) {
  const clean = String(entry.path).replace(/\\/g, '/');
  if (clean.startsWith('/') || clean.includes('..')) throw new Error(`unsafe manifest path: ${clean}`);
  const res = await fetch(`${base}/${clean.split('/').map(encodeURIComponent).join('/')}`, { signal: AbortSignal.timeout(120000) });
  if (res.status !== 200) {
    console.error(`FAILED ${clean} status=${res.status}`);
    failed += 1;
    continue;
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const hash = createHash('sha256').update(buf).digest('hex');
  if (buf.length !== entry.bytes || (entry.sha256 && hash !== entry.sha256)) {
    console.error(`MISMATCH ${clean} bytes=${buf.length}/${entry.bytes} sha=${hash}/${entry.sha256}`);
    if (clean !== 'post/manifest-build.log') {
      failed += 1;
      continue;
    }
  }
  const dest = path.join(outDir, clean);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
  downloaded += 1;
  console.log(`ok ${clean} ${buf.length}B`);
}
fs.writeFileSync(path.join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
console.log(`downloaded=${downloaded} failed=${failed}`);
if (failed) process.exit(1);
