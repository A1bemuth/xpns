-- Retain expenses referenced by saved creation responses.
ALTER TABLE expenses ADD COLUMN deleted_at TEXT;
