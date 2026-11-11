CREATE TABLE family_access_codes (
    family_id TEXT PRIMARY KEY NOT NULL REFERENCES families(id),
    code_hash TEXT NOT NULL UNIQUE CHECK (
        length(code_hash) = 64 AND code_hash NOT GLOB '*[^0-9a-f]*'
    ),
    created_at INTEGER NOT NULL CHECK (created_at >= 0)
) STRICT;

CREATE TABLE sessions (
    id TEXT PRIMARY KEY NOT NULL,
    family_id TEXT NOT NULL REFERENCES families(id),
    token_hash TEXT NOT NULL UNIQUE CHECK (
        length(token_hash) = 64 AND token_hash NOT GLOB '*[^0-9a-f]*'
    ),
    created_at INTEGER NOT NULL CHECK (created_at >= 0),
    expires_at INTEGER NOT NULL CHECK (expires_at > created_at),
    revoked INTEGER NOT NULL DEFAULT 0 CHECK (revoked IN (0, 1))
) STRICT;

CREATE INDEX sessions_family_id ON sessions (family_id);
CREATE INDEX sessions_expires_at ON sessions (expires_at);

-- One persistent, atomic attempt counter per source. No raw IPs or codes.
CREATE TABLE login_rate_limits (
    key_hash TEXT PRIMARY KEY NOT NULL CHECK (
        length(key_hash) = 64 AND key_hash NOT GLOB '*[^0-9a-f]*'
    ),
    attempts INTEGER NOT NULL CHECK (attempts BETWEEN 1 AND 11),
    expires_at INTEGER NOT NULL CHECK (expires_at >= 0)
) STRICT;

CREATE INDEX login_rate_limits_expires_at ON login_rate_limits (expires_at);
