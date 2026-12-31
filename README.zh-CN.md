<div align="center">

<img src="frontend/public/icon-192.png" width="76" alt="Nova Studio">

# Nova Studio

**从一句创意，到一组画面、一段视频或一条数字人口播。**

自托管 AI 创作工作台 · 自选模型和供应商 · 中英文界面 · 可安装为 PWA

[![Nova Studio 5.0.0](https://img.shields.io/badge/Nova_Studio-5.0.0-16834c?style=flat-square)](package.json)
[![AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-303238?style=flat-square)](LICENSE)
[![Plugins](https://img.shields.io/badge/官方插件-查看合集-7454e8?style=flat-square)](https://github.com/tianjiangqiji/nova-studio-plugins)

**简体中文** · [English](README.md)　｜　[快速启动](#start) · [界面预览](#tour) · [部署](#deploy) · [开发插件](docs/plugins/)

![Nova Studio 5.0 新版创作首页，含创作模式、项目列表和技能库](docs/images/v5/home-zh.png)

</div>

## 从 4.x 升级

首次打开 5.0.0 时，选择 **开始体验新版** 或 **回到旧版**。之后在 **设置 → 工作台界面** 切换「新版」和「经典版」，浏览器会记住选择。使用原来的浏览器和站点地址即可继续使用本地会话、素材、历史与模型配置。更换域名、端口或浏览器前，先在 **设置 → 备份** 中导出数据。

| 你想做什么 | 从这里开始 |
| --- | --- |
| 把创意变成分镜 | 在 **创作** 中切换 Agent、图片、视频。选一张技能卡填入提示词，再补上产品、场景或风格。 |
| 制作数字人口播 | 打开 **数字人**，选择或上传形象，写口播稿或让 AI 起草。按模型支持的方式录音、上传音频或配置语音合成。 |
| 接着做上次的项目 | 在 **全部项目** 搜索对话、图片、视频、画布和数字人任务。点击卡片回到对应工作台。 |
| 整理和再创作 | 在 **素材** 复用参考图，在 **画布** 编排节点。切图、网页复刻、反推提示词和 GIF 在 **更多工具** 中。 |

<a id="start"></a>

## 快速启动

使用 Node.js 22.19+ 和 npm，在新检出的源码目录运行。只用文字和图片时，可以跳过插件安装。

```sh
npm ci
npm run install:all
git clone --depth 1 https://github.com/tianjiangqiji/nova-studio-plugins.git backend/plugins
npm run dev
```

打开 <http://localhost:3000>。在 **设置 → 供应商** 添加模型，在 **默认模型** 指定文字和图片模型。视频密钥单独在 **插件** 页填写。数字人使用支持参考图的视频插件，音频驱动需要模型提供相应的音频输入。配音服务按需配置。

已有部署请保留原来的数据卷和插件目录。使用容器可直接查看 [Docker Compose 部署](#deploy)。

<details>
<summary><strong>插件开发与故障排查</strong></summary>

| 我想… | 去这里 |
| --- | --- |
| **开发一个视频插件** | **[docs/plugins/](docs/plugins/)** ← 从这里开始 |
| 拿现成的插件来装 | [nova-studio-plugins](https://github.com/tianjiangqiji/nova-studio-plugins)（官方合集 + 插件模板） |
| 10 分钟做出第一个能跑的插件 | [docs/plugins/quickstart.md](docs/plugins/quickstart.md) |
| 让 AI 帮我写插件 | [docs/plugins/LLM.md](docs/plugins/LLM.md)（整份粘给 AI 即可） |
| 查插件协议的字段 | [manifest](docs/plugins/manifest.md) · [ui.schema](docs/plugins/ui-schema.md) · [provider](docs/plugins/provider.md) |
| 排查插件装不上 / 任务失败 | [docs/plugins/errors.md](docs/plugins/errors.md) |
| 抄常见写法 | [docs/plugins/cookbook.md](docs/plugins/cookbook.md) |
| 搞清楚任务从提交到出片经过什么 | [docs/plugins/lifecycle.md](docs/plugins/lifecycle.md) |
| 配置 GPT Image 2.6 原生 GIF / SVG 输出 | [原生输出说明](docs/2026-11-11-gpt-image-2.6-native-output.md) |

</details>

## ❤️ 赞助与支持

> 想出现在这里？[提交 Issue 联系我们](https://github.com/tianjiangqiji/nova-image-studio/issues)

<table width="100%">
  <tr>
    <td width="180" align="center" valign="middle">
      <a href="https://88api.net/register?aff=90gU" target="_blank" rel="noopener noreferrer"><img src="docs/images/88api-logo.jpg" alt="88API 聚合平台" width="160"></a>
    </td>
    <td valign="middle">
      香港企业运营的一站式多模型 API 平台，统一接入文本、图片、语音与视频模型，提供高质量 DeepSeek 算力。<br>
      <a href="https://88api.net" target="_blank" rel="noopener noreferrer">官网</a> · <a href="https://api.88api.net" target="_blank" rel="noopener noreferrer">API 请求地址</a> · <a href="https://88api.net/register?aff=90gU" target="_blank" rel="noopener noreferrer"><b>专属注册赠送额度 →</b></a>
    </td>
  </tr>
  <tr>
    <td width="180" align="center" valign="middle">
      <a href="https://www.infistar.cc/register?aff=KB2QKELD&ref_source=link" target="_blank" rel="noopener noreferrer"><img src="docs/images/infistar-banner.png" alt="Nova Studio × Infistar 无限星河AI" width="160"></a>
    </td>
    <td valign="middle">
      <a href="https://www.infistar.cc/register?aff=KB2QKELD&ref_source=link" target="_blank" rel="noopener noreferrer"><b>Infistar 无限星河AI</b></a><br>
      一个 Key 调用 Claude、GPT、Gemini、Grok、DeepSeek 等 200+ 模型，覆盖 16 个品牌，低至官方 0.1 折，上千线路安全冗余自动切换。<br>
      <a href="https://www.infistar.cc/register?aff=KB2QKELD&ref_source=link" target="_blank" rel="noopener noreferrer"><b>Nova Studio 用户注册送 ¥5 →</b></a>
    </td>
  </tr>
  <tr>
    <td width="180" align="center" valign="middle">
      <a href="https://www.orcarouter.ai/ref/ref_e5d3f1237deee083dd71" target="_blank" rel="noopener noreferrer"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/orcarouter-logo-wide-dark.png"><img src="docs/images/orcarouter-logo-wide.png" alt="OrcaRouter · 200+ 模型统一接入" width="160"></picture></a>
    </td>
    <td valign="middle">
      多模型 API 路由网关，聚合 200+ 模型，提供智能路由与免费模型池，支持 OpenAI 兼容接入。通过推荐链接注册可支持项目持续维护。<br>
      <a href="https://www.orcarouter.ai/models" target="_blank" rel="noopener noreferrer">模型目录</a> · <a href="https://www.orcarouter.ai/ref/ref_e5d3f1237deee083dd71" target="_blank" rel="noopener noreferrer"><b>推荐注册 / 获取 Key →</b></a>
    </td>
  </tr>
  <tr>
    <td colspan="2"><hr></td>
  </tr>
  <tr>
    <td width="180" align="center" valign="middle">
      <a href="https://mozhenzhen.com/go/nova-image-studio" target="_blank" rel="noopener noreferrer"><img src="docs/images/mozhenzhen-logo.png" alt="模真真 Mozhenzhen · 渠道评分中心" width="160"></a>
    </td>
    <td valign="middle">
      合作推荐 · 模真真 —— 买 AI 别花冤枉钱，买前先查价格、真假与口碑：2000+ 模型 · 35 万+ 渠道同台比价，5000+ 中转站验真，1200+ 号商可查价，免费额度每日更新。全部免费，排名只看数据，模真真自己不卖任何 AI 服务。<br>
      <a href="https://mozhenzhen.com/go/nova-image-studio" target="_blank" rel="noopener noreferrer"><b>先去模真真查一查 →</b></a>
    </td>
  </tr>
</table>

---

<a id="tour"></a>

## 界面预览

| 图片创作 | 插件视频 |
|:---:|:---:|
| ![图片工作台](docs/images/v5/image.png) | ![视频插件工作台](docs/images/v5/video.png) |
| **数字人口播** | **全部项目** |
| ![数字人工作台](docs/images/v5/avatar.png) | ![按类型浏览项目](docs/images/v5/projects.png) |
| **画布 Agent** | **插件管理** |
| ![四个图片节点和画布 Agent](docs/images/v5/canvas-editor.png) | ![视频凭据与赞助插件](docs/images/v5/plugins.png) |

<details>
<summary><strong>首次欢迎、经典版、历史项目和手机界面</strong></summary>

| 选择界面 | 经典版 |
|:---:|:---:|
| ![首次欢迎](docs/images/v5/welcome.png) | ![经典工作台](docs/images/v5/classic.png) |
| **复用生图参数** | **最近画布** |
| ![图片预览与提示词](docs/images/v5/image-stage.png) | ![画布项目列表](docs/images/v5/canvas.png) |

<p align="center"><img src="docs/images/v5/mobile.png" width="320" alt="手机上的 Nova Studio"></p>

</details>

<details>
<summary><strong>经典版操作示例 · UI 设计、Agent、GIF 和素材</strong></summary>

### UI设计模式（图片切图 + 网页复刻）

从一张 UI 原图出发：AI 自动拆图 → 切图编辑器手动调整 → agent 多轮对话复刻网页 → 导出完整设计包。

| ① 待复刻原图 | ② 导入并开始拆图 | ③ 自动拆图 + 手动调整 | ④ 开始生成网页复刻 |
|:---:|:---:|:---:|:---:|
| ![待复刻原图](docs/images/待复刻原图.png) | ![导入并开始拆图](docs/images/导入并开始拆图.png) | ![完成自动拆图并手动调整](docs/images/完成自动拆图并手动调整或拆图.png) | ![开始生成网页复刻](docs/images/开始生成网页复刻.png) |

| ⑤ Agent 修改复刻 | ⑥ 多轮完成修改 | ⑦ 导出为压缩包 | ⑧ 实物展示 |
|:---:|:---:|:---:|:---:|
| ![Agent修改复刻](docs/images/agent修改复刻.png) | ![多轮完成修改](docs/images/多轮完成修改.png) | ![导出为压缩包](docs/images/导出为压缩包.png) | ![实物展示](docs/images/实物展示.png) |

### Agent 模式

| 询问 | 生成 |
|:---:|:---:|
| ![Agent模式询问](docs/images/Agent模式询问.png) | ![Agent模式生成](docs/images/Agent模式生成.png) |

### GIF 生成

| 生成 | 微调 |
|:---:|:---:|
| ![GIF生成](docs/images/GIF生成.png) | ![GIF微调](docs/images/GIF微调.png) |

### 无限画布

| 预览 | 编辑 |
|:---:|:---:|
| ![无限画布预览](docs/images/无限画布预览.png) | ![无限画布编辑](docs/images/无限画布编辑.png) |

### 其他功能

| 反推提示词 | 提示词广场 | 我的素材 | 设置 |
|:---:|:---:|:---:|:---:|
| ![反推提示词](docs/images/反推提示词.png) | ![提示词广场](docs/images/提示词广场.png) | ![我的素材](docs/images/我的素材.png) | ![设置](docs/images/设置.png) |

---

</details>

## 工作台与插件

<details>
<summary><strong>功能清单、插件定制和项目结构</strong></summary>

### 工作模式

| 模式 | 入口 | 简介 |
| --- | --- | --- |
| 🎨 文本生图 | `ImageGenerationWorkbench` | 纯文字提示词生成图像，支持多图并行 |
| 🖼️ 图生图 | `ImageGenerationWorkbench` | 上传参考图，编辑、转换或调整风格 |
| 🤖 Agent 智能体 | `AgentChatWorkspace` | 通过对话识别意图，支持生图提案、SVG 与像素画（静态/动图）、GIF、反推提示词、提示词广场、视频和素材。绘图在对话中实时预览与导出，其他任务复用原有工作台及确认弹窗，画布和切图进入完整编辑器并可返回会话。可选择已配置的文本模型及其支持的思考程度，带上下文压缩 |
| ✂️ UI设计模式 | `SliceWorkspace` | UI 图 → 切图资产 → 网页复刻（仅宽屏可用，详见下节） |
| 🔍 反推提示词 | `ReversePromptForm` | 上传图片流式反推提示词（支持所有已配置的文字模型） |
| 🎬 动图生成 | `GifGenerationWorkspace` | GPT Image 2.6 原生 GIF，或多帧生图 + 网格拼合、浏览器端编码 GIF（`gifenc`） |
| 🎥 视频工作台 | `PluginWorkbench` | 由**视频插件**提供能力，本体不内置任何上游协议（详见下节） |
| 数字人 | `DigitalHumanWorkspace` | 管理形象、生成口播稿、录制或合成声音并提交给已安装的视频插件 |
| 无限画布 | `CanvasWorkspace` | 编排文字、图片和视频，也可以让画布 Agent 创建节点、连线和整理布局 |

向 Agent 提问视频内容时，浏览器会为每段视频抽取最多 8 帧画面，交给支持视觉输入的模型分析。此功能不转写音轨。

### 视频工作台与内置供应商（插件化）

主程序提供任务队列、历史、素材上传和表单。插件声明上游协议、模型、参数和赞助信息。支持只含 `manifest.json` 的文字与图片供应商、使用 `index.js` 的视频驱动，以及三份 JSON 组成的声明式插件。

- **安装方式**：管理员把插件目录放进 `backend/plugins/`，重启后端（或在设置里点「重新读取」）
- 在 **设置 → 供应商** 配置文字和图片模型的凭据。支持 `video` 的插件还可以在 **设置 → 插件** 单独填写视频密钥。
- **出网需申报**：`permissions.hosts` 之外的主机、以及所有内网地址一律被拒绝
- **凭据与 URL 权限**：API Key 由用户在浏览器本地填写不入库；内置供应商若配置了 `defaultBaseUrl`，默认**禁止修改 Base URL**，除非 `manifest.json` 显式开启；也可通过 `NOVA_LOCK_PROVIDERS=true` 全局锁定只用内置供应商
- **设置页只读**：只展示已装插件与加载失败原因，装卸插件需要管理员操作服务器目录
- **参考实现**：[Ccode](https://github.com/tianjiangqiji/nova-studio-plugins/tree/main/ccode) 提供文字、图片和视频能力，[OrcaRouter](https://github.com/tianjiangqiji/nova-studio-plugins/tree/main/orcarouter) 展示了单文件供应商的写法。
- **产物地址原样透传**：不替上游改写域名，视频链接就是上游返回的原生地址

#### 内置供应商与插件定制教程（`manifest.json`）

在 `backend/plugins/<id>/manifest.json` 中，可以精准定制**模型配置页「内置供应商」区域**的两处界面卡片、URL 修改权限及自动拉取模型规则：

1. **「内置供应商」顶部选择卡片（列表区）**：
   - `name`：卡片左上角供应商名称
   - `sponsor.badge`：卡片右上角徽章（如 `"Nova自营"`、`"赞助商"`）
   - `description`：卡片简介（最多展示 2 行）
   - `capabilities`：左下角能力标签数组（`["text", "image", "video"]`，自动映射为 `文本` / `图片` / `视频`）
2. **选中后的供应商介绍横幅（编辑器顶部区，由 `manifest.sponsor` 控制）**：
   - `name` + `sponsor.badge`：横幅左上角标题与徽章（若 `capabilities` 含 `"video"`，会自动附加「视频密钥请在『设置 → 插件』单独填写」提示）
   - `sponsor.links`：右上角外链列表，格式 `[{ "label": "控制台", "url": "https://..." }]`
   - `sponsor.summary`：横幅正文介绍段落
   - `sponsor.highlights`：特性列表（字符串数组）
   - `sponsor.perks`：底部高亮福利栏，支持纯字符串或 `{ "title", "description", "code", "url" }`（带优惠码胶囊与「打开入口」外链）
3. **Base URL 修改权限（默认锁定）**：
   - 只要声明了 `credential.defaultBaseUrl`，`credential.baseUrlEditable` **默认值为 `false`**（前端输入框只读，后端提交视频任务或保存供应商均拒绝篡改 URL）
   - 仅当需要用户填写反代或备用网关时，显式在 `credential` 中加 `"baseUrlEditable": true`，并在 `permissions.hosts` 中列全允许域名
   - 若服务端 `.env` 设置 `NOVA_LOCK_PROVIDERS=true`，会强制覆盖为全局锁定（不可改 URL、不可新增外部自定义站）
4. **预设模型与 `/v1/models` 识别规则（`manifest.provider`）**：
   - `provider.defaultKind`（`openai-compatible` / `google-gemini` / `anthropic`）与 `provider.listProtocol`（`openai` / `google` / `anthropic`）
   - `provider.presetModels`：选中内置供应商后自动预填的文本/图像模型与协议配置
   - `provider.modelRules`：用户点击「获取模型」时按正则 `match` 自动分配 `uses`（`text` / `image` / `video`）、协议、`maxRefImages`、`maxOutputSize` 或 `ignore: true`
5. **插件独立多语言包（`locales/<locale>.json`）**：
   - 将翻译放在各自插件目录 `backend/plugins/<id>/locales/<locale>.json`（如 `en.json`、`zh-CN.json`），不侵入宿主翻译字典，格式见 [docs/plugins/manifest.md](docs/plugins/manifest.md#插件多语言localeslocalejson)
   - 支持翻译 `name`、`description`、`credential.label`、`sponsor`、`provider.presetModels`、`models` 及 `uiSchema`（facet、选项、字段与提示词预设）；缺失键自动回退至 `manifest.json` / `ui.schema.json`
   - 官方参考包见 [Ccode 英文词条](https://github.com/tianjiangqiji/nova-studio-plugins/blob/main/ccode/locales/en.json) 和 [OrcaRouter 英文词条](https://github.com/tianjiangqiji/nova-studio-plugins/blob/main/orcarouter/locales/en.json)。
6. **本地自检**：写完后在 `backend/` 运行 `npm run plugins:verify <id>`（无需真实 API Key 即可验证结构、`locales/*.json` 与 `fixtures/` 契约）

📦 **官方插件合集：[nova-studio-plugins](https://github.com/tianjiangqiji/nova-studio-plugins)**
——含单文件供应商模板 [`_template-provider/`](https://github.com/tianjiangqiji/nova-studio-plugins/tree/main/_template-provider) 与视频驱动模板 `_template-video/`，可直接 clone 进 `backend/plugins/`：

```bash
git clone https://github.com/tianjiangqiji/nova-studio-plugins.git backend/plugins
```

👉 **想自己写插件（或让 AI 写）：[docs/plugins/](docs/plugins/)**
（把 [docs/plugins/LLM.md](docs/plugins/LLM.md) 整份喂给 AI 即可）

### UI设计模式（图片切图 + 网页复刻）

把一张平面 UI 图拆解成可复用的切图资产，并进一步复刻为可预览的网页。**仅宽屏模式可用**，窄屏显示切换提示。

- **AI 拆图**：视觉模型识别切片与背景候选，结果先在确认弹窗里逐条勾选再落库；JSON 解析失败会自动发起一次无图修复重试
- **切图编辑器**：画布缩放/平移、拖拽创建、框选多选、8 向缩放、四角圆角、吸附对齐、右键菜单、完整撤销重做（50 步）与快捷键
- **三种查看模式**：原图（源图 + 轮廓）／挖洞（抠图后效果，本地生成不消耗额度）／仅切图（棋盘底）
- **四种资产处理**：算法透明、AI 透明、算法 SVG 矢量化（`imagetracerjs`）、AI 重绘 SVG。四者各自独立可还原，互不覆盖；算法类支持批量，AI 类只能逐个触发（避免一次点击连续扣费）
- **背景补齐**：在背景确认弹窗里调整蓝框（背景范围）与红框（移除区域），调用带蒙版的图片编辑补齐被前景遮挡的背景；产出「局部合成」与「AI 原图」两个结果供选择
- **网页复刻**：多轮 AI agent 对话，产物是固定三文件（`index.html` / `styles.css` / `script.js`）+ 只读 `assets/`。agent 通过 `read_file` / `edit_file` 按行编辑，iframe 实时预览，上下文用量以 API 回报的 `input_tokens` 为准（140K 提醒 / 175K 拒绝）
- **导出**：切图包 ZIP（PNG + 可选 SVG + manifest）或完整设计包（含源图、工作区元数据与 `web/` 网页文件），并支持从导出包还原工作区
- **数据**：工作区与图片存于 IndexedDB（`nova-slice-db`），纳入一键备份/恢复范围

> ⚠️ 「AI 补齐」（画笔蒙版局部重绘）暂未包含在本版本中。其请求管线与背景补齐共用且工作正常，
> 待编辑器组件的一处渲染时序缺陷修复后再开放。

> 图片编辑相关能力（AI 透明化、背景补齐）需要一个 **OpenAI 协议**的图片模型：它们依赖带 `mask` 的 `/v1/images/edits`，Gemini 与 Grok 协议没有该语义，因此不会出现在切图页的模型选择器里。

### 提示词广场

`PROMPT_GALLERY_MODE` 三种工作方式：

- `1` 常驻：Tab 始终显示
- `2` 私密：需要密码验证（密码来自后端环境变量 `PROMPT_GALLERY_PASSWORD`）
- `3` 关闭：完全不显示

提示词内容由后端 `backend/prompts.json` 维护，支持敏感词过滤（`backend/blacklist.json`）。

### 模型系统

Nova Studio 采用**用户自定义模型**架构：

- **模型级配置**：每个图片模型和文本模型都独立保存协议、显示名称、模型 ID、API Key 与 Base URL
- **MiniMax H3 文生图**：在设置中添加图片模型，选择兼容图片协议，填写 MiniMax API Key 和对应地区的 `https://api.minimax.io` 或 `https://api.minimax.cn`，模型 ID 使用 `MiniMax-H3-Image` 或 `MiniMax-H3-Image-Highspeed`。
- **图像模型**：用户自由添加、编辑、删除，支持设置协议、显示名称、模型 ID、最大参考图数量、最大分辨率
- **Image 2 额外参数**：仅 OpenAI 图片模型显示，透明背景、质量、风格控件默认开启，用户可手动关闭
- **GPT Image 2.6 原生输出**：支持 `gpt-image-2.6-flare`、`gpt-image-2.6-sunburst` 及兼容的供应商模型 ID；文字生成可选择原生 SVG，动图工作台可直接获取原生 GIF。两者均走 Images generations 接口并保留原始文件，详见[原生输出说明](docs/2026-11-11-gpt-image-2.6-native-output.md)
- **文字模型**：支持自定义扩展，兼容 Gemini 和 OpenAI Response
- **默认模型**：可为文本生图、图生图、反推提示词、Agent、AI 拆图、网页复刻、切图图片编辑等任务分别设置默认模型
- **多协议文本模型**：OpenAI Responses / OpenAI Chat Completions / Anthropic Messages / Google Gemini 四种协议，均支持多轮工具调用（UI设计模式的网页复刻 agent 依赖此能力），统一经 `/api/nova/proxy/text` 转发

### 任务系统

- 提交后入队，服务端并发处理（默认上限 50，可通过 `NOVA_TASK_CONCURRENCY` 调整）
- 浏览器通过 **WebSocket** 实时接收任务/队列状态，断线自动重连，失败 5 次后回退 **HTTP 轮询**（30 秒间隔）
- 任务结果本地落盘（默认 `backend/data/nova-images/`，可用 `NOVA_IMAGE_DIR` 调整），HTTP 路由 `/api/nova/images/:taskId/:index` 直接提供
- 任务 TTL 12 小时（可通过 `NOVA_TASK_TTL_HOURS` 调整），过期自动清理（5 分钟一次）
- 服务重启时把残留"处理中"任务标记为失败并删除产物，避免幽灵任务

### 体验与工程化

- **中 / 英双语与系统语言自动检测**：未手动设置时启动自动检测浏览器语言（中文环境为 `zh-CN`，其他自动 `en`）；在顶部栏/侧栏直接一键切换中英，无需进设置；全站词条集中存放于 `frontend/src/locales/`
- PWA（`next-pwa`），可安装到桌面
- 三端兼容 UI：桌面端、平板端、移动端自适应布局，提供一致的用户体验
- 暗色 / 亮色主题切换
- 宽屏 / 窄屏自适应布局（左侧垂直 Tab + 右侧内容）
- 历史任务持久化（IndexedDB / localStorage）
- 一键备份 / 恢复（`JSZip` 打包 localStorage + IndexedDB，支持跳过不兼容旧配置并恢复其余数据）
- 历史图片懒加载（`@tanstack/react-virtual`）
- Toast 通知、确认对话框

---

### 项目结构

```text
nova-image-studio/
├── frontend/                 # Next.js 前端（React 19 + TS）
│   ├── src/
│   │   ├── app/              # 根页面 layout.tsx / page.tsx
│   │   ├── components/       # 业务组件 + shadcn/ui 基础组件
│   │   │   ├── workspace/    # 主工作台壳、Tab、Header、结果区
│   │   │   ├── agent/        # Agent 模式相关组件
│   │   │   ├── plugin/       # 视频插件宿主：schema 表单、素材槽、历史、进度
│   │   │   ├── settings/     # 设置页分区（插件清单与凭据）
│   │   │   ├── slice/        # UI设计模式：切图编辑器、资产面板、网页复刻
│   │   │   └── ui/           # shadcn 风格 UI 基础件
│   │   ├── hooks/            # useQueueStatus / useAgentChat / useGifWorkflow / ...
│   │   ├── lib/              # 客户端工具、API 客户端、WebSocket、备份
│   │   │   ├── plugin-*.ts   # 插件 schema 求解、任务客户端、历史、上传
│   │   │   ├── slice-*.ts    # 切图几何/裁剪/矢量化/导出/AI 客户端
│   │   │   └── web-agent/    # 网页复刻 agent：虚拟文件系统、工具、主循环
│   │   ├── locales/          # 全站双语翻译包（zh-CN.json / en.json）
│   │   └── test/             # vitest 配置与用例
│   ├── public/               # PWA 图标、静态资源
│   ├── next.config.ts        # 静态导出 + next-pwa 配置
│   ├── package.json
│   └── vitest.config.ts
├── backend/
│   ├── server.js             # Node 服务（HTTP + WS + SQLite + 任务队列）
│   ├── plugin-runtime/       # 视频插件运行时：注册表、校验、模板、执行、素材、自检 CLI
│   ├── plugins/              # 已安装的供应商与视频插件（管理员放置）
│   │   ├── ccode/            # 内置全能力插件：Ccode API（含 locales/en.json）
│   │   └── orcarouter/       # 内置单文件供应商：OrcaRouter（含 locales/en.json）
│   ├── prompts.json          # 提示词广场内容
│   ├── blacklist.json        # 敏感词
│   ├── .env.example
│   └── package.json
├── docs/
│   ├── images/               # README 截图
│   └── plugins/              # 视频插件开发文档（含喂给 AI 的 LLM.md）
├── scripts/
│   ├── pack.js               # 打包：build + 汇总到 out.zip
│   └── generate-icons.js     # 生成 PWA 图标
├── package.json              # 根目录安装、构建和启动脚本
├── LICENSE                   # AGPL-3.0 许可证
└── README.md
```

> 生产构建会输出到 `frontend/out/`，由后端 `server.js` 静态托管。

---

</details>

<a id="deploy"></a>

## 部署指南

<details>
<summary><strong>🐳 Docker Compose 部署</strong></summary>

### 前置要求

- Docker 20.10+
- Docker Compose v2

### 快速启动

```bash
# 0. clone 仓库
git clone https://github.com/tianjiangqiji/nova-image-studio.git
cd nova-image-studio

# 1. 复制 Docker 专用环境变量到项目根目录（挂载为 /app/.env）
cp backend/.env.docker.example .env
# 按需编辑 .env（限流、广场密码等）

# 2. 复制配置文件到根目录（compose 会挂到容器内）
cp backend/blacklist.json blacklist.json
cp backend/prompts.json prompts.json
# 若仓库里没有这两份文件：touch blacklist.json prompts.json 后自行填写

# 3. 创建数据目录，并一步拉齐全部官方插件：
#    把插件仓库直接 clone 成 plugins/ 目录即可。宿主会静默跳过文件（README/LICENSE）
#    和 . 、 _ 开头的目录（.git、.github、_template-*），整个仓库原样使用无副作用。
mkdir -p data
git clone --depth 1 https://github.com/tianjiangqiji/nova-studio-plugins.git plugins
# 后续更新插件：cd plugins && git pull && docker compose restart

# 4. 启动服务
docker compose up -d

# 运行期最少需要：
# docker-compose.yml、.env、blacklist.json、prompts.json、data/、plugins/
```

访问 <http://localhost:3000>。

### 环境变量

通过根目录 `.env` 挂载到容器 `/app/.env` 注入（代码用 `process.cwd()/.env` 读取），无需修改镜像。

修改后：

- 限流 / 队列 / 广场模式等运行时配置：约 1 秒内自动生效
- `PORT` / `HOSTNAME` / `NODE_ENV` / 数据路径：需重建/重启容器使其生效（改了 `PORT` 时必须用 `up -d` 更新端口映射）

```bash
docker compose up -d
```

### 升级

拉取最新镜像并重建容器：

```bash
docker compose down
docker compose pull
docker compose up -d --force-recreate
```

### 数据持久化

`docker-compose.yml` 会挂载：

| 宿主机 | 容器内 | 用途 |
| --- | --- | --- |
| `./data` | `/app/backend/data` | 数据库 + 图片（含 WAL/SHM） |
| `./.env` | `/app/.env` | 环境变量 |
| `./blacklist.json` | `/app/backend/blacklist.json` | 敏感词 |
| `./prompts.json` | `/app/backend/prompts.json` | 提示词广场 |
| `./plugins` | `/app/backend/plugins` | 视频插件（覆盖镜像内置插件目录，改插件无需重建镜像） |

插件在进程启动时加载一次；在宿主机 `./plugins/` 里增删改插件后，重启容器生效，或访问 `/api/nova/plugins?reload=1` 免重启重扫。

`./data` 内实际文件（由 `NOVA_*` 路径决定）：

- `nova-tasks.sqlite`（及 `-wal` / `-shm`）— 任务数据库
- `nova-images/` — 生成的图片

</details>

<details>
<summary><strong>📦 本地部署（生产环境）</strong></summary>

### 环境要求

- **Node.js** 22.19+
- **npm**
- `better-sqlite3` 是原生依赖，**生产服务器必须本地 `npm ci --omit=dev`**，不要直接复制本机 `node_modules`

### 部署步骤

#### 1. 在构建机

```bash
npm ci
npm run build
```

产物 `frontend/out/` 已生成。

#### 2. 上传以下到生产服务器

```text
frontend/out/
backend/server.js
backend/package.json
backend/package-lock.json
backend/prompts.json
backend/blacklist.json
backend/.env          # 按生产环境调整（cwd=backend）
```

`backend/.env` 建议：

```env
NODE_ENV=production
NOVA_TASK_DB=./data/nova-tasks.sqlite
NOVA_IMAGE_DIR=./data/nova-images
```

#### 3. 在生产服务器

在项目根目录执行（`npm start` 会 `cd backend` 再启动）：

```bash
cd backend && npm ci --omit=dev   # 必须本地装 better-sqlite3 原生模块
cd ..
npm start                         # 等价于 cd backend && node server.js
```

服务会在 `backend/data/` 下自动创建数据库与图片目录。

#### 4. 进程托管

推荐 **PM2 / systemd / 平台自带进程管理**，确保：

- 进程工作目录最终在 `backend/`（与 `npm start` 一致），或绝对路径配置 `NOVA_TASK_DB` / `NOVA_IMAGE_DIR`
- 进程对 `backend/data/`（或你配置的路径）有读写权限
- 反向代理（Nginx / Caddy / 云网关）将域名转到 `http://127.0.0.1:3000`

#### 5. 一键打包

```bash
npm run go
```

生成根目录 `out.zip`，解压后即可按上面 1~3 步骤部署。

</details>

<details>
<summary><strong>💻 本地开发</strong></summary>

### 环境要求

- **Node.js** 22.19+
- **npm**

### 安装与运行

```bash
# 1. 克隆仓库
git clone https://github.com/tianjiangqiji/nova-image-studio.git
cd nova-image-studio

# 2. 安装根目录工具和前后端依赖
npm ci
npm run install:all

# 3. 复制后端环境变量（本地 cwd=backend，使用相对路径 ./data/...）
cp backend/.env.example backend/.env
# Windows: Copy-Item backend/.env.example backend/.env
# 确认 backend/.env 中：
#   NOVA_TASK_DB=./data/nova-tasks.sqlite
#   NOVA_IMAGE_DIR=./data/nova-images

# 4. 启动开发模式（等同于 build 后用 production 模式跑 server.js）
npm run dev
```

访问 <http://localhost:3000>。

本地数据落在 `backend/data/`（数据库 + `nova-images/`）。

> 首次启动时需要在 UI 的"设置"中至少完成一个图片模型和一个文本模型配置，并设置默认模型。所有前端配置均保存在浏览器 localStorage，可通过备份功能导出。

### 常用开发脚本

```bash
npm run dev:frontend   # 仅启动 Next.js dev server（HMR，不走静态导出）
npm run dev:backend    # 仅启动后端 server.js
npm run build          # 构建前端静态产物到 frontend/out/
npm start              # 直接跑后端 server.js
npm run lint           # 前端 ESLint
npm test               # 前端 Vitest watch
npm run test:run       # 前端 Vitest 单次
npm run go             # 打包：build + 汇总到根 out.zip
```

</details>

<details>
<summary><strong>🔨 Docker 镜像构建</strong></summary>

### 构建镜像

```bash
docker build -t nova-image-studio:latest .
```

### 推送到仓库

```bash
docker tag nova-image-studio:latest tianjiangqiji/nova-image-studio:latest

docker push tianjiangqiji/nova-image-studio:latest
```

</details>

---

<details>
<summary><strong>环境变量与 API 参考</strong></summary>

### 环境变量

| 场景 | 模板 | 复制到 | 数据路径（模板已写好） |
| --- | --- | --- | --- |
| 本地开发 / 本地生产 | `backend/.env.example` | `backend/.env` | `./data/nova-tasks.sqlite`、`./data/nova-images` |
| Docker Compose | `backend/.env.docker.example` | 项目根 `.env` | `backend/data/nova-tasks.sqlite`、`backend/data/nova-images` |

| 变量 | 必填 | 默认 | 说明 |
| --- | --- | --- | --- |
| `PORT` | 否 | `3000` | 监听端口 |
| `HOSTNAME` | 否 | `0.0.0.0` | 绑定地址，`localhost`/`127.0.0.1` 仅本机 |
| `NODE_ENV` | **是** | `production` | **必须为 `production`**，否则会走 Next dev 模式 |
| `NOVA_TASK_DB` | 否 | `./nova-tasks.sqlite` | SQLite 文件路径（相对 `process.cwd()`）；建议 `./data/...` 或 Docker 下 `backend/data/...` |
| `NOVA_IMAGE_DIR` | 否 | `./nova-images`（相对 `__dirname` 即 `backend/`） | 任务产物落盘目录；建议 `./data/nova-images` 或 Docker 下 `backend/data/nova-images` |
| `NOVA_TASK_CONCURRENCY` | 否 | `50` | 最大并发任务数（绝对上限 50） |
| `NOVA_TASK_TTL_HOURS` | 否 | `12` | 任务清理时间（小时），超过该时间后任务和图片将被删除 |
| `NOVA_MAX_QUEUE_SIZE` | 否 | `200` | 全局最大待处理任务数 |
| `NOVA_RATE_LIMIT_WINDOW_MS` | 否 | `60000` | 创建任务速率限制窗口，单位毫秒 |
| `NOVA_RATE_LIMIT_MAX_REQUESTS_PER_IP` | 否 | `20` | 单 IP 在一个窗口内最多创建多少个任务 |
| `NOVA_RATE_LIMIT_MAX_REQUESTS_PER_API_KEY` | 否 | `20` | 单 API Key 在一个窗口内最多创建多少个任务 |
| `NOVA_MAX_PENDING_TASKS_PER_IP` | 否 | `20` | 单 IP 最多同时拥有多少个待处理任务 |
| `NOVA_MAX_PENDING_TASKS_PER_API_KEY` | 否 | `10` | 单 API Key 最多同时拥有多少个待处理任务 |
| `NOVA_RATE_LIMIT_RETRY_AFTER_SECONDS` | 否 | `30` | 队列满/限流时响应头 `Retry-After` 秒数 |
| `PROMPT_GALLERY_MODE` | 否 | `2` | `1` 常驻 / `2` 私密密码（点七下标题） / `3` 关闭 |
| `PROMPT_GALLERY_PASSWORD` | 否 | 空 | 提示词广场私密模式密码；为空时私密模式可直接开启 |
| `NOVA_PLUGINS_DIR` | 否 | `backend/plugins` | 插件目录（管理员把内置供应商 / 视频插件放这里） |
| `NOVA_LOCK_PROVIDERS` | 否 | `false` | 设为 `true` 时锁定仅允许已安装插件声明的供应商与域名（热生效），禁止修改 URL 或新增外部站 |
| `NOVA_PLUGIN_MEDIA_DIR` | 否 | `backend/data/plugin-media` | 视频参考素材落盘目录 |
| `NOVA_PLUGIN_MEDIA_TTL_MS` | 否 | `86400000` | 未绑定任务的孤儿素材保留时长（毫秒） |
| `NOVA_MEDIA_MAX_IMAGE_BYTES` | 否 | `10485760` | 参考图片单文件上限 |
| `NOVA_MEDIA_MAX_VIDEO_BYTES` | 否 | `52428800` | 参考视频单文件上限 |
| `NOVA_MEDIA_MAX_AUDIO_BYTES` | 否 | `15728640` | 参考音频单文件上限 |
| `NOVA_PUBLIC_BASE_URL` | 视情况 | 按反代头推断 | 本服务的公网地址。上游要匿名拉取参考素材，**内网部署必须显式配置** |

> `.env` 修改后大部分运行时配置**实时生效**（任务并发、限流、队列容量、接单开关、广场模式、供应商锁定开关 `NOVA_LOCK_PROVIDERS`、素材体积上限），无需重启；`PORT`、`HOSTNAME`、`NODE_ENV`、`NOVA_TASK_DB`、`NOVA_IMAGE_DIR`、`NOVA_PLUGINS_DIR` 这类启动级配置仍需重启。

---

## 📡 API 速览

后端暴露在 `/api/nova/*` 路径下，前端在同源调用。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/nova/tasks` | 创建任务，返回 `{ taskId }`（202） |
| `GET` | `/api/nova/tasks/:id` | 查询任务状态与结果 |
| `POST` | `/api/nova/tasks/:id/ack` | 续期：把 TTL 延长 2 分钟 |
| `GET` | `/api/nova/queue-status` | 当前并发 / 排队 / 接收状态 |
| `GET` | `/api/nova/prompts` | 提示词广场内容 |
| `GET` | `/api/nova/blacklist` | 敏感词列表 |
| `GET` | `/api/nova/config` | 前端配置（如 `promptGalleryMode`） |
| `GET` | `/api/nova/images/:taskId/:index` | 任务产物图片 |
| `GET` | `/api/nova/plugins` | 已安装视频插件（`?reload=1` 重新扫描插件目录） |
| `POST` | `/api/nova/plugin-tasks` | 创建视频插件任务，返回 `{ taskId }`（202） |
| `GET` | `/api/nova/plugin-tasks/:id` | 查询插件任务（本机状态 + 上游状态 + 进度 + 产物） |
| `POST` | `/api/nova/plugin-tasks/:id/ack` | 续期：把 TTL 收到 2 分钟 |
| `POST` | `/api/nova/plugin-media?pluginId=&kind=` | 上传参考素材，返回公网 URL |
| `GET` | `/api/nova/plugin-media/:file` | 回读参考素材（匿名，供上游拉取） |
| `WS` | `/api/nova/ws` | 实时任务 / 队列订阅 |

### 任务状态

- `排队中`：等待调度
- `processing`：正在调用上游 API
- `completed`：成功，`result.images` 包含产物链接
- `failed`：失败，详见 `error`
- `expired`：超过 TTL

---

</details>

## 常见问题

**为什么生产环境不用 `next start`？**
项目使用 `output: 'export'`，构建产物是纯静态 `out/`。`server.js` 同时托管静态文件 + 任务 API，不再依赖 `next start`。

**只部署 `out/` 能用吗？**
UI 可以打开，但任务提交、Agent、历史同步全部依赖 `/api/nova/*`，必须运行 `server.js`。

**数据库需要单独备份吗？**
首次部署不需要，服务启动会自建。任务数据要保留就备份数据目录（本地 `backend/data/`，Docker 宿主机 `./data/`）里的 `nova-tasks.sqlite`（含 WAL/SHM）以及 `nova-images/`。重启后残留任务会被自动标记为失败并清理产物。

**如何临时停止接收新任务（不停服务）？**
编辑 `.env`：

```env
NOVA_ACCEPT_NEW_TASKS=false
```

保存即生效。等待在飞任务完成后即可重启升级。再次开启设为 `true` 或留空。

**任务多久会过期？**
默认创建后 12 小时（可通过 `NOVA_TASK_TTL_HOURS` 配置修改）；前端在拿到结果后会调用 `/ack` 续期 2 分钟，给下载留时间。超过 TTL 服务端删除数据库记录与产物图片。

---

## 🙏 致谢

本项目的无限画布工作区功能基于 [infinite-canvas](https://github.com/basketikun/infinite-canvas) 项目开发，感谢原作者 [basketikun](https://github.com/basketikun) 的开源贡献。

本项目的 UI设计模式（图片切图）功能参考 [image-to-slice](https://github.com/50kg/image-to-slice) 项目实现，感谢原作者 [50kg](https://github.com/50kg) 的开源贡献。原项目是 Figma 插件，本项目移植了其中与 Figma 无关的核心切图流程，并重写了 UI、模型配置与数据存储。

切图的本地 SVG 矢量化基于 [imagetracerjs](https://github.com/jankovicsandras/imagetracerjs)。

提示词广场直接从以下公开 GitHub 仓库实时拉取（使用原始直连链接，不经过私有代理；版权归各原作者所有，仅供学习与合法创作参考）：

- [unknowlei/nanobanana-website](https://github.com/unknowlei/nanobanana-website)
- [EvoLinkAI/awesome-gpt-image-2-API-and-Prompts](https://github.com/EvoLinkAI/awesome-gpt-image-2-API-and-Prompts)
- [ZeroLu/awesome-gpt-image](https://github.com/ZeroLu/awesome-gpt-image)
- [ImgEdify/Awesome-GPT4o-Image-Prompts](https://github.com/ImgEdify/Awesome-GPT4o-Image-Prompts)
- [YouMind-OpenLab/awesome-gpt-image-2](https://github.com/YouMind-OpenLab/awesome-gpt-image-2)
- [YouMind-OpenLab/awesome-nano-banana-pro-prompts](https://github.com/YouMind-OpenLab/awesome-nano-banana-pro-prompts)
- [davidwuw0811-boop/awesome-gpt-image2-prompts](https://github.com/davidwuw0811-boop/awesome-gpt-image2-prompts)
- [gpt-img-2/ai-nvzhuang-prompt-cookbook](https://github.com/gpt-img-2/ai-nvzhuang-prompt-cookbook)（AI 女装提示词库，含电商与新中式穿搭）
- [anhao/ai-pose-gallery-zh](https://github.com/anhao/ai-pose-gallery-zh)（原创角色卡与中文元数据整理；姿势、写实服装与人像参考原图版权归 **ギア (@giaaibusi)**）
- [wquguru/shisei](https://github.com/wquguru/shisei)（中国历代服装参考，CC0-1.0）
- [taki-ttt/charadb](https://github.com/taki-ttt/charadb)（二次元服装参考，原作者 **たき AI (@taki_auto)**）

感谢 [Linux.do](https://linux.do/) 社区的支持。

---

## ☕ 赞助支持
<div align="center">

如果这个项目对你有帮助，欢迎通过爱发电赞助支持，你的每一份鼓励都是持续更新的动力！

<br>
<br>

<a href="https://www.ifdian.net/a/skyjee">
  <img src="https://img.shields.io/badge/%E7%88%B1%E5%8F%91%E7%94%B5-%E8%B5%9E%E5%8A%A9%E4%BD%9C%E8%80%85-946ce6?style=for-the-badge&logo=data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0id2hpdGUiPjxwYXRoIGQ9Ik0xMiAyMS4zNWwtMS40NS0xLjMyQzUuNCAxNS4zNiAyIDEyLjI4IDIgOC41IDIgNS40MiA0LjQyIDMgNy41IDNjMS43NCAwIDMuNDEuODEgNC41IDIuMDlDMTMuMDkgMy44MSAxNC43NiAzIDE2LjUgMyAxOS41OCAzIDIyIDUuNDIgMjIgOC41YzAgMy43OC0zLjQgNi44Ni04LjU1IDExLjU0TDEyIDIxLjM1eiIvPjwvc3ZnPg==&logoColor=white" alt="爱发电赞助" />
</a>

<br>
<br>

</div>
---

## 📬 联系方式

邮箱：skyjee@linux.do

---
## Star History

<a href="https://www.star-history.com/?repos=tianjiangqiji%2Fnova-image-studio&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=tianjiangqiji/nova-image-studio&type=date&theme=dark&legend=top-left&sealed_token=clnQ7NRTys9PWagU6Le0AOcbLj0kNHUcrCk0dTvejD53SO6ybvgm9oM-vA_2nqtuAEZ8jAYMNbt_4MDg47CQ44bSyP0KLltIWPudfIDvMx_eJVk32XxnDw" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=tianjiangqiji/nova-image-studio&type=date&legend=top-left&sealed_token=clnQ7NRTys9PWagU6Le0AOcbLj0kNHUcrCk0dTvejD53SO6ybvgm9oM-vA_2nqtuAEZ8jAYMNbt_4MDg47CQ44bSyP0KLltIWPudfIDvMx_eJVk32XxnDw" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=tianjiangqiji/nova-image-studio&type=date&legend=top-left&sealed_token=clnQ7NRTys9PWagU6Le0AOcbLj0kNHUcrCk0dTvejD53SO6ybvgm9oM-vA_2nqtuAEZ8jAYMNbt_4MDg47CQ44bSyP0KLltIWPudfIDvMx_eJVk32XxnDw" />
 </picture>
</a>

---

## 📄 许可证

本项目采用 [GNU Affero General Public License v3.0](LICENSE)（AGPL-3.0）开源许可证。

这意味着：

- ✅ 你可以自由使用、修改和分发本软件
- ✅ 你可以将本软件用于商业用途
- ⚠️ 如果你修改了本软件并通过网络提供服务，你必须公开修改后的源代码
- ⚠️ 基于本软件的衍生作品必须使用相同的 AGPL-3.0 许可证

详细条款请参阅 [LICENSE](LICENSE) 文件。

---

<div align="center">

**[⬆ 回到顶部](#nova-studio)**

</div>
