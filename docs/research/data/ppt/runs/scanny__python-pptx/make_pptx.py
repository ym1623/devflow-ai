# -*- coding: utf-8 -*-
from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
import sys, os, time

t0 = time.time()
prs = Presentation()
prs.slide_width = Inches(13.333)
prs.slide_height = Inches(7.5)
DARK = RGBColor(0x14,0x16,0x1A); CARD = RGBColor(0x1E,0x23,0x2B); ACCENT = RGBColor(0xFF,0x5A,0x3C)
TEXT = RGBColor(0xF8,0xF5,0xEF); BODY = RGBColor(0xCB,0xD5,0xE1); MUTED = RGBColor(0x94,0xA3,0xB8)
FONT = 'Microsoft YaHei'
blank = prs.slide_layouts[6]

def bg(slide, color=DARK):
    fill = slide.background.fill; fill.solid(); fill.fore_color.rgb = color

def box(slide, x,y,w,h, fill, line=None, radius=True):
    shp = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE if radius else MSO_SHAPE.RECTANGLE, Inches(x), Inches(y), Inches(w), Inches(h))
    shp.fill.solid(); shp.fill.fore_color.rgb = fill
    if line is None:
        shp.line.fill.background()
    else:
        shp.line.color.rgb = line; shp.line.width = Pt(1.2)
    if radius:
        try: shp.adjustments[0] = 0.08
        except Exception: pass
    return shp

def text(slide, x,y,w,h, s, size, color=TEXT, bold=False, align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP, spacing=1.1):
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame; tf.word_wrap = True; tf.vertical_anchor = anchor
    lines = s.split('\n')
    for i, line in enumerate(lines):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = align; p.line_spacing = spacing
        r = p.add_run(); r.text = line
        r.font.size = Pt(size); r.font.bold = bold; r.font.color.rgb = color; r.font.name = FONT
    return tb

# slide 1
s = prs.slides.add_slide(blank); bg(s)
box(s, 0, 5.95, 13.333, 0.1, ACCENT, radius=False)
text(s, 0.8,0.75,7,0.4,'PPT 设计评测 · 统一中文样例',15,ACCENT,True)
text(s, 0.8,2.0,11.8,1.2,'别再用灵感做内容了',52,TEXT,True)
text(s, 0.8,3.4,10,0.7,'AI 口播稳定输出的 4 步流程',26,ACCENT)
text(s, 0.8,6.25,7,0.4,'devflow-ai · 2026-12-25',14,MUTED)
# slide 2 steps
s = prs.slides.add_slide(blank); bg(s)
text(s, 0.8,0.55,11,0.7,'4 步流程：从选题到成片',34,TEXT,True)
box(s, 0.8,1.35,1.6,0.07,ACCENT,radius=False)
text(s, 10.8,0.55,1.8,0.7,'4 步',36,ACCENT,True,PP_ALIGN.RIGHT)
steps = [('拆解目标','把选题拆成三个可执行的小问题'),('搭好框架','用钩子、要点、行动组成 60 秒脚本'),('配音画面','统一音色 + 字幕 + 关键帧插图'),('复盘数据','看前 5 秒留存、完播率与评论')]
for i,(title,detail) in enumerate(steps):
    x = 0.8 + (i%2)*6.0; y = 1.8 + (i//2)*2.55
    box(s, x,y,5.65,2.25,CARD,RGBColor(0x33,0x39,0x44))
    box(s, x+0.05,y+0.3,0.07,1.65,ACCENT,radius=False)
    badge = s.shapes.add_shape(MSO_SHAPE.OVAL, Inches(x+0.35), Inches(y+0.38), Inches(0.62), Inches(0.62))
    badge.fill.solid(); badge.fill.fore_color.rgb = ACCENT; badge.line.fill.background()
    text(s, x+0.35,y+0.38,0.62,0.62,str(i+1),22,DARK,True,PP_ALIGN.CENTER,MSO_ANCHOR.MIDDLE)
    text(s, x+1.15,y+0.32,4.2,0.55,title,26,TEXT,True)
    text(s, x+1.15,y+1.0,4.2,0.95,detail,18,BODY)
# slide 3 compare
s = prs.slides.add_slide(blank); bg(s)
text(s, 0.8,0.55,11,0.7,'以前 vs 现在：灵感 vs 流程',34,TEXT,True)
compare = [(['以前是灵感驱动','每条从零写文案','素材临时找','发布靠感觉'],False),(['现在是流程驱动','模板拆成多镜','字幕插图自动生成','数据回流复盘'],True)]
for ci,(points,isB) in enumerate(compare):
    x = 0.8 + ci*6.0; y = 1.7
    box(s, x,y,5.65,4.65,RGBColor(0x24,0x1E,0x1D) if isB else RGBColor(0x1A,0x1E,0x25), ACCENT if isB else RGBColor(0x3A,0x40,0x4A))
    oval = s.shapes.add_shape(MSO_SHAPE.OVAL, Inches(x+0.35), Inches(y+0.35), Inches(0.58), Inches(0.58))
    oval.fill.solid(); oval.fill.fore_color.rgb = ACCENT if isB else RGBColor(0x24,0x2B,0x35); oval.line.fill.background()
    text(s, x+0.35,y+0.35,0.58,0.58,'B' if isB else 'A',20,DARK if isB else BODY,True,PP_ALIGN.CENTER,MSO_ANCHOR.MIDDLE)
    box(s, x+1.05,y+0.4,0.95,0.42,ACCENT if isB else RGBColor(0x24,0x2B,0x35))
    text(s, x+1.05,y+0.4,0.95,0.42,'现在' if isB else '以前',14,DARK if isB else BODY,True,PP_ALIGN.CENTER,MSO_ANCHOR.MIDDLE)
    text(s, x+2.2,y+0.32,3.2,0.6,points[0][3:] if len(points[0])>3 else points[0],24,RGBColor(0xFF,0xFF,0xFF) if isB else RGBColor(0xE5,0xE7,0xEB),True)
    for idx,p in enumerate(points[1:]):
        text(s, x+0.45,y+1.18+idx*0.78,0.3,0.45,'•',20,ACCENT,True)
        text(s, x+0.78,y+1.16+idx*0.78,4.4,0.55,p,19,RGBColor(0xF1,0xF5,0xF9) if isB else RGBColor(0xC9,0xD0,0xDA))
vs = s.shapes.add_shape(MSO_SHAPE.OVAL, Inches(6.35), Inches(3.55), Inches(0.72), Inches(0.72))
vs.fill.solid(); vs.fill.fore_color.rgb = DARK; vs.line.color.rgb = ACCENT; vs.line.width = Pt(2)
text(s, 6.35,3.55,0.72,0.72,'VS',18,ACCENT,True,PP_ALIGN.CENTER,MSO_ANCHOR.MIDDLE)
# slide 4 metrics
s = prs.slides.add_slide(blank); bg(s)
text(s, 0.8,0.55,11,0.7,'关键数据：流程带来的变化',34,TEXT,True)
metrics = [('4','步','完整流程'),('60','秒','成片时长'),('5','条/周','稳定产出'),('38','%','完播率提升')]
for i,(val,unit,label) in enumerate(metrics):
    x = 0.8 + i*3.0; y = 1.85; hot = i == 3
    box(s, x,y,2.72,3.0,RGBColor(0x24,0x1E,0x1D) if hot else CARD, ACCENT if hot else RGBColor(0x33,0x39,0x44))
    text(s, x+0.25,y+0.25,0.8,0.4,'%02d'%(i+1),14,ACCENT,True)
    text(s, x+0.25,y+0.95,2.25,0.95,val+unit,40,ACCENT,True)
    text(s, x+0.25,y+2.0,2.2,0.5,label,17,BODY)
# slide 5 quote
s = prs.slides.add_slide(blank); bg(s)
text(s, 0.7,0.3,3,2.6,'“',150,ACCENT,True)
text(s, 0.9,2.2,11.5,2.4,'好内容不是灵感，\n是流程。',50,TEXT,True,spacing=1.25)
box(s, 0.95,5.0,2.4,0.08,ACCENT,radius=False)
text(s, 0.95,5.35,8,0.5,'devflow-ai · 核心观点',18,MUTED)

out = sys.argv[1]
os.makedirs(os.path.dirname(out), exist_ok=True)
prs.save(out)
print('saved', out, 'slides', len(prs.slides), 'ms', int((time.time()-t0)*1000))
