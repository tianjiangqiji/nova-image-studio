# manifest.json 参考

插件的身份、能力与权限。每个字段的校验规则都写在
`backend/plugin-runtime/validate.js` 的 `validateManifest` 里，报错会指出具体字段名。

---

## 顶层字段

| 字段 | 类型 | 必需 | 说明 |
| --- | --- | --- | --- |
| `apiVersion` | `1` | ✅ | 目前只接受 `1`。不匹配的插件不会被加载。 |
| `id` | string | ✅ | 小写字母、数字、短横线，2–64 字符，**必须与目录名一致**。 |
| `name` | string | ✅ | 界面上显示的名字（也作「内置供应商」卡片与横幅主标题）。 |
| `version` | string | ✅ | 语义化版本，如 `1.0.0`。历史记录会记下提交时的版本。 |
| `kind` | `"video" \| "text" \| "image" \| "provider"` | 条件 | 与 `capabilities` 至少填一项；`kind: "provider"` 默认推导为 `["text", "image"]`。 |
| `capabilities` | `("text" \| "image" \| "video")[]` | 条件 | 显式声明支持能力；仅 `text` / `image` 时无需提供 `index.js`、`ui.schema.json` 或 `provider.json`。 |
| `mode` | `"declarative" \| "script"` | | 视频生成驱动模式：声明式（`provider.json`）或 JS 驱动（`index.js`）。 |
| `description` | string | | 一句话说明，显示在「内置供应商」选择卡片、设置页与按钮 tooltip 上。 |
| `author` | string | | |
| `homepage` | string | | 设置页会渲染成「主页」链接。 |
| `outputs` | string[] | | 产物类型，缺省 `["video"]`。 |
| `credential` | object | ✅ | 见下。 |
| `permissions` | object | ✅ | 见下。 |
| `sponsor` | object | | 内置/赞助商介绍卡片与徽章、权益说明，见下。 |
| `provider` | object | | 文本/图像默认协议、`presetModels` 与 `/v1/models` 识别规则，见下。 |
| `media` | object | | 素材配额，用到参考素材时必填。 |
| `runtime` | object | | 超时与轮询节奏的缺省值。 |
| `models` | object[] | 条件 | 包含 `video` 能力时至少提供一个视频模型；纯 `text`/`image` 插件可省略。 |

---

## credential

- **文本 / 图像模型**：在「设置 → 模型配置」中选中「内置供应商」后填写 API Key，存浏览器 localStorage。
- **视频插件能力**：仅当 `capabilities` 包含 `"video"` 时，才会在「设置 → 插件」展示视频密钥输入框，存浏览器 localStorage，提交任务时随请求转发。**密钥不入库、不进日志、不出现在任何返回体里。**

```json
"credential": {
  "source": "client",
  "label": "Ccode API Key",
  "defaultBaseUrl": "https://api.ccode.vip",
  "baseUrlEditable": false,
  "helpUrl": "https://api.ccode.vip/console/token"
}
```

| 字段 | 必需 | 说明 |
| --- | --- | --- |
| `source` | ✅ | 目前只支持 `"client"`。 |
| `label` | ✅ | 密钥输入框的标签。写清楚是哪家的 key，用户可能装了好几个插件。 |
| `defaultBaseUrl` | 条件 | 包含 `text` 或 `image` 能力时**必填**（且其主机名必须写入 `permissions.hosts`）；纯视频插件可选。 |
| `baseUrlEditable` | | 布尔值，控制用户是否可修改该内置供应商的 Base URL。**只要填写了 `defaultBaseUrl`，默认值为 `false`（禁止修改）**；仅当省略 `defaultBaseUrl` 时才默认 `true`。 |
| `helpUrl` | | 去哪申请密钥。 |

当 `baseUrlEditable` 为 `false`（默认行为）时，前端「模型配置」与「插件设置」的 Base URL 输入框均为只读，且后端在 `/api/nova/plugin-tasks` 遇到与 `defaultBaseUrl` 不一致的提交地址时直接返回 `403 PLUGIN_BASE_URL_LOCKED`。若需放开反代/备用域切换，请显式设置 `"baseUrlEditable": true` 并把允许域名列入 `permissions.hosts`。此外，若管理员在 `backend/.env` 配置 `NOVA_LOCK_PROVIDERS=true`，则会全局强制锁定全部供应商 URL 并屏蔽外部自定义站。

---

## permissions

```json
"permissions": {
  "hosts": ["pro.ccode.vip"]
}
```

`hosts` 是**出网白名单**，至少一项。它管的是**插件自己发起的请求**——也就是
`provider.submit.url` 与 `provider.poll.url` 解析出来的主机（通常就是 `baseUrl` 的主机，
以及用户可能改成的自建代理域名）。宿主在每次请求前检查：

- 主机不在表内 → 拒绝
- 协议不是 http/https → 拒绝
- 主机是环回或私有网段（`localhost`、`127.*`、`10.*`、`172.16-31.*`、`192.168.*`、
  `169.254.*`、`::1`、`0.0.0.0`）→ 拒绝

**产物地址不需要写进来**：视频由用户的浏览器直接加载，不经过服务端，也不经过这张表。
需要写进来的是：API 主机、以及你允许用户填进 baseUrl 的其它域名（区域端点、自建代理）。

---

## media

申报这个插件会用到哪几类参考素材，以及每类的总数上限。
**不申报的类别，上传端点会直接拒绝**——这是为了让「插件只声明图片」这件事
在服务端也成立，而不只是表单上不显示。

```json
"media": {
  "images": { "maxCount": 9 },
  "videos": { "maxCount": 3 },
  "audios": { "maxCount": 3 }
}
```

类别只有 `images` / `videos` / `audios`。`maxCount` 是该类**跨所有素材字段的总量上限**；
单个字段的名额在 ui.schema 的 `maxCount` 里另写，两处都会被校验。

格式与单文件体积上限由**部署方**通过环境变量控制（`NOVA_MEDIA_MAX_IMAGE_BYTES` 等），
插件管不着，也不该管——那属于服务器容量而不是协议。

---

## runtime

```json
"runtime": {
  "submitTimeoutMs": 90000,
  "pollIntervalMs": 12000,
  "maxPollMs": 1800000
}
```

| 字段 | 缺省 | 夹取范围 |
| --- | --- | --- |
| `submitTimeoutMs` | 90 000 | — |
| `pollIntervalMs` | 12 000 | 2 000 – 300 000 |
| `maxPollMs` | 1 800 000 | 60 000 – 21 600 000 |

`provider.poll` 里的 `intervalMs` / `maxTotalMs` 优先级更高。超过 `maxPollMs` 仍未出终态
的任务会被判失败并释放并发名额——不这么做，一个卡死的上游任务会永久占住一个名额。

---

## models

```json
"models": [
  {
    "id": "minimax-h3-original-768p",
    "name": "MiniMax H3 原版 768P",
    "shortName": "H3 原版 768P",
    "description": "文生视频，可使用参考素材",
    "price": { "unit": "per-second", "amount": 0.15, "currency": "CNY" }
  }
]
```

| 字段 | 必需 | 说明 |
| --- | --- | --- |
| `id` | ✅ | 提交给上游的模型标识，不可重复。 |
| `name` | ✅ | 完整名称。 |
| `shortName` | | 历史卡片等窄处使用，缺省用 `name`。 |
| `description` | | |
| `price` | | 不写则界面上不显示任何价格标签（不会显示 ¥0.00）。 |

`price.unit` 只有两种：

- `per-second`：总价 = `amount` × `ui.schema.priceQuantityField` 指定字段的值
- `per-call`：总价 = `amount`

`price.currency` 目前认识 `CNY` / `USD` / `EUR`，其它值原样当前缀显示。

**申报价是给用户一个量级参考，不是账单。** 开源版不代理任何上游价格接口，
所以这里写死的数字过期了也没人替你更新——描述里最好说明「以上游实际计费为准」。

`ui.schema.modelSelector.variants` 里出现的每个 `model` 都必须在这里申报过，
否则加载失败并指出是哪一行。

---

## sponsor（内置供应商 / 赞助商展示配置）

可选对象。当插件包含 `text` / `image` 能力并在「设置 → 模型配置」展示时，**顶部「内置供应商」选择卡片**与**底部供应商介绍横幅**均由 `manifest.json` 驱动：

- **顶部「内置供应商」卡片**：使用 `manifest.name`（标题）、`sponsor.badge`（右上角徽章）、`manifest.description`（简介）和 `manifest.capabilities`（`文本` / `图片` / `视频` 胶囊）。
- **选中后的介绍横幅**：仅在声明了 `sponsor` 时渲染：

```json
"sponsor": {
  "priority": 0,
  "badge": "Nova自营",
  "summary": "详细说明支持协议与模型范围。",
  "highlights": [
    "特性要点 1",
    "特性要点 2"
  ],
  "perks": {
    "title": "专属福利",
    "description": "使用说明或折扣描述",
    "code": "NOVA2026",
    "url": "https://api.example.com/console/token"
  },
  "links": [
    { "label": "控制台", "url": "https://api.example.com" }
  ]
}
```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `priority` | number | 展示顺序，数字小者在前；未设置排在有值之后，同值按插件 id 字典序。用于固定设置页卡片顺序与视频工作台默认插件 |
| `badge` | string | 卡片与横幅标题旁的身份徽章 |
| `summary` | string | 横幅正文介绍段落 |
| `highlights` | string[] | 横幅亮点项目符号列表 |
| `perks` | string \| `{ title?, description?, code?, url? }` | 横幅底部高亮福利条；支持优惠码胶囊与「打开入口」按钮 |
| `links` | `{ label, url }[]` | 横幅右上角快捷外链（`url` 必须为合法 http/https） |

---

## provider（文本 / 图像默认协议与自动分类规则）

可选对象，用于配置「设置 → 模型配置」中选中该内置供应商时的预填与 `/v1/models` 拉取行为：

```json
"provider": {
  "defaultKind": "openai-compatible",
  "listProtocol": "openai",
  "presetModels": [
    {
      "modelId": "gpt-image-2",
      "name": "GPT Image 2",
      "uses": ["image"],
      "imageProtocol": "openai",
      "maxRefImages": 16,
      "maxOutputSize": "4K",
      "supportsAdvancedParams": true
    }
  ],
  "modelRules": [
    { "match": "^claude-", "uses": ["text"], "textProtocol": "anthropic-messages" },
    { "match": "^(seedance-|minimax-h3-)", "uses": ["video"] }
  ]
}
```

| 字段 | 说明 |
| --- | --- |
| `defaultKind` | 默认供应协议：`openai-compatible` / `google-gemini` / `anthropic` |
| `listProtocol` | 拉取 `/v1/models` 的协议：`openai` / `google` / `anthropic` |
| `presetModels` | 一键预填模型列表；单条字段含 `modelId`（必填）、`name`、`uses`（`text`/`image`/`video`）、`textProtocol`（`openai-responses`/`openai-chat-completions`/`google-gemini`/`anthropic-messages`）、`imageProtocol`（`openai`/`google`/`grok`）、`maxRefImages`、`maxOutputSize`（`1K`/`2K`/`4K`）、`supportsAdvancedParams` |
| `modelRules` | 拉取模型列表时的正则匹配规则：`match`（必填合法正则）、`ignore`（布尔，为 `true` 时跳过）、及与 `presetModels` 相同的能力/协议字段（非 `ignore` 时 `uses` 必填） |

---

## 插件多语言（`locales/<locale>.json`）

插件译文不写进宿主的 `frontend/src/locales/`，而是存放在插件自己的 `locales/` 目录下，每个语言一个 JSON 文件，按 [BCP 47](https://en.wikipedia.org/wiki/IETF_language_tag) 语言标签命名（目前宿主内置 `zh-CN` 与 `en`，插件目录内通常只需额外提供 `locales/en.json` 或 `locales/zh-CN.json`）：

```text
backend/plugins/my-plugin/
  manifest.json
  ui.schema.json
  locales/
    en.json
```

### 运行时与校验规则

1. **后端加载与校验**：`registry.js` 启动扫描时自动读取 `locales/*.json`；`validateLocales()` 会校验文件名符合 `LOCALE_TAG_PATTERN`（如 `en`、`zh-CN`）以及各顶层块结构。`npm run plugins:verify` 也会一并检查并输出已加载的语言包。
2. **前端按需叠加与回退**：前端切换语言后，`localizePlugin()` 先按精确标签（如 `zh-CN`）再按主语言子标签（如 `zh`）匹配语言包，仅覆盖声明了的字段，其余字段自动回退到 `manifest.json` / `ui.schema.json` 原文。
3. **自动合成表单回退**：若视频插件未手写 `ui.schema.json`（使用 `schema-synthesizer.js` 自动合成），通用标签（如「生成模式」「画面比例」「视频时长」「参考图片」「画面描述」等）在英文界面下也会自动翻译。

### 语言包 JSON 结构示例

所有顶层块均为可选，只需填写相对默认语言需要翻译的字段：

```jsonc
{
  "name": "Example Provider",
  "description": "One-line English summary shown in cards and tooltips",
  "credential": {
    "label": "Video API Key"
  },
  "sponsor": {
    "badge": "Official",
    "summary": "Longer banner summary paragraph",
    "highlights": [
      "First bullet point",
      "Second bullet point"
    ],
    "perks": {
      "title": "Console Token",
      "description": "How to obtain or redeem the API key"
    },
    // 支持按数组位置映射，或用 { "<原 link.label>": "<译文>" } 键名映射
    "links": {
      "控制台": "Console",
      "接入文档": "Documentation"
    }
  },
  "provider": {
    "presetModels": {
      "example/free-route": { "name": "Example Free (Free Route)" }
    }
  },
  "models": {
    "example-v1-1080p": {
      "name": "Example V1 1080P",
      "shortName": "Ex V1 1080P",
      "description": "4–15s · optional reference images"
    }
  },
  "uiSchema": {
    "modelSelector": {
      "label": "Model & Tier",
      "familyLabel": "Example V1",
      "familyDescription": "Per-second pricing · up to 1080P",
      "facets": {
        "tier": { "label": "Tier" },
        "resolution": { "label": "Resolution" }
      },
      "facetOptions": {
        "tier": {
          "pro": {
            "label": "Pro",
            "fullLabel": "Example V1 Pro",
            "description": "Full quality"
          }
        }
      }
    },
    "fields": {
      "mode": {
        "label": "Generation Mode",
        "options": {
          "multi-reference": {
            "label": "Omni Reference",
            "description": "Use images/videos to guide generation"
          }
        }
      },
      "seconds": {
        "label": "Duration",
        "suffix": "s"
      },
      "multiImage": {
        "label": "Reference Images",
        "hint": "Optional reference images",
        "requiredHint": "At least 1 reference image is required in 4K mode"
      },
      "prompt": {
        "label": "Prompt",
        "placeholder": "Describe what you want to generate...",
        "presets": [
          "Cinematic camera work, 4K ultra HD"
        ]
      }
    }
  }
}
```

### 完整参考示例

- **全能力 + 复杂视频表单**：[`backend/plugins/ccode/locales/en.json`](../../backend/plugins/ccode/locales/en.json)
- **纯文本 / 图像单文件供应商（含 `provider.presetModels`）**：[`backend/plugins/orcarouter/locales/en.json`](../../backend/plugins/orcarouter/locales/en.json)
