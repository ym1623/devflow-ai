#!/usr/bin/env python3
"""Build before/after side-by-side sheets and contact sheets for T-57 online evidence."""
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(ROOT, '../../../..'))
FONT_CANDIDATES = [
    'C:/Windows/Fonts/msyhbd.ttc',
    'C:/Windows/Fonts/msyh.ttc',
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc',
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
]


def font(size):
    for item in FONT_CANDIDATES:
        if os.path.isfile(item):
            try:
                return ImageFont.truetype(item, size)
            except OSError:
                pass
    return ImageFont.load_default()


def fit_height(im, height):
    w = max(1, round(im.width * height / im.height))
    return im.resize((w, height), Image.LANCZOS)


def label_bar(width, text, height=44):
    bar = Image.new('RGB', (width, height), (20, 22, 26))
    draw = ImageDraw.Draw(bar)
    draw.text((12, 8), text, font=font(22), fill=(248, 245, 239))
    return bar


def side_by_side(before_path, after_path, before_label, after_label, out_path, height=960):
    a = fit_height(Image.open(before_path).convert('RGB'), height)
    b = fit_height(Image.open(after_path).convert('RGB'), height)
    gap = 20
    width = a.width + gap + b.width
    sheet = Image.new('RGB', (width, height + 44), (10, 11, 13))
    sheet.paste(label_bar(a.width, before_label), (0, 0))
    sheet.paste(label_bar(b.width, after_label), (a.width + gap, 0))
    sheet.paste(a, (0, 44))
    sheet.paste(b, (a.width + gap, 44))
    sheet.save(out_path, 'JPEG', quality=92)
    print('sheet', os.path.relpath(out_path, REPO), sheet.size)


def contact_sheet(entries, out_path, cols=3, cell_w=340, gap=14):
    font_label = font(18)
    cells = []
    for image_path, text in entries:
        im = Image.open(image_path).convert('RGB')
        im = im.resize((cell_w, round(im.height * cell_w / im.width)), Image.LANCZOS)
        cells.append((im, text))
    rows = (len(cells) + cols - 1) // cols
    cell_h = max(im.height for im, _ in cells)
    width = cols * cell_w + (cols + 1) * gap
    height = rows * (cell_h + 28) + (rows + 1) * gap
    sheet = Image.new('RGB', (width, height), (10, 11, 13))
    draw = ImageDraw.Draw(sheet)
    for index, (im, text) in enumerate(cells):
        r = index // cols
        c = index % cols
        x = gap + c * (cell_w + gap)
        y = gap + r * (cell_h + 28 + gap)
        sheet.paste(im, (x, y))
        draw.text((x, y + im.height + 4), text, font=font_label, fill=(203, 213, 225))
    sheet.save(out_path, 'JPEG', quality=90)
    print('contact', os.path.relpath(out_path, REPO), sheet.size)


def main():
    before_dir = os.path.join(REPO, 'docs/reports/evidence/2026-12-22-ppt-visual-upgrade/before-after')
    frame_dir = os.path.join(ROOT, '60s/frames')
    mobile_dir = os.path.join(ROOT, '60s/mobile-390')
    out_dir = os.path.join(ROOT, 'before-after')
    os.makedirs(out_dir, exist_ok=True)
    side_by_side(
        os.path.join(before_dir, 'before-steps-old-template-1080p.png'),
        os.path.join(frame_dir, '60s-steps-1080p-stable.jpg'),
        'BEFORE · old template (before T-56, 1080p)',
        'AFTER · T-57 v4 V-01g online 60s sample (1080p)',
        os.path.join(out_dir, 'online-before-after-steps.jpg'),
        height=920,
    )
    compare_before = os.path.join(before_dir, 'before-local-compare-old-template.png')
    if not os.path.exists(compare_before):
        compare_before = os.path.join(before_dir, 'before-t50b-compare-17.93s.jpg')
    side_by_side(
        compare_before,
        os.path.join(frame_dir, '60s-compare-1080p-stable.jpg'),
        'BEFORE · old compare template (before T-56)',
        'AFTER · T-57 v3 online 60s sample (1080p)',
        os.path.join(out_dir, 'online-before-after-compare.jpg'),
        height=920,
    )
    entries = []
    for name, text in [
        ('60s-intro-1080p.jpg', '片头 intro'),
        ('60s-steps-1080p-entrance.jpg', 'steps 入场中'),
        ('60s-steps-1080p-stable.jpg', 'steps 稳定'),
        ('60s-steps-1080p-exit.jpg', 'steps 退场/转场'),
        ('60s-compare-1080p-entrance.jpg', 'compare 入场中'),
        ('60s-compare-1080p-vs.jpg', 'compare VS 绘制'),
        ('60s-compare-1080p-stable.jpg', 'compare 稳定'),
        ('60s-compare-1080p-exit.jpg', 'compare 退场/转场'),
        ('60s-hand-drawn-1080p-stable.jpg', '手绘镜回归'),
        ('60s-subtitle-3line.jpg', '字幕3行/footer间距'),
    ('60s-outro-1080p.jpg', '片尾 outro'),
    ]:
        path = os.path.join(frame_dir, name)
        if os.path.exists(path):
            entries.append((path, text))
    contact_sheet(entries, os.path.join(ROOT, 'contact-sheet-online-60s.jpg'), cols=3, cell_w=300)
    mobile_entries = []
    for name, text in [
        ('mobile-390-60s-steps-entrance.jpg', 'steps 入场 390'),
        ('mobile-390-60s-steps-stable.jpg', 'steps 稳定 390'),
        ('mobile-390-60s-steps-exit.jpg', 'steps 退场 390'),
        ('mobile-390-60s-compare-entrance.jpg', 'compare 入场 390'),
        ('mobile-390-60s-compare-vs.jpg', 'compare VS 390'),
        ('mobile-390-60s-compare-stable.jpg', 'compare 稳定 390'),
        ('mobile-390-60s-compare-exit.jpg', 'compare 退场 390'),
        ('mobile-390-60s-hand-drawn-stable.jpg', '手绘 390'),
        ('mobile-390-60s-subtitle-3line.jpg', '字幕3行 390'),
    ('mobile-390-60s-outro.jpg', '片尾 390'),
    ]:
        path = os.path.join(mobile_dir, name)
        if os.path.exists(path):
            mobile_entries.append((path, text))
    contact_sheet(mobile_entries, os.path.join(mobile_dir, 'contact-sheet-mobile-390.jpg'), cols=3, cell_w=240)


if __name__ == '__main__':
    main()
