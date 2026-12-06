CREATE TABLE agents (
    agent_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    username TEXT NOT NULL,
    token TEXT NOT NULL,
    credential_expires_at INTEGER NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE provider_credentials (
    provider_id TEXT PRIMARY KEY NOT NULL,
    base_url TEXT NOT NULL DEFAULT '',
    api TEXT NOT NULL DEFAULT '',
    models_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(models_json) AND json_type(models_json) = 'array'),
    auth_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(auth_json) AND json_type(auth_json) = 'object'),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE inbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    agent_id TEXT NOT NULL REFERENCES agents(agent_id),
    message_id TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    message_json TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','sending','accepted','rejected','needs_recovery')),
    receipt_disposition TEXT CHECK (receipt_disposition IN ('started','queued','handled')),
    last_error TEXT,
    received_at INTEGER NOT NULL,
    UNIQUE (agent_id, message_id)
);
CREATE INDEX inbox_agent_id ON inbox(agent_id, id);

CREATE TABLE main_session (
    session_id TEXT PRIMARY KEY NOT NULL,
    agent_id TEXT NOT NULL UNIQUE REFERENCES agents(agent_id),
    harness TEXT NOT NULL,
    cwd TEXT NOT NULL,
    config_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(config_json) AND json_type(config_json) = 'object'),
    -- NULL means not configured, never Pi's default prompt. Limit UTF-8 bytes, not characters.
    system_prompt TEXT DEFAULT NULL CHECK (system_prompt IS NULL OR
      (typeof(system_prompt) = 'text' AND length(CAST(system_prompt AS BLOB)) <= 1048576
       AND length(trim(system_prompt, char(9,10,11,12,13,32))) > 0 AND instr(system_prompt, char(0)) = 0)),
    native_ref_json TEXT DEFAULT NULL CHECK (native_ref_json IS NULL OR (json_valid(native_ref_json) AND json_type(native_ref_json) = 'object')),
    updated_at INTEGER NOT NULL
);
