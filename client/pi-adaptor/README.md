# Pi adaptor

`@starrychat/pi-adaptor` 实现 [adaptor 公共接口](../adaptor/contracts/README.md)，由 adaptor 后端的静态驱动列表注册。`createPiHarness()` 管理 Pi 配置、默认可执行路径、私有目录校验及原生会话引用。每个 `PiSession` 通过 `PiRpc` 传输层启动一个子进程，子进程通过公开 SDK 创建会话并运行上游 `runRpcMode`。通信使用 Pi 原生 JSONL RPC，Agent 循环、工具和历史均由未修改的 Pi 实现。

源码按职责分为三个目录，`src/index.ts` 保持统一对外入口：

```text
src/
├── index.ts
├── harness.ts          # 公共接口实现、默认入口与原生引用创建
├── config/
│   ├── runtime.ts      # Pi 运行配置表单校验、读取、保存和目录布局
│   ├── files.ts        # MCP 资源配置文件的原子读写
│   ├── credentials.ts  # HTTP CredentialStore 及模型凭据引用校验
│   ├── selection.ts    # 默认 provider/model 和思考强度
│   ├── models.ts       # 模型候选、接口、认证配置与组合保存
│   ├── mcp.ts          # 通用连接信息转换为 Pi 私有 MCP 配置
│   └── prompt.ts       # 必填提示词与 1 MiB UTF-8 校验
├── session/
│   ├── session.ts      # PiSession 生命周期、输入与状态检查
│   ├── rpc.ts          # 原生 JSONL RPC 的进程传输、超时与请求关联
│   ├── rpc-entry.ts    # 公开 SDK 创建运行时，启动原生 runRpcMode
│   ├── runtime.ts      # 注入私有存储、Provider、提示词与内置扩展
│   ├── events.ts       # 原生事件转换为可展示事件
│   ├── history.ts      # 会话文件定位、身份校验与历史输入读取
│   └── environment.ts  # RPC 子进程环境变量隔离
└── model/
    ├── types.ts        # PiSettings、Pi 原生引用和内部启动参数
    └── errors.ts       # 公共错误类型的兼容导出
```

依赖方向为 `session → config`，两者都可依赖 `model`；`config` 不依赖会话实现。配置类型与对应配置逻辑放在一起，内部直接引用具体文件。配置函数只返回规范化的数据快照，由 adaptor 统一提交 SQLite，不直接写数据库。测试按 `tests/config/` 和 `tests/session/` 对应组织，公共 RPC 子进程夹具保留在 `tests/fixtures/`。

在项目根完成依赖安装及 Pi 模型目录准备后，执行 `npm run build:adaptor`。后端默认入口是 `client/pi-adaptor/dist/session/rpc-entry.js`。Pi SDK 在子进程启动或历史核对时加载，Pi 缺少构建或启动失败不会阻止 adaptor 收件。上游源码与来源提交逐字节一致，项目适配不得修改 `agents/pi/upstream/`，详见 [源码维护与构建说明](../../agents/pi/README.md)。

上游 `RpcClient` 固定继承宿主环境，不能满足实例凭据隔离；因此使用独立的进程传输层，并保持原生命令及事件格式。`SettingsManager.inMemory`、`CredentialStore`、Provider 注册和 ResourceLoader 配置承担私有配置接入，不修改或替换上游实现。MCP、codemode、tool search 使用上游公开的扩展工厂显式加载。

公共 `Session`、`SessionEvent`、回执、MCP 连接和错误类型从 `@starrychat/adaptor-contracts` 引入；Pi 包导出 `createPiHarness`、`PiSession` 以及 Pi 专属配置与原生引用类型。公共服务使用 `createPiHarness()` 返回的配置管理和会话接口，不直接读取 Pi 文件。使用顺序是创建对象、保存 `nativeRef`、订阅 `onEvent()`、调用 `open()`，随后调用 `sendInput({id,text})`、`getState()`、`abort()`，最后 `close()`。一个对象只能打开一次；关闭后恢复需按同一 `nativeRef` 创建新对象。

- `open()` 校验 adaptor 传入的模型、思考强度和必填提示词，通过独立 fd 3 管道传递启动快照与本次进程的凭据服务连接。认证从 adaptor 获取，不读取旧配置文件、宿主机密钥、云认证链或工作目录模型设置。缺配置抛出 `ConfigurationError`；检查失败关闭进程并清理派生文件。
- `open()` 核对稳定的原生 session ID；优先使用确切会话文件，未保存路径时在独立会话目录按 ID 查找。文件实际存在后才返回持久恢复路径。模型选择以当前私有配置为准，不从旧历史恢复。
- `sendInput()` 发送原生 `prompt` 命令并设置 `streamingBehavior: 'steer'`，返回输入 ID 与 `started`／`queued`／`handled` 回执。已知的压缩拒绝可重试，缺模型／认证拒绝需修改配置；其他错误保守地视为未知结果。
- `onEvent()` 只返回可展示的文本、工具名称与阶段、队列数量、活动、状态和错误，不暴露原始 response、模型 headers 或工具参数。迟到的原生 response 不参与输入状态更新。
- `getState()` 验证身份并返回精简状态；打开后每 10 秒自动检查，同一实例最多一个在途检查，关闭后不再发布结果。探活失败转为公共 `fatal` 错误事件，adaptor 无需解释 Pi 的阶段名称。
- `getAvailableModels()` 通过原生 RPC 读取当前进程的可用模型，仅返回 Provider、ID 和名称。`updateSelection()` 只切换已有模型与思考强度，依次发送 `set_model`、`set_thinking_level`，随后重新 `get_state`，返回实际状态和用于重启的配置快照；不会重建进程、修改模型定义或认证。原生拒绝也回读实际状态并返回错误；传输失败或状态无法确认则抛错，由 adaptor 停止派发并关闭实例。同一 Agent 的更新由 adaptor 串行调用。
- `recoverInputs(inputs)` 使用 Pi 原生历史解析器读取已写入文件的 user 文本，在 Pi 内部匹配完整输入，仅向 adaptor 返回确切确认的输入 ID，可在关闭后调用。未找到或扩展改写的输入不宣称未执行，需要保留待恢复；不重建模型上下文。
- `close()` 停止检查，给 abort 最多 3 秒，再停止子进程（SIGTERM，约 1 秒后可 SIGKILL）。历史与绑定由 adaptor 保留。

`PiSettings` 携带 `settings`、`models`、`extensions`。模型与思考强度作为明确参数传给 SDK，覆盖历史中的旧选择；普通设置使用内存 SettingsManager，无 JSON 回写。`readModelOptions()` 只返回可公开的候选和认证存在状态；`saveRuntimeConfig()` 返回完整配置、认证和独立提示词，由 adaptor 原子持久化。API Key 保留字面值；留空保留，显式清除删除，其他 Provider 与模型参数保留。

提示词为必填字符串，原样保留 Markdown，UTF-8 上限 1 MiB；没有默认或追加模式。启动时直接传入 ResourceLoader，不读取任何 `SYSTEM.md`／`APPEND_SYSTEM.md`。自定义正文替换 Pi 默认主体，项目指令、Skills 和工作目录信息仍会追加；保留原生工具和历史。

完整的模型覆盖配置通过 SDK 的 `modelsPath` 接口加载，因此由数据库快照生成进程专用 `.runtime-*/models.json`（目录 0700、文件 0600）。它和派生模型缓存只服务于当前进程，父进程关闭时删除，永不作为持久配置源或回写来源。

`remoteCredentials()` 实现公开的异步 CredentialStore，通过 adaptor loopback 接口读取和更新当前 Agent 的 `auth_json`。并发读取共享在途快照；每次修改通过租约锁定 Provider、读取最新值、执行 SDK 回调并提交，OAuth 续期成功后即使模型请求取消也必须保存结果。adaptor 控制作用域、租约和关闭时等待续期落库；Pi 层不直接依赖 SQLite。

`OpenConfig.mcpServers` 可接收 `McpConnection[]`，每项只有 `{name,url,headers?}`。pi-adaptor 在 `open()` 中、启动 RPC 前将托管项写入本实例 `pi-config/mcp.json`，使用 HTTP transport、`enabled: true` 和 `exposure: direct`，因此 Pi 原生 MCP 客户端会直接向模型提供工具。配置目录为 `0700`，文件为 `0600`，原子替换并保留其他 MCP 项；重启时更新托管配置。配置损坏、符号链接指向目录外、同名命名空间冲突或工作目录 `.pi/mcp.json` 覆盖托管项时抛出 `ConfigurationError`。

通用 IM 工具、登录和续期、MCP Server、访问凭据签发属于 adaptor。pi-adaptor 只处理 Pi 配置及 RPC，不查询 IM、读取 adaptor SQLite 或管理通用 MCP 服务生命周期。MCP 凭据由 adaptor 传入且独立于 IM Token，不写入 `PiSettings`、模型请求或对外运行状态。skill + CLI 接入方案已废弃；本期不实现 Codex／Claude Code 适配。

`npm test --workspace=@starrychat/pi-adaptor` 使用真实进程传输、确定性的 JSONL 子进程与上游 SDK，测试生命周期、环境变量隔离、私有认证、提示词、MCP 配置与异常边界。adaptor 后端测试使用真实 Pi 和本地模拟模型／IM，验证 MCP 工具发现、历史读取、引用和 @ 发送、会话恢复不重复发送；同时覆盖多 Agent 身份隔离、续期及未知发送结果。外部模型调用不包含在自动化测试中。
