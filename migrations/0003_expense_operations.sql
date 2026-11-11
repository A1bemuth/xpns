-- Keep the original successful response even if expense editing is added later.
CREATE TABLE expense_operations (
    family_id TEXT NOT NULL REFERENCES families(id),
    operation_id TEXT NOT NULL CHECK (length(operation_id) BETWEEN 1 AND 128),
    request_json TEXT NOT NULL CHECK (json_valid(request_json)),
    response_json TEXT NOT NULL CHECK (json_valid(response_json)),
    expense_id TEXT NOT NULL UNIQUE REFERENCES expenses(id),
    PRIMARY KEY (family_id, operation_id)
) STRICT;

CREATE INDEX expenses_family_history
    ON expenses (family_id, date DESC, created_at DESC, id ASC);
