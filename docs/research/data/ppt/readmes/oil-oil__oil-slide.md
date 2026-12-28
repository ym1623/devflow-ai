[![License: MIT](https://img.shields.io/badge/license-MIT-60675f?style=flat-square)](LICENSE) ![Version](https://img.shields.io/badge/version-0.10.0-3A83EF?style=flat-square) [![Oil Slide](https://img.shields.io/badge/Oil%20Slide-slide.oiloil.org-292e2b?style=flat-square)](https://slide.oiloil.org/?utm_source=github&utm_medium=readme)

**Oil Slide** 是给 AI Agent 用的演示文稿 Skill。它先像设计师一样画出整套设计稿（16:9 演示文稿，或 3:4 小红书图文），你确认方向后，再把每一页还原成能直接改字的网页幻灯片，需要时导出原生 `.pptx`。

> **不想装任何东西？** 打开 **[slide.oiloil.org](https://slide.oiloil.org/?utm_source=github&utm_medium=readme)**，在浏览器里说一句话就能做：先挑画风，再下载 PPTX 或整套图片。新账号送 100 积分。

```bash
npx skills add oil-oil/oil-slide
```

**适用于：** Claude Code、Codex、Cursor、Antigravity、OpenCode、DeepSeek Harness（[dsh 插件](dsh-plugin/README.md)），以及任何支持 `SKILL.md` 的 Agent。

<p align="center">
  <img src="./docs/assets/hero.webp" width="100%" alt="Oil Slide：先画好整套设计稿，再变成能改字的幻灯片。右侧是三套示例的封面：Oil Studio 发布会、Oil UI 开发者分享、Oil Book 课程介绍">
</p>

<p align="center">
  <img src="./docs/assets/showcase.webp" width="100%" alt="三套示例：Oil Studio 新版本发布会（银盐黑白里的陶土小人），Oil Book 直播课程介绍（小黄书小人走完课程），Oil UI 开发者大会分享（画廊纸面上的贝雷帽小人与莫奈睡莲）">
</p>

上面每一页都是还原后的网页幻灯片截图，文字都能直接改。

<p align="center">
  <img src="./docs/assets/showcase-deepseek-anime.webp" width="100%" alt="DeepSeek 开源推理模型解读（8 页全套）：原创日系赛璐璐吉祥物角色 + 清爽冷白信息版面，品牌蓝作为唯一强调色，每页角色换不同动作与体量">
</p>

DeepSeek 开源推理模型解读（8 页）：原创日系赛璐璐角色配清爽浅色信息版，品牌蓝作唯一强调色，角色在每页换不同动作与大小。

<p align="center">
  <img src="./docs/assets/showcase-xhs-3x4.webp" width="100%" alt="三套 3:4 竖版小红书图文：双色孔版网点漫画、满版钴蓝丝网版画、暗调哑光手办加爆炸图，主角都是 Oil Slide 吉祥物">
</p>

同一个主题的三套 3:4 竖版小红书图文，每套 5 页，确认设计稿后直接下载图片就能发。想试试？[在网页版里做一套](https://slide.oiloil.org/?utm_source=github&utm_medium=readme)。

## 安装

在终端运行：

```bash
npx skills add oil-oil/oil-slide
```

或者把这句话发给能安装 Skill 的 Agent：

```text
帮我安装这个 Skill：运行 npx skills add oil-oil/oil-slide
```

**DeepSeek Harness 插件**

安装后重启 Harness，就能在右侧的 Oil Slide 面板查看设计稿、预览幻灯片和导出 PPTX。如果你用的是其他 profile，把 `web` 换成对应名称。

```bash
dsh plugin --profile web add "github:oil-oil/oil-slide#path:/dsh-plugin"
```

## 网页版

同一个 Agent 也做成了网页工作台：**[slide.oiloil.org](https://slide.oiloil.org/?utm_source=github&utm_medium=readme)**。不用装 Skill、不用配 Python，登录就能用：

- 说清主题和场合，它会先问两三个问题、给出大纲和三个截然不同的画风方向，选一个再出整套。
- 画幅可选横版 16:9、竖版 3:4（小红书图文）、竖屏 9:16 和方形 1:1。
- 只想发图文就直接下载整套图片；要改字就还原成可编辑幻灯片，再导出 PPTX 或网页。
- 积分和 Skill、dsh 插件共用一个账号，支持支付宝、微信和银行卡充值。

## 免费模板示例

可以先逐页预览，挑一套结构合适的模板，下载可编辑的 `.pptx` 或 HTML。

| 模板 | 画幅 | 页数 | 适用场景 |
| --- | --- | ---: | --- |
| [年度趋势报告](https://slide.oiloil.org/templates/trend-report-presentation-template) | 16:9 | 10 | 从行业信号讲到五个设计与文化趋势，最后列出行动建议 |
| [SaaS 融资路演](https://slide.oiloil.org/templates/saas-pitch-deck-template) | 16:9 | 10 | 向投资人介绍产品、营收和融资计划 |
| [B2B 销售方案](https://slide.oiloil.org/templates/b2b-sales-deck-template) | 16:9 | 9 | 从客户的业务难点讲到解决方案与实施步骤 |
| [杂志专题](https://slide.oiloil.org/templates/editorial-magazine-presentation-template) | 16:9 | 9 | 用跨页照片和短文讲一组建筑与材料的故事 |
| [大模型评测报告](https://slide.oiloil.org/templates/ai-benchmark-report-template) | 16:9 | 9 | 说明测试方法，对比模型在不同任务上的表现 |
| [AI 产品发布](https://slide.oiloil.org/templates/ai-product-launch-deck-template) | 16:9 | 9 | 用实际操作演示新功能如何解决用户问题 |
| [硕博开题与中期汇报](https://slide.oiloil.org/templates/graduate-proposal-midterm-template) | 16:9 | 9 | 交代选题依据、当前进展和下一步计划 |
| [AI 工作流指南](https://slide.oiloil.org/templates/ai-workflow-guide-vertical-template) | 3:4 | 7 | 把自动化流程拆成读者能照着做的操作步骤 |
| [读书笔记](https://slide.oiloil.org/templates/book-notes-vertical-template) | 3:4 | 6 | 用摘录和批注梳理一本书的核心观点 |

[浏览全部模板](https://slide.oiloil.org/templates) · [按用途挑选模板](docs/templates.md)

## 怎么用

告诉 Agent 主题、场合和大概页数就行。需求比较宽泛时，它会先问两三个问题，给你看大纲和三个画风方向，你挑一个再开始：

- 「下周给全公司讲新上线的家庭共享相册，做 6 页内部发布会 PPT。」
- 「帮我做一份《人类简史》读书分享，午休讲 20 分钟，8 页。」
- 「初二物理《浮力》课件，10 页，要有实验示意，学生看得懂就行。」
- 「这是我们的 logo 和官网截图，帮我做新品发布会 PPT，风格要贴着品牌。」
- 「做一组 3:4 竖版小红书图文，5 页，讲周末在家做早午餐，只要图片。」

有品牌资料、真实照片或旧 PPT，直接一起发过去。默认做成静态幻灯片；想要转场和入场动画时直接说。

## 它怎样设计

1. **先认清主题再画。** 讲到有名字的人、品牌或产品时，先查资料、找真实图片和 logo；有品牌时，画风迁就品牌色，logo 用真实文件，不重画。
2. **画风是一个有名字的流派，不是「扁平插画」。** 每套从 UPA 现代主义卡通、颗粒剪影插画、编辑插画式夸张肖像、蓝晒、银盐黑白、双色调网点摄影等流派里选一个，写清它的标志特征和一种真实质感，压掉 AI 味的光滑渐变。
3. **每页画一个正在发生的场景。** 主角在做一件和这一页有关的事：剪掉一段时间线、沿着桌面走完四个学习阶段、对着一幅莫奈学画。只有一个符号或一排图标的页面会被重画。
4. **整套从同一张母图派生。** 封面定稿后就是母图，后面每页都以它为参考，保留同一个世界、同一个角色和画法，只换镜头：全景、细节特写、俯视、角色的一个动作、夜景。
5. **还原成真正能改的幻灯片。** 按设计稿量出配色和坐标，标题、正文、数字、图表都变成真文字；角色和物件用图生图重画成干净的透明素材，不从设计稿上裁。

<p align="center">
  <img src="./docs/assets/pipeline.webp" width="100%" alt="同一页的三个阶段：生图模型画出的设计稿、每个字都能改的网页幻灯片、在 Keynote 里继续编辑的原生 PPTX">
</p>

完整规则见 [`oil-slide/SKILL.md`](oil-slide/SKILL.md)，画风怎么选见 [`references/art-directions.md`](oil-slide/references/art-directions.md)。

## 生图与积分

用哪个生图工具由你决定。Agent 自带生图工具时，第一次出图前它会问你一次：

- **Oil Slide 生图（推荐）**：专为这个 Skill 调过尺寸和参考图，整套画风和角色更稳定，服务端会在多条生图渠道之间自动切换，更不容易失败。每张 4 积分，新账号送 100 积分。
- **Agent 自带的生图工具**：不花 Oil Slide 积分，但各家对尺寸和参考图的支持不一样，整套更容易走样。

选过就记住，随时可以改。

用 Oil Slide 生图需要 Node.js 22+，先登录账号：

```bash
node oil-slide/scripts/oiloil-image.mjs login     # 登录
node oil-slide/scripts/oiloil-image.mjs balance   # 查看余额
node oil-slide/scripts/oiloil-image.mjs pref set host     # 以后固定用 Agent 自带的生图工具
node oil-slide/scripts/oiloil-image.mjs pref set oiloil   # 以后固定用 Oil Slide 生图
```

生图消耗 Oil Slide 积分（每张图 4 积分），新账号送 100 积分，和网页版共用一个账号。[查看余额或充值](https://slide.oiloil.org/credits?utm_source=github&utm_medium=readme)

## 连接工作区（网页版与 MCP）

在网页版 **[slide.oiloil.org](https://slide.oiloil.org/?utm_source=github&utm_medium=readme)** 做 PPT 时，可以直接在页面上点「选择工作区」选择你用来制作 PPT 的文件夹，或在终端进入该文件夹后运行一条命令连接。Agent 就能直接读取里面的文档、图片、品牌素材和旧 `.pptx`，也能新建、修改、移动或删除工作区内的文件。

```bash
npx -y github:oil-oil/oil-slide connect .
```

连接只从你的电脑往外发起，不用开端口；Agent 只能访问你选的这个工作区文件夹，`.git`、`.env*` 和私钥文件会被自动跳过。按 Ctrl-C 随时断开。

同一个脚本也支持 `--mcp-stdio` 本地 MCP 模式（提供 `oil_list_files`、`oil_read_file`、`oil_write_file`、`oil_delete_file`、`oil_move_file` 五个工具），可在 Claude Code（`.mcp.json`）或 Cursor 中配置：

```json
{
  "mcpServers": {
    "oil-slide-folder": {
      "command": "npx",
      "args": [
        "-y",
        "github:oil-oil/oil-slide",
        "connect",
        "/path/to/my-workspace",
        "--mcp-stdio"
      ]
    }
  }
}
```

## 需要什么环境

在 Agent 里出设计稿不需要额外安装。还原网页和导出 PPTX 时，本地脚本需要：

| 环境 | 用途 |
| --- | --- |
| Python 3.10+、`Pillow`、`python-pptx` | 图片处理、量测坐标、生成 `.pptx` |
| `Playwright` + Chromium | 渲染网页幻灯片做核对，把网页编译成 PPTX |
| Node.js 22+ | 只在使用随附生图工具时需要 |
| LibreOffice 或 macOS Keynote + `pdftoppm` | 只在需要逐页核对 PPTX 效果时需要 |

```bash
pip install python-pptx pillow playwright
playwright install chromium
```

## 仓库结构

| 目录 | 说明 |
| --- | --- |
| [`oil-slide/`](oil-slide/README.md) | Skill 本体：`SKILL.md`、`references/` 和本地脚本 |
| [`dsh-plugin/`](dsh-plugin/README.md) | DeepSeek Harness 插件 `dsh-oil-slide`，直接复用 `oil-slide/` |
| `tests/` | Skill 脚本的自动化测试 |
| `docs/assets/` | README 用图 |

## 开发与校验

```bash
python3 -m unittest discover -s tests -p "test_*.py"
pnpm --dir dsh-plugin run sync:assets && pnpm --dir dsh-plugin run check
```

## License

[MIT](LICENSE)

