'use strict';

/**
 * Single-executable launcher for the portable build (Node SEA).
 *
 * The SEA blob embeds `app-bundle.json` (all runtime source files). On first
 * run the launcher extracts the app into a per-version cache directory, sets
 * up a persistent data/tools directory under the user's home, bootstraps
 * ffmpeg when missing, locates Python + Pillow, then imports the extracted
 * server entry directly. The user does not need to install Node.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { spawn, spawnSync } = require('node:child_process');

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

function isSeaRuntime() {
  try {
    return Boolean(require('node:sea').isSea());
  } catch {
    return false;
  }
}

function safeRelative(relativePath) {
  const normalized = String(relativePath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.split('/').some((part) => part === '..' || part === '' || part === '.')) {
    throw new Error(`unsafe bundle path: ${relativePath}`);
  }
  if (/^[A-Za-z]:/.test(normalized)) throw new Error(`unsafe bundle path: ${relativePath}`);
  return normalized;
}

/** Extract an embedded app-bundle.json into targetDir. */
function extractBundle(buffer, targetDir) {
  const bundle = JSON.parse(Buffer.from(buffer).toString('utf8'));
  const files = bundle.files || {};
  let count = 0;
  for (const [relativePath, base64] of Object.entries(files)) {
    const clean = safeRelative(relativePath);
    const destination = path.join(targetDir, ...clean.split('/'));
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, Buffer.from(base64, 'base64'));
    count += 1;
  }
  return count;
}

function findFfmpeg(toolsDir, explicit) {
  const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const candidates = [
    explicit,
    toolsDir ? path.join(toolsDir, 'ffmpeg', 'bin', exe) : '',
    toolsDir ? path.join(toolsDir, 'ffmpeg', exe) : '',
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch {
      /* keep looking */
    }
  }
  return null;
}

function hasFfmpegOnPath() {
  const result = spawnSync('ffmpeg', ['-version'], { windowsHide: true, timeout: 5000 });
  return result.status === 0;
}

/** Minimal ZIP central-directory parser (store + deflate), no dependencies. */
function parseZipEntries(buffer) {
  let eocd = -1;
  const min = Math.max(0, buffer.length - 65557);
  for (let offset = buffer.length - 22; offset >= min; offset--) {
    if (buffer.readUInt32LE(offset) === EOCD_SIGNATURE) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0) throw new Error('invalid zip: end of central directory not found');
  const total = buffer.readUInt16LE(eocd + 10);
  let cursor = buffer.readUInt32LE(eocd + 16);
  const entries = [];
  for (let index = 0; index < total; index++) {
    if (buffer.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) throw new Error('invalid zip: central directory header');
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.toString('utf8', cursor + 46, cursor + 46 + nameLength);
    entries.push({ name, method, compressedSize, uncompressedSize, localOffset });
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function extractZipEntry(buffer, entry) {
  if (buffer.readUInt32LE(entry.localOffset) !== LOCAL_SIGNATURE) throw new Error('invalid zip: local header');
  const nameLength = buffer.readUInt16LE(entry.localOffset + 26);
  const extraLength = buffer.readUInt16LE(entry.localOffset + 28);
  const start = entry.localOffset + 30 + nameLength + extraLength;
  const data = buffer.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) return Buffer.from(data);
  if (entry.method === 8) return zlib.inflateRawSync(data);
  throw new Error(`unsupported zip compression method: ${entry.method}`);
}

/** Extract ffmpeg/ffprobe binaries from an ffmpeg release zip into toolsDir/ffmpeg/bin. */
function extractFfmpegFromZip(buffer, toolsDir) {
  const entries = parseZipEntries(buffer);
  const wanted = new Map();
  for (const entry of entries) {
    const base = path.posix.basename(entry.name);
    if (['ffmpeg.exe', 'ffprobe.exe', 'ffmpeg', 'ffprobe'].includes(base) && !wanted.has(base)) {
      wanted.set(base, entry);
    }
  }
  if (!wanted.size) throw new Error('zip archive did not contain ffmpeg binaries');
  const outDir = path.join(toolsDir, 'ffmpeg', 'bin');
  fs.mkdirSync(outDir, { recursive: true });
  const installed = [];
  for (const [base, entry] of wanted) {
    const target = path.join(outDir, base);
    fs.writeFileSync(target, extractZipEntry(buffer, entry));
    if (process.platform !== 'win32') {
      try {
        fs.chmodSync(target, 0o755);
      } catch {
        /* ignore */
      }
    }
    installed.push(target);
  }
  if (!installed.some((file) => /ffmpeg(\.exe)?$/.test(file))) throw new Error('zip archive had no ffmpeg binary');
  return installed;
}

function installFfmpegFromTarXz(buffer, toolsDir) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-ffmpeg-'));
  try {
    const archive = path.join(work, 'ffmpeg.tar.xz');
    fs.writeFileSync(archive, buffer);
    const unpackDir = path.join(work, 'unpack');
    fs.mkdirSync(unpackDir, { recursive: true });
    const result = spawnSync('tar', ['-xJf', archive, '-C', unpackDir], { windowsHide: true, timeout: 180000 });
    if (result.status !== 0) throw new Error(`tar failed: ${String(result.stderr || result.error || '').slice(0, 200)}`);
    const outDir = path.join(toolsDir, 'ffmpeg', 'bin');
    fs.mkdirSync(outDir, { recursive: true });
    const installed = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name === 'ffmpeg' || entry.name === 'ffprobe') {
          const target = path.join(outDir, entry.name);
          fs.copyFileSync(full, target);
          fs.chmodSync(target, 0o755);
          installed.push(target);
        }
      }
    };
    walk(unpackDir);
    if (!installed.some((file) => /ffmpeg$/.test(file))) throw new Error('tar archive had no ffmpeg binary');
    return installed;
  } finally {
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
}

function ffmpegUrls(platform = process.platform) {
  if (platform === 'win32') {
    return [
      'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip',
      'https://github.com/GyanD/codexffmpeg/releases/latest/download/ffmpeg-release-essentials.zip',
    ];
  }
  if (platform === 'linux') return ['https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz'];
  return [];
}

async function downloadFfmpeg(toolsDir, options = {}) {
  const platform = options.platform || process.platform;
  const urls = options.urls
    || (process.env.DEVFLOW_FFMPEG_URL ? process.env.DEVFLOW_FFMPEG_URL.split(',').map((item) => item.trim()).filter(Boolean) : ffmpegUrls(platform));
  const fetchImpl = options.fetchImpl || fetch;
  const timeoutMs = options.timeoutMs || 300000;
  if (!urls.length) return { ok: false, message: '当前平台暂无内置 ffmpeg 下载源，请手动安装 ffmpeg 并设置 FFMPEG_PATH' };
  let lastError = '';
  for (const url of urls) {
    try {
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!response.ok) {
        lastError = `HTTP ${response.status}`;
        continue;
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      let files;
      if (buffer.length > 1 && buffer[0] === 0x50 && buffer[1] === 0x4b) {
        files = extractFfmpegFromZip(buffer, toolsDir);
      } else if (/\.(tar\.xz|txz)$/i.test(url)) {
        files = installFfmpegFromTarXz(buffer, toolsDir);
      } else {
        throw new Error('不支持的压缩格式');
      }
      return { ok: true, url, files };
    } catch (error) {
      lastError = (error && error.message) || String(error);
    }
  }
  return { ok: false, message: lastError || 'ffmpeg 下载失败' };
}

async function bootstrapFfmpeg(toolsDir, options = {}) {
  const existing = findFfmpeg(toolsDir, options.ffmpegPath || process.env.FFMPEG_PATH);
  if (existing) return { ok: true, skipped: true, files: [existing], message: `已有 ffmpeg：${existing}` };
  if (!options.force && hasFfmpegOnPath()) return { ok: true, skipped: true, files: ['ffmpeg'], message: '使用系统 PATH 中的 ffmpeg' };
  return downloadFfmpeg(toolsDir, options);
}

function defaultRun(cmd, args, options = {}) {
  return spawnSync(cmd, args, { windowsHide: true, encoding: 'utf8', ...options });
}

/** Find a usable Python 3 interpreter. */
function findPython3(options = {}) {
  const env = options.env || process.env;
  const run = options.run || defaultRun;
  const candidates = [
    env.VOICESTAGE_PYTHON,
    process.platform === 'win32' ? 'python' : 'python3',
    process.platform === 'win32' ? 'python3' : 'python',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (candidate === env.VOICESTAGE_PYTHON) {
      try {
        if (!fs.existsSync(candidate)) continue;
      } catch {
        continue;
      }
    }
    const result = run(candidate, ['-c', 'import sys; print(sys.version_info[0])'], { timeout: 10000 });
    if (result && result.status === 0 && String(result.stdout || '3').trim().startsWith('3')) return candidate;
  }
  return null;
}

function hasPillow(python, options = {}) {
  const run = options.run || defaultRun;
  const result = run(python, ['-c', 'import PIL'], { timeout: 10000 });
  return Boolean(result && result.status === 0);
}

/** Find a Python 3 interpreter that can import Pillow. */
function findPythonWithPillow(options = {}) {
  const python = findPython3(options);
  return python && hasPillow(python, options) ? python : null;
}

/**
 * Detect Python+Pillow for the portable build and, when Python exists but
 * Pillow is missing, try a user-level pip install (opt-out with
 * DEVFLOW_AUTO_INSTALL_PYTHON=0). Returns a clear guidance message when the
 * dependency cannot be satisfied so the rest of the app can still start.
 */
function ensurePythonPillow(options = {}) {
  const env = options.env || process.env;
  const run = options.run || defaultRun;
  const log = options.log || (() => undefined);
  const python = findPython3({ env, run });
  if (!python) {
    return {
      ok: false,
      python: null,
      installed: false,
      message: '未检测到 Python 3：手绘插图与 2D 口型动作条需要 Python 3 + Pillow（附带 numpy 用于 BGM）。请从 https://www.python.org/downloads/ 安装 Python 3（Windows 安装时勾选 Add python.exe to PATH）后重新启动，或设置 VOICESTAGE_PYTHON 指向已有解释器。未安装时应用仍可启动，但素材生成/手绘/动作条会被跳过。',
    };
  }
  if (hasPillow(python, { run })) {
    return { ok: true, python, installed: false, message: `已找到 Python + Pillow：${python}` };
  }
  if (String(env.DEVFLOW_AUTO_INSTALL_PYTHON ?? '1') === '0') {
    return {
      ok: false,
      python,
      installed: false,
      message: `检测到 Python 3（${python}）但缺少 Pillow；自动安装已关闭（DEVFLOW_AUTO_INSTALL_PYTHON=0）。请手动执行：${python} -m pip install --user pillow numpy`,
    };
  }
  const install = run(python, ['-m', 'pip', 'install', '--user', '--disable-pip-version-check', 'pillow', 'numpy'], {
    timeout: 180000,
  });
  if (install && install.status === 0 && hasPillow(python, { run })) {
    log(`[devflow] 已为 Python 自动安装 Pillow 与 numpy：${python}`);
    return { ok: true, python, installed: true, message: '已自动安装 Pillow/numpy' };
  }
  return {
    ok: false,
    python,
    installed: false,
    message: `检测到 Python 3（${python}）但自动安装 Pillow 失败（可能是离线或 pip 不可用）。请手动执行：${python} -m pip install --user pillow numpy 后重新启动；离线环境请提前安装。`,
  };
}

function openBrowser(url) {
  if (process.env.DEVFLOW_OPEN_BROWSER === '0' || process.env.NODE_ENV === 'test') return;
  try {
    const command = process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open';
    const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
    const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => undefined);
    child.unref();
  } catch {
    /* opening a browser is best-effort */
  }
}

async function runApp() {
  const sea = require('node:sea');
  if (!sea.isSea()) throw new Error('portable launcher must run inside a Single Executable Application');
  const rawBundle = Buffer.from(sea.getRawAsset('app-bundle.json'));
  const revision = crypto.createHash('sha256').update(rawBundle).digest('hex').slice(0, 10);
  const home = process.env.DEVFLOW_HOME ? path.resolve(process.env.DEVFLOW_HOME) : path.join(os.homedir(), '.devflow-ai');
  const appDir = path.join(home, `app-${revision}`);
  const entry = path.join(appDir, 'backend', 'src', 'server.ts');
  if (!fs.existsSync(entry)) {
    fs.mkdirSync(appDir, { recursive: true });
    const count = extractBundle(rawBundle, appDir);
    console.log(`[devflow] 首次运行：已解压 ${count} 个应用文件到 ${appDir}`);
  }
  process.env.VOICESTAGE_DATA = process.env.VOICESTAGE_DATA || path.join(home, 'data');
  process.env.VOICESTAGE_TOOLS = process.env.VOICESTAGE_TOOLS || path.join(home, 'tools');
  if (!process.env.FFMPEG_PATH && !findFfmpeg(process.env.VOICESTAGE_TOOLS) && !hasFfmpegOnPath()) {
    console.log('[devflow] 未检测到 ffmpeg，首次运行会自动下载（约 80MB），请稍候…');
    const ffmpeg = await bootstrapFfmpeg(process.env.VOICESTAGE_TOOLS, { force: true });
    if (ffmpeg.ok) console.log(`[devflow] ffmpeg 已就绪：${(ffmpeg.files || []).join(', ')}`);
    else console.warn(`[devflow] ffmpeg 自动下载失败：${ffmpeg.message}；可手动安装 ffmpeg 并设置 FFMPEG_PATH。`);
  }
  if (!process.env.VOICESTAGE_PYTHON || !hasPillow(process.env.VOICESTAGE_PYTHON)) {
    const python = ensurePythonPillow({ log: console.log });
    if (python.ok && python.python) process.env.VOICESTAGE_PYTHON = python.python;
    else console.warn(`[devflow] ${python.message}`);
  }
  const port = process.env.PORT || '8787';
  const host = process.env.HOST || '127.0.0.1';
  console.log(`[devflow] 数据目录：${process.env.VOICESTAGE_DATA}`);
  console.log(`[devflow] 打开 http://${host}:${port}/`);
  setTimeout(() => openBrowser(`http://${host}:${port}/`), 1800).unref();
  await import(pathToFileURL(entry).href);
}

if (require.main === module) {
  runApp().catch((error) => {
    console.error('[devflow] 启动失败：', (error && error.stack) || error);
    process.exit(1);
  });
}

module.exports = {
  isSeaRuntime,
  safeRelative,
  extractBundle,
  findFfmpeg,
  hasFfmpegOnPath,
  parseZipEntries,
  extractZipEntry,
  extractFfmpegFromZip,
  installFfmpegFromTarXz,
  ffmpegUrls,
  downloadFfmpeg,
  bootstrapFfmpeg,
  findPython3,
  hasPillow,
  findPythonWithPillow,
  ensurePythonPillow,
  runApp,
};
