# 插件与内置供应商开发文档

Nova Studio 开源版**不内置任何上游协议或商业站点**：视频工作台、任务队列、历史记录、素材上传、内置供应商卡片与表单渲染都由宿主提供；插件包支持**纯文本/图像单文件供应商（只写 `manifest.json`）**、**极简 JS 驱动（`manifest.json` + `index.js`）**以及**经典三 JSON 声明式**三种形态。

一个插件就是一个目录，管理员把它放进 `backend/plugins/` 即完成安装。只有包含 `video` 能力的插件才会在「设置 → 插件」出现视频密钥输入框；仅含 `text` / `image` 能力的供应商只在「设置 → 模型配置 → 内置供应商」呈现。

---

## 从哪开始

| 你想做的事 | 读这篇 |
| --- | --- |
| 10 分钟做出第一个能跑的插件 | [quickstart.md](quickstart.md) |
| 查 manifest.json 的字段 | [manifest.md](manifest.md) |
| 给插件做多语言翻译（`locales/*.json`） | [manifest.md](manifest.md#插件多语言localeslocalejson) |
| 查表单描述（ui.schema.json） | [ui-schema.md](ui-schema.md) |
| 查请求模板（provider.json） | [provider.md](provider.md) |
| 搞清楚任务从提交到出片经过什么 | [lifecycle.md](lifecycle.md) |
| 上游报错怎么归类、界面显示什么 | [errors.md](errors.md) |
| 不联网调试、验证请求体是否正确 | [testing.md](testing.md) |
| 抄常见写法（签名、首尾帧、超分档位…） | [cookbook.md](cookbook.md) |
| 让 AI 帮你写插件 | [LLM.md](LLM.md) ← 把这一个文件整份喂给它 |
| 直接抄官方插件模板（内置供应商/赞助商包、视频包） | [nova-studio-plugins 仓库](https://github.com/tianjiangqiji/nova-studio-plugins)的 `_template-provider` 与 `_template-video`，含「内置自己的站点并关闭外接」教程 |

---

## 插件包长什么样

按能力支持三种包结构（`manifest.id` 必须与目录名一致）：

```
# 1. 纯供应商 / 赞助商包（仅 text / image，无需写任何 JS 或 ui.schema）
backend/plugins/my-provider/
  manifest.json     身份、defaultBaseUrl、baseUrlEditable、sponsor、provider 预设规则
  locales/          可选：插件独立多语言包（如 en.json / zh-CN.json）

# 2. 极简 JS 驱动包（推荐：视频或 text + image + video 三合一）
backend/plugins/my-plugin/
  manifest.json     身份、capabilities、模型清单、凭据、出网白名单、素材配额
  index.js          纯函数驱动：buildSubmit / parseSubmitResponse / buildQuery / parseTaskResult
  ui.schema.json    可选：不写则自动合成，也可手动提供精细表单
  locales/          可选：插件独立多语言包（如 en.json / zh-CN.json）
  fixtures/         可选：离线契约测试

# 3. 经典三 JSON 声明式（兼容）
backend/plugins/my-declarative-plugin/
  manifest.json
  ui.schema.json    表单描述（宿主用自己的组件渲染，不写任何前端代码）
  provider.json     上游请求模板 + 轮询规则 + 结果取值路径
  locales/          可选：插件独立多语言包（如 en.json / zh-CN.json）
  README.md         可选
```

目录名以 `.` 或 `_` 开头的会被跳过——想临时停用一个插件，把 `my-plugin` 改名成
`_my-plugin` 即可，不用删。

> **URL 锁定策略**：声明了 `credential.defaultBaseUrl` 时，默认禁止修改 Base URL（`credential.baseUrlEditable` 默认 `false`），除非显式设为 `true`；管理员也可通过 `NOVA_LOCK_PROVIDERS=true` 在运行时全局锁定所有内置供应商。

---

## 边界：你负责什么，宿主负责什么

**你（插件）只负责**

- 模型清单与申报价
- 表单有哪些字段、字段之间的约束
- 上游请求怎么拼（URL、头、体）
- 上游状态词表、进度字段、结果与错误的取值路径
- 需要访问哪些主机

**宿主负责（你不用管，也管不着）**

- 视频 tab、导航、主题、移动端适配
- 任务表、队列、并发名额、轮询调度、超时判死
- 参考素材落盘、公网地址、TTL 清理、任务删除时连带清理
- 上传进度、失败重试、刷新页面后的对账
- 历史记录、预览、下载、链接失效探测
- 限流、表单渲染、价格显示
- 凭据存储（用户在设置里填，从不入库）

**你拿不到的东西**：数据库、文件系统、`fetch`、`process`、任何 Node 模块。
插件不是代码，所以也没有「插件把服务器搞崩」这种情形。

---

## 三件必须知道的事

**1. 出网要申报。** `manifest.permissions.hosts` 里没写的主机，宿主会直接拒绝请求，
连内网地址（`127.0.0.1`、`10.*`、`169.254.169.254` 等）一起拦。这不是可以绕过的建议。
这张表只管**插件自己发起的请求**（创建与查询）；产物地址由浏览器直接加载，不必写进来。

**2. 凭据是用户的。** apiKey 与 baseUrl 由用户在「设置 → 插件」里填，存在浏览器
localStorage，提交任务时随请求转发，只在发上游请求那一瞬间替换进模板。
它不入库、不进日志、不在任何返回体里出现。你在模板里写 `{{apiKey}}` 就够了。

**3. 结果必须归一化。** 你在 `provider.poll.result.assets` 里告诉宿主去哪取产物地址，
宿主把它压成统一结构存进历史。所以你的插件被卸载之后，用户的旧记录依然能预览和下载。
这一步做不好，历史记录就会被你的上游细节污染。

---

## 版本兼容

三个 JSON 都要写 `"apiVersion": 1`。宿主拒绝加载 apiVersion 不匹配的插件，
并在「设置 → 插件」里显示原因——不会静默忽略，也不会带着一半字段勉强跑。

`manifest.version` 用语义化版本。历史记录里存了提交时的插件 id 与版本，
所以升级插件不会让旧记录变得无法解释。

---

## 参考实现

- `backend/plugins/ccode/` 是随仓库分发的完整三合一示例（Ccode API）：包含文本/图像模型预设与正则分类规则，Seedance 2 / Seedance 2.5 / MiniMax H3 共 25 个视频模型、自定义 `ui.schema.json`、JS 驱动 `index.js`、`fixtures/`，以及完整英文语言包 `locales/en.json`。
- `backend/plugins/orcarouter/` 演示了纯文本/图像单文件供应商包如何搭配 `locales/en.json` 提供多语言展示。
- 纯声明式三 JSON 模板可参阅 [nova-studio-plugins/_example-video](https://github.com/tianjiangqiji/nova-studio-plugins/tree/main/_example-video)。
