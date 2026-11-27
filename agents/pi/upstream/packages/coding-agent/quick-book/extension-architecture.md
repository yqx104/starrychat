# Extension 架构图

```mermaid
flowchart TB
    subgraph load["① 加载与注册"]
        direction LR
        resource["ResourceLoader"] --> loader["loader.ts<br/>加载扩展，提供 ExtensionAPI"]
        loader -->|调用扩展工厂| extension["扩展实现<br/>内置扩展 / 用户自定义扩展"]
        extension -->|注册事件、工具、命令| registered["Extension<br/>保存已注册的内容"]
    end

    subgraph runtime["② 运行"]
        direction LR
        session["AgentSession"] -->|创建、持有并发送事件| runner["ExtensionRunner<br/>分发事件，管理扩展"]
        runner -->|取出扩展工具| wrapper["wrapper.ts<br/>包装成 AgentTool"]
        wrapper -->|由 AgentSession 设置| agent["Agent"]
    end

    registered -->|传入| runner
```

`ResourceLoader` 加载扩展，扩展通过 `ExtensionAPI` 注册事件、工具和命令，加载结果保存在 `Extension` 对象中。

`AgentSession` 将加载结果交给 `ExtensionRunner`，由 runner 分发事件；扩展工具经过包装后，由 `AgentSession` 设置给 `Agent`。
