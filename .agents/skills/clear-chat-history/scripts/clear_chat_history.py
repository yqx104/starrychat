#!/usr/bin/env python3
"""Clear all chat history across IM, Trigger, Adaptor, Agent sessions, and local logs while preserving accounts and configurations."""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
import time
import urllib.error
import urllib.request

REPO_ROOT = Path(__file__).resolve().parents[4]
LOCALDEPLOY = REPO_ROOT / "localdeploy"
LOCALLOG = REPO_ROOT / "locallog"

DSN_PATTERN = re.compile(r"^([^:@]+)(?::(.*))?@(tcp|unix)\(([^)]+)\)/([^?]+)(?:\?.*)?$")


def load_json_config(service: str) -> tuple[Path, dict]:
    cfg_path = LOCALDEPLOY / service / "config.json"
    if not cfg_path.is_file():
        raise RuntimeError(f"Missing configuration file: localdeploy/{service}/config.json")
    return cfg_path, json.loads(cfg_path.read_text(encoding="utf-8"))


def run_mysql(service: str, sql: str) -> str:
    _, cfg = load_json_config(service)
    dsn = cfg.get("mysql_dsn")
    if not isinstance(dsn, str) or not dsn:
        raise RuntimeError(f"Missing mysql_dsn in localdeploy/{service}/config.json")
    match = DSN_PATTERN.match(dsn)
    if not match:
        raise RuntimeError(f"Unsupported mysql_dsn format in localdeploy/{service}/config.json")
    user, password, proto, addr, database = match.groups()

    env = os.environ.copy()
    if password is not None:
        env["MYSQL_PWD"] = password

    if proto == "tcp":
        host, port = addr.rsplit(":", 1) if ":" in addr else (addr, "3306")
        cmd = ["mysql", "--protocol=TCP", "-h", host, "-P", port, "-u", user, database, "-Nse", sql]
    else:
        cmd = ["mysql", "--protocol=SOCKET", "-S", addr, "-u", user, database, "-Nse", sql]

    result = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=30)
    if result.returncode != 0:
        # Never echo DSNs, passwords, or raw config values.
        stderr = (result.stderr or "").strip().splitlines()
        hint = stderr[-1] if stderr else f"exit code {result.returncode}"
        raise RuntimeError(f"MySQL command failed for {service}: {hint}")
    return result.stdout.strip()


def resolve_adaptor_paths() -> tuple[Path, Path, str]:
    cfg_path, cfg = load_json_config("adaptor")
    sqlite_raw = cfg.get("sqlite_path")
    agent_root_raw = cfg.get("agent_root")
    address = cfg.get("address") or "127.0.0.1:4183"
    if not isinstance(sqlite_raw, str) or not sqlite_raw:
        raise RuntimeError("Missing sqlite_path in localdeploy/adaptor/config.json")
    if not isinstance(agent_root_raw, str) or not agent_root_raw:
        raise RuntimeError("Missing agent_root in localdeploy/adaptor/config.json")
    sqlite_path = (cfg_path.parent / sqlite_raw).resolve()
    agent_root = Path(agent_root_raw).resolve()
    if not sqlite_path.is_file():
        raise RuntimeError("Adaptor SQLite database file does not exist.")
    return sqlite_path, agent_root, address


def collect_stats(sqlite_path: Path, agent_root: Path) -> dict:
    im_row = run_mysql(
        "im",
        "SELECT "
        "(SELECT COUNT(*) FROM participants), "
        "(SELECT COUNT(*) FROM participant_accounts), "
        "(SELECT COUNT(*) FROM conversations), "
        "(SELECT COUNT(*) FROM conversation_members), "
        "(SELECT COUNT(*) FROM messages), "
        "(SELECT COUNT(*) FROM trigger_outbox WHERE operation <> 'register_agent'), "
        "(SELECT COUNT(*) FROM trigger_outbox WHERE operation = 'register_agent');",
    ).split("\t")

    trig_row = run_mysql(
        "trigger",
        "SELECT "
        "(SELECT COUNT(*) FROM agents), "
        "(SELECT COUNT(*) FROM channels), "
        "(SELECT COUNT(*) FROM deliveries);",
    ).split("\t")

    conn = sqlite3.connect(f"file:{sqlite_path}?mode=ro", uri=True)
    try:
        adaptor_agents = conn.execute("SELECT COUNT(*) FROM agents").fetchone()[0]
        adaptor_providers = conn.execute("SELECT COUNT(*) FROM provider_credentials").fetchone()[0]
        adaptor_sessions = conn.execute("SELECT COUNT(*) FROM main_session").fetchone()[0]
        adaptor_inbox = conn.execute("SELECT COUNT(*) FROM inbox").fetchone()[0]
        adaptor_refs = conn.execute("SELECT COUNT(*) FROM main_session WHERE native_ref_json IS NOT NULL").fetchone()[0]
    finally:
        conn.close()

    jsonl_files: list[Path] = []
    runtime_dirs: list[Path] = []
    workspace_entries: list[Path] = []
    if agent_root.is_dir():
        for agent_dir in sorted(agent_root.iterdir()):
            if not agent_dir.is_dir() or agent_dir.name.startswith("."):
                continue
            sessions_dir = agent_dir / "sessions"
            if sessions_dir.is_dir():
                for item in sessions_dir.rglob("*"):
                    if item.is_file() and item.name.endswith(".jsonl"):
                        jsonl_files.append(item)
                    elif item.is_dir() and item.name.startswith(".runtime-"):
                        runtime_dirs.append(item)
            ws_dir = agent_dir / "workspace"
            if ws_dir.is_dir():
                for child in ws_dir.iterdir():
                    workspace_entries.append(child)

    log_files: list[Path] = []
    non_empty_logs = 0
    if LOCALLOG.is_dir():
        for log_file in sorted(LOCALLOG.rglob("*.log")):
            if log_file.is_file():
                log_files.append(log_file)
                if log_file.stat().st_size > 0:
                    non_empty_logs += 1

    return {
        "im": {
            "participants_kept": int(im_row[0]),
            "accounts_kept": int(im_row[1]),
            "conversations": int(im_row[2]),
            "conversation_members": int(im_row[3]),
            "messages": int(im_row[4]),
            "trigger_outbox_chat": int(im_row[5]),
            "trigger_outbox_register_kept": int(im_row[6]),
        },
        "trigger": {
            "agents_kept": int(trig_row[0]),
            "channels": int(trig_row[1]),
            "deliveries": int(trig_row[2]),
        },
        "adaptor": {
            "agents_kept": adaptor_agents,
            "providers_kept": adaptor_providers,
            "main_sessions_kept": adaptor_sessions,
            "inbox": adaptor_inbox,
            "native_refs_to_reset": adaptor_refs,
        },
        "files": {
            "jsonl_files": jsonl_files,
            "runtime_dirs": runtime_dirs,
            "workspace_entries": workspace_entries,
            "log_files": log_files,
            "non_empty_logs": non_empty_logs,
        },
    }


def print_summary(label: str, stats: dict, keep_workspace: bool) -> None:
    im = stats["im"]
    tr = stats["trigger"]
    ad = stats["adaptor"]
    fl = stats["files"]
    print(f"=== {label} ===")
    print(
        f"IM       | keep: participants={im['participants_kept']}, accounts={im['accounts_kept']}, "
        f"register_outbox={im['trigger_outbox_register_kept']} | "
        f"chat: conversations={im['conversations']}, members={im['conversation_members']}, "
        f"messages={im['messages']}, chat_outbox={im['trigger_outbox_chat']}"
    )
    print(
        f"Trigger  | keep: agents={tr['agents_kept']} | "
        f"chat: channels={tr['channels']}, deliveries={tr['deliveries']}"
    )
    print(
        f"Adaptor  | keep: agents={ad['agents_kept']}, providers={ad['providers_kept']}, "
        f"main_session={ad['main_sessions_kept']} | "
        f"chat: inbox={ad['inbox']}, native_ref_json!=NULL={ad['native_refs_to_reset']}"
    )
    ws_note = "kept (--keep-workspace)" if keep_workspace else "to clear"
    print(
        f"Files    | session .jsonl={len(fl['jsonl_files'])}, .runtime-*={len(fl['runtime_dirs'])}, "
        f"workspace entries={len(fl['workspace_entries'])} ({ws_note}), "
        f"non-empty logs={fl['non_empty_logs']}/{len(fl['log_files'])}"
    )


def run_lifecycle_script(script_name: str) -> None:
    script = LOCALDEPLOY / script_name
    if not script.is_file():
        raise RuntimeError(f"Missing lifecycle script: localdeploy/{script_name}")
    result = subprocess.run([str(script)], cwd=REPO_ROOT, capture_output=True, text=True, timeout=120)
    if result.stdout.strip():
        print(result.stdout.strip())
    if result.returncode != 0:
        stderr = (result.stderr or "").strip()
        raise RuntimeError(f"localdeploy/{script_name} failed" + (f": {stderr}" if stderr else ""))


def verify_adaptor_agents(address: str) -> None:
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    url = f"http://{address}/agents"
    deadline = time.time() + 10.0
    last_payload = None
    while time.time() < deadline:
        try:
            with opener.open(url, timeout=2) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            agents = data.get("agents", [])
            last_payload = agents
            enabled = [a for a in agents if a.get("enabled")]
            errors = [f"{a.get('name')}: {a.get('last_error')}" for a in agents if a.get("last_error")]
            if errors:
                raise RuntimeError("Agent startup error detected: " + "; ".join(errors))
            if all(a.get("connection_state") == "online" and a.get("session_status") in ("idle", "unconfigured") for a in enabled):
                summary = ", ".join(
                    f"{a.get('name')}(enabled={a.get('enabled')}, conn={a.get('connection_state')}, session={a.get('session_status')})"
                    for a in agents
                )
                print(f"Verified adaptor agents: {summary or 'none'}")
                return
        except urllib.error.URLError:
            pass
        time.sleep(0.5)
    raise RuntimeError(f"Adaptor agents did not settle in time: {last_payload}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true", help="Inspect counts and files without stopping services or modifying data.")
    parser.add_argument("--keep-workspace", action="store_true", help="Do not delete files inside <agent_root>/<agent_id>/workspace/.")
    parser.add_argument("--keep-logs", action="store_true", help="Do not truncate locallog/*/*.log files.")
    parser.add_argument("--keep-stopped", action="store_true", help="Leave local services stopped after cleaning.")
    args = parser.parse_args()

    sqlite_path, agent_root, adaptor_address = resolve_adaptor_paths()
    before = collect_stats(sqlite_path, agent_root)
    print_summary("Before Cleanup (Dry Run)" if args.dry_run else "Before Cleanup", before, args.keep_workspace)

    if args.dry_run:
        return

    print("\nStopping local services...")
    run_lifecycle_script("stop.sh")

    # Re-collect file list after stopping services so any final flush is captured.
    stopped_stats = collect_stats(sqlite_path, agent_root)

    run_mysql(
        "im",
        "START TRANSACTION; "
        "DELETE FROM messages; "
        "DELETE FROM conversation_members; "
        "DELETE FROM conversations; "
        "DELETE FROM trigger_outbox WHERE operation <> 'register_agent'; "
        "COMMIT;",
    )

    run_mysql(
        "trigger",
        "START TRANSACTION; "
        "DELETE FROM deliveries; "
        "DELETE FROM channels; "
        "COMMIT;",
    )

    conn = sqlite3.connect(str(sqlite_path))
    try:
        conn.execute("PRAGMA foreign_keys = ON")
        conn.execute("BEGIN IMMEDIATE")
        conn.execute("DELETE FROM inbox")
        conn.execute("DELETE FROM sqlite_sequence WHERE name = 'inbox'")
        conn.execute("UPDATE main_session SET native_ref_json = NULL")
        conn.commit()
    finally:
        conn.close()

    for item in stopped_stats["files"]["jsonl_files"]:
        if item.exists():
            item.unlink()
    for runtime_dir in stopped_stats["files"]["runtime_dirs"]:
        if runtime_dir.exists():
            shutil.rmtree(runtime_dir)

    if not args.keep_workspace:
        for entry in stopped_stats["files"]["workspace_entries"]:
            if not entry.exists() and not entry.is_symlink():
                continue
            if entry.is_dir() and not entry.is_symlink():
                shutil.rmtree(entry)
            else:
                entry.unlink()

    if not args.keep_logs:
        for log_file in stopped_stats["files"]["log_files"]:
            if log_file.is_file():
                log_file.write_bytes(b"")

    after = collect_stats(sqlite_path, agent_root)
    print()
    print_summary("After Cleanup (While Stopped)", after, args.keep_workspace)

    if not args.keep_stopped:
        print("\nStarting local services...")
        run_lifecycle_script("start.sh")
        verify_adaptor_agents(adaptor_address)


if __name__ == "__main__":
    try:
        main()
    except RuntimeError as exc:
        raise SystemExit(f"ERROR: {exc}") from None
