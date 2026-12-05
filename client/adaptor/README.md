# 本机 Adaptor

TypeScript 后端使用 SQLite 保存接入的 IM Agent 和本机收件箱；React/Vite 前端通过同源 `/adaptor-api` 代理调用后端。每个启用的 Agent 有一条到 Trigger 的 WS/WSS 连接。浏览器关闭不会停止后端接收。

本版完成账号接入、连接状态、启停与重新认证、消息落盘 ACK、去重和离线重连补发，并通过运行器（harness）接口管理每个 Agent 的主会话。运行器在接入 Agent 时选择，之后不能更换；目前注册的运行器只有 [Pi](../pi-adaptor/README.md)。Agent 登记、会话订阅、退订、解散和消息经 IM 的持久化队列同步到 Trigger，再经 WS 投递到 adaptor，最后由 Dispatcher 默认以 `steer` 提交到该 Agent 的主会话。运行器通过 adaptor 的通用 IM MCP 工具查询和发送消息；文本、工具活动和错误在本机页面展示，主子 session 暂未实现。

## 后端目录与职责

后端源码位于 `src/`，按职责分层：

| 目录 | 职责 |
| --- | --- |
| `cmd/` | `main.ts` 组装服务并管理启停；`harnesses.ts` 是唯一注册具体运行器的位置；`init-db.ts` 显式初始化空库。 |
| `config/` | 读取配置、校验配置项和解析本机路径。 |
| `http/` | 请求解析、路由分发、响应与错误处理；`mcp.ts` 负责本机 HTTP MCP 传输和认证入口。 |
| `service/` | 账号接入与启停、主会话生命周期与恢复、输入派发、收件落盘后 ACK，以及 `im-mcp.ts` 中的通用工具和身份绑定。 |
| `repository/` | SQLite 访问、收件去重和原子状态更新；私有文件保存独立的 MCP 访问凭据。 |
| `clients/` | IM HTTP 调用，以及 Trigger WS 连接、心跳、重连和协议收发。 |
| `model/` | 内部共享数据类型和业务错误。 |

HTTP 层调用业务层，业务层使用存储层和外部客户端；客户端不访问 SQLite。Trigger 客户端通过回调交付消息，`service/connections.ts` 先完成落盘，再让客户端发送 ACK，最后唤醒派发器。`sql/schema.sql` 保存当前完整结构；测试位于 `tests/`，其中 `tests/pi/` 是使用 Pi 的端到端测试。

公共运行接口见 [contracts](contracts/README.md)。`Sessions` 只负责配置修改时机、会话调度与恢复状态，不 import 任何具体运行器；运行器列表由 `cmd/main.ts` 注入。运行器配置、私密数据、目录布局和原生引用的结构都由运行器解释，SQLite 只保存运行器标识和这些不透明数据。adaptor 先保存运行器生成的引用再打开会话；恢复时只采纳运行器确认的输入 ID。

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

SQLite 路径相对于配置文件。`agent_root` 必须显式配置为绝对路径，指向各 Agent 目录的共同父目录；旧的 `data_root` 配置不再接受。可选的 `harnesses` 对象按运行器 ID 存放各自的选项，由对应运行器校验，例如 `{"pi":{"cli_path":"..."}}` 指定其他兼容的 Pi 入口，相对路径按配置文件所在目录解析。未注册的运行器 ID 会导致启动失败；旧的 `pi_cli_path` 不再接受。首次创建空库需要显式执行以下命令，已存在的数据库会被拒绝；服务启动只检查表结构，不自动建表或改表：

```sh
node client/adaptor/src/cmd/init-db.ts "$PWD/localdeploy/adaptor/config.json"
node client/adaptor/dist/cmd/main.js "$PWD/localdeploy/adaptor/config.json"
```

另一个终端启动前端：

```sh
ADAPTOR_API_TARGET=http://127.0.0.1:4183 npm run dev --workspace=@starrychat/adaptor-web
```

页面地址 `http://127.0.0.1:5174/`，后端 `http://127.0.0.1:4183/`。`localdeploy/` 和 `locallog/` 是 Git 忽略的本机运行目录，不随仓库分发。如果使用本机启停脚本，启动前要完成构建与数据库准备；停止时向 adaptor 发送 SIGTERM 并等待其退出，不能提前关闭数据库或只杀父进程。后端会先停止接收与派发，中止并关闭运行器实例，最后关闭 SQLite。

已有 SQLite 结构需要变更时，按 [AGENTS.md](../../AGENTS.md) 的约定操作：

1. 核对目标数据库并停止所有访问该库的应用服务。
2. 将需要保留的账号、凭据和消息等数据备份到仓库外的本机私有目录。
3. 使用本机 SQLite 管理连接直接执行必要的结构变更和配套 SQL，保留消息本地 ID 和去重约束。
4. 同步更新 `sql/schema.sql`、受影响的代码和测试；该文件只保存当前完整结构，供阅读和新建空库使用。
5. 重新构建并启动服务，验证数据库结构、服务启动及受影响接口。
6. 验证完成后删除之前的备份，这是必须完成的步骤。

仓库不维护迁移脚本、迁移目录、迁移版本记录或迁移框架。启动只检查当前结构，不自动建表或改表；结构不匹配，或存在缺少 `main_session` 的 Agent 时，拒绝启动并提示按上述流程处理。

## 运行器与主会话

接入账号时需从 `GET /harnesses` 的列表中选择运行器，第一个为默认选项。IM 登录成功后，adaptor 创建 `<agent_root>/<agent_id>/workspace/`，调用运行器的 `prepare()` 创建其私有目录，再在同一个 SQLite 事务中写入 `agents` 行和 `main_session` 行；任一步失败都不会保存 Agent。运行器写入 `main_session.harness` 后不能更换，避免把一种历史交给另一种运行器。重新认证不涉及运行器。

每个 Agent 的配置统一保存在 `main_session` 行中：`config_json` 是运行器设置，`auth_json` 是运行器按条目保存的私密数据，`system_prompt` 是所有运行器共享的独立 TEXT 字段。系统提示词必须为非空文本，UTF-8 上限 **1 MiB（1,048,576 字节）**；NULL 表示尚未配置，不能启动。前端、接口和 SQLite 约束都检查大小。读取配置时不返回私密数据；运行器实例只能通过本实例专属的 `SecretStore` 读取和按条目写回私密数据，实例关闭后该句柄立即失效。目录由 adaptor 和运行器管理，前端只读展示。

保存和启停按 Agent 串行执行。完整配置用一条 SQLite 语句原子保存；热更新只写 `config_json`，不会覆盖运行中写回的私密数据。两种方式都保留主会话 ID 与原生历史引用。运行器缺少必要配置时（打开会话时抛出 `ConfigurationError`）显示“待配置”，不保留可派发实例。Trigger 连接、收件落盘和 ACK 照常工作，输入保留为 `pending`，配置完成前不会提交。IM 登录与运行器认证互相独立。

每个配置完整且启用的 Agent 常驻一个主会话实例。来自不同单聊、群聊的输入汇入该主会话，并保留消息、发送者、来源和引用信息。统一的“启用／停用 Agent”同时控制 Trigger 连接和运行器实例；“中止当前执行”只中止当前工作。网络重连和重新认证不会更换主会话；运行器故障不影响收件，Trigger 断线也不会停止运行器。浏览器关闭不影响后台运行。

运行中的实例若实现了热更新，可直接修改运行器允许的字段（Pi 为已加载的模型和思考强度）：进程、会话和历史保持不变，按回读的实际状态保存，重启后继续生效。原生拒绝时也保存实际状态，并返回 `409 RUNTIME_UPDATE_FAILED`；需要重启才能生效的字段返回 `409 AGENT_ENABLED`；超时、连接断开或落库失败时停止派发并关闭实例，返回 `503 RUNTIME_UPDATE_UNCERTAIN`，需停用后检查配置再启用。

其他配置需要先停用 Agent，保存后在下次启用时生效。处于“待配置”状态的 Agent 在启用时也可直接编辑；点“保存并检查”，检查成功才启动并继续派发积压的输入。修改配置会保留原有历史。异常实例关闭后保留错误状态，由用户停用／重新启用来重试，不会自动循环重启。

停用、重启和重新认证都会复用同一 Agent 的目录，文件不会被清空。工作目录决定运行器的初始执行位置，但不提供文件访问隔离。各运行器的私有目录、配置项、认证方式和超时见对应适配包；Pi 见 [pi-adaptor](../pi-adaptor/README.md)。

已有 Agent 调整 `agent_root` 时，必须先停服、备份，再手动搬迁其工作文件和运行器私有目录，并同步 SQLite 的 `main_session.cwd` 以及原生引用中的路径（Pi 为 `native_ref_json.session_file`）。Agent、主会话和原生会话 ID 保持不变；原工作目录若由项目或其他 Agent 共用，应先核对文件归属。验证启动和历史恢复后删除备份。启动不会自动搬迁或改写旧路径；路径不符合新布局时拒绝启动该实例并显示错误，收件服务继续运行。

## 数据和鉴权

完整表结构在 [sql/schema.sql](sql/schema.sql)：

- `agents`：IM 身份、显示名与用户名缓存、短期 Bearer Token、到期时间、启用设置和时间戳。账号密码仅用于登录，不落盘；MVP 的 Token 保存在私有 SQLite 文件内，不返回给浏览器。
- `main_session`：每个 Agent 一个稳定的主 session，接入时创建，保存运行器标识、工作目录、`config_json`、`auth_json`、独立的 `system_prompt`、运行器拥有的原生引用及毫秒时间戳 `updated_at`。会话首次打开前保存运行器生成的引用；尚未启动过的会话，其引用可以为空。
- `inbox`：本地递增 ID、接收 Agent、消息 ID、channel ID、完整消息 JSON、投递状态、接收回执、最近错误和接收时间。`(agent_id, message_id)` 唯一；按本地 ID 提交输入，不用不同 IM 会话各自的 `message_seq` 做全局排序。

后端把账号交给 IM 登录，确认 `kind=agent` 后使用 IM 返回的 ID，不允许客户端自行指定身份。Trigger 在每次 WS 握手时调用 IM `/auth/me` 验证身份，并通过 `ready` 帧把 IM 续签的 Token 返回给本机后端保存。客户端在到期前重连以续签，过期的凭据需要重新认证；Trigger 会在到期时关闭连接。IM 使用七天滚动有效期，已签发且未过期的 Token 无法即时撤销。

在线状态保存在进程内存中。`enabled` 才是数据库中的连接意图，重启后据此重新建立连接。在 Trigger 单实例内，同一 Agent 同一时间只能有一条活动连接；冲突时展示状态并重试。`adaptor_id` 是本机实例标识，不授予账号权限。

## IM MCP 与运行器接入

现有环回 HTTP 服务提供 `/mcp`，使用标准 Streamable HTTP 的无状态 JSON 响应模式。每次请求单独创建 MCP server/transport，认证绑定当前 Agent；不共享 MCP 会话状态，不建立额外的 Trigger 连接，也不负责推送唤醒。MCP 在 adaptor 运行期间可用，不依赖任何运行器实例的启停。

| 工具 | 输入与结果 |
| --- | --- |
| `im_whoami` | 无参数；调用 IM 验证登录并返回 `{participant}`。 |
| `im_list_conversations` | 无参数；返回 `{conversations}`，包含隐藏和已解散状态。 |
| `im_get_conversation` | `conversation_id`；返回 `{conversation,members}`，便于识别单聊对象和 @ 目标。 |
| `im_list_participants` | 可选 `kind: human/agent`；返回 `{participants}`。 |
| `im_list_messages` | `conversation_id`、`limit`（默认 20，最大 50）、互斥的 `before_seq/after_seq`；返回 `{messages,has_more}`，按会话内序号升序，读取 IM 完整历史。 |
| `im_send_message` | `conversation_id,content`，可选 `quoted_message_id,mentioned_agent_ids`；返回 `{message}`。 |

工具返回结构化 JSON，并附带相同内容的 MCP text。身份来自访问凭据，不接受 `agent_id`／`sender_id` 参数；所有消息操作都要显式指定会话。群聊中只有 `mentioned_agent_ids` 会触发对应 Agent。发送成功仅表示 IM 已保存；网络中断、服务端错误或成功响应无法解析时返回 `SEND_RESULT_UNKNOWN`，需要查询历史核实，客户端不会自动重发。IM 登录失效时返回 `IM_AUTH_REQUIRED`，在 adaptor 页面重新认证后，原 MCP 配置可以继续使用。

首次为 Agent 提供连接配置时，adaptor 在 `<sqlite_path>.mcp-credentials.json` 中原子保存该 Agent 的随机 MCP 凭据，文件权限 `0600`；该文件与 SQLite 位于同一私有运行目录，重启后复用。它只用于访问本机 MCP，不是 IM Token。IM Token 仍保存在 SQLite，每次调用时动态读取；HTTP 响应带来的续期写回会先比较原 Token，迟到的响应不会覆盖重新认证或 Trigger 已保存的凭据。凭据文件损坏时拒绝启动，不会静默覆盖。

adaptor 只向运行器传递 `{name,url,headers}`，由运行器决定如何配置自身的 MCP 客户端；Pi 的接入方式见 [pi-adaptor](../pi-adaptor/README.md)。MCP 凭据不会出现在浏览器响应、模型工具参数或 SQLite 的运行配置中。

## HTTP 接口

浏览器访问以下路径时加 `/adaptor-api` 前缀。后端只监听环回地址，写操作使用 JSON，浏览器请求要求同源。

| 方法与路径 | 请求／响应 |
| --- | --- |
| `GET /healthz` | SQLite 可用时返回 `{status:"ok"}` |
| `GET /config` | 返回 `adaptor_id`、`im_base_url`、`trigger_ws_url` |
| `GET /harnesses` | 返回已注册的运行器 `{harnesses:[{id,label}]}`，第一个为默认选项 |
| `POST /mcp` | 标准 MCP JSON-RPC；必须携带该 Agent 的本机 MCP Bearer 凭据，工具结果不返回 IM Token。 |
| `GET /agents` | 返回 `{agents}`，不含 Token，附带运行器、连接状态、连接时间和最近错误 |
| `POST /agents` | `{username,password,harness}`；成功 `201 {agent}`，默认启用；未注册的运行器返回 `400`，重复接入返回 `409` |
| `PATCH /agents/{id}` | `{enabled:boolean}`；返回 `{agent}` |
| `POST /agents/{id}/reauthenticate` | `{username,password}`；必须是同一 IM Agent，运行器不变，返回 `{agent}` |
| `GET /agents/{id}/inbox` | 可选 `before_id`、`limit`（默认 50，最大 100）；返回 `{messages,has_more}`，按本地 ID 降序 |
| `GET /agents/{id}/runtime` | 返回 `{harness,live,config,options,directories,configuration_issue}`。`config` 是表单值，`options` 是表单所需的安全元数据，两者都由运行器解释，不含密钥。实例运行且支持热更新时 `live=true`，`config`／`options` 叠加运行器回读的实际状态；否则读取 SQLite |
| `PATCH /agents/{id}/runtime` | 只接受 `{config}`，字段由运行器校验；运行器在接入时确定，拒绝客户端指定目录。运行中只能修改运行器允许热更新的字段，直接应用后保存实际状态；停用或待配置时可完整保存。`config.system_prompt` 非空，UTF-8 上限 1 MiB |
| `GET /agents/{id}/main-session` | 返回主会话 `{session_id,harness,cwd,history}`、状态、模型、实际 `thinking_level`、队列数量、错误和派发阻塞状态；`history` 是运行器提供的展示路径 |
| `POST /sessions/{id}/abort` | JSON `{}`；中止当前执行，保留进程与 Agent 启用状态 |
| `GET /sessions/{id}/events` | 可选 `after`、`epoch`；返回 `{epoch,events,truncated}`，以进程 epoch 识别后端重启 |
| `POST /sessions/{id}/inputs/{input_id}/resolve` | 停用后核对历史，再提交 `{action:"retry"或"accepted",confirmed:true}`；仅处理拒绝／待恢复记录 |

连接状态为 `disabled`、`connecting`、`online`、`reconnecting`、`auth_required` 或 `conflict`。会话状态单独展示：`unconfigured`、`starting`、`idle`、`busy`、`compacting`、`stopping`、`stopped`、`disabled` 或 `error`。停用不会删除收件记录、历史或云端账号。前端每两秒轮询一次；每个 session 在内存中缓存最近 300 条执行事件，不持久化，重启后清空。事件阶段使用运行器无关的公共词汇，运行器原生历史仍然保留。

## 投递约定

Trigger `GET /agent-connections` 接受 Bearer 身份凭据。协议帧为：

```text
ready    {agent_id, token, expires_at}       Trigger → adaptor
delivery {agent_id, channel_id, message}     Trigger → adaptor
ack      {message_id}                       adaptor → Trigger
```

客户端先提交 SQLite 写入，再发送 ACK。重复消息只补发 ACK；写入失败时断开连接，等待 Trigger 重发。Trigger 对每个 Agent 的每个 channel 独立投递：从已入库消息中按 `message_seq` 取未确认的队首，每个 channel 最多一条在途，收到 ACK 后再推进；不同 channel 共用一条 WS，各自等待 ACK 和重试。五秒未确认则重发，每十五秒发一次 Ping，四十五秒收不到 Pong 则断开。客户端断线后每两秒重连一次。ACK 只表示本机已接收，不表示运行器已执行。

落盘与 ACK 完成后唤醒 Dispatcher；派发失败不影响 ACK。后台每 2 秒补扫一次。每个 session 只有一个派发流程，不同 session 可以并行推进；每条输入只等待运行器的接收回执，不等模型执行完成。压缩等明确的暂时拒绝按 1、2、4、8、16、30 秒退避，后续输入不会越过队首。

投递状态有 `pending`、`sending`、`accepted`、`rejected`、`needs_recovery`。回执 `started`／`queued`／`handled` 分别表示已启动、已排队和已被扩展处理，都不代表业务任务完成。

关闭和恢复时，运行器核对持久化的输入是否与带本地输入 ID 的完整信封一致，并返回已确认的输入 ID；公共层不读取或匹配原生历史文本。找到确切记录即可确认已接收；扩展改写了输入、队列未落盘、实例连接断开等无法核对的情况进入待恢复，并暂停该 session。重启不会把 `sending` 直接回退为 `pending`，也不会自动重放结果未知的输入。页面提供停用后核对与重试的操作；重试可能再次执行原工具。已保存的历史文件缺失时必须恢复文件，不能静默新建空上下文。仅有 `handled` 回执、没有模型历史的空会话可以按原 ID 重新打开。

## 验证

```sh
npm run test:adaptor
TRIGGER_TEST_MYSQL=1 go test -race ./server/backend/trigger/...
```

`npm run test:core --workspace=@starrychat/adaptor-backend` 运行通用测试：使用真实临时 SQLite 和测试运行器，覆盖接入时选择运行器、配置与热更新时机、私密数据句柄失效、并发、去重、启停、异常恢复、旧库结构拒绝启动且数据不变，以及 HTTP 接口。除入口进程测试需要已构建的 Pi 适配包外，通用测试不依赖具体运行器。`npm run test:pi --workspace=@starrychat/adaptor-backend` 使用原生 RPC 协议子进程、Pi SDK、真实 Pi RPC 和本地 OpenAI 兼容模拟模型，验证派发顺序、steering、热更新、事件、提示词、MCP 工具执行和重启后的历史。Go 集成测试使用仓库外的隔离 MySQL、真实 IM 服务、Trigger WS、Node adaptor 和真实 Pi RPC，从 IM 建会话、群聊 @、发消息到 Pi 输出验证完整链路，并保留原有的鉴权、ACK、重连和恢复覆盖。模型服务只是环回地址上的确定性测试服务，不验证外部模型服务或个人模型凭据。所有测试账号与消息只存在于临时测试库中。
