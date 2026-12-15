---
name: clear-chat-history
description: >-
  清空本机所有单聊、群聊、消息投递、Adaptor 收件箱、Agent 主会话 JSONL 原生历史及本地运行日志，
  同时完整保留真人与 Agent 账号、模型 Provider 凭据与运行配置，使本地环境恢复到“未聊过天”的初始状态。
  当用户要求“清空聊天记录”、“重置所有会话/单聊/群聊历史”、“恢复到没聊过天的状态”或触发 clear-chat-history 时使用。
---

# 清空本机聊天记录（保留账号与配置）

本 Skill 用于将本地开发环境重置为**“刚创建好账号、刚接入好 Agent、尚未发起任何单聊或群聊”**的干净状态。所有数据库连接与路径均从 `localdeploy/*/config.json` 动态读取，不包含任何硬编码凭据。

## 清理与保留范围

| 模块 | 保留不动 | 清空 / 重置 |
| :--- | :--- | :--- |
| **IM (MySQL)** | `participants`、`participant_accounts`、`trigger_outbox` 中的 `register_agent` | `messages`、`conversation_members`、`conversations`、`trigger_outbox` 中非注册事件 |
| **Trigger (MySQL)** | `agents`（已注册 Agent ID，不可删除） | `deliveries`、`channels` |
| **Adaptor (SQLite)** | `agents`、`provider_credentials`、`main_session` 行本身及 `config_json` / `system_prompt` | 清空 `inbox`（含重置自增序列）；**将 `main_session.native_ref_json` 置为 `NULL`**（否则删 `.jsonl` 后启动会报错） |
| **Agent 目录 (`agent_root`)** | `<agent_id>/pi-config/`、`<agent_id>/workspace/` 空目录本身 | `<agent_id>/sessions/<session_id>/` 下的 `.jsonl` 与 `.runtime-*`；`<agent_id>/workspace/` 下的文件（可用 `--keep-workspace` 保留） |
| **本地日志 (`locallog/`)** | 各服务日志目录 | 截断清空 `locallog/*/*.log`（可用 `--keep-logs` 保留） |

## 执行步骤

1. **先执行 Dry Run 预览现状**：
   运行脚本 [clear_chat_history.py](./scripts/clear_chat_history.py) 查看待清理的数据量与文件数：
   ```bash
   python3 .agents/skills/clear-chat-history/scripts/clear_chat_history.py --dry-run
   ```
   - 若输出中 `workspace entries` 大于 `0` 且用户未明确表态是否清理 Agent 工作区文件，先向用户确认是否需要加上 `--keep-workspace`。

2. **执行停服清理并重启验证**：
   脚本会自动按约定调用 `localdeploy/stop.sh` 停服、在事务内清理三库数据与磁盘文件/日志，再调用 `localdeploy/start.sh` 启动服务并校验 `/agents` 状态：
   ```bash
   python3 .agents/skills/clear-chat-history/scripts/clear_chat_history.py
   ```
   可选参数：
   - `--keep-workspace`：保留 `<agent_root>/<agent_id>/workspace/` 下的文件不删除。
   - `--keep-logs`：保留 `locallog/*/*.log` 不清空。
   - `--keep-stopped`：清理完毕后保持停服状态，不自动启动服务。

3. **结果核验与提醒**：
   - 确认脚本输出 `After Cleanup (While Stopped)` 中各项聊天计数均为 `0`，且重启后输出 `Verified adaptor agents`（已启用的 Agent `last_error` 为空、状态为 `idle` 或 `unconfigured`）。
   - 提醒用户**刷新已打开的浏览器页面**（`im-web` 与 `adaptor-web`），清除前端页面内存中的旧会话列表。
