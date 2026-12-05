# Pi adaptor

`@starrychat/pi-adaptor` 实现 [adaptor 公共接口](../adaptor/contracts/README.md)，由 adaptor 后端的 `src/cmd/harnesses.ts` 注册，运行器 ID 为 `pi`。`createPiHarness(options, relativeTo)` 管理 Pi 配置、默认可执行路径、私有目录布局及原生会话引用。每个 `PiSession` 通过 `PiRpc` 传输层启动一个子进程，子进程用公开 SDK 创建会话并运行上游的 `runRpcMode`。通信使用 Pi 原生 JSONL RPC，Agent 循环、工具和历史都由未修改的 Pi 实现。

源码按职责分为三个目录，`src/index.ts` 保持统一对外入口：

```text
src/
├── index.ts
├── harness.ts              # 公共接口实现、注册选项、目录准备与原生引用创建
├── config/
│   ├── runtime.ts          # Pi 运行配置表单校验、读取、保存和目录布局
│   ├── files.ts            # MCP 资源配置文件的原子读写
│   ├── credentials.ts      # 子进程侧 HTTP CredentialStore 及模型凭据引用校验
│   ├── selection.ts        # 默认 provider/model 和思考强度
│   ├── models.ts           # 模型候选、接口、认证配置与组合保存
│   ├── mcp.ts              # 通用连接信息转换为 Pi 私有 MCP 配置
│   └── prompt.ts           # 必填提示词与 1 MiB UTF-8 校验
├── session/
│   ├── session.ts          # PiSession 生命周期、输入、热更新与状态检查
│   ├── credential-server.ts # 每个子进程独立的 loopback 凭据服务与 Provider 租约
│   ├── rpc.ts              # 原生 JSONL RPC 的进程传输、超时与请求关联
│   ├── rpc-entry.ts        # 公开 SDK 创建运行时，启动原生 runRpcMode
│   ├── runtime.ts          # 注入私有存储、Provider、提示词与内置扩展
│   ├── events.ts           # 原生事件转换为公共展示事件和阶段
│   ├── history.ts          # 会话文件定位、身份校验与历史输入读取
│   └── environment.ts      # RPC 子进程环境变量隔离
└── model/
    ├── types.ts            # PiSettings、Pi 原生引用、凭据连接和内部启动参数
    └── errors.ts           # 公共错误类型的兼容导出
```

依赖方向为 `session → config`，两者都可依赖 `model`；`config` 不依赖会话实现。配置类型与对应配置逻辑放在一起，内部直接引用具体文件。配置函数只返回规范化的数据快照，由 adaptor 统一提交 SQLite，pi-adaptor 不直接写数据库。测试按 `tests/config/`、`tests/session/` 对应组织，公共 RPC 子进程夹具在 `tests/fixtures/`。adaptor 与真实 Pi 的端到端测试位于 adaptor 的 `tests/pi/`。

在项目根完成依赖安装和 Pi 模型目录准备后，执行 `npm run build:adaptor`。默认入口是 `client/pi-adaptor/dist/session/rpc-entry.js`；adaptor 配置 `harnesses.pi.cli_path` 可指定其他兼容入口，相对路径按配置文件所在目录解析，其他键会被拒绝。Pi SDK 在子进程启动或历史核对时才加载，Pi 缺少构建或启动失败不会影响 adaptor 收件。上游源码与来源提交逐字节一致，项目适配不得修改 `agents/pi/upstream/`，详见[源码维护与构建说明](../../agents/pi/README.md)。

上游 `RpcClient` 固定继承宿主环境，无法满足实例凭据隔离，因此 pi-adaptor 使用独立的进程传输层，命令和事件格式与原生保持一致。私有配置通过 `SettingsManager.inMemory`、`CredentialStore`、Provider 注册和 ResourceLoader 配置接入，不修改或替换上游实现。MCP、codemode、tool search 通过上游公开的扩展工厂显式加载。

## 目录与生命周期

adaptor 只管理 `<agent_root>/<agent_id>/` 和其中的 `workspace/`。`prepare()` 在接入 Agent 或保存配置时创建 Pi 私有目录：

```text
<agent_root>/<agent_id>/
├── workspace/                  # adaptor 管理，RPC cwd
├── pi-config/                  # MCP、Skills、扩展和上下文资源
└── sessions/<session_id>/      # Pi 原生 JSONL 历史，session_id 为 adaptor 主会话 ID
```

使用顺序是：创建对象，保存 `nativeRef`，订阅 `onEvent()`，调用 `open()`；之后调用 `sendInput({id,text})`、`getState()`、`abort()`，最后 `close()`。一个对象只能打开一次；关闭后若需恢复，按同一 `nativeRef` 创建新对象。原生引用中的会话文件必须位于 `sessions/<session_id>/`，否则拒绝启动并提示按迁移流程处理；`describeSession()` 只把会话文件路径提供给页面展示。

- `open()` 校验模型、思考强度和必填提示词，为本实例启动 loopback 凭据服务，再通过独立的 fd 3 管道传递启动快照和凭据服务连接。认证来自 adaptor 的 `SecretStore`，不读取旧配置文件、宿主机密钥、云认证链或工作目录模型设置。缺少配置时抛出 `ConfigurationError`；检查失败会关闭进程并清理派生文件。
- `open()` 核对稳定的原生 session ID：优先使用确切的会话文件，没有保存路径时在会话目录中按 ID 查找。文件确实存在后才返回持久的恢复路径。模型选择以当前私有配置为准，不从旧历史恢复。
- `sendInput()` 发送原生 `prompt` 命令并设置 `streamingBehavior: 'steer'`，返回输入 ID 和 `started`／`queued`／`handled` 回执。已知的压缩拒绝可以重试，缺少模型或认证的拒绝需修改配置，其他错误保守地按结果未知处理。
- `onEvent()` 只发出可展示的文本、工具名称与阶段、队列数量、活动和错误，不暴露原始 response、模型 headers 或工具参数。`agent_start`／`agent_settled`／`compaction_*`／`auto_retry_*` 分别映射为公共阶段 `turn_start`／`turn_end`／`compaction_*`／`retry_*`。迟到的原生 response 不参与输入状态更新。
- `getState()` 验证身份并返回精简状态；打开后每 10 秒自动检查一次，同一实例最多一个在途检查，关闭后不再发布结果。探活失败会转为公共的 `fatal` 错误事件，adaptor 无需理解 Pi 的阶段名称。
- `readLiveConfig()` 通过原生 RPC 读取当前进程的实际模型、思考强度和可用模型（只含 Provider、ID 和名称）。`applyLiveConfig()` 只接受 `provider`、`model`、`thinking_level`，其他字段抛出 `RestartRequiredError`；依次发送 `set_model`、`set_thinking_level`，再重新 `get_state`，返回实际状态和用于重启的配置快照，不会重建进程、修改模型定义或认证。原生拒绝时同样回读实际状态并返回错误；传输失败或状态无法确认时抛错，由 adaptor 停止派发并关闭实例。
- `recoverInputs(inputs)` 用 Pi 原生历史解析器读取已写入文件的 user 文本，在 Pi 内部匹配完整输入，只向 adaptor 返回确切确认的输入 ID，可在关闭后调用。未找到或被扩展改写的输入不会被判定为未执行，而是保留为待恢复；不重建模型上下文。
- `close()` 先等待进行中的凭据续期提交完成并撤销凭据服务，再给 abort 最多 3 秒，然后停止子进程（SIGTERM，约 1 秒后可 SIGKILL）。历史与绑定由 adaptor 保留。

## 配置

`PiSettings` 包含 `settings`、`models`，保存在 adaptor `main_session.config_json`；各 Provider 的 API Key／OAuth 保存在 `auth_json`。表单可填写 Provider、Model、思考强度、接口地址（Base URL）、协议、API Key 和系统提示词；目录与扩展均由程序管理，不通过运行配置表单暴露。Provider 与 Model 必须同时填写；显式清空两项后回到待配置，认证保留。内置模型保留 Pi 的能力和兼容参数，已有自定义模型的其他参数也保留。Base URL 不能包含请求路径、查询参数或 URL 认证信息。思考强度保存到 `settings.defaultThinkingLevel`，启动时明确传给 SDK，覆盖历史中的旧选择；实际强度按模型支持范围处理。`readModelOptions()` 只返回可公开的候选和认证是否存在，作为 `options.model_options` 提供给前端。

API Key 按字面值保存；留空保留已有 Key，显式清除才删除；切换 Provider 不复制 Key，其他 Provider 和 OAuth 数据保留。配置读取只返回 `has_api_key`／`has_oauth`，不回显密钥或认证 headers。`saveRuntimeConfig()` 返回完整配置、认证和独立提示词，由 adaptor 原子持久化。

提示词是必填字符串，原样保留 Markdown，UTF-8 上限 1 MiB；没有默认或追加模式。启动时直接传给 ResourceLoader，不读取任何 `SYSTEM.md`／`APPEND_SYSTEM.md`。自定义正文替换 Pi 默认主体，项目指令、Skills 和工作目录信息仍按 Pi 规则追加，原生工具和历史保留。

Pi SDK 的完整模型覆盖配置要求文件路径（`modelsPath`），因此每个进程在私有 `.runtime-*/` 目录（目录 0700、文件 0600）中由数据库快照生成 `models.json` 和模型缓存。它们只服务当前进程，父进程关闭时删除，从不作为配置来源或回写来源。模型配置不执行命令，也不解析宿主环境引用。

Pi 子进程只继承启动所需的环境变量，不读取宿主机模型密钥、云认证环境或用户目录中的云认证链。工作目录的 `.pi/settings.json` 和旧历史不能替代数据库配置。普通 Pi CLI 保持上游行为。

## 凭据服务

`CredentialServer` 是每个 `PiSession` 独立的 loopback HTTP 服务，使用随机 Bearer 凭据，只能通过 adaptor 传入的 `SecretStore` 访问当前 Agent 的认证条目，Pi 层不直接依赖 SQLite。子进程中的 `remoteCredentials()` 实现公开的异步 CredentialStore：并发读取共享同一个在途快照；每次修改先获取 Provider 租约，读取最新值，执行 SDK 回调后提交。OAuth 续期成功后，即使模型请求已取消也必须保存结果。租约 30 秒超时后，该进程的凭据服务整体失效。关闭时先只允许提交或释放，等待进行中的续期写入完成后再撤销，然后才停止子进程。

## MCP

`OpenConfig.mcpServers` 接收 `McpConnection[]`，每项只有 `{name,url,headers?}`。`open()` 在启动 RPC 前将托管项写入本实例的 `pi-config/mcp.json`，使用 HTTP transport、`enabled: true` 和 `exposure: direct`，因此 Pi 原生 MCP 客户端会直接向模型提供这些工具。配置目录权限为 `0700`、文件为 `0600`，原子替换并保留其他 MCP 项；每次重启都会更新托管配置。配置损坏、符号链接指向目录外、同名命名空间冲突，或工作目录 `.pi/mcp.json` 覆盖托管项时，抛出 `ConfigurationError`。

通用 IM 工具、登录与续期、MCP Server 和访问凭据签发都属于 adaptor。pi-adaptor 只处理 Pi 配置、凭据桥接及 RPC，不查询 IM、不读取 adaptor SQLite，也不管理通用 MCP 服务的生命周期。MCP 凭据由 adaptor 传入，独立于 IM Token，不写入 `PiSettings`、模型请求或对外运行状态。

`npm test --workspace=@starrychat/pi-adaptor` 使用真实进程传输、确定性的 JSONL 子进程和上游 SDK，覆盖生命周期、热更新、环境变量隔离、凭据服务租约、提示词、MCP 配置与异常边界。外部模型调用不在自动化测试范围内。
