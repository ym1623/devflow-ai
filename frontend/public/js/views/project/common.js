export function templateBackground(style) {
  return `/media/backgrounds/bg-${style || 'impact'}.png`;
}

export function tabsHtml(active) {
  const tabs = [
    { id: 'shots', label: '分镜脚本' },
    { id: 'illus', label: '手绘图' },
    { id: 'carousel', label: '图文版' },
    { id: 'qc', label: '质检报告' },
    { id: 'publish', label: '发布包' },
    { id: 'jobs', label: '任务记录' },
  ];
  return `<div class="tabs">${tabs.map((tab) => `<button class="tab ${active === tab.id ? 'is-active' : ''}" data-tab="${tab.id}">${tab.label}</button>`).join('')}</div>`;
}

export function scoreRing(score) {
  const size = 74;
  const radius = (size - 8) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - Math.max(0, Math.min(100, score)) / 100);
  const color = score >= 85 ? 'var(--green)' : score >= 70 ? 'var(--gold)' : 'var(--danger)';
  return `<div class="score__ring" style="width:${size}px;height:${size}px">
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <circle cx="${size / 2}" cy="${size / 2}" r="${radius}" fill="none" stroke="rgba(255,255,255,.09)" stroke-width="6"/>
      <circle cx="${size / 2}" cy="${size / 2}" r="${radius}" fill="none" stroke="${color}" stroke-width="6" stroke-linecap="round" stroke-dasharray="${circumference}" stroke-dashoffset="${offset}"/>
    </svg>
    <div class="score__ring-value" style="color:${color}">${Math.round(score)}</div>
  </div>`;
}
