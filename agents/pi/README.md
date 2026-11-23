# 内置默认 Pi Agent

项目默认 Agent 的源码与构建入口。[upstream/](upstream/README.md) 保存 Pi 的三个核心包、五个必要内部依赖及构建配套，所有纳入文件均为上游原始文件，不维护本地 fork 或补丁。

来源为 [earendil-works/pi](https://github.com/earendil-works/pi)，2026-11-23 同步至 `abd8d1f05b9a63cd7f86280b049493070478d0d2`（`v1.6.0-50-gabd8d1f05`，八个包版本均为 `1.6.0`）。[来源清单](UPSTREAM-MANIFEST.json) 记录提交、选取范围、排除项及 1,885 个文件的 SHA-256；上游许可证保留在 [upstream/LICENSE](upstream/LICENSE)。

`upstream/` 视为只读：功能开发、修复、测试和构建适配都在目录外完成，通过 Pi 的公开 SDK、RPC、配置或扩展机制集成。只有明确同步或升级 Pi 时，才整体替换为选定提交的原始文件并更新清单。不得在安装、构建或运行时给上游打补丁。构建和 adaptor 测试会先校验快照，修改、缺失或额外的受 Git 管理文件都会使校验失败。

项目根注册 `schema`、`telemetry`、`tui`、`codemode`、`mcp`、`ai`、`agent`、`coding-agent` 八个上游包为 npm workspaces，安装后均链接到本地源码；上游 `package.json` 保持原样。`@starrychat/pi-agent` 负责目录外的构建编排和工具依赖。项目根显式声明与上游相同版本的 `@google/genai`、`openai`，避免 npm 嵌套 workspace 漏装这两个依赖。

在仓库根执行：

```sh
npm install --ignore-scripts --no-audit --no-fund
npm run check:pi-upstream
# 首次构建且缺少模型目录数据时执行，需要访问公开模型目录
npm run hydrate:model-data --workspace=@starrychat/pi-agent
npm run build:adaptor
npm run test:adaptor
```

构建使用上游 `pi-ai` 的离线构建命令，校验已有模型目录数据，不重新生成受 Git 跟踪的模型源码。模型目录缓存和 `dist/` 等生成物遵循上游 `.gitignore`。2026-11-14 准备的本机模型数据仍通过当前上游格式校验；当时 Radius 在线目录不可达，其目录数据取自 npm `@earendil-works/pi-ai@1.5.0` 发布产物，其他目录来自公开接口。该缓存不是执行源码，也不保证实时最新。

运行入口为 `client/pi-adaptor/dist/session/rpc-entry.js`：由适配层通过公开 SDK 注入私有配置存储、凭据和提示词，再交给上游 `runRpcMode` 执行原生 RPC。适配层仅处理进程传输与项目配置，Agent 循环、工具、MCP 和历史由 Pi 实现。普通 Pi CLI 保持上游行为。

[adaptor](../../client/adaptor/README.md) 接收 Trigger 投递，通过 [pi-adaptor](../../client/pi-adaptor/README.md) 默认以 steer 提交到各 Agent 独立的 Pi 主会话。单聊和群聊共用所属 Agent 的主会话，Pi 通过通用 IM MCP 工具查询和发送消息。升级保留私有配置目录、会话 ID 和历史格式。自动化测试使用本地模拟模型与 IM，覆盖配置隔离、工具调用、MCP、插队及持久化恢复，不调用外部付费模型服务。
