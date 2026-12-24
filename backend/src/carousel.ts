import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { MEDIA_DIR, ENGINE_DIR } from './config.ts';
import { illustrationEngine, renderIllustrations } from './illustration.ts';
import type { RenderSpecItem } from './illustration.ts';
import { getSettings } from './settings.ts';
import type { Project } from './types.ts';
import { mediaFilePath, withMediaVersion } from './utils.ts';

export interface CarouselPage {
  index: number;
  kind: 'cover' | 'content' | 'closing';
  url: string;
  text?: string;
  label?: string;
}

export interface CarouselResult {
  pages: CarouselPage[];
  width: number;
  height: number;
  createdAt: string;
}

export function carouselDir(projectId: string): string {
  return path.join(MEDIA_DIR, 'projects', projectId, 'carousel');
}

/** Compose a 1080x1440 carousel (cover + one page per shot + closing CTA). */
export async function buildCarousel(project: Project): Promise<CarouselResult> {
  const engine = illustrationEngine();
  if (!engine.ready) throw new Error(engine.message);
  const shots = project.script.shots;
  if (!shots.length) throw new Error('脚本为空，先生成分镜');
  const settings = getSettings();
  const dir = carouselDir(project.id);
  const mediaVersion = Date.now().toString(36);
  fs.mkdirSync(dir, { recursive: true });

  // reuse the scenes the video already uses, so 图文 and 视频讲的是同一套隐喻
  const planned = project.media.illustrations || [];
  const customFiles = shots.map((shot) => {
    const hit = planned.find((item) => item.shotId === shot.id);
    if (!hit?.custom || !hit.url) return '';
    const file = path.join(MEDIA_DIR, mediaFilePath(hit.url));
    return fs.existsSync(file) ? file : '';
  });
  const specs: RenderSpecItem[] = shots
    .map((shot, index) => {
      if (customFiles[index]) return null;
      const hit = planned.find((item) => item.shotId === shot.id);
      return {
        scene: hit?.scene || 'bulb',
        out: path.join(dir, `art-${index + 1}.png`),
        width: 1080,
        height: 1080,
        labels: hit?.labels || [],
        expression: hit?.expression || 'blank',
        seed: 101 + index,
      } as RenderSpecItem;
    })
    .filter((item): item is RenderSpecItem => Boolean(item));
  if (specs.length) await renderIllustrations(specs);

  const spec = {
    brand: settings.brand.name || '口播工场',
    title: project.title,
    hook: project.script.hook || shots[0]?.text || '',
    cta: project.outroText || settings.brand.ctaText,
    cover_image: specs[0]?.out,
    out_dir: dir,
    pages: shots.map((shot, index) => ({
      image: customFiles[index] || specs.find((spec) => spec.out.endsWith(`art-${index + 1}.png`))?.out || '',
      text: shot.text,
      label: shot.purpose,
    })),
  };
  const specFile = path.join(dir, 'carousel-spec.json');
  fs.writeFileSync(specFile, JSON.stringify(spec, null, 2), 'utf8');
  await runPython(engine.python, path.join(ENGINE_DIR, 'carousel.py'), ['--spec', specFile]);

  const files = fs
    .readdirSync(dir)
    .filter((file) => /^page-\d+\.png$/.test(file))
    .sort();
  if (!files.length) throw new Error('图文版没有产出页面');

  const caption = buildCaption(project, files.length);
  fs.writeFileSync(path.join(dir, 'caption.txt'), caption, 'utf8');

  const pages: CarouselPage[] = files.map((file, index) => {
    const kind: CarouselPage['kind'] = index === 0 ? 'cover' : index === files.length - 1 ? 'closing' : 'content';
    const shot = shots[index - 1];
    return {
      index: index + 1,
      kind,
      url: withMediaVersion(`/media/projects/${project.id}/carousel/${file}`, mediaVersion),
      text: kind === 'content' ? shot?.text : undefined,
      label: kind === 'content' ? shot?.purpose : undefined,
    };
  });

  return { pages, width: 1080, height: 1440, createdAt: new Date().toISOString() };
}

function buildCaption(project: Project, pageCount: number): string {
  const description = (project.publish?.description || '').trim();
  const tags = (project.publish?.tags || []).map((tag) => (tag.startsWith('#') ? tag : `#${tag}`)).join(' ');
  const lines: string[] = [];
  if (description) {
    lines.push(description);
  } else {
    lines.push(project.publish?.titles?.[0] || project.title);
    if (project.script.hook) lines.push('', project.script.hook);
  }
  lines.push('', `共 ${pageCount} 页，左滑看完。`);
  if (tags && !description.includes('#')) lines.push(tags);
  return lines.join('\n');
}

function runPython(python: string, script: string, args: string[], timeoutMs = 90000): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(python, [script, ...args], { windowsHide: true });
    let stderr = '';
    child.stdout.on('data', () => undefined);
    child.stderr.on('data', (chunk) => (stderr += chunk.toString()));
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.slice(-600) || `图文合成退出码 ${code}`));
    });
  });
}
