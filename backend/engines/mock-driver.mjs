// Minimal mock of a digital-human driver service, used to verify the HTTP adapter.
// GET /health, POST /render, GET /render/:taskId, GET /files/:name
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const PORT = Number(process.env.MOCK_DRIVER_PORT || 9911);
const ROOT = path.resolve('data', 'tmp', 'mock-driver');
fs.mkdirSync(ROOT, { recursive: true });
const ffmpeg = path.resolve('tools', 'ffmpeg', 'bin', 'ffmpeg.exe');
const tasks = new Map();

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function decodeDataUrl(dataUrl, target) {
  const match = /^data:([^;]+);base64,(.*)$/s.exec(dataUrl || '');
  if (!match) throw new Error('invalid data url');
  fs.writeFileSync(target, Buffer.from(match[2], 'base64'));
}

function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, args, { windowsHide: true });
    let stderr = '';
    child.stderr.on('data', (chunk) => (stderr += chunk.toString()));
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(stderr.slice(-500)))));
    child.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  if (url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, driver: 'mock' }));
  }
  if (req.method === 'POST' && url.pathname === '/render') {
    try {
      const body = JSON.parse((await readBody(req)).toString('utf8'));
      const id = 'mock_' + Math.random().toString(36).slice(2, 10);
      const dir = path.join(ROOT, id);
      fs.mkdirSync(dir, { recursive: true });
      const image = path.join(dir, 'image.png');
      const audio = path.join(dir, 'audio.wav');
      decodeDataUrl(body.image, image);
      decodeDataUrl(body.audio, audio);
      const out = path.join(dir, 'out.mp4');
      const duration = Math.max(3, Number(body.duration) || 10);
      await run([
        '-y', '-loop', '1', '-i', image, '-i', audio,
        '-filter_complex', `[0:v]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,
          zoompan=z='min(1+0.0004*on,1.1)':d=1:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=720x1280:fps=25,format=yuv420p[v]`,
        '-map', '[v]', '-map', '1:a', '-t', String(duration), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-c:a', 'aac', out,
      ]);
      tasks.set(id, { status: 'done', file: out, polls: 0 });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ taskId: id }));
    } catch (error) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ message: String(error.message || error) }));
    }
  }
  const pollMatch = url.pathname.match(/^\/render\/([^/]+)$/);
  if (pollMatch) {
    const task = tasks.get(pollMatch[1]);
    if (!task) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ message: 'not found' }));
    }
    task.polls += 1;
    if (task.polls < 2) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ status: 'processing' }));
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ status: 'done', videoUrl: `http://127.0.0.1:${PORT}/files/${path.basename(path.dirname(task.file))}/out.mp4` }));
  }
  const fileMatch = url.pathname.match(/^\/files\/([^/]+)\/out\.mp4$/);
  if (fileMatch) {
    const file = path.join(ROOT, fileMatch[1], 'out.mp4');
    if (!fs.existsSync(file)) {
      res.writeHead(404);
      return res.end('missing');
    }
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': fs.statSync(file).size });
    return fs.createReadStream(file).pipe(res);
  }
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ message: 'not found' }));
});

server.listen(PORT, '127.0.0.1', () => console.log(`mock driver on http://127.0.0.1:${PORT}`));
