CREATE TABLE families (
    id TEXT PRIMARY KEY NOT NULL,
    currency TEXT NOT NULL DEFAULT 'VND' CHECK (currency = 'VND'),
    time_zone TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh'
        CHECK (time_zone = 'Asia/Ho_Chi_Minh'),
    created_at TEXT NOT NULL
) STRICT;

CREATE TABLE expenses (
    id TEXT PRIMARY KEY NOT NULL,
    family_id TEXT NOT NULL REFERENCES families(id),
    amount INTEGER NOT NULL CHECK (amount BETWEEN 1 AND 999999999999),
    description TEXT NOT NULL CHECK (length(description) <= 140),
    category TEXT NOT NULL CHECK (
        category IN ('groceries', 'cafe', 'transport', 'rent', 'fun', 'other')
    ),
    date TEXT NOT NULL CHECK (
        length(date) = 10
        AND date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
        AND date BETWEEN '1900-01-01' AND '2100-12-31'
        AND date(date, '+0 days') IS date
    ),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX expenses_family_date_created_at
    ON expenses (family_id, date, created_at);
