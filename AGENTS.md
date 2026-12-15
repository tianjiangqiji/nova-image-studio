# 项目约定（yaoxing-usa）

## 项目归属

- 本项目（ccode-image-studio-oss 的 yaoxing 定制版本）专门为客户的正式运营服务器 **yaoxing-usa** 而做。
- `yaoxing-usa` 是客户的**正式运营服务器**，不是测试机；任何改动都按生产变更对待。
- 部署目标固定为 SSH 别名 `yaoxing-usa`，服务地址 `https://www.yaoxingai.best:8450/`。

## 生产变更流程

1. 先在本地修改并完成类型检查、测试与生产构建。
2. 上传前在服务器上备份将被覆盖的文件（保留 `.bak-时间戳` 副本）。
3. 只上传有变化的文件，不覆盖服务器上的运行数据与客户配置。
4. 上传后重启服务并确认生效：
   - 应用目录：`/opt/yaoxing-nova/app`（`backend/`、`frontend/out/`）
   - 服务：`systemctl restart yaoxing-nova`
   - 状态：`systemctl status yaoxing-nova`
   - 日志：`/var/log/yaoxing-nova.log`
   - 反向代理配置：`/opt/1panel/www/conf.d/YaoxingNova8450.conf`
5. 不把调试脚本、测试数据、临时文件留在生产服务器。

## 产品约定

- 仅保留 `yaoxing` 插件（`backend/plugins/yaoxing/`），不要恢复其它供应商插件。
- 模型对外显示名使用客户可读的友好名称（如 `DeepSeek V4.1 Flash`、`GPT 6.3 Astra`），不直接显示模型 id。
- DeepSeek 文本模型支持 `low` / `medium` / `high` / `max` 四档思考强度。
- 视频理解默认使用 `GPT 6.3 Astra`（低档思考）；其余任务默认使用 `DeepSeek V4.1 Flash`（低档思考）。用户上传视频时，无论当前 Agent 选择哪个模型，都固定优先用 `GPT 6.3 Astra` 识别并作为隐藏上下文；用户消息先上屏，再在后台完成视频理解。
- 图片工作台、视频工作台在左侧主导航有独立入口，用户可以不进入 Agent 直接单独使用。
- 「数字人」是独立入口，暴露形象、口播文案、音色、时长、模型和清晰度；默认 Seedance 2.5 竖屏 720P。支持上传最多 4 张形象照片（首张为主形象）、用 Agent 生成口播文案，并按配音真实时长自动对齐到插件支持的秒数档位。配音由 `/api/nova/proxy/audio/speech` 合成后作为参考音频驱动口播。
- 网页复刻（web-agent）不设空闲超时：模型思考与输出时间长属正常情况，只在用户主动取消时中止。
- Agent 输入框中的 `{{变量}}` 提示词模板渲染为内联小输入框；只有删除操作才回退为字面文本，花括号内文字作为输入框占位提示。
- 视频理解使用官方 `video_read` 的 client 模式：视频临时存本机后端（默认 6 小时 TTL），模型按需请求时间段/帧率/音频，本地 ffmpeg 抽帧取音后回传；不走上游 Files API。
