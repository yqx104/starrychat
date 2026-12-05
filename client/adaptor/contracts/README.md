# Adaptor 公共接口

`@starrychat/adaptor-contracts` 只定义 adaptor 与运行器（harness）之间的接口和公共错误，不依赖 Pi、IM、数据库或进程实现。adaptor 只通过这些接口使用运行器，不解释运行器的配置字段、目录布局、认证结构或原生引用。

- `Harness.info` 提供运行器 ID 和显示名，供接入 Agent 时选择。运行器在接入时写入 `main_session.harness`，之后不能更换。
- `HarnessContext` 只包含 Agent ID、Agent 根目录 `root` 和工作目录 `cwd`，两者都由 adaptor 管理。`prepare()` 在接入或保存配置时于 `root` 下创建运行器私有目录；其余目录布局完全由运行器决定。
- `readConfig()`、`validateConfig()` 和 `saveConfig()` 负责读取、校验和保存运行器配置。`ConfigView` 返回给前端的结构是 `{config,options,directories,configuration_issue}`：`config` 是表单值，`options` 是表单所需的安全元数据，二者都由对应运行器的前端表单解释，不能包含凭据。
- `StoredConfiguration` 对应 `main_session` 中的三个字段：运行器设置、按条目保存的私密数据和独立提示词，由 adaptor 统一提交到 SQLite。系统提示词是所有运行器共享的 Agent 人设，具体注入方式由运行器决定。
- `SessionConfig` 在 `HarnessContext` 之外，还传入 adaptor 主会话 ID、设置、提示词、原生引用和 `allowCreate`。`OpenConfig` 另外包含 `SecretStore` 和 `McpConnection[]`。`SecretStore` 只属于本次会话实例：读取返回快照，写入原子合并单个条目，实例关闭后立即失效。运行器自行决定如何把这些数据交给子进程。
- `Session` 提供打开、输入、状态、事件、中止和关闭。`nativeRef` 是运行器拥有的、可 JSON 序列化的引用，adaptor 只负责保存和回传；创建对象后、打开进程前先保存引用，避免异常退出后丢失会话身份。`describeSession()` 只返回展示用的历史位置，HTTP 不暴露原始引用。
- 可选的 `readLiveConfig()`／`applyLiveConfig()` 用于运行中直接修改配置，哪些字段可以热更新由运行器决定：值无效时抛出 `ConfigurationError`，需要重启才能生效的字段抛出 `RestartRequiredError`。原生命令可能部分生效，因此 `LiveConfigUpdate` 返回实际状态、用于重启的配置快照和可选错误。
- `recoverInputs(inputs)` 可在关闭后调用，只返回能确认已持久化的输入 ID。未返回的 ID 或核对失败都表示结果未知，公共层将其保留为待恢复，不自动重发。`started`／`queued` 表示已接收而非已完成；`handled` 表示输入已被处理，无需核对模型历史。
- `SessionEvent` 只包含可公开的展示信息。`activity.phase` 使用运行器无关的阶段词汇（`turn_start`、`turn_end`、`compaction_*`、`retry_*`），`tool.phase` 为 `start`／`update`／`end`。`fatal` 表示实例已不能继续派发。
- `McpConnection` 只描述服务名、URL 和可选 headers。IM MCP 的工具与凭据属于 adaptor，运行器负责自身的 MCP 接入方式；凭据不能出现在配置响应、运行状态或模型输入中。

adaptor 的 `src/cmd/harnesses.ts` 是唯一引用具体运行器包的位置：它用静态列表注册驱动，第一个运行器在前端接入时默认选中；各运行器自行校验配置文件中 `harnesses.<id>` 的选项。公共层负责配置修改时机、Agent 根目录与工作目录、队列、启停和恢复状态。

数据库表结构由 adaptor 的 `sql/schema.sql` 定义，contracts 不执行 SQL。接入 Codex、Claude Code 等运行器时，新建对应适配包实现本接口，在注册入口加入实例，并在前端 `features/harness/<id>/` 提供配置表单。
