#!/usr/bin/env node
/**
 * Explicit operator script for Wav2Lip ONNX weights (never called by the server).
 *
 *   node scripts/install-wav2lip-models.mjs --verify
 *   node scripts/install-wav2lip-models.mjs --download
 *   node scripts/install-wav2lip-models.mjs --verify --dir <model-dir>
 *
 * Weights live under data/models/wav2lip-onnx-hq/ (mounted volume, git-ignored)
 * and are not part of the repository, Docker image or portable bundle. The
 * upstream weights/code carry a non-commercial / research-only license; see
 * THIRD_PARTY_NOTICES.md and docs/10-commercial-readiness.md.
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const defaultDir = path.join(
  process.env.VOICESTAGE_DATA ? path.resolve(process.env.VOICESTAGE_DATA) : path.join(root, 'data'),
  'models',
  'wav2lip-onnx-hq',
);

const GOOGLE_DRIVE = {
  zip: {
    id: '1_l4QC2RJ9nXapSQRD61-Q4KbSApc53HM',
    bytes: 270_887_899,
    sha256: '288beeb3064ef660928f02c4b01821457bf5fc186517c328256c7a89dd1a8592',
    name: 'wav2lip_onnx_models.zip',
  },
  recognition: {
    id: '1MS7tuOk8kCNuuxz453M3dIZWoP8VECOb',
    bytes: 96_095_343,
    sha256: '6ef0de933121d149b1309debf2fda080edadfc81a6671fabef5adfa99c51ae1c',
    name: 'recognition.onnx',
  },
  blendmasker: {
    id: '1ZMNjr1sf7H1FioxQLcpuqy6mJy6VDMKP',
    bytes: 268_374_957,
    sha256: '9f9423b4e7fd32c97e77b1f30242dc3772f3817dc4f0d14205dbfbff6852ef44',
    name: 'blendmasker.onnx',
    optional: true,
  },
};

const SCRFD = {
  url: 'https://raw.githubusercontent.com/instant-high/wav2lip-onnx-HQ/35f25fe/utils/scrfd_2.5g_bnkps.onnx',
  bytes: 3_290_207,
  sha256: 'bc24bb349491481c3ca793cf89306723162c280cb284c5a5e49df3760bf5c2ce',
  name: 'scrfd_2.5g_bnkps.onnx',
};

const OFFICIAL_MODELS = {
  'wav2lip.onnx': {
    bytes: 145_175_572,
    sha256: '5a19fe74e61afc1f95ad639c21f208b27e0075094e2bdbf8fc9726806ee95488',
    source: `https://drive.google.com/uc?export=download&id=${GOOGLE_DRIVE.zip.id} (wav2lip_onnx_models.zip)`,
  },
  'wav2lip_gan.onnx': {
    bytes: 145_175_440,
    sha256: 'd31d22b9e175be65cc6ebf72c1798403267b4aba1ace8c87978d53269509ae30',
    source: `https://drive.google.com/uc?export=download&id=${GOOGLE_DRIVE.zip.id} (wav2lip_onnx_models.zip)`,
    optional: true,
  },
  'recognition.onnx': {
    bytes: GOOGLE_DRIVE.recognition.bytes,
    sha256: GOOGLE_DRIVE.recognition.sha256,
    source: `https://drive.google.com/uc?export=download&id=${GOOGLE_DRIVE.recognition.id}`,
  },
  'scrfd_2.5g_bnkps.onnx': {
    bytes: SCRFD.bytes,
    sha256: SCRFD.sha256,
    source: SCRFD.url,
  },
};
const REQUIRED = ['wav2lip.onnx', 'recognition.onnx', 'scrfd_2.5g_bnkps.onnx'];
const LICENSE_NOTE =
  'instant-high/wav2lip-onnx-HQ 仓库无根 LICENSE；Wav2Lip 权重/代码为非商用/研究许可，仅用于内测技术闭环，禁止进入对外商用发布包。正式商用需 Sync Labs 授权/商业 API 或改用 MuseTalk(MIT)/LatentSync(Apache-2.0)。来源 commit 35f25fe。';

const sha256File = (file) =>
  new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = fs.createReadStream(file);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });

const parseSums = (file) => {
  const entries = new Map();
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/);
    if (!match) continue;
    let name = match[2].trim();
    if (name.startsWith('./')) name = name.slice(2);
    entries.set(name, match[1].toLowerCase());
  }
  return entries;
};

const fmtBytes = (value) => `${Number(value).toLocaleString('en-US')} bytes`;

async function verifyModels(dir, { strictOfficial = true } = {}) {
  const problems = [];
  const files = [];
  const sumsPath = path.join(dir, 'SHA256SUMS');
  let sums = null;
  if (!fs.existsSync(sumsPath)) {
    problems.push(`缺失 SHA256SUMS（${sumsPath}）`);
  } else {
    sums = parseSums(sumsPath);
    if (!sums.size) problems.push('SHA256SUMS 格式无效或为空');
  }
  for (const name of REQUIRED) {
    const full = path.join(dir, name);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
      problems.push(`缺失必需文件 ${name}`);
      continue;
    }
    const size = fs.statSync(full).size;
    if (size <= 0) {
      problems.push(`${name} 为空文件`);
      continue;
    }
    const actual = await sha256File(full);
    const expected = sums?.get(name);
    if (!expected) {
      problems.push(`${name} 在 SHA256SUMS 中缺少校验值`);
    } else if (actual !== expected) {
      problems.push(`${name} SHA256 与 SHA256SUMS 不匹配（实际 ${actual}，期望 ${expected}）`);
    }
    const official = OFFICIAL_MODELS[name];
    if (strictOfficial && official && official.sha256 !== actual) {
      problems.push(`${name} SHA256 与实验报告固定值不一致（实际 ${actual}，官方 ${official.sha256}）`);
    }
    files.push({ file: name, bytes: size, sha256: actual, ok: problems.every((item) => !item.startsWith(name)) });
  }
  const gan = path.join(dir, 'wav2lip_gan.onnx');
  if (fs.existsSync(gan)) {
    const actual = await sha256File(gan);
    const size = fs.statSync(gan).size;
    if (sums?.get('wav2lip_gan.onnx') && sums.get('wav2lip_gan.onnx') !== actual) {
      problems.push('wav2lip_gan.onnx SHA256 与 SHA256SUMS 不匹配');
    }
    if (strictOfficial && actual !== OFFICIAL_MODELS['wav2lip_gan.onnx'].sha256) {
      problems.push('wav2lip_gan.onnx SHA256 与实验报告固定值不一致');
    }
    files.push({ file: 'wav2lip_gan.onnx', bytes: size, sha256: actual, optional: true });
  }
  return { ok: problems.length === 0, dir, files, problems };
}

async function fetchToFile(url, dest, expected = null) {
  process.stderr.write(`[models] downloading ${url}\n`);
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status} for ${url}`);
  const contentType = response.headers.get('content-type') || '';
  if (/text\/html/i.test(contentType)) {
    throw new Error(`expected binary download but received HTML (confirm token/cookie required) for ${url}`);
  }
  await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(dest));
  const bytes = fs.statSync(dest).size;
  if (expected?.bytes && bytes !== expected.bytes) {
    throw new Error(`size mismatch for ${url}: got ${fmtBytes(bytes)}, expected ${fmtBytes(expected.bytes)}`);
  }
  if (expected?.sha256) {
    const actual = await sha256File(dest);
    if (actual !== expected.sha256) {
      throw new Error(`sha256 mismatch for ${url}: got ${actual}, expected ${expected.sha256}`);
    }
  }
  return { bytes, sha256: expected?.sha256 || (await sha256File(dest)) };
}

const driveUrl = (id) => `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`;

async function downloadModels(dir) {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'wav2lip-models-'));
  try {
    const zipPath = path.join(tmp, GOOGLE_DRIVE.zip.name);
    const recognitionPath = path.join(tmp, GOOGLE_DRIVE.recognition.name);
    const scrfdPath = path.join(tmp, SCRFD.name);
    await fetchToFile(driveUrl(GOOGLE_DRIVE.zip.id), zipPath, GOOGLE_DRIVE.zip);
    await fetchToFile(driveUrl(GOOGLE_DRIVE.recognition.id), recognitionPath, GOOGLE_DRIVE.recognition);
    await fetchToFile(SCRFD.url, scrfdPath, SCRFD);

    const extractDir = path.join(tmp, 'extracted');
    await fsp.mkdir(extractDir, { recursive: true });
    const py = process.env.VOICESTAGE_PYTHON || process.env.DEVFLOW_LIP_SYNC_PYTHON || 'python3';
    const zipResult = spawnSync(py, ['-m', 'zipfile', '-e', zipPath, extractDir], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 300_000,
    });
    if (zipResult.status !== 0) {
      throw new Error(`python3 -m zipfile failed: ${zipResult.stderr || zipResult.stdout || zipResult.error}`);
    }
    const findFile = (base, name) => {
      for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
        const full = path.join(base, entry.name);
        if (entry.isDirectory()) {
          const found = findFile(full, name);
          if (found) return found;
        } else if (entry.name === name) {
          return full;
        }
      }
      return null;
    };
    const extractedWav2lip = findFile(extractDir, 'wav2lip.onnx');
    if (!extractedWav2lip) throw new Error('wav2lip.onnx not found inside wav2lip_onnx_models.zip');
    const extractedGan = findFile(extractDir, 'wav2lip_gan.onnx');

    const staged = path.join(tmp, 'staged');
    await fsp.mkdir(staged, { recursive: true });
    const selected = [
      ['wav2lip.onnx', extractedWav2lip],
      ['recognition.onnx', recognitionPath],
      ['scrfd_2.5g_bnkps.onnx', scrfdPath],
    ];
    if (extractedGan) selected.push(['wav2lip_gan.onnx', extractedGan]);
    for (const [name, source] of selected) {
      const actual = await sha256File(source);
      const official = OFFICIAL_MODELS[name];
      if (official && actual !== official.sha256) {
        throw new Error(`${name} sha256 mismatch after extraction: got ${actual}, expected ${official.sha256}`);
      }
      const size = fs.statSync(source).size;
      if (official?.bytes && size !== official.bytes) {
        throw new Error(`${name} size mismatch: got ${fmtBytes(size)}, expected ${fmtBytes(official.bytes)}`);
      }
      await fsp.copyFile(source, path.join(staged, name));
    }

    const modelFiles = [];
    for (const [name] of selected) {
      const full = path.join(staged, name);
      modelFiles.push({
        file: name,
        bytes: fs.statSync(full).size,
        sha256: await sha256File(full),
        source: OFFICIAL_MODELS[name]?.source || '',
        license: LICENSE_NOTE,
        optional: Boolean(OFFICIAL_MODELS[name]?.optional),
      });
    }
    const sumsLines = modelFiles
      .filter((item) => !item.optional)
      .map((item) => `${item.sha256}  ${item.file}`);
    if (modelFiles.some((item) => item.file === 'wav2lip_gan.onnx')) {
      const ganItem = modelFiles.find((item) => item.file === 'wav2lip_gan.onnx');
      sumsLines.push(`${ganItem.sha256}  ${ganItem.file}`);
    }
    await fsp.writeFile(path.join(staged, 'SHA256SUMS'), `${sumsLines.join('\n')}\n`, 'utf8');
    await fsp.writeFile(
      path.join(staged, 'manifest.json'),
      `${JSON.stringify(
        {
          schemaVersion: 1,
          provider: 'wav2lip-onnx',
          upstreamRepo: 'https://github.com/instant-high/wav2lip-onnx-HQ',
          upstreamCommit: '35f25fe',
          downloadedAt: new Date().toISOString(),
          licenseNotice: LICENSE_NOTE,
          files: modelFiles,
        },
        null,
        2,
      )}\n`,
      'utf8',
    );

    await fsp.mkdir(dir, { recursive: true });
    for (const name of fs.readdirSync(staged)) {
      const src = path.join(staged, name);
      const dest = path.join(dir, name);
      const tmpDest = `${dest}.tmp-${process.pid}-${Date.now()}`;
      await fsp.copyFile(src, tmpDest);
      await fsp.rename(tmpDest, dest);
    }
    return verifyModels(dir, { strictOfficial: true });
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true }).catch(() => undefined);
  }
}

function parseArgs(argv) {
  const args = { dir: defaultDir, verify: false, download: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--verify') args.verify = true;
    else if (arg === '--download') args.download = true;
    else if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--dir') {
      args.dir = path.resolve(argv[++index] || '');
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return args;
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(String(error.message || error));
    process.exit(2);
  }
  if (args.help || (!args.verify && !args.download)) {
    console.log('Usage: node scripts/install-wav2lip-models.mjs --verify|--download [--dir <model-dir>]');
    process.exit(args.help ? 0 : 2);
  }
  try {
    let result;
    if (args.download) result = await downloadModels(args.dir);
    else result = await verifyModels(args.dir, { strictOfficial: true });
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) {
      console.error(`模型校验失败（${result.dir}）：\n- ${result.problems.join('\n- ')}`);
      process.exit(1);
    }
    console.log(`模型校验通过（${result.dir}，${result.files.length} 个文件）`);
  } catch (error) {
    console.error(`模型安装/校验失败：${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}

await main();
