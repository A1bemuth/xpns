CREATE TABLE invitations (
    code TEXT PRIMARY KEY NOT NULL CHECK (length(code) = 6 AND code NOT GLOB '*[^ABCDEFGHJKLMNPQRSTUVWXYZ23456789]*'),
    created_at INTEGER NOT NULL,
    used_at INTEGER,
    group_id TEXT UNIQUE REFERENCES groups(id),
    CHECK ((used_at IS NULL) = (group_id IS NULL))
) STRICT;
