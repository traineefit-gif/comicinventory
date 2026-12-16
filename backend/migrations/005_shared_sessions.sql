-- Shared login state for serverless hosting (SESSION_STORE=postgres, the default on Vercel).
-- Holds only SHA-256 hashes of session tokens and login nonces, never the raw values.
CREATE TABLE IF NOT EXISTS "DB_comic_inventory"."SYS_sessions" (
    token_hash text PRIMARY KEY,
    account_id text NOT NULL,
    issued_at bigint NOT NULL,
    last_seen bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS sys_sessions_account_idx ON "DB_comic_inventory"."SYS_sessions" (account_id);

CREATE TABLE IF NOT EXISTS "DB_comic_inventory"."SYS_login_challenges" (
    nonce_hash text PRIMARY KEY,
    expires_at bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS "DB_comic_inventory"."SYS_rate_limits" (
    key text PRIMARY KEY,
    hits integer NOT NULL,
    reset_at bigint NOT NULL
);
