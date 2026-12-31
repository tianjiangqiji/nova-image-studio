<div align="center">

<img src="frontend/public/icon-192.png" width="76" alt="Nova Studio">

# Nova Studio

**Turn an idea into a storyboard, a video, or a talking avatar.**

Self-hosted AI workspace · Your choice of models and providers · English and 简体中文 · Installable PWA

[![Nova Studio 5.0.0](https://img.shields.io/badge/Nova_Studio-5.0.0-16834c?style=flat-square)](package.json)
[![AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-303238?style=flat-square)](LICENSE)
[![Plugins](https://img.shields.io/badge/Plugins-Official_collection-7454e8?style=flat-square)](https://github.com/tianjiangqiji/nova-studio-plugins)

**English** · [简体中文](README.zh-CN.md)　｜　[Quick start](#start) · [Tour](#tour) · [Deployment](#deploy) · [Build a plugin](docs/plugins/)

![The Nova Studio 5.0 workspace with creation modes, recent projects and skills](docs/images/v5/home-en.png)

</div>

## Upgrading from 4.x

On your first visit to 5.0.0, choose **Try the new workspace** or **Return to Classic**. Switch anytime in **Settings → Workspace layout**. The browser remembers your choice. Both layouts use the same chats, assets, history, and model settings. Keep the same browser and site address, or export a backup before changing browsers, hosts, or ports.

| Goal | Where to start |
| --- | --- |
| Plan a sequence | Switch between Agent, Image, and Video in **Create**. Pick a skill, then fill in your product, setting, or style. |
| Make a talking avatar | Open **Avatar**, choose a portrait, and write a script or ask AI for a draft. Record, upload, or synthesize speech when the selected model supports it. |
| Resume a project | Search **All projects** for a chat, image, video, canvas, or avatar. Open a card to return to its workspace. |
| Reuse your work | Pick references from **Assets**, connect nodes in **Canvas**, or open **More** for UI design, reverse prompting, and GIFs. |

<a id="start"></a>

## Quick start

Run these commands in a fresh checkout with Node.js 22.19+ and npm. Skip the plugin checkout if you only need text and images.

```sh
npm ci
npm run install:all
git clone --depth 1 https://github.com/tianjiangqiji/nova-studio-plugins.git backend/plugins
npm run dev
```

Open <http://localhost:3000>. In **Settings**, add a provider and choose your default text and image models. Enter video credentials separately under **Plugins**. Avatars need a video plugin that accepts reference images. Audio-driven animation also requires an audio input. Speech synthesis has its own configuration.

Keep existing data volumes and plugin directories when upgrading. For containers, see [Docker Compose](#deploy).

<details>
<summary><strong>Plugin development and troubleshooting</strong></summary>

The plugin protocol guides are in Chinese.

| I want to… | Go here |
| --- | --- |
| **Write a video plugin** | **[docs/plugins/](docs/plugins/)** ← start here |
| Install a ready-made plugin | [nova-studio-plugins](https://github.com/tianjiangqiji/nova-studio-plugins) (official collection + template) |
| Get a working plugin in 10 minutes | [docs/plugins/quickstart.md](docs/plugins/quickstart.md) |
| Have an AI write the plugin for me | [docs/plugins/LLM.md](docs/plugins/LLM.md) (paste the whole file into your AI) |
| Look up a protocol field | [manifest](docs/plugins/manifest.md) · [ui.schema](docs/plugins/ui-schema.md) · [provider](docs/plugins/provider.md) |
| Debug a plugin that won't load / a failing task | [docs/plugins/errors.md](docs/plugins/errors.md) |
| Copy a known-good pattern | [docs/plugins/cookbook.md](docs/plugins/cookbook.md) |
| Understand the task lifecycle | [docs/plugins/lifecycle.md](docs/plugins/lifecycle.md) |
| Configure native GIF and SVG output | [GPT Image 2.6 guide](docs/2026-11-11-gpt-image-2.6-native-output.md) |

</details>

## ❤️ Sponsors & Supporters

> Want to appear here? [Open an issue to reach us](https://github.com/tianjiangqiji/nova-image-studio/issues)

<table width="100%">
  <tr>
    <td width="180" align="center" valign="middle">
      <a href="https://88api.net/register?aff=90gU" target="_blank" rel="noopener noreferrer"><img src="docs/images/88api-logo.jpg" alt="88API 聚合平台" width="160"></a>
    </td>
    <td valign="middle">
      An all-in-one multi-model API platform operated by a Hong Kong company, with unified text, image, speech and video APIs and high-quality DeepSeek compute.<br>
      <a href="https://88api.net" target="_blank" rel="noopener noreferrer">Website</a> · <a href="https://api.88api.net" target="_blank" rel="noopener noreferrer">API Base URL</a> · <a href="https://88api.net/register?aff=90gU" target="_blank" rel="noopener noreferrer"><b>Sign up for exclusive bonus credit →</b></a>
    </td>
  </tr>
  <tr>
    <td width="180" align="center" valign="middle">
      <a href="https://www.infistar.cc/register?aff=KB2QKELD&ref_source=link" target="_blank" rel="noopener noreferrer"><img src="docs/images/infistar-banner.png" alt="Nova Studio × Infistar 无限星河AI" width="160"></a>
    </td>
    <td valign="middle">
      <a href="https://www.infistar.cc/register?aff=KB2QKELD&ref_source=link" target="_blank" rel="noopener noreferrer"><b>Infistar 无限星河AI</b></a><br>
      One key for 200+ models across 16 brands, including Claude, GPT, Gemini, Grok and DeepSeek, with pricing as low as 1% of official rates and thousands of routes with automatic failover.<br>
      <a href="https://www.infistar.cc/register?aff=KB2QKELD&ref_source=link" target="_blank" rel="noopener noreferrer"><b>Nova Studio users get ¥5 free credit on registration →</b></a>
    </td>
  </tr>
  <tr>
    <td width="180" align="center" valign="middle">
      <a href="https://www.orcarouter.ai/ref/ref_e5d3f1237deee083dd71" target="_blank" rel="noopener noreferrer"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/orcarouter-logo-wide-dark.png"><img src="docs/images/orcarouter-logo-wide.png" alt="OrcaRouter · 200+ models, one API key" width="160"></picture></a>
    </td>
    <td valign="middle">
      A multi-model API gateway with 200+ models, intelligent routing, free model pools and OpenAI-compatible access. Register through the referral link to support continued project maintenance.<br>
      <a href="https://www.orcarouter.ai/models" target="_blank" rel="noopener noreferrer">Model Catalog</a> · <a href="https://www.orcarouter.ai/ref/ref_e5d3f1237deee083dd71" target="_blank" rel="noopener noreferrer"><b>Referral sign-up / Get a Key →</b></a>
    </td>
  </tr>
  <tr>
    <td colspan="2"><hr></td>
  </tr>
  <tr>
    <td width="180" align="center" valign="middle">
      <a href="https://mozhenzhen.com/go/nova-image-studio" target="_blank" rel="noopener noreferrer"><img src="docs/images/mozhenzhen-logo.png" alt="Mozhenzhen 模真真 · Channel Ratings" width="160"></a>
    </td>
    <td valign="middle">
      Partner Pick · Mozhenzhen — before you buy AI, check price, authenticity and reviews: 2000+ models · 350K+ channels compared, 5000+ relays verified, 1200+ sellers ranked, free credit updated daily. Always free and data-driven; Mozhenzhen sells no AI service.<br>
      <a href="https://mozhenzhen.com/go/nova-image-studio" target="_blank" rel="noopener noreferrer"><b>Check before you buy →</b></a>
    </td>
  </tr>
</table>

---

<a id="tour"></a>

## Workspace tour

| Image creation | Plugin-powered video |
|:---:|:---:|
| ![Image workspace](docs/images/v5/image-en.png) | ![Video workspace](docs/images/v5/video-en.png) |
| **Talking avatars** | **All projects** |
| ![Avatar workspace](docs/images/v5/avatar-en.png) | ![Browse projects by type](docs/images/v5/projects-en.png) |
| **Canvas Agent** | **Plugins** |
| ![A storyboard with four image nodes and Canvas Agent](docs/images/v5/canvas-editor-en.png) | ![Provider and plugin settings](docs/images/v5/plugins-en.png) |

<details>
<summary><strong>Welcome screen, Classic layout, saved projects, and mobile</strong></summary>

| Choose a layout | Classic |
|:---:|:---:|
| ![Welcome screen](docs/images/v5/welcome-en.png) | ![Classic workspace](docs/images/v5/classic-en.png) |
| **Reuse image settings** | **Recent canvases** |
| ![Image preview and prompt](docs/images/v5/image-stage-en.png) | ![Canvas project library](docs/images/v5/canvas-en.png) |

<p align="center"><img src="docs/images/v5/mobile-en.png" width="320" alt="Nova Studio on mobile"></p>

</details>

<details>
<summary><strong>Classic examples · UI design, Agent, GIFs, and assets</strong></summary>

### UI design mode (image slicing + web reproduction)

Starting from one UI mockup: AI auto-slices it → you adjust in the slice editor → a multi-turn agent reproduces the page → export the full design package.

| ① Source mockup | ② Import and slice | ③ Auto-slice + manual fixes | ④ Start web reproduction |
|:---:|:---:|:---:|:---:|
| ![source](docs/images/待复刻原图.png) | ![import](docs/images/导入并开始拆图.png) | ![adjust](docs/images/完成自动拆图并手动调整或拆图.png) | ![reproduce](docs/images/开始生成网页复刻.png) |

| ⑤ Agent edits the copy | ⑥ Multi-turn refinement | ⑦ Export as ZIP | ⑧ Final result |
|:---:|:---:|:---:|:---:|
| ![agent edit](docs/images/agent修改复刻.png) | ![multi-turn](docs/images/多轮完成修改.png) | ![export](docs/images/导出为压缩包.png) | ![result](docs/images/实物展示.png) |

### Agent mode

| Ask | Generate |
|:---:|:---:|
| ![ask](docs/images/Agent模式询问.png) | ![generate](docs/images/Agent模式生成.png) |

### GIF generation

| Generate | Fine-tune |
|:---:|:---:|
| ![generate](docs/images/GIF生成.png) | ![fine-tune](docs/images/GIF微调.png) |

### Infinite canvas

| Preview | Edit |
|:---:|:---:|
| ![preview](docs/images/无限画布预览.png) | ![edit](docs/images/无限画布编辑.png) |

### Other features

| Reverse prompt | Prompt gallery | My assets | Settings |
|:---:|:---:|:---:|:---:|
| ![reverse prompt](docs/images/反推提示词.png) | ![gallery](docs/images/提示词广场.png) | ![assets](docs/images/我的素材.png) | ![settings](docs/images/设置.png) |

---

</details>

## Workspace and plugins

<details>
<summary><strong>Features, plugin customization, and project layout</strong></summary>

### Working modes

| Mode | Entry point | Summary |
| --- | --- | --- |
| 🎨 Text to image | `ImageGenerationWorkbench` | Generate multiple images in parallel from a text prompt |
| 🖼️ Image to image | `ImageGenerationWorkbench` | Upload references to edit, convert, or restyle images |
| 🤖 Agent | `AgentChatWorkspace` | Conversational entry for image proposals, SVG and pixel art (static or animated), GIFs, reverse prompts, prompt gallery, video and assets. Drawing has live previews and export, other workflows reuse the original workbenches and confirmation dialogs, and canvas/slicing open their full editors with a return to the conversation. Choose a configured text model and its supported reasoning levels, with context compaction |
| ✂️ UI design mode | `SliceWorkspace` | UI mockup → slice assets → web reproduction (wide screens only, see below) |
| 🔍 Reverse prompt | `ReversePromptForm` | Upload an image and stream back a prompt (any configured text model) |
| 🎬 GIF generation | `GifGenerationWorkspace` | Multi-frame generation + grid assembly, GIF encoded in-browser (`gifenc`) |
| 🎥 Video workbench | `PluginWorkbench` | Powered by **video plugins**; the host ships no upstream protocol (see below) |
| Talking avatars | `DigitalHumanWorkspace` | Manage portraits, draft a script, record or synthesize speech, and submit a video job through a compatible plugin |
| Infinite canvas | `CanvasWorkspace` | Arrange text, images, and video, or ask Canvas Agent to create, connect, and lay out nodes |

When you ask Agent about a video, the browser samples up to eight frames per clip for a vision model to analyze. This feature does not transcribe audio.

### Video workbench & built-in providers (plugin-based)

The host handles queues, history, uploads, and forms. Plugins declare provider protocols, models, parameters, and sponsor information. Text and image providers can ship a single `manifest.json`. Video plugins can use a JavaScript driver or a declarative three-file configuration.

- **Installation**: an admin drops the plugin directory into `backend/plugins/`, then restarts the backend (or clicks "Reload" in Settings)
- **Provider credentials** belong in **Settings → Providers** for text and image models. Plugins that support `video` also have a separate video API key field in **Settings → Plugins**.
- **Egress must be declared**: any host outside `permissions.hosts`, plus every private/loopback address, is refused
- **Credentials & URL lock**: API keys are stored locally in the user's browser; whenever `credential.defaultBaseUrl` is set, **Base URL editing is disabled by default** unless `manifest.json` opts in with `baseUrlEditable: true` (or locked globally via `NOVA_LOCK_PROVIDERS=true`)
- **The settings page is read-only**: it lists what is installed and why a pack failed to load; installing and removing plugins requires server access
- **Examples** include [Ccode](https://github.com/tianjiangqiji/nova-studio-plugins/tree/main/ccode) for text, image, and video, and [OrcaRouter](https://github.com/tianjiangqiji/nova-studio-plugins/tree/main/orcarouter) for a single-file provider.
- **Result URLs pass through untouched**: no domain rewriting, the video link is exactly what the upstream returned

#### Customizing built-in providers & plugins (`manifest.json`)

Inside `backend/plugins/<id>/manifest.json`, you can customize both UI cards in Model Settings, Base URL editability, and `/v1/models` classification:

1. **Top "Built-in Providers" selection card (`内置供应商`)**:
   - `name`: card title (top-left)
   - `sponsor.badge`: pill badge (top-right, e.g. `"Official"`, `"Sponsor"`)
   - `description`: concise summary (clamped to 2 lines)
   - `capabilities`: capability pills at the bottom-left (`["text", "image", "video"]`)
2. **Bottom sponsor intro banner (when selected, driven by `manifest.sponsor`)**:
   - `name` + `sponsor.badge`: banner title & badge (plus automatic Video Key tab hint if `"video"` is in `capabilities`)
   - `sponsor.links`: top-right links (`[{ "label": "Console", "url": "https://..." }]`)
   - `sponsor.summary`: main multi-line summary paragraph
   - `sponsor.highlights`: bullet points (`string[]`)
   - `sponsor.perks`: highlighted bottom bar, accepting a plain string or `{ "title", "description", "code", "url" }`
3. **Base URL edit permission (locked by default)**:
   - When `credential.defaultBaseUrl` is configured, `credential.baseUrlEditable` **defaults to `false`** (read-only in both Model & Plugin settings; backend rejects tampered URLs on save and video submission)
   - Set `"baseUrlEditable": true` inside `manifest.credential` only if alternate/mirror URLs should be user-editable, and declare all permitted hostnames in `permissions.hosts`
   - Setting `NOVA_LOCK_PROVIDERS=true` in `backend/.env` locks all provider URLs globally and disables adding external custom providers
4. **Preset models & `/v1/models` auto-classification (`manifest.provider`)**:
   - `provider.defaultKind` (`openai-compatible` / `google-gemini` / `anthropic`) and `provider.listProtocol` (`openai` / `google` / `anthropic`)
   - `provider.presetModels`: text/image models populated automatically when picking the built-in provider
   - `provider.modelRules`: regex rules (`match`) applied during `/v1/models` sync to assign `uses`, protocol, `maxRefImages`, `maxOutputSize`, or `ignore: true`
5. **Per-plugin translations (`locales/<locale>.json`)**:
   - Place translation files inside each plugin folder at `backend/plugins/<id>/locales/<locale>.json` (e.g., `en.json`, `zh-CN.json`) rather than modifying host dictionaries; see [docs/plugins/manifest.md](docs/plugins/manifest.md#插件多语言localeslocalejson)
   - Supports `name`, `description`, `credential.label`, `sponsor`, `provider.presetModels`, `models`, and `uiSchema` (`modelSelector` facets/options, fields, and prompt presets); missing keys fall back to `manifest.json` / `ui.schema.json`
   - See the English language files for [Ccode](https://github.com/tianjiangqiji/nova-studio-plugins/blob/main/ccode/locales/en.json) and [OrcaRouter](https://github.com/tianjiangqiji/nova-studio-plugins/blob/main/orcarouter/locales/en.json).
6. **Local verification**: run `npm run plugins:verify <id>` under `backend/` (validates schemas, `locales/*.json`, and offline `fixtures/` without an API key)

📦 **Official plugin collection: [nova-studio-plugins](https://github.com/tianjiangqiji/nova-studio-plugins)**
— includes the single-file [`_template-provider/`](https://github.com/tianjiangqiji/nova-studio-plugins/tree/main/_template-provider) and video template `_template-video/`, and can be cloned straight into `backend/plugins/`:

```bash
git clone https://github.com/tianjiangqiji/nova-studio-plugins.git backend/plugins
```

👉 **Writing your own plugin (or having an AI write it): [docs/plugins/](docs/plugins/)**
(paste [docs/plugins/LLM.md](docs/plugins/LLM.md) into your AI verbatim)

### UI design mode (image slicing + web reproduction)

Break a flat UI mockup into reusable slice assets, then reproduce it as a previewable web page. **Wide-screen only** — narrow screens show a hint to switch.

- **AI slicing**: a vision model proposes slices and background candidates; you tick them off in a confirmation dialog before anything is stored. A JSON parse failure triggers one automatic image-free repair retry
- **Slice editor**: zoom/pan, drag-to-create, rubber-band multi-select, 8-way resize, per-corner radius, snapping, context menu, full undo/redo (50 steps) and keyboard shortcuts
- **Three view modes**: original (source + outlines) / knockout (post-cutout result, generated locally at no cost) / slices only (checkerboard)
- **Four asset operations**: algorithmic transparency, AI transparency, algorithmic SVG vectorization (`imagetracerjs`), AI SVG redraw. All four are independently revertible and never overwrite each other; algorithmic ones support batches, AI ones fire one at a time (so a single click can't rack up charges)
- **Background fill**: adjust the blue box (background extent) and red box (removal region) in the confirmation dialog, then call masked image editing to fill in what the foreground covered; produces both a "local composite" and an "AI original" for you to choose from
- **Web reproduction**: a multi-turn AI agent producing exactly three files (`index.html` / `styles.css` / `script.js`) plus a read-only `assets/`. The agent edits by line via `read_file` / `edit_file`, previews live in an iframe, and context usage is taken from the API's reported `input_tokens` (warn at 140K, refuse at 175K)
- **Export**: slice package ZIP (PNG + optional SVG + manifest) or a full design package (source image, workspace metadata and the `web/` files), and workspaces can be restored from an export
- **Storage**: workspaces and images live in IndexedDB (`nova-slice-db`) and are covered by one-click backup/restore

> ⚠️ "AI fill" (brush-mask inpainting) is not in this release. Its request pipeline is shared with background fill and works, but a render-ordering defect in the editor component needs fixing first.

> Image-editing features (AI transparency, background fill) need an **OpenAI-protocol** image model: they rely on `/v1/images/edits` with a `mask`, which the Gemini and Grok protocols have no equivalent for, so those models don't appear in the slice page's model picker.

### Prompt gallery

`PROMPT_GALLERY_MODE` has three settings:

- `1` always on: the tab is always visible
- `2` private: password required (from the backend env var `PROMPT_GALLERY_PASSWORD`)
- `3` off: hidden entirely

Content is maintained in `backend/prompts.json`, with profanity filtering via `backend/blacklist.json`.

### Model system

Nova Studio is built around **user-defined models**:

- **Per-model configuration**: every image and text model stores its own protocol, display name, model ID, API key and base URL
- For MiniMax H3 text-to-image, add an image model in Settings with the compatible image protocol, a MiniMax API key, and the regional base URL (`https://api.minimax.io` or `https://api.minimax.cn`). Enter `MiniMax-H3-Image` or `MiniMax-H3-Image-Highspeed` as the model ID.
- For ImagineArt text-to-image, pick the ImagineArt 2.0 preset (or add an image model with the compatible image protocol, an ImagineArt API key, and base URL `https://api.imagine.art`). `imagineart-2.0`, `imagineart-1.5-pro`, and `imagineart-1.5` work; generation is submit-and-poll, and reference-image editing is not wired up yet.
- **Image models**: add, edit and delete freely; set protocol, display name, model ID, max reference images and max resolution
- **Image 2 extra parameters**: shown for OpenAI image models only — transparent background, quality and style controls are on by default and can be turned off
- **Text models**: freely extensible, compatible with Gemini and OpenAI Responses
- **Default models**: set a separate default for text-to-image, image-to-image, reverse prompt, Agent, AI slicing, web reproduction and slice image editing
- **Four text protocols**: OpenAI Responses / OpenAI Chat Completions / Anthropic Messages / Google Gemini, all with multi-turn tool calling (the web-reproduction agent depends on it), all forwarded through `/api/nova/proxy/text`

### Task system

- Submissions are queued and processed concurrently server-side (default cap 50, tune with `NOVA_TASK_CONCURRENCY`)
- The browser receives task/queue updates over **WebSocket**, reconnects automatically, and falls back to **HTTP polling** (30s interval) after 5 failures
- Results are written to disk (default `backend/data/nova-images/`, configurable via `NOVA_IMAGE_DIR`) and served directly at `/api/nova/images/:taskId/:index`
- Tasks have a 12-hour TTL (`NOVA_TASK_TTL_HOURS`), cleaned up automatically every 5 minutes
- On restart, leftover "processing" tasks are marked failed and their artifacts deleted, so no ghost tasks linger

### Experience & engineering

- **Bilingual UI (English / 简体中文)**: auto-detects browser/system language (`zh*` → `zh-CN`, others → `en`) when unset; 1-click toggle right in the header / sidebar without opening Settings; dedicated dictionaries in `frontend/src/locales/` (`zh-CN.json` / `en.json`)
- PWA (`next-pwa`), installable to the desktop
- Adaptive UI across desktop, tablet and mobile
- Dark / light theme toggle
- Wide / narrow adaptive layout (vertical tabs on the left, content on the right)
- Persistent task history (IndexedDB / localStorage)
- One-click backup / restore (`JSZip` over localStorage + IndexedDB; incompatible legacy config is skipped and the rest still restores)
- Lazy-loaded history images (`@tanstack/react-virtual`)
- Toast notifications and confirmation dialogs

---

### Project layout

```text
nova-image-studio/
├── frontend/                 # Next.js frontend (React 19 + TS)
│   ├── src/
│   │   ├── app/              # root layout.tsx / page.tsx
│   │   ├── components/       # feature components + shadcn/ui primitives
│   │   │   ├── workspace/    # main shell, tabs, header, results pane
│   │   │   ├── agent/        # Agent mode
│   │   │   ├── plugin/       # video plugin host: schema form, media slots, history, progress
│   │   │   ├── settings/     # settings sections (plugin list and credentials)
│   │   │   ├── slice/        # UI design mode: slice editor, asset panel, web reproduction
│   │   │   └── ui/           # shadcn-style primitives
│   │   ├── hooks/            # useQueueStatus / useAgentChat / useGifWorkflow / ...
│   │   ├── lib/              # client utils, API clients, WebSocket, backup
│   │   │   ├── plugin-*.ts   # plugin schema solver, task client, history, upload
│   │   │   ├── slice-*.ts    # slice geometry/crop/vectorize/export/AI clients
│   │   │   └── web-agent/    # web reproduction agent: virtual FS, tools, main loop
│   │   ├── locales/          # host bilingual dictionaries (zh-CN.json, en.json)
│   │   └── test/             # vitest config and cases
│   ├── public/               # PWA icons, static assets
│   ├── next.config.ts        # static export + next-pwa config
│   ├── package.json
│   └── vitest.config.ts
├── backend/
│   ├── server.js             # Node service (HTTP + WS + SQLite + task queue)
│   ├── cdp.js                # browser CDP tools (connect to local Chrome debug port)
│   ├── taobao-extract.js     # Taobao/Tmall product-page extractor
│   ├── plugin-runtime/       # video plugin runtime: registry, validation, templates, executor, media, verify CLI
│   ├── plugins/              # installed provider & video plugins (placed by an admin)
│   │   ├── ccode/            # built-in provider + video plugin: Ccode API (with locales/en.json)
│   │   └── orcarouter/       # built-in provider plugin: OrcaRouter (with locales/en.json)
│   ├── prompts.json          # prompt gallery content
│   ├── blacklist.json        # blocked words
│   ├── .env.example
│   └── package.json
├── desktop/                  # Electron desktop shell (Windows / macOS)
├── docs/
│   ├── images/               # README screenshots
│   └── plugins/              # video plugin docs (including LLM.md for AI consumption)
├── scripts/
│   ├── pack.js               # packaging: build + collect into out.zip
│   └── generate-icons.js     # generate PWA icons
├── package.json              # Install, build, and start scripts
├── LICENSE                   # AGPL-3.0
└── README.md
```

> Production builds land in `frontend/out/` and are served statically by `server.js`.

---

</details>

<details>
<summary><strong>Desktop app and browser integration</strong></summary>

### Desktop (Windows / macOS)

The desktop build packs frontend, backend and the Electron shell into a single installer. No separate Node.js setup is required.

- **Install**: download the platform package from Releases (macOS Apple Silicon `.zip`, Windows `.exe`).

  > ⚠️ Packages are unsigned: on macOS first-open via Finder **right-click → Open**; on Windows choose **Run anyway** at SmartScreen.

- **Build from source**:

  ```bash
  npm install                 # root deps (electron / electron-builder)
  npm run install:all         # frontend + backend deps
  npm run electron:dist:win   # Windows installer
  npm run electron:dist:mac   # macOS Apple Silicon zip (arm64)
  ```

  Artifacts land in `release/`.

- **Data**: SQLite and generated images live in the OS userData directory. Reinstalling the app does not wipe them.
- **Desktop-only**: one-click debug browser launch and browser CDP tools (see below).

---

## 🌐 Browser CDP

Chrome DevTools Protocol talks to a local debug port (default 9222; Agent can switch to 9224). With the Agent "browser" switch on, it can open/list tabs and read page text. For Taobao/Tmall product pages, `browser_read_taobao` extracts title, price, shop, SKU, main images and detail images.

CDP only binds `127.0.0.1` and only reads tabs you opened.

---

</details>

<a id="deploy"></a>

## Deployment

<details>
<summary><strong>🐳 Docker Compose</strong></summary>

### Requirements

- Docker 20.10+
- Docker Compose v2

### Quick start

```bash
# 0. clone the repo
git clone https://github.com/tianjiangqiji/nova-image-studio.git
cd nova-image-studio

# 1. copy the Docker env template to the project root (mounted as /app/.env)
cp backend/.env.docker.example .env
# edit .env as needed (rate limits, gallery password, ...)

# 2. copy the config files to the root (compose mounts them into the container)
cp backend/blacklist.json blacklist.json
cp backend/prompts.json prompts.json
# if the repo has neither: touch blacklist.json prompts.json and fill them in

# 3. create the data directory and fetch the plugin packs in one step:
#    clone the plugins repo directly AS the plugins/ directory. The host
#    silently skips files (README/LICENSE) and dirs starting with . or _
#    (.git, .github, _template-*), so the whole repo is safe to use as-is.
mkdir -p data
git clone --depth 1 https://github.com/tianjiangqiji/nova-studio-plugins.git plugins
# later updates: cd plugins && git pull && docker compose restart

# 4. start
docker compose up -d

# At runtime you need only:
# docker-compose.yml, .env, blacklist.json, prompts.json, data/, plugins/
```

Open <http://localhost:3000>.

### Environment variables

Injected by mounting the root `.env` at `/app/.env` (the code reads `process.cwd()/.env`), so the image never needs rebuilding.

After editing:

- Runtime config (rate limits, queue, gallery mode, …) takes effect within about a second
- `PORT` / `HOSTNAME` / `NODE_ENV` / data paths require recreating/restarting the container (use `up -d` when changing `PORT` so port mappings update)

```bash
docker compose up -d
```

### Upgrading

```bash
docker compose down
docker compose pull
docker compose up -d --force-recreate
```

### Persistence

`docker-compose.yml` mounts:

| Host | Container | Purpose |
| --- | --- | --- |
| `./data` | `/app/backend/data` | database + images (including WAL/SHM) |
| `./.env` | `/app/.env` | environment variables |
| `./blacklist.json` | `/app/backend/blacklist.json` | blocked words |
| `./prompts.json` | `/app/backend/prompts.json` | prompt gallery |
| `./plugins` | `/app/backend/plugins` | video plugins (shadows the in-image dir; edit plugins without rebuilding the image) |

Plugins are loaded once at process startup; after adding/removing/editing plugins in the host `./plugins/`, restart the container, or hit `/api/nova/plugins?reload=1` to rescan without a restart.

What actually ends up in `./data` (determined by the `NOVA_*` paths):

- `nova-tasks.sqlite` (plus `-wal` / `-shm`) — task database
- `nova-images/` — generated images

</details>

<details>
<summary><strong>📦 Bare-metal deployment (production)</strong></summary>

### Requirements

- **Node.js** 22.19+
- **npm**
- `better-sqlite3` is a native dependency — the production server **must** run `npm ci --omit=dev` locally; do not copy `node_modules` from your dev machine

### Steps

#### 1. On the build machine

```bash
npm ci
npm run build
```

This produces `frontend/out/`.

#### 2. Upload to the production server

```text
frontend/out/
backend/server.js
backend/package.json
backend/package-lock.json
backend/prompts.json
backend/blacklist.json
backend/.env          # adjusted for production (cwd=backend)
```

Recommended `backend/.env`:

```env
NODE_ENV=production
NOVA_TASK_DB=./data/nova-tasks.sqlite
NOVA_IMAGE_DIR=./data/nova-images
```

#### 3. On the production server

Run from the project root (`npm start` does `cd backend` for you):

```bash
cd backend && npm ci --omit=dev   # better-sqlite3 must be built locally
cd ..
npm start                         # equivalent to cd backend && node server.js
```

The service creates the database and image directories under `backend/data/` on first run.

#### 4. Process supervision

Use **PM2 / systemd / your platform's process manager**, making sure that:

- The working directory ends up at `backend/` (matching `npm start`), or configure `NOVA_TASK_DB` / `NOVA_IMAGE_DIR` with absolute paths
- The process can read and write `backend/data/` (or wherever you pointed it)
- Your reverse proxy (Nginx / Caddy / cloud gateway) forwards the domain to `http://127.0.0.1:3000`

#### 5. One-shot packaging

```bash
npm run go
```

Produces `out.zip` in the root; unzip it and follow steps 1–3 above.

</details>

<details>
<summary><strong>💻 Local development</strong></summary>

### Requirements

- **Node.js** 22.19+
- **npm**

### Install and run

```bash
# 1. clone
git clone https://github.com/tianjiangqiji/nova-image-studio.git
cd nova-image-studio

# 2. install the root tools and both applications
npm ci
npm run install:all

# 3. copy the backend env file (locally cwd=backend, so paths are ./data/...)
cp backend/.env.example backend/.env
# Windows: Copy-Item backend/.env.example backend/.env
# check that backend/.env has:
#   NOVA_TASK_DB=./data/nova-tasks.sqlite
#   NOVA_IMAGE_DIR=./data/nova-images

# 4. start dev mode (builds, then runs server.js in production mode)
npm run dev
```

Open <http://localhost:3000>. Local data lands in `backend/data/` (database + `nova-images/`).

> On first launch you need to configure at least one image model and one text model in Settings, and pick defaults. All client configuration is stored in the browser's localStorage and can be exported via the backup feature.

### Common scripts

```bash
npm run dev:frontend   # Next.js dev server only (HMR, no static export)
npm run dev:backend    # backend server.js only
npm run build          # build the frontend into frontend/out/
npm start              # run the backend directly
npm run lint           # frontend ESLint
npm test               # frontend Vitest (watch)
npm run test:run       # frontend Vitest (single run)
npm run go             # package: build + collect into out.zip
```

Backend-side checks:

```bash
cd backend
npm test                  # backend unit tests (includes plugin runtime)
npm run plugins:verify    # validate installed plugins + run their fixtures
```

</details>

<details>
<summary><strong>🔨 Building the Docker image</strong></summary>

```bash
docker build -t nova-image-studio:latest .

docker tag nova-image-studio:latest tianjiangqiji/nova-image-studio:latest
docker push tianjiangqiji/nova-image-studio:latest
```

</details>

---

<details>
<summary><strong>Environment variables and API reference</strong></summary>

### Environment variables

| Scenario | Template | Copy to | Data paths (already set in the template) |
| --- | --- | --- | --- |
| Local dev / bare-metal production | `backend/.env.example` | `backend/.env` | `./data/nova-tasks.sqlite`, `./data/nova-images` |
| Docker Compose | `backend/.env.docker.example` | root `.env` | `backend/data/nova-tasks.sqlite`, `backend/data/nova-images` |

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `PORT` | no | `3000` | Listen port |
| `HOSTNAME` | no | `0.0.0.0` | Bind address; `localhost`/`127.0.0.1` means local-only |
| `NODE_ENV` | **yes** | `production` | **Must be `production`**, otherwise Next dev mode kicks in |
| `NOVA_TASK_DB` | no | `./nova-tasks.sqlite` | SQLite path (relative to `process.cwd()`); prefer `./data/...`, or `backend/data/...` under Docker |
| `NOVA_IMAGE_DIR` | no | `./nova-images` (relative to `__dirname`, i.e. `backend/`) | Where task artifacts are written; prefer `./data/nova-images`, or `backend/data/nova-images` under Docker |
| `NOVA_TASK_CONCURRENCY` | no | `50` | Max concurrent tasks (hard ceiling 50) |
| `NOVA_TASK_TTL_HOURS` | no | `12` | Task lifetime in hours; tasks and images are deleted after this |
| `NOVA_MAX_QUEUE_SIZE` | no | `200` | Global cap on pending tasks |
| `NOVA_RATE_LIMIT_WINDOW_MS` | no | `60000` | Rate-limit window for task creation, in ms |
| `NOVA_RATE_LIMIT_MAX_REQUESTS_PER_IP` | no | `20` | Max tasks one IP may create per window |
| `NOVA_RATE_LIMIT_MAX_REQUESTS_PER_API_KEY` | no | `20` | Max tasks one API key may create per window |
| `NOVA_MAX_PENDING_TASKS_PER_IP` | no | `20` | Max simultaneous pending tasks per IP |
| `NOVA_MAX_PENDING_TASKS_PER_API_KEY` | no | `10` | Max simultaneous pending tasks per API key |
| `NOVA_RATE_LIMIT_RETRY_AFTER_SECONDS` | no | `30` | `Retry-After` seconds when the queue is full or rate-limited |
| `PROMPT_GALLERY_MODE` | no | `2` | `1` always on / `2` private password (tap the title 7×) / `3` off |
| `PROMPT_GALLERY_PASSWORD` | no | empty | Password for private mode; empty means private mode opens directly |
| `NOVA_PLUGINS_DIR` | no | `backend/plugins` | Plugin directory (where an admin drops built-in provider / video plugins) |
| `NOVA_LOCK_PROVIDERS` | no | `false` | When `true`, locks providers strictly to installed plugins (hot-reloaded) and blocks editing Base URLs or adding external custom URLs |
| `NOVA_PLUGIN_MEDIA_DIR` | no | `backend/data/plugin-media` | Where uploaded reference media is stored |
| `NOVA_PLUGIN_MEDIA_TTL_MS` | no | `86400000` | How long orphaned media (not bound to a task) is kept, in ms |
| `NOVA_MEDIA_MAX_IMAGE_BYTES` | no | `10485760` | Per-file limit for reference images |
| `NOVA_MEDIA_MAX_VIDEO_BYTES` | no | `52428800` | Per-file limit for reference videos |
| `NOVA_MEDIA_MAX_AUDIO_BYTES` | no | `15728640` | Per-file limit for reference audio |
| `NOVA_PUBLIC_BASE_URL` | situational | inferred from proxy headers | This service's public address. Upstreams fetch reference media anonymously, so **an internal-only deployment must set this explicitly** |
| `NOVA_CDP_ENABLED` | no | `false` | Browser CDP master switch; `false` makes `/api/nova/cdp/*` return 404 (restart) |
| `NOVA_CDP_HOST` | no | `127.0.0.1` | Local Chrome debug host (hot) |
| `NOVA_CDP_PORT` | no | `9222` | Local Chrome debug port (hot; Agent can change it) |
| `NOVA_CDP_TIMEOUT_MS` | no | `20000` | CDP request timeout in ms (hot) |
| `NOVA_CDP_LAUNCH_ENABLED` | no | `true` | Allow launching a debug browser from the app (hot; desktop/local) |
| `NOVA_CDP_EVAL_ENABLED` | no | `false` | Allow `/api/nova/cdp/evaluate` to run arbitrary JS (hot; off by default) |
| `NOVA_CDP_DIR` | no | sibling `cdp-products` | Product-asset dump directory (restart) |
| `NOVA_CHROME_PATH` | no | empty | Override Chrome executable path (restart) |

> Most runtime settings take effect **immediately** after editing `.env` (concurrency, rate limits, queue size, accepting-new-tasks switch, gallery mode, `NOVA_LOCK_PROVIDERS`, media size limits). Startup-level settings — `PORT`, `HOSTNAME`, `NODE_ENV`, `NOVA_TASK_DB`, `NOVA_IMAGE_DIR`, `NOVA_PLUGINS_DIR` — still need a restart.

---

## 📡 API at a glance

The backend lives under `/api/nova/*`; the frontend calls it same-origin.

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/nova/tasks` | Create a task, returns `{ taskId }` (202) |
| `GET` | `/api/nova/tasks/:id` | Task status and result |
| `POST` | `/api/nova/tasks/:id/ack` | Renew: extend the TTL by 2 minutes |
| `GET` | `/api/nova/queue-status` | Current concurrency / queue / accepting state |
| `GET` | `/api/nova/prompts` | Prompt gallery content |
| `GET` | `/api/nova/blacklist` | Blocked-word list |
| `GET` | `/api/nova/config` | Frontend config (e.g. `promptGalleryMode`) |
| `GET` | `/api/nova/images/:taskId/:index` | Task artifact image |
| `GET` | `/api/nova/plugins` | Installed video plugins (`?reload=1` rescans the directory) |
| `POST` | `/api/nova/plugin-tasks` | Create a video plugin task, returns `{ taskId }` (202) |
| `GET` | `/api/nova/plugin-tasks/:id` | Plugin task (local status + upstream status + progress + artifacts) |
| `POST` | `/api/nova/plugin-tasks/:id/ack` | Renew: extend the TTL by 2 minutes |
| `POST` | `/api/nova/plugin-media?pluginId=&kind=` | Upload reference media, returns a public URL |
| `GET` | `/api/nova/plugin-media/:file` | Read back reference media (anonymous, for upstreams to fetch) |
| `WS` | `/api/nova/ws` | Live task / queue subscription |
| `GET` | `/api/nova/cdp/status` | Debug-browser connection status (desktop/local) |
| `GET`/`POST` | `/api/nova/cdp/config` | Read / hot-update CDP port (desktop/local) |
| `GET` | `/api/nova/cdp/targets` | List page tabs in the debug browser |
| `POST` | `/api/nova/cdp/open` | Open a URL in a new debug tab |
| `POST` | `/api/nova/cdp/read-page` | Read page text with scripts/styles stripped |
| `POST` | `/api/nova/cdp/extract` | Extract Taobao/Tmall product info from a tab |
| `POST` | `/api/nova/cdp/fetch-image` | Download product images into the local library |
| `POST` | `/api/nova/cdp/screenshot` | Screenshot a tab |
| `POST` | `/api/nova/cdp/launch` | Launch a debug browser (`NOVA_CDP_LAUNCH_ENABLED`) |
| `POST` | `/api/nova/cdp/evaluate` | Run JS in-page (off by default) |
| `GET` | `/api/nova/cdp/products/:file` | Serve dumped product assets |

### Task states

- `排队中` (queued): waiting to be scheduled
- `processing`: calling the upstream API
- `completed`: success — `result.images` holds the artifact links
- `failed`: see `error`
- `expired`: past its TTL

---

</details>

## FAQ

**Why not `next start` in production?**
The project uses `output: 'export'`, so the build is a plain static `out/`. `server.js` serves those static files *and* the task API, so `next start` isn't needed.

**Can I deploy only `out/`?**
The UI will open, but task submission, Agent and history sync all depend on `/api/nova/*` — you must run `server.js`.

**Do I need to back up the database separately?**
Not for a first deployment; the service creates it. To keep task data, back up `nova-tasks.sqlite` (with WAL/SHM) and `nova-images/` from your data directory (`backend/data/` locally, `./data/` on the Docker host). Leftover tasks are marked failed and their artifacts cleaned on restart.

**How do I stop accepting new tasks without stopping the service?**
Edit `.env`:

```env
NOVA_ACCEPT_NEW_TASKS=false
```

It takes effect on save. Wait for in-flight tasks to finish, then restart to upgrade. Set it back to `true` (or leave it empty) to resume.

**When do tasks expire?**
12 hours after creation by default (`NOVA_TASK_TTL_HOURS`). Once the frontend has a result it calls `/ack` for a 2-minute extension so there's time to download. Past the TTL the server deletes the database row and the artifact images.

---

## 🙏 Acknowledgements

The infinite canvas workspace is built on [infinite-canvas](https://github.com/basketikun/infinite-canvas) — thanks to [basketikun](https://github.com/basketikun) for open-sourcing it.

The UI design mode (image slicing) draws on [image-to-slice](https://github.com/50kg/image-to-slice) — thanks to [50kg](https://github.com/50kg). The original is a Figma plugin; this project ported the Figma-independent slicing core and rewrote the UI, model configuration and storage.

Local SVG vectorization uses [imagetracerjs](https://github.com/jankovicsandras/imagetracerjs).

The Prompt Gallery fetches directly from the following public GitHub repositories (original upstream links, no private proxy; copyright belongs to each original author, for study and creative reference only):

- [unknowlei/nanobanana-website](https://github.com/unknowlei/nanobanana-website)
- [EvoLinkAI/awesome-gpt-image-2-API-and-Prompts](https://github.com/EvoLinkAI/awesome-gpt-image-2-API-and-Prompts)
- [ZeroLu/awesome-gpt-image](https://github.com/ZeroLu/awesome-gpt-image)
- [ImgEdify/Awesome-GPT4o-Image-Prompts](https://github.com/ImgEdify/Awesome-GPT4o-Image-Prompts)
- [YouMind-OpenLab/awesome-gpt-image-2](https://github.com/YouMind-OpenLab/awesome-gpt-image-2)
- [YouMind-OpenLab/awesome-nano-banana-pro-prompts](https://github.com/YouMind-OpenLab/awesome-nano-banana-pro-prompts)
- [davidwuw0811-boop/awesome-gpt-image2-prompts](https://github.com/davidwuw0811-boop/awesome-gpt-image2-prompts)
- [gpt-img-2/ai-nvzhuang-prompt-cookbook](https://github.com/gpt-img-2/ai-nvzhuang-prompt-cookbook) (AI womenswear prompts, e-commerce & New Chinese styles)
- [anhao/ai-pose-gallery-zh](https://github.com/anhao/ai-pose-gallery-zh) (original character cards & Chinese metadata; original pose/costume/portrait reference images by **ギア (@giaaibusi)**)
- [wquguru/shisei](https://github.com/wquguru/shisei) (historical Chinese costumes, CC0-1.0)
- [taki-ttt/charadb](https://github.com/taki-ttt/charadb) (anime costume references by **たき AI (@taki_auto)**)

Thanks to the [Linux.do](https://linux.do/) community for their support.

---

## ☕ Sponsorship

<div align="center">

If this project helps you, sponsoring on Afdian keeps it moving — every bit of encouragement counts.

<br>
<br>

<a href="https://www.ifdian.net/a/skyjee">
  <img src="https://img.shields.io/badge/%E7%88%B1%E5%8F%91%E7%94%B5-%E8%B5%9E%E5%8A%A9%E4%BD%9C%E8%80%85-946ce6?style=for-the-badge&logo=data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0id2hpdGUiPjxwYXRoIGQ9Ik0xMiAyMS4zNWwtMS40NS0xLjMyQzUuNCAxNS4zNiAyIDEyLjI4IDIgOC41IDIgNS40MiA0LjQyIDMgNy41IDNjMS43NCAwIDMuNDEuODEgNC41IDIuMDlDMTMuMDkgMy44MSAxNC43NiAzIDE2LjUgMyAxOS41OCAzIDIyIDUuNDIgMjIgOC41YzAgMy43OC0zLjQgNi44Ni04LjU1IDExLjU0TDEyIDIxLjM1eiIvPjwvc3ZnPg==&logoColor=white" alt="Sponsor on Afdian" />
</a>

<br>
<br>

</div>

---

## 📬 Contact

Email: skyjee@linux.do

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

## 📄 License

Licensed under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0). In short:

- ✅ You may use, modify and distribute this software freely
- ✅ You may use it commercially
- ⚠️ If you modify it and offer it as a network service, you must publish your modified source
- ⚠️ Derivative works must use the same AGPL-3.0 license

See [LICENSE](LICENSE) for the full terms.

---

<div align="center">

**[⬆ Back to top](#nova-studio)**

</div>










