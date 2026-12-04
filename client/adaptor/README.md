# 本机 Adaptor

TypeScript 后端使用 SQLite 保存接入的 IM Agent 和本机收件箱；React/Vite 前端通过同源 `/adaptor-api` 代理调用后端。每个启用的 Agent 有一条到 Trigger 的 WS/WSS 连接。浏览器关闭不会停止后端接收。

本版完成账号接入、连接状态、启停与重新认证、消息落盘 ACK、去重和离线重连补发，并通过 [pi-adaptor](../pi-adaptor/README.md) 接入 Pi 主会话。Agent 登记、会话订阅、退订、解散和消息通过 IM 的持久化队列同步到 Trigger，消息经 WS 投递到 adaptor，再由 Dispatcher 默认以 `steer` 提交到该 Agent 的主会话。Pi 通过 adaptor 的通用 IM MCP 工具查询和发送消息；文本、工具活动和错误在本机页面展示，主子 session 暂未实现。

## 后端目录与职责

后端源码位于 `src/`，按职责分层：

| 目录 | 职责 |
| --- | --- |
| `cmd/` | `main.ts` 组装服务并管理启停；`init-db.ts` 显式初始化空库。 |
| `config/` | 读取配置、校验配置项和解析本机路径。 |
| `http/` | 请求解析、路由分发、响应与错误处理；`mcp.ts` 负责本机 HTTP MCP 传输和认证入口。 |
| `service/` | 账号接入与启停、会话生命周期与恢复、输入派发、收件落盘后 ACK，以及 `im-mcp.ts` 中的通用工具和身份绑定。 |
| `repository/` | SQLite 访问、收件去重和原子状态更新；私有文件保存独立 MCP 访问凭据。 |
| `clients/` | IM HTTP 调用、Trigger WS 连接/心跳/重连/协议收发和运行器注册入口。 |
| `model/` | 内部共享数据类型和业务错误。 |

HTTP 层调用业务层，业务层使用存储层和外部客户端；客户端不访问 SQLite。Trigger 客户端通过回调交付消息，`service/connections.ts` 先完成落盘，再调用客户端发送 ACK，最后唤醒派发器。`sql/schema.sql` 继续保存当前完整结构，测试位于 `tests/`。

公共运行接口位于 [contracts](contracts/README.md)。`Sessions` 只负责配置修改时机、会话调度与恢复状态，通过 `clients/harnesses.ts` 的静态列表选择驱动；当前默认且唯一的驱动是 Pi。模型、认证、提示词、扩展和 Pi 私有目录的读写校验由 pi-adaptor 处理。SQLite 保存驱动标识、配置和原生引用，公共层不解释引用字段；先保存驱动生成的引用再打开会话，恢复时只消费驱动确认的输入 ID。现有 Pi 数据格式、目录及 HTTP 配置响应保持兼容，不需要数据库迁移。

## 本机运行

需要 Node.js 24 或更高版本，使用内置 `node:sqlite`。在仓库根安装依赖并构建：

```sh
npm install --ignore-scripts --no-audit --no-fund
# 首次构建且缺少模型目录数据时执行（需要访问公开模型目录）
npm run hydrate:model-data --workspace=@starrychat/pi-agent
npm run build:adaptor
```

私有配置放在 `localdeploy/adaptor/config.json`，权限 `0600`，目录权限 `0700`：

```json
{
  "address": "127.0.0.1:4183",
  "im_base_url": "http://127.0.0.1:4180",
  "trigger_ws_url": "ws://127.0.0.1:4182/agent-connections",
  "adaptor_id": "本机首次生成并保留的实例标识",
  "sqlite_path": "adaptor.sqlite",
  "agent_root": "/Users/你的用户名/Desktop/starryChatWorkspace"
}
```

SQLite 路径相对于配置文件。`agent_root` 必须显式配置为绝对路径，指向各 Agent 目录的共同父目录；旧的 `data_root` 配置不再接受。Pi 默认运行 `client/pi-adaptor/dist/session/rpc-entry.js`，通过公开 SDK 注入私有配置后执行上游原生 RPC；可用本机配置 `pi_cli_path` 指定其他兼容的适配入口。首次创建空库需要显式执行以下命令，已存在的数据库会被拒绝；服务启动只检查表结构，不自动建表或改表：

```sh
node client/adaptor/src/cmd/init-db.ts "$PWD/localdeploy/adaptor/config.json"
node client/adaptor/dist/cmd/main.js "$PWD/localdeploy/adaptor/config.json"
```

另一个终端启动前端：

```sh
ADAPTOR_API_TARGET=http://127.0.0.1:4183 npm run dev --workspace=@starrychat/adaptor-web
```

页面地址 `http://127.0.0.1:5174/`，后端 `http://127.0.0.1:4183/`。`localdeploy/` 和 `locallog/` 是 Git 忽略的本机运行目录，不随仓库分发；如果使用本机启停脚本，启动前完成构建与数据库准备，停止时向 adaptor 发送 SIGTERM 并等待退出，不能提前关闭数据库或只杀父进程。后端会先停止接收与派发、中止并关闭 Pi，再关闭 SQLite。

已有 SQLite 结构需要变更时，按 [AGENTS.md](../../AGENTS.md) 的约定操作：

1. 核对目标数据库并停止所有访问该库的应用服务。
2. 将需要保留的账号、凭据和消息等数据备份到仓库外的本机私有目录。
3. 使用本机 SQLite 管理连接直接执行必要的结构变更和配套 SQL，保留消息本地 ID 和去重约束。
4. 同步更新 `sql/schema.sql`、受影响的代码和测试；该文件只保存当前完整结构，供阅读和新建空库使用。
5. 重新构建并启动服务，验证数据库结构、服务启动及受影响接口。
6. 验证完成后删除之前的备份，这是必须完成的步骤。

仓库不维护迁移脚本、迁移目录、迁移版本记录或迁移框架。启动只检查当前结构，不自动建表或改表；结构不匹配时拒绝启动并提示按上述流程处理。

## Pi 配置与生命周期

首次成功接入账号时，adaptor 在 `<agent_root>/<agent_id>/` 下自动创建 `workspace/`、`sessions/`；创建失败时不会保存本机 Agent 记录。当前只注册 `harness=pi`，每个 Agent 的配置统一保存在 SQLite 的 `main_session` 行中。`config_json` 包含 `settings`、`models` 和 `extensions`；`auth_json` 保存各 Provider 的 API Key／OAuth；`system_prompt` 是独立 TEXT 字段。目录由 adaptor 管理，前端只读展示。

运行配置可填写 Provider、Model、思考强度、接口地址（Base URL）、协议、API Key、系统提示词和扩展路径。Provider 与 Model 必须同时填写；显式清空两项后回到待配置，认证保留。内置模型保留 Pi 的能力和兼容参数；已有自定义模型的其他参数也保留。Base URL 不包含请求路径、查询参数或 URL 认证信息。思考强度保存到 `settings.defaultThinkingLevel`，启动时明确传给 SDK，实际强度按模型支持范围处理；历史中的模型和思考强度不能覆盖本次配置。

提示词只有替换语义，不提供 Pi 默认模式。保存时要求非空 Markdown 文本，原样存入 `system_prompt`，UTF-8 上限 **1 MiB（1,048,576 字节）**；前端、接口和 SQLite 约束都检查大小。NULL 仅表示尚未配置，不能启动 Pi。前端完整配置表单提交正文，热更新仅提交模型与思考强度；API 省略字段可保留原值，但首次保存必须提供非空正文。项目指令、Skills 和工作目录信息仍按 Pi 的规则加入，工具能力不变。实例忽略原 `SYSTEM.md`、工作目录 `.pi/SYSTEM.md` 和所有 `APPEND_SYSTEM.md`。

API Key 按字面值存入 `auth_json`，留空保留已有 Key，显式清除才删除；切换 Provider 不复制 Key，其他 Provider 和 OAuth 数据保留。GET 只返回 `has_api_key`／`has_oauth`，不回显密钥或认证 headers。状态轮询不读取认证和提示词字段。保存和启停按 Agent 串行执行；完整配置用一个 SQLite 语句原子保存，热更新仅写 `config_json`，不会覆盖正在续期的认证。两者都保留主会话 ID 与原生历史引用；不维护 JSON 文件与数据库之间的双向同步。

启动时，adaptor 读取配置并通过独立进程管道传入 Pi 子进程。`SettingsManager.inMemory` 使用设置快照，提示词直接传给 ResourceLoader。Pi SDK 的完整模型覆盖配置要求文件路径，因此只在本次进程的私有 `.runtime-*/` 目录生成派生的 `models.json` 与模型缓存，关闭时删除；它们不是配置源，不回写数据库。旧 `pi-config/settings.json`、`models.json`、`auth.json` 不参与启动。资源目录中的 MCP、Skills、扩展及项目上下文规则保持不变。

认证由子进程的公开 `CredentialStore` 访问 adaptor 的临时 loopback HTTP 接口：每个进程使用独立随机凭据，只能访问对应 Agent；并发读取合并为一次在途快照。OAuth 的读取、续期、写入在 Provider 独占租约内完成，直接更新 `auth_json`，不会覆盖其他 Provider。停用时先等待正在进行的续期提交，再撤销进程凭据并关闭 Pi。租约超时使旧进程的写入权限失效；普通设置无需运行时回写。

Pi 子进程只继承启动所需环境变量，通过公开 SDK 接口接入配置，不修改上游。不读取宿主机模型密钥、云认证环境或用户目录云认证链；模型配置不执行命令或解析宿主环境引用。工作目录 `.pi/settings.json` 和旧历史不能替代数据库配置。普通 Pi CLI 保持上游行为。

缺少模型选择、系统提示词、私有认证或所选模型不可用时显示“待配置”；检查过程中创建的 RPC 会被关闭，不保留可派发实例。Trigger 连接、收件落盘和 ACK 继续工作，输入保留为 `pending`，配置完成前不提交给 Pi。IM 登录与模型认证互相独立。

每个配置完整且启用的 Agent 常驻一个 Pi 主会话及一个 RPC 进程。来自不同单聊、群聊的输入汇入该主会话，并保留消息、发送者、来源和引用信息。统一的“启用／停用 Agent”控制 Trigger 连接和 Pi 进程；“中止当前执行”只中止工作。网络重连和重新认证不会更换主会话；Pi 故障不影响收件，Trigger 断线不停止 Pi。浏览器关闭不影响后台运行。

运行中的实例可直接切换已有 `provider`／`model` 和 `thinking_level`，沿用原生 `get_available_models`、`set_model`、`set_thinking_level`、`get_state` RPC。模型必须已加载且可用，不能新增或清空；模型选择和思考强度可分别提交。进程、会话和历史保持不变，当前请求继续，后续模型请求使用新配置。按回读的实际模型与思考强度保存，重启后继续使用；思考强度可能被 Pi 按模型能力调整。两条设置命令不具备原子性：原生拒绝时回读并保存实际状态，返回 `409 RUNTIME_UPDATE_FAILED`；超时、连接断开或落库失败时停止派发并关闭实例，返回 `503 RUNTIME_UPDATE_UNCERTAIN`，需停用后检查配置再启用。

认证、接口、提示词、扩展等其他配置仍需先停用 Agent，保存后在下次启用时生效。“待配置”状态可在 Agent 启用时直接编辑；点“保存并检查”，检查成功才启动并继续派发积压输入。修改配置保留原有历史。异常实例关闭后保留错误状态，由用户停用／重新启用重试，不自动循环重启。每个实例每 10 秒探测一次，单次 RPC 超时 30 秒；关闭先给 abort 最多 3 秒，再以 SIGTERM 停止子进程，约 1 秒后可使用 SIGKILL 清理。

目录布局如下；停用、重启和重新认证都会复用同一 Agent 的目录，文件不会被清空。工作目录决定 Pi 的初始执行位置，不提供文件访问隔离。

```text
<agent_root>/<agent_id>/
├── workspace/                  # RPC cwd，工作文件
├── pi-config/                  # MCP、Skills、扩展和上下文资源
└── sessions/<session_id>/      # Pi 原生 JSONL 历史
```

已有 Agent 调整 `agent_root` 时必须先停服、备份，再手动搬迁其工作文件、Pi 私有配置和历史，并同步 SQLite 的 `main_session.cwd`、`native_ref_json.session_file`。保持 Agent、主会话和 Pi 原生会话 ID 不变；原工作目录若由项目或其他 Agent 共用，应先核对文件归属。验证启动和历史恢复后删除备份。启动不会自动搬迁或改写旧路径；路径不符合新布局时拒绝启动该 Pi 实例并显示错误，收件服务继续运行。

## 数据和鉴权

完整表结构在 [sql/schema.sql](sql/schema.sql)：

- `agents`：IM 身份、显示名与用户名缓存、短期 Bearer Token、到期时间、启用设置和时间戳。账号密码仅用于登录，不落盘；MVP 的 Token 保存在私有 SQLite 文件内，不返回给浏览器。
- `main_session`：每个 Agent 一个稳定主 session，保存 harness、工作目录、`config_json`、`auth_json`、独立 `system_prompt`、驱动拥有的原生引用及毫秒时间戳 `updated_at`。Pi 历史保存在 `<agent_root>/<agent_id>/sessions/<session_id>/`；首次打开前保存 Pi 生成的 ID，文件实际生成后再保存路径，未启动的新增会话引用可为空。
- `inbox`：本地递增 ID、接收 Agent、消息 ID、channel ID、完整消息 JSON、投递状态、接收回执、最近错误和接收时间。`(agent_id, message_id)` 唯一；按本地 ID 提交输入，不用不同 IM 会话各自的 `message_seq` 做全局排序。

后端把账号交给 IM 登录，确认 `kind=agent` 后使用 IM 返回的 ID，不允许客户端自行指定身份。Trigger 在每次 WS 握手时调用 IM `/auth/me` 验证身份，并通过 `ready` 帧将 IM 续签的 Token 返回给本机后端保存。客户端到期前重连续签，过期的凭据需要重新认证；Trigger 到期关闭连接。IM 使用七天滚动有效期，已签发且未过期的 Token 没有即时撤销能力。

在线状态保存在进程内存中。`enabled` 才是数据库中的连接意图，重启后重新建立连接。Trigger 单实例内，同一 Agent 同时只能有一条活动连接；冲突时展示状态并重试。`adaptor_id` 是本机实例标识，不授予账号权限。

## IM MCP 与 Pi 接入

现有环回 HTTP 服务提供 `/mcp`，使用标准 Streamable HTTP 的无状态 JSON 响应模式。每次请求单独创建 MCP server/transport，认证绑定当前 Agent；不共享 MCP 会话状态，不建立额外 Trigger 连接，不负责推送唤醒。MCP 在 adaptor 运行期间可用，不依赖某个 Pi 会话启停。

| 工具 | 输入与结果 |
| --- | --- |
| `im_whoami` | 无参数；调用 IM 验证登录并返回 `{participant}`。 |
| `im_list_conversations` | 无参数；返回 `{conversations}`，包含隐藏和已解散状态。 |
| `im_get_conversation` | `conversation_id`；返回 `{conversation,members}`，便于识别单聊对象和 @ 目标。 |
| `im_list_participants` | 可选 `kind: human/agent`；返回 `{participants}`。 |
| `im_list_messages` | `conversation_id`、`limit`（默认 20，最大 50）、互斥的 `before_seq/after_seq`；返回 `{messages,has_more}`，按会话内序号升序，读取 IM 完整历史。 |
| `im_send_message` | `conversation_id,content`，可选 `quoted_message_id,mentioned_agent_ids`；返回 `{message}`。 |

工具返回结构化 JSON，并提供同内容的 MCP text。身份来自访问凭据，不接受 `agent_id`／`sender_id` 参数；所有消息操作显式指定会话。群聊只有 `mentioned_agent_ids` 会触发对应 Agent。发送成功仅表示 IM 已保存；网络中断、服务端错误或成功响应无法解析时返回 `SEND_RESULT_UNKNOWN`，需查询历史核实，客户端不自动重发。IM 登录失效返回 `IM_AUTH_REQUIRED`，在 adaptor 页面重新认证后原 MCP 配置可继续使用。

首次为 Agent 提供连接配置时，adaptor 在 `<sqlite_path>.mcp-credentials.json` 中原子保存该 Agent 的随机 MCP 凭据，文件权限 `0600`；文件与 SQLite 同处私有运行目录，重启复用。它只用于访问本机 MCP，不是 IM Token。IM Token 仍保存在 SQLite，由每次调用动态读取；HTTP 响应续期回写采用原 Token 比较，迟到响应不会覆盖重新认证或 Trigger 已保存的凭据。凭据文件损坏时拒绝启动，不静默覆盖。

adaptor 只向会话工厂传递 `{name,url,headers}`。pi-adaptor 在启动 RPC 前将托管项写入 `<agent_root>/<agent_id>/pi-config/mcp.json`，设为 `exposure: direct`，保留其他 MCP 配置。工作目录 `.pi/mcp.json` 的同名覆盖会被拒绝，以免改变绑定身份。无需手动改 Pi 配置；MCP 凭据不进入浏览器响应、模型工具参数或 SQLite 的运行配置。

本次不改数据库表。停止旧 adaptor、执行 `npm run build:adaptor`、启动新版后，已有 Pi Agent 会在恢复时自动获得 MCP 配置。skill + CLI 方案已废弃；Codex 和 Claude Code 的配置与运行适配留待后续。

## HTTP 接口

浏览器访问以下路径时加 `/adaptor-api` 前缀。后端只监听环回地址，写操作使用 JSON，浏览器请求要求同源。

| 方法与路径 | 请求／响应 |
| --- | --- |
| `GET /healthz` | SQLite 可用时返回 `{status:"ok"}` |
| `GET /config` | 返回 `adaptor_id`、`im_base_url`、`trigger_ws_url` |
| `POST /mcp` | 标准 MCP JSON-RPC；必须携带该 Agent 的本机 MCP Bearer 凭据，工具结果不返回 IM Token。 |
| `GET /agents` | 返回 `{agents}`，不含 Token，附带连接状态、连接时间和最近错误 |
| `POST /agents` | `{username,password}`；成功 `201 {agent}`，默认启用；重复接入返回 `409` |
| `PATCH /agents/{id}` | `{enabled:boolean}`；返回 `{agent}` |
| `POST /agents/{id}/reauthenticate` | `{username,password}`；必须是同一 IM Agent，返回 `{agent}` |
| `GET /agents/{id}/inbox` | 可选 `before_id`、`limit`（默认 50，最大 100）；返回 `{messages,has_more}`，按本地 ID 降序 |
| `GET /agents/{id}/runtime` | 返回 `{runtime,hot_update,available_models,model_options,configuration_issue,directories:{cwd,pi_config_dir,sessions_dir}}`；运行中 `hot_update=true`，`available_models` 来自当前 Pi，只有 `{provider,id,name}`，选择值来自实际状态；其他情况读取 SQLite。`model_options` 包含完整配置候选、接口和认证是否已保存，不含密钥；`sessions_dir` 是历史根目录 |
| `PATCH /agents/{id}/runtime` | 保存 `{harness:"pi",config:{provider?,model?,thinking_level?,base_url?,api?,api_key?,clear_api_key?,system_prompt?,extensions?}}`；运行中仅允许非空的模型选择和／或思考强度，直接应用后保存实际状态。停用或待配置时可完整保存；`system_prompt` 非空，UTF-8 上限 1 MiB，省略保留；`api_key` 留空保留、`clear_api_key=true` 清除，两者互斥；拒绝客户端指定目录 |
| `GET /agents/{id}/main-session` | 返回主会话引用、状态、模型名称、实际 `thinking_level`、队列数量、错误和派发阻塞状态 |
| `POST /sessions/{id}/abort` | JSON `{}`；中止当前执行，保留进程与 Agent 启用状态 |
| `GET /sessions/{id}/events` | 可选 `after`、`epoch`；返回 `{epoch,events,truncated}`，以进程 epoch 识别后端重启 |
| `POST /sessions/{id}/inputs/{input_id}/resolve` | 停用后核对历史，再提交 `{action:"retry"或"accepted",confirmed:true}`；仅处理拒绝／待恢复记录 |

连接状态为 `disabled`、`connecting`、`online`、`reconnecting`、`auth_required` 或 `conflict`。会话状态独立展示：`unconfigured`、`starting`、`idle`、`busy`、`compacting`、`stopping`、`disabled` 或 `error`。停用不会删除收件记录、历史或云端账号。前端每两秒轮询；每个 session 缓存最近 300 条执行事件，不持久化，重启后清空。Pi 原生历史仍保留。

## 投递约定

Trigger `GET /agent-connections` 接受 Bearer 身份凭据。协议帧为：

```text
ready    {agent_id, token, expires_at}       Trigger → adaptor
delivery {agent_id, channel_id, message}     Trigger → adaptor
ack      {message_id}                       adaptor → Trigger
```

客户端先提交 SQLite 写入，再发送 ACK。重复消息只补发 ACK；写入失败会断开，等待 Trigger 重发。Trigger 对每个 Agent 的每个 channel 独立投递：从已入库消息中按 `message_seq` 取未确认队首，每个 channel 最多一条在途，收到 ACK 后再推进；不同 channel 共用 WS，各自等待 ACK 和重试。五秒未确认则重发，十五秒发一次 Ping，四十五秒无 Pong 断开。客户端断线后每两秒重连。ACK 只表示本机接收成功，不表示 Pi 已执行。

落盘与 ACK 完成后唤醒 Dispatcher；派发失败不影响 ACK。后台每 2 秒补扫。每个 session 只有一个派发流程，其他 session 可并行推进；每条输入只等待 RPC 接收回执，不等模型执行完成。压缩等明确暂时拒绝按 1、2、4、8、16、30 秒退避，后续输入不越过队首。

投递状态是 `pending`、`sending`、`accepted`、`rejected`、`needs_recovery`。回执 `started`／`queued`／`handled` 分别代表启动、排队或扩展处理，都不代表业务任务完成；空闲依据 `agent_settled` 与状态查询，不依据 `agent_end`。

关闭和恢复时，pi-adaptor 使用 Pi 的原生解析器核对持久化 user 输入是否与带本地输入 ID 的完整信封一致，并返回已确认的输入 ID；公共层不读取或匹配原生历史文本。找到确切记录可确认已接收；扩展改写了输入、队列未落盘、RPC 断开等无法核对的情况进入待恢复，暂停该 session。重启不会把 `sending` 直接回退为 `pending`，也不会自动重放未知结果。页面提供停用后核对与重试操作；重试可能再次执行原工具。已保存的历史文件缺失时必须恢复文件，不能静默新建空上下文。仅有 `handled` 回执且没有模型历史的空会话可按原 ID 重新打开。

## 验证

```sh
npm run test:adaptor
TRIGGER_TEST_MYSQL=1 go test -race ./server/backend/trigger/...
```

Node 测试使用真实临时 SQLite、原生 RPC 协议子进程与 Pi SDK，验证并发、顺序、去重、启停、异常恢复、旧库结构拒绝启动且数据不变和 HTTP 接口；另通过真实 Pi RPC 和本地 OpenAI 兼容模拟模型执行文件工具，验证 steering、事件和重启历史。Go 集成测试使用仓库外的隔离 MySQL、真实 IM 服务、Trigger WS、Node adaptor 和真实 Pi RPC，从 IM 建会话、群聊 @、发消息到 Pi 输出验证完整链路，并保留原有鉴权、ACK、重连和恢复覆盖。模型服务仅为环回地址上的确定性测试服务，不验证外部模型服务或个人模型凭据。所有测试账号与消息仅存在于临时测试库。
