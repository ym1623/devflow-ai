#!/usr/bin/env node
/**
 * Independent auditor for research repository lists (JSON or CSV).
 *
 * Expected input: a repo list with >=55 entries per category. Flexible field
 * names are accepted (repo/full_name/repository/url/github, stars/stargazers,
 * license/spdx, archived; category/section/group/template). Outputs JSON +
 * Markdown summary with duplicates, per-category totals, sampled `gh api`
 * checks (existence/stars/license/archived) and 10 random manual-review points.
 *
 * Rate limiting / privacy:
 * - API responses are cached under %TEMP%/devflow-review-gh-cache.json;
 * - requests are paced (--delay-ms, default 450ms) and capped (--max-api, default 40);
 * - on 403/429 the script stops API checks instead of sleeping indefinitely;
 * - no token is read or printed; `gh` handles auth.
 *
 * Usage:
 *   node docs/research/independent/audit-github-list.mjs \
 *     --input docs/research/ppt-repos.json \
 *     --out docs/review/independent-baseline-2026-12-25/github-audit \
 *     [--sample 10] [--seed 20261225] [--max-api 40] [--delay-ms 450] [--no-api]
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function parseArgs(argv) {
  const out = {
    sample: 10,
    seed: 20261225,
    maxApi: 40,
    delayMs: 450,
    minPerCategory: 55,
    cacheTtlHours: 168,
    maxWaitSec: 60,
    api: true,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    const next = () => argv[++i];
    if (key === '--input') out.input = next();
    else if (key === '--out') out.out = next();
    else if (key === '--sample') out.sample = Math.max(0, Number(next()));
    else if (key === '--seed') out.seed = Number(next());
    else if (key === '--max-api') out.maxApi = Math.max(0, Number(next()));
    else if (key === '--delay-ms') out.delayMs = Math.max(0, Number(next()));
    else if (key === '--min-per-category') out.minPerCategory = Math.max(0, Number(next()));
    else if (key === '--cache') out.cache = next();
    else if (key === '--cache-ttl-hours') out.cacheTtlHours = Number(next());
    else if (key === '--max-wait-sec') out.maxWaitSec = Number(next());
    else if (key === '--no-api') out.api = false;
    else if (key === '--help') out.help = true;
  }
  return out;
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); cell = ''; rows.push(row); row = []; }
    else if (ch !== '\r') cell += ch;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  const nonEmpty = rows.filter((item) => item.some((value) => String(value).trim() !== ''));
  if (!nonEmpty.length) return [];
  const header = nonEmpty[0].map((item) => item.trim());
  return nonEmpty.slice(1).map((values) => Object.fromEntries(header.map((name, index) => [name, (values[index] ?? '').trim()])));
}

const CATEGORY_KEYS = ['category', 'section', 'group', 'template', 'bucket', 'type', 'kind', '分类', '类别'];
const REPO_KEYS = ['repo', 'repository', 'full_name', 'fullName', 'github', 'github_url', 'url', 'link', '名称', '项目'];
const STAR_KEYS = ['stars', 'star', 'stargazers', 'stargazers_count', 'starCount', '星标', '星星'];
const LICENSE_KEYS = ['license', 'license_spdx', 'licenseSpdx', 'spdx', 'licenseName', 'license_name', '许可'];
const ARCHIVED_KEYS = ['archived', 'isArchived', 'is_archived', '归档'];

function pick(obj, keys) {
  for (const key of keys) {
    if (obj && obj[key] !== undefined && obj[key] !== null && String(obj[key]).trim() !== '') return obj[key];
  }
  return undefined;
}

function parseBool(value) {
  if (typeof value === 'boolean') return value;
  if (value === undefined || value === null || value === '') return undefined;
  const text = String(value).trim().toLowerCase();
  if (['true', '1', 'yes', 'y', '是', '已归档'].includes(text)) return true;
  if (['false', '0', 'no', 'n', '否', '未归档'].includes(text)) return false;
  return undefined;
}

function parseNumber(value) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  const text = String(value).replace(/[,，\s]/g, '').replace(/^[~≈]/, '');
  const match = text.match(/^(\d+(?:\.\d+)?)([kKmMwW万]?)/);
  if (!match) return undefined;
  const base = Number(match[1]);
  const unit = match[2].toLowerCase();
  if (unit === 'k') return base * 1000;
  if (unit === 'm') return base * 1_000_000;
  if (unit === 'w' || unit === '万') return base * 10_000;
  return base;
}

function normalizeRepo(value) {
  if (!value) return null;
  let text = String(value).trim();
  text = text.replace(/^<|>$/g, '').replace(/\.git$/i, '');
  const match = text.match(/(?:github\.com\/)?([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/);
  if (!match) return null;
  const owner = match[1];
  const repo = match[2].replace(/[?#].*$/, '').replace(/\/.*$/, '');
  if (!owner || !repo) return null;
  return { owner, repo, fullName: `${owner}/${repo}` };
}

function normalizeLicense(value) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'object') value = value.spdx_id || value.spdx || value.name || value.id || '';
  const text = String(value).trim();
  if (!text) return '';
  const lower = text.toLowerCase().replace(/\s+/g, ' ');
  if (['无', '未声明', 'none', 'null', 'n/a', 'na', 'unknown', '未标注', '—', '-'].some((token) => lower === token)) return 'NONE';
  if (lower.includes('noassertion')) return 'NONE';
  if (lower.includes('apache')) return 'Apache-2.0';
  if (lower === 'mit' || lower.includes('mit license')) return 'MIT';
  if (lower.includes('gpl-3') || lower.includes('gplv3')) return 'GPL-3.0';
  if (lower.includes('gpl-2') || lower.includes('gplv2')) return 'GPL-2.0';
  if (lower.includes('agpl')) return 'AGPL-3.0';
  if (lower.includes('bsd')) return 'BSD';
  if (lower.includes('mpl')) return 'MPL-2.0';
  if (lower.includes('isc')) return 'ISC';
  if (lower.includes('unlicense')) return 'Unlicense';
  if (lower.includes('proprietary') || lower.includes('commercial') || lower.includes('非商用') || lower.includes('研究')) return 'CUSTOM';
  return text.toUpperCase();
}

function licenseConsistent(listLicense, apiLicense) {
  const a = normalizeLicense(listLicense);
  const b = normalizeLicense(apiLicense);
  if (!a && !b) return { ok: true, reason: 'both_empty' };
  if (!a) return { ok: false, reason: 'list_missing_license' };
  if (a === 'NONE') return { ok: b === 'NONE' || !b, reason: b === 'NONE' || !b ? 'both_none_or_undetected' : 'list_none_but_api_has_license' };
  if (b === 'NONE' || !b) return { ok: false, reason: 'api_noassertion_or_missing' };
  if (a === b || a.includes(b) || b.includes(a)) return { ok: true, reason: 'match' };
  if (a === 'BSD' && b.startsWith('BSD')) return { ok: true, reason: 'match' };
  return { ok: false, reason: 'mismatch' };
}

function collectItems(data, pathKey, out, inheritedCategory) {
  if (Array.isArray(data)) {
    for (const entry of data) {
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        if (pick(entry, REPO_KEYS) !== undefined) {
          const category = pick(entry, CATEGORY_KEYS) ?? inheritedCategory ?? pathKey ?? '未分类';
          out.push({ raw: entry, category: String(category).trim() || '未分类', sourcePath: pathKey });
        } else if (entry.items || entry.repos || entry.repositories || entry.list || entry.entries) {
          collectItems(entry.items || entry.repos || entry.repositories || entry.list || entry.entries, pathKey, out, pick(entry, CATEGORY_KEYS) || inheritedCategory);
        } else {
          collectItems(Object.values(entry), pathKey, out, pick(entry, CATEGORY_KEYS) || inheritedCategory);
        }
      } else if (typeof entry === 'string') {
        const repo = normalizeRepo(entry);
        if (repo) out.push({ raw: { repo: entry }, category: inheritedCategory || pathKey || '未分类', sourcePath: pathKey });
      }
    }
    return;
  }
  if (data && typeof data === 'object') {
    if (pick(data, REPO_KEYS) !== undefined) {
      const category = pick(data, CATEGORY_KEYS) ?? inheritedCategory ?? pathKey ?? '未分类';
      out.push({ raw: data, category: String(category).trim() || '未分类', sourcePath: pathKey });
      return;
    }
    for (const [key, value] of Object.entries(data)) {
      const nextPath = pathKey ? `${pathKey}.${key}` : key;
      if (Array.isArray(value) || (value && typeof value === 'object')) {
        collectItems(value, nextPath, out, inheritedCategory || key);
      }
    }
  }
}

function normalizeEntry({ raw, category, sourcePath }, index) {
  const repoRaw = pick(raw, REPO_KEYS);
  let repo = normalizeRepo(repoRaw);
  if (!repo && raw && raw.owner && raw.name) repo = normalizeRepo(`${raw.owner}/${raw.name}`);
  const licenseRaw = pick(raw, LICENSE_KEYS);
  const license = typeof licenseRaw === 'object' && licenseRaw ? (licenseRaw.spdx_id || licenseRaw.name || '') : (licenseRaw ?? '');
  const starsRaw = pick(raw, STAR_KEYS);
  return {
    index,
    category: category || '未分类',
    sourcePath,
    repoInput: repoRaw === undefined ? '' : String(repoRaw),
    owner: repo?.owner || null,
    repo: repo?.repo || null,
    fullName: repo?.fullName || null,
    key: repo ? repo.fullName.toLowerCase() : null,
    url: repo ? `https://github.com/${repo.fullName}` : null,
    name: raw.name || raw.title || raw.project || '',
    description: raw.description || raw.notes || raw.note || raw.purpose || raw.reason || raw.use || '',
    stars: parseNumber(starsRaw),
    license: String(license || ''),
    archived: parseBool(pick(raw, ARCHIVED_KEYS)),
    raw,
  };
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(items, seed) {
  const rng = mulberry32(seed);
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function sampleForReview(entries, sampleSize, seed) {
  const seen = new Set();
  const unique = [];
  for (const entry of entries) {
    if (!entry.key || seen.has(entry.key)) continue;
    seen.add(entry.key);
    unique.push(entry);
  }
  const byCategory = new Map();
  for (const entry of unique) {
    if (!byCategory.has(entry.category)) byCategory.set(entry.category, []);
    byCategory.get(entry.category).push(entry);
  }
  const shuffled = shuffle([...byCategory.values()].map((items) => shuffle(items, seed + items.length)), seed);
  const picked = [];
  const pickedKeys = new Set();
  let cursor = 0;
  while (picked.length < sampleSize && shuffled.some((items) => items.length)) {
    for (const items of shuffled) {
      if (picked.length >= sampleSize) break;
      while (items.length && pickedKeys.has(items[0].key)) items.shift();
      if (!items.length) continue;
      const next = items.shift();
      if (!next) continue;
      pickedKeys.add(next.key);
      picked.push(next);
    }
    cursor += 1;
    if (cursor > sampleSize + 5) break;
  }
  return picked;
}

function loadCache(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return { entries: {} };
  }
}

function saveCache(file, cache) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(cache, null, 2), 'utf8');
  } catch { /* cache is best-effort */ }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function ghApiRepo(fullName) {
  const result = spawnSync('gh', ['api', `repos/${fullName}`], { encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024, timeout: 25000 });
  const stderr = String(result.stderr || '');
  const stdout = String(result.stdout || '');
  if (result.error?.code === 'ETIMEDOUT') return { ok: false, error: 'timeout', detail: 'gh api timed out after 25s' };
  if (result.status === 0) {
    try {
      return { ok: true, data: JSON.parse(stdout) };
    } catch {
      return { ok: false, error: 'invalid_json', detail: stdout.slice(0, 200) };
    }
  }
  if (/HTTP 404|Not Found/i.test(stderr)) return { ok: false, error: 'not_found', detail: stderr.trim().slice(-300) };
  if (/rate limit|HTTP 403|HTTP 429/i.test(stderr)) return { ok: false, error: 'rate_limited', detail: stderr.trim().slice(-300) };
  if (/Could not resolve host|connection|timeout|TLS/i.test(stderr)) return { ok: false, error: 'network_error', detail: stderr.trim().slice(-300) };
  return { ok: false, error: 'api_error', detail: (stderr || stdout).trim().slice(-300) };
}

async function rateLimitInfo() {
  const result = spawnSync('gh', ['api', 'rate_limit'], { encoding: 'utf8', windowsHide: true, maxBuffer: 2 * 1024 * 1024, timeout: 15000 });
  if (result.status !== 0) return null;
  try {
    const payload = JSON.parse(result.stdout);
    const core = payload.resources?.core;
    if (!core) return null;
    return { limit: core.limit, remaining: core.remaining, reset: core.reset, resetAt: new Date(core.reset * 1000).toISOString() };
  } catch {
    return null;
  }
}

function verifySample(entry, apiData) {
  if (!apiData) return null;
  const apiLicense = apiData.license?.spdx_id || apiData.license?.name || '';
  const lic = licenseConsistent(entry.license, apiLicense);
  const archivedConsistent = entry.archived === undefined ? null : entry.archived === Boolean(apiData.archived);
  const apiStars = Number(apiData.stargazers_count);
  let starDrift = null;
  if (entry.stars !== undefined && Number.isFinite(apiStars)) {
    const delta = apiStars - entry.stars;
    const pct = entry.stars > 0 ? delta / entry.stars : (apiStars > 0 ? 1 : 0);
    starDrift = {
      listStars: entry.stars,
      apiStars,
      delta,
      pct: Math.round(pct * 1000) / 1000,
      // Stars can grow over time; flag large mismatches only.
      flag: Math.abs(pct) > 0.5 && Math.abs(delta) > 5,
    };
  }
  return {
    url: `https://github.com/${entry.fullName}`,
    repo: entry.fullName,
    category: entry.category,
    list: { stars: entry.stars ?? null, license: entry.license || null, archived: entry.archived ?? null },
    api: {
      stars: Number.isFinite(apiStars) ? apiStars : null,
      license: apiLicense || null,
      archived: Boolean(apiData.archived),
      fork: Boolean(apiData.fork),
      pushedAt: apiData.pushed_at || null,
      archivedOnGithub: Boolean(apiData.archived),
      description: apiData.description || null,
      defaultBranch: apiData.default_branch || null,
    },
    checks: {
      exists: true,
      license: lic,
      archived: { ok: archivedConsistent === null ? null : archivedConsistent, list: entry.archived ?? null, api: Boolean(apiData.archived) },
      starDrift,
    },
    manualReview: '打开仓库核对 README/最近提交/许可证/是否与调研描述一致，并在报告中记录复核人+日期',
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.input || !args.out) {
    console.log('Usage: node audit-github-list.mjs --input <research.json|.csv> --out <dir> [--sample 10] [--seed 20261225] [--delay-ms 450] [--max-api 40] [--no-api] [--min-per-category 55]');
    process.exit(args.help ? 0 : 2);
  }
  const inputPath = path.resolve(args.input);
  const rawText = fs.readFileSync(inputPath, 'utf8').replace(/^\uFEFF/, '');
  const ext = path.extname(inputPath).toLowerCase();
  let sourceItems = [];
  if (ext === '.csv' || (!rawText.trim().startsWith('{') && !rawText.trim().startsWith('['))) {
    const rows = parseCsv(rawText);
    sourceItems = rows.map((row, index) => ({ raw: row, category: String(pick(row, CATEGORY_KEYS) ?? '未分类').trim() || '未分类', sourcePath: ext.slice(1) || 'csv', index }));
  } else {
    const data = JSON.parse(rawText);
    collectItems(data, '', sourceItems);
  }
  const entries = sourceItems.map((item, index) => normalizeEntry(item, index));

  // Duplicates (case-insensitive full_name) both within and across categories.
  const dupMap = new Map();
  for (const entry of entries) {
    if (!entry.key) continue;
    if (!dupMap.has(entry.key)) dupMap.set(entry.key, []);
    dupMap.get(entry.key).push(entry);
  }
  const duplicates = [...dupMap.entries()]
    .filter(([, items]) => items.length > 1)
    .map(([key, items]) => ({
      repo: items[0].fullName,
      count: items.length,
      categories: [...new Set(items.map((item) => item.category))],
      indexes: items.map((item) => item.index),
    }));
  const duplicateIndexes = new Set(duplicates.flatMap((item) => item.indexes));

  const invalid = entries.filter((entry) => !entry.key).map((entry) => ({ index: entry.index, category: entry.category, repoInput: entry.repoInput, reason: 'unparseable_or_non_github_repo' }));
  const categories = {};
  for (const entry of entries) {
    if (!categories[entry.category]) categories[entry.category] = { totalEntries: 0, uniqueRepos: new Set(), withStars: 0, withLicense: 0, archivedListed: 0 };
    const bucket = categories[entry.category];
    bucket.totalEntries += 1;
    if (entry.key) bucket.uniqueRepos.add(entry.key);
    if (entry.stars !== undefined) bucket.withStars += 1;
    if (entry.license) bucket.withLicense += 1;
    if (entry.archived === true) bucket.archivedListed += 1;
  }
  const categorySummary = Object.fromEntries(Object.entries(categories).map(([name, bucket]) => [
    name,
    {
      totalEntries: bucket.totalEntries,
      uniqueRepos: bucket.uniqueRepos.size,
      withStars: bucket.withStars,
      withLicense: bucket.withLicense,
      archivedListed: bucket.archivedListed,
      threshold: args.minPerCategory,
      thresholdMet: bucket.uniqueRepos.size >= args.minPerCategory,
    },
  ]));

  const sample = sampleForReview(entries, args.sample, args.seed);
  const cachePath = args.cache || path.join(os.tmpdir(), 'devflow-review-gh-cache.json');
  const cache = loadCache(cachePath);
  cache.entries ||= {};
  const ttlMs = args.cacheTtlHours * 3600 * 1000;
  const apiResults = [];
  let apiCalls = 0;
  let cacheHits = 0;
  let rateLimit = null;
  let rateLimited = false;
  if (args.api && sample.length) {
    rateLimit = await rateLimitInfo();
    if (rateLimit && rateLimit.remaining <= 0) {
      rateLimited = true;
    }
  }
  for (const entry of sample) {
    const base = {
      repo: entry.fullName,
      url: `https://github.com/${entry.fullName}`,
      category: entry.category,
      list: { stars: entry.stars ?? null, license: entry.license || null, archived: entry.archived ?? null },
    };
    if (duplicateIndexes.has(entry.index)) base.duplicateOf = entry.fullName;
    if (!args.api) { apiResults.push({ ...base, api: { skipped: 'no_api_mode' }, checks: null }); continue; }
    if (rateLimited) { apiResults.push({ ...base, api: { skipped: 'rate_limited' }, checks: null }); continue; }
    if (apiCalls >= args.maxApi) { apiResults.push({ ...base, api: { skipped: 'max_api_cap' }, checks: null }); continue; }
    const cached = cache.entries[entry.key];
    let payload;
    if (cached && Date.now() - Number(cached.fetchedAt || 0) < ttlMs) {
      payload = cached.payload;
      cacheHits += 1;
    } else {
      if (apiCalls > 0 && args.delayMs > 0) await sleep(args.delayMs);
      apiCalls += 1;
      const fetched = await ghApiRepo(entry.fullName);
      if (!fetched.ok) {
        if (fetched.error === 'rate_limited') {
          rateLimited = true;
          apiResults.push({ ...base, api: { error: fetched.error, detail: fetched.detail }, checks: { exists: null } });
          continue;
        }
        apiResults.push({ ...base, api: { error: fetched.error, detail: fetched.detail }, checks: { exists: fetched.error !== 'not_found' ? null : false } });
        continue;
      }
      payload = fetched.data;
      cache.entries[entry.key] = { fetchedAt: Date.now(), payload };
      saveCache(cachePath, cache);
    }
    if (payload) {
      apiResults.push({ ...base, ...verifySample(entry, payload) });
    }
  }
  saveCache(cachePath, cache);

  const flags = {
    missingRepos: apiResults.filter((item) => item.checks?.exists === false || item.api?.error === 'not_found').map((item) => item.repo),
    apiErrors: apiResults.filter((item) => item.api?.error && item.api.error !== 'not_found').map((item) => ({ repo: item.repo, error: item.api.error, detail: item.api.detail })),
    licenseIssues: apiResults.filter((item) => item.checks?.license && item.checks.license.ok === false).map((item) => ({ repo: item.repo, reason: item.checks.license.reason, list: item.list.license, api: item.api.license })),
    archivedIssues: apiResults.filter((item) => item.checks?.archived?.ok === false).map((item) => ({ repo: item.repo, list: item.list.archived, api: item.api.archived })),
    starDrift: apiResults.filter((item) => item.checks?.starDrift?.flag).map((item) => ({ repo: item.repo, ...item.checks.starDrift })),
  };

  const summary = {
    generatedAt: new Date().toISOString(),
    input: inputPath,
    inputSha256: crypto.createHash('sha256').update(rawText).digest('hex'),
    criteria: { minPerCategory: args.minPerCategory, sampleSize: args.sample, seed: args.seed, maxApi: args.maxApi, delayMs: args.delayMs, api: args.api },
    totals: {
      entries: entries.length,
      validRepoEntries: entries.filter((entry) => entry.key).length,
      uniqueRepos: new Set(entries.filter((entry) => entry.key).map((entry) => entry.key)).size,
      invalidEntries: invalid.length,
      duplicateRepos: duplicates.length,
      duplicateEntries: duplicateIndexes.size,
    },
    categories: categorySummary,
    allCategoriesMeetThreshold: Object.values(categorySummary).every((item) => item.thresholdMet),
    duplicates,
    invalid,
    sampledForReview: apiResults,
    apiUsage: { calls: apiCalls, cacheHits, cachePath, rateLimitBefore: rateLimit, rateLimited },
    flags,
    cachePath,
  };

  fs.mkdirSync(args.out, { recursive: true });
  const jsonFile = path.join(args.out, 'github-audit.json');
  const mdFile = path.join(args.out, 'github-audit.md');
  fs.writeFileSync(jsonFile, JSON.stringify(summary, null, 2), 'utf8');

  const md = [];
  md.push('# GitHub research list audit (independent)');
  md.push('');
  md.push(`- Generated: ${summary.generatedAt}`);
  md.push(`- Input: \`${args.input}\` (sha256 \`${summary.inputSha256.slice(0, 16)}…\`)`);
  md.push(`- Entries: ${summary.totals.entries} (valid ${summary.totals.validRepoEntries}, unique ${summary.totals.uniqueRepos}, invalid ${summary.totals.invalidEntries}, duplicates ${summary.totals.duplicateRepos} repos / ${summary.totals.duplicateEntries} entries)`);
  md.push(`- Threshold: >=${args.minPerCategory} unique repos per category — ${summary.allCategoriesMeetThreshold ? 'PASS' : 'FAIL'}`);
  md.push('');
  md.push('## Categories');
  md.push('');
  md.push('| Category | Entries | Unique | With stars | With license | Archived(list) | >= threshold |');
  md.push('| --- | ---: | ---: | ---: | ---: | ---: | --- |');
  for (const [name, item] of Object.entries(categorySummary)) {
    md.push(`| ${name} | ${item.totalEntries} | ${item.uniqueRepos} | ${item.withStars} | ${item.withLicense} | ${item.archivedListed} | ${item.thresholdMet ? 'PASS' : 'FAIL'} |`);
  }
  md.push('');
  md.push('## Duplicates / invalid');
  md.push('');
  if (duplicates.length) {
    for (const item of duplicates.slice(0, 50)) md.push(`- Duplicate: ${item.repo} ×${item.count} (categories: ${item.categories.join(', ')})`);
    if (duplicates.length > 50) md.push(`- … ${duplicates.length - 50} more duplicate groups in JSON`);
  } else md.push('- No duplicate repos found.');
  if (invalid.length) {
    for (const item of invalid.slice(0, 30)) md.push(`- Invalid/unparseable at index ${item.index} (${item.category}): \`${item.repoInput}\``);
    if (invalid.length > 30) md.push(`- … ${invalid.length - 30} more invalid entries in JSON`);
  } else md.push('- No invalid repo entries.');
  md.push('');
  md.push('## Sampled gh api checks (random seed ' + args.seed + ')');
  md.push('');
  md.push(`- API calls: ${apiCalls}, cache hits: ${cacheHits}, rate limit before: ${rateLimit ? `${rateLimit.remaining}/${rateLimit.limit} (reset ${rateLimit.resetAt})` : 'n/a'}${rateLimited ? ', **rate limited — checks stopped early**' : ''}`);
  md.push(`- Flags: missing ${flags.missingRepos.length}, license ${flags.licenseIssues.length}, archived ${flags.archivedIssues.length}, star drift ${flags.starDrift.length}, API errors ${flags.apiErrors.length}`);
  md.push('');
  md.push('| Repo | Category | List stars | API stars | License (list → API) | Archived (list → API) | Result |');
  md.push('| --- | --- | ---: | ---: | --- | --- | --- |');
  for (const item of apiResults) {
    if (item.api?.error) {
      md.push(`| [${item.repo}](${item.url}) | ${item.category} | ${item.list.stars ?? '—'} | — | ${item.list.license ?? '—'} | ${item.list.archived ?? '—'} | ERROR: ${item.api.error} |`);
      continue;
    }
    if (item.api?.skipped) {
      md.push(`| [${item.repo}](${item.url}) | ${item.category} | ${item.list.stars ?? '—'} | — | ${item.list.license ?? '—'} | ${item.list.archived ?? '—'} | SKIPPED: ${item.api.skipped} |`);
      continue;
    }
    const resultBits = [];
    if (item.checks?.license?.ok === false) resultBits.push(`license:${item.checks.license.reason}`);
    if (item.checks?.archived?.ok === false) resultBits.push('archived-mismatch');
    if (item.checks?.starDrift?.flag) resultBits.push(`stars:${item.checks.starDrift.delta}`);
    md.push(`| [${item.repo}](${item.url}) | ${item.category} | ${item.list.stars ?? '—'} | ${item.api?.stars ?? '—'} | ${item.list.license ?? '—'} → ${item.api?.license ?? '—'} | ${item.list.archived ?? '—'} → ${item.api?.archived ?? '—'} | ${resultBits.length ? resultBits.join('; ') : 'OK'} |`);
  }
  md.push('');
  md.push('## Manual review points (10 random items)');
  md.push('');
  if (args.sample !== 10) md.push(`> Note: this run used --sample ${args.sample}; default required list uses 10.`);
  md.push('Each item must be opened on GitHub and confirmed manually by an independent reviewer; a click-through does not replace reading README/license/recent activity.');
  md.push('');
  md.push('| # | Repo | Category | Why included | Manual check (reviewer/date/result) |');
  md.push('| ---: | --- | --- | --- | --- |');
  apiResults.slice(0, 10).forEach((item, index) => {
    const apiNote = item.api?.error ? `api ${item.api.error}` : item.api?.skipped ? `skipped ${item.api.skipped}` : `stars ${item.api?.stars ?? '—'}, license ${item.api?.license ?? '—'}, archived ${item.api?.archived ?? '—'}`;
    md.push(`| ${index + 1} | [${item.repo}](${item.url}) | ${item.category} | list: stars ${item.list.stars ?? '—'}, license ${item.list.license ?? '—'}; ${apiNote} | ☐ README/描述一致 ☐ 许可证 ☐ 最近活跃 ☐ 非归档 |`);
  });
  md.push('');
  md.push('## Notes / limits');
  md.push('');
  md.push('- Star counts drift after the research date; large mismatch (>50% and >5 stars) is flagged, smaller drift is shown but not treated as failure.');
  md.push('- API license `NOASSERTION`/missing LICENSE is flagged when the list claims an explicit license (notably Wav2Lip upstream).');
  md.push('- Cache is under `%TEMP%` and contains only public repo metadata; no token is read or printed.');
  md.push('- API checks only cover the random sample; full-list verification requires a separate run with `--sample <N> --max-api <N>`.');
  md.push('');
  fs.writeFileSync(mdFile, md.join('\n'), 'utf8');

  console.log(JSON.stringify({
    ok: true,
    json: jsonFile,
    markdown: mdFile,
    totals: summary.totals,
    categories: categorySummary,
    allCategoriesMeetThreshold: summary.allCategoriesMeetThreshold,
    sampled: apiResults.length,
    flags: {
      missingRepos: flags.missingRepos.length,
      apiErrors: flags.apiErrors.length,
      licenseIssues: flags.licenseIssues.length,
      archivedIssues: flags.archivedIssues.length,
      starDrift: flags.starDrift.length,
    },
    apiUsage: summary.apiUsage,
  }, null, 2));
}

main().catch((error) => {
  console.error(error?.stack || String(error));
  process.exit(1);
});
