#!/usr/bin/env node
/** Read-only T-50 evidence collector: extra frames from existing smoke videos. */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import zlib from 'node:zlib';

const port = Number(process.env.PORT || 8787);
const base = `http://127.0.0.1:${port}`;
const username = process.env.DEVFLOW_BOOTSTRAP_ADMIN_USER || process.env.DEVFLOW_AUTH_USER || '';
const password = process.env.DEVFLOW_BOOTSTRAP_ADMIN_PASS || process.env.DEVFLOW_AUTH_PASS || '';
const dataDir = process.env.VOICESTAGE_DATA || '/app/data';
const P30 = process.env.T50B_30S_PROJECT || 'prj_fc708bde0f';
const P60 = process.env.T50B_60S_PROJECT || 'prj_fa92775e1f';
const EXISTING = 'prj_0212f0d7b9';
let cookie = '';
let csrf = '';

async function request(method, urlPath, body) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = `devflow_session=${cookie}`;
  if (method !== 'GET') {
    headers.Origin = base;
    if (csrf) headers['X-CSRF-Token'] = csrf;
  }
  const response = await fetch(base + urlPath, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data, setCookie: response.headers.get('set-cookie') || '' };
}

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

const extractFrame = (video, at, label) => {
  const out = path.join(os.tmpdir(), `${label}-${process.pid}.jpg`);
  const res = spawnSync('ffmpeg', ['-y', '-v', 'error', '-ss', String(at), '-i', video, '-frames:v', '1', '-vf', 'scale=320:-2', '-q:v', '6', out], { encoding: 'utf8', timeout: 30000 });
  if (res.status !== 0 || !fs.existsSync(out)) return { label, at: Number(at.toFixed(2)), error: res.stderr.slice(-200) };
  const bytes = fs.readFileSync(out);
  fs.rmSync(out, { force: true });
  return { label, at: Number(at.toFixed(2)), bytes: bytes.length, sha256: sha256(bytes), base64: bytes.toString('base64') };
};

const avatarDiff = (video) => {
  const f1 = path.join(os.tmpdir(), `avatar-a-${process.pid}.png`);
  const f2 = path.join(os.tmpdir(), `avatar-b-${process.pid}.png`);
  for (const [file, t] of [[f1, 0.30], [f2, 0.55]]) {
    spawnSync('ffmpeg', ['-y', '-v', 'error', '-ss', String(t), '-i', video, '-frames:v', '1', '-vf', 'scale=360:-2', file], { encoding: 'utf8', timeout: 30000 });
  }
  const res = spawnSync('python3', ['-c', [
    'import sys, json',
    'from PIL import Image, ImageChops',
    'a = Image.open(sys.argv[1]).convert("RGB")',
    'b = Image.open(sys.argv[2]).convert("RGB")',
    'd = ImageChops.difference(a, b)',
    'bbox = d.getbbox()',
    'changed = sum(1 for px in d.getdata() if px != (0,0,0))',
    'print(json.dumps({"changedPixels": changed, "bbox": bbox, "size": list(a.size)}))',
  ].join('\n'), f1, f2], { encoding: 'utf8', timeout: 30000 });
  fs.rmSync(f1, { force: true });
  fs.rmSync(f2, { force: true });
  try { return JSON.parse(res.stdout.trim()); } catch { return { error: res.stderr.slice(-300) }; }
};

async function main() {
  const login = await request('POST', '/api/auth/login', { username, password });
  if (login.status !== 200) throw new Error(`login failed: ${login.status}`);
  const match = String(login.setCookie || '').match(/devflow_session=([^;]*)/);
  cookie = match && match[1] ? match[1] : '';
  csrf = login.data.csrfToken || '';
  const evidence = { generatedAt: new Date().toISOString(), projects: {}, frames: [], failures: [] };
  const existing = await request('GET', `/api/projects/${EXISTING}`);
  evidence.existingProject = {
    id: EXISTING, status: existing.status,
    projectStatus: existing.data?.project?.status || null,
    updatedAt: existing.data?.project?.updatedAt || null,
    untouched: existing.status === 200 && existing.data?.project?.updatedAt === '2026-12-18T10:45:11.281Z',
  };

  for (const [label, projectId] of [['30s', P30], ['60s', P60]]) {
    const detail = await request('GET', `/api/projects/${projectId}`);
    if (detail.status !== 200) {
      evidence.failures.push(`${label} project ${projectId} status=${detail.status}`);
      continue;
    }
    const project = detail.data.project;
    const video = path.join(dataDir, 'media', 'projects', projectId, 'video.mp4');
    const illustrations = project.media?.illustrations || [];
    const compare = illustrations.find((item) => item.kind === 'ppt-compare-cards');
    const handDrawn = illustrations.find((item) => item.kind === 'hand-drawn');
    const info = {
      projectId, renderedWith: project.media?.renderedWith || '',
      kinds: illustrations.map((item) => item.kind || 'hand-drawn'),
      illustrations: illustrations.map((item) => ({ shotId: item.shotId, kind: item.kind, start: item.start, end: item.end })),
      videoExists: fs.existsSync(video),
    };
    if (fs.existsSync(video)) {
      if (label === '30s') {
        // T-47 built-in avatar evidence: multiple timestamps + motion diff
        for (const at of [0.30, 0.55, 1.20, 5.0, 11.84, 22.28]) {
          evidence.frames.push({ ...extractFrame(video, at, '30s-builtin'), group: '30s-builtin-avatar', projectId });
        }
        info.builtinAvatarDiff = avatarDiff(video);
      }
      if (compare) {
        const at = compare.start + (compare.end - compare.start) * 0.65;
        evidence.frames.push({ ...extractFrame(video, at, `${label}-compare`), group: `${label}-compare`, projectId, shotId: compare.shotId });
      }
      if (handDrawn) {
        const at = handDrawn.start + (handDrawn.end - handDrawn.start) * 0.55;
        evidence.frames.push({ ...extractFrame(video, at, `${label}-hand`), group: `${label}-hand-drawn`, projectId, shotId: handDrawn.shotId });
      }
    }
    evidence.projects[label] = info;
  }
  const summary = {
    generatedAt: evidence.generatedAt,
    projects: evidence.projects,
    existingProject: evidence.existingProject,
    frames: evidence.frames.map(({ base64, ...rest }) => rest),
    failures: evidence.failures,
  };
  const encoded = zlib.gzipSync(Buffer.from(JSON.stringify(evidence), 'utf8'), { level: 9 }).toString('base64');
  console.log('T50B_EVIDENCE_B64_BEGIN');
  for (let offset = 0; offset < encoded.length; offset += 1800) console.log(`T50B_B64:${encoded.slice(offset, offset + 1800)}`);
  console.log('T50B_EVIDENCE_B64_END');
  console.log(`T50B_SUMMARY=${JSON.stringify(summary)}`);
  if (evidence.failures.length) process.exitCode = 1;
}

main().catch((error) => { console.error(`[t50b-extra] ERROR: ${error?.message || error}`); process.exit(1); });
