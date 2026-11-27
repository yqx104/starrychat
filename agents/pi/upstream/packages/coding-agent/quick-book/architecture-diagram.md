# Coding Agent 架构图

```mermaid
flowchart TB
    Mode["交互入口<br/>终端 / RPC / 单次输出"]
    SDK["createAgentSession<br/>创建并组装"]
    Runtime["AgentSessionRuntime<br/>管理当前会话"]
    Session["AgentSession<br/>会话协调中心"]

    Mode --> Runtime --> Session
    SDK -.-> Session

    Session --> Agent["Agent + agent-loop<br/>执行 Agent 循环"]
    Agent --> Model["ModelRuntime<br/>模型与认证"]
    Model --> PiAI["pi-ai<br/>模型接口"]
    Agent --> Tools["Tools<br/>工具实现"]

    Session --> Support

    subgraph Support["AgentSession 使用的模块"]
        direction TB

        subgraph Management["会话、配置与资源"]
            direction LR
            History["SessionManager<br/>会话记录"] ~~~ Settings["SettingsManager<br/>配置"] ~~~ Resources["ResourceLoader<br/>Skills / AGENTS.md"]
        end

        subgraph Capabilities["其他能力"]
            direction LR
            Extension["Extensions<br/>扩展"] ~~~ Compaction["Compaction<br/>上下文压缩"]
        end

        Management ~~~ Capabilities
    end

    style Session fill:#ede9fe,stroke:#6d28d9,color:#2e1065,stroke-width:2px
```

实线表示调用或使用，虚线表示创建和组装。
