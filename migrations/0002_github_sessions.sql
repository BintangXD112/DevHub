ALTER TABLE users ADD COLUMN github_user_id bigint UNIQUE;

CREATE TABLE browser_sessions (
    token_hash bytea PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);
CREATE INDEX browser_sessions_expiry_idx ON browser_sessions(expires_at);
CREATE INDEX browser_sessions_user_idx ON browser_sessions(user_id);
