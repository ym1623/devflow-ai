import { emptyState } from '../../ui.js';
import { esc, icon } from '../../util.js';

export function carouselPane(project) {
  const carousel = project.media?.carousel;
  const pages = carousel?.pages || [];
  const kindLabel = { cover: '封面', content: '内容页', closing: '结尾' };
  const toolbar = `<div class="toolbar">
    <span class="tiny faint">1080×1440 图文 · 封面 + 每段一页 + 结尾，可直接发小红书 / 公众号</span>
    <div class="toolbar__spacer"></div>
    ${pages.length ? `<a class="btn btn--sm btn--ghost" href="/api/projects/${project.id}/carousel.zip" download>${icon('download', 'icon--sm')} 下载图文包</a>` : ''}
    <button class="btn btn--sm ${pages.length ? 'btn--ghost' : 'btn--primary'}" data-gen-carousel>${icon('refresh', 'icon--sm')} ${pages.length ? '重新生成' : '生成图文版'}</button>
  </div>`;
  if (!pages.length) {
    return `<div class="tab-pane">${toolbar}
      ${emptyState('layers', '还没有图文版', '把这条口播的分镜和手绘图排成 1080×1440 的图文：封面用标题，正文每段一页，结尾是行动号召。', '<button class="btn btn--primary btn--sm" data-gen-carousel>生成图文版</button>')}
    </div>`;
  }
  return `<div class="tab-pane">${toolbar}
    <div class="carousel-grid">
      ${pages.map((page) => `<figure class="carousel-card">
        <a href="${esc(page.url)}" target="_blank" rel="noreferrer"><img src="${esc(page.url)}" alt="第 ${page.index} 页" loading="lazy"></a>
        <figcaption>
          <span class="badge badge--sm">${kindLabel[page.kind] || '页面'}</span>
          <span class="tiny faint mono">${page.index} / ${pages.length}</span>
        </figcaption>
      </figure>`).join('')}
    </div>
    <p class="tiny faint" style="margin-top:14px;line-height:1.7">
      下载包内含全部页面与一段可直接粘贴的文案（caption.txt）。想换画面就回「手绘图」逐段换场景，再点这里的「重新生成」。
    </p>
  </div>`;
}
