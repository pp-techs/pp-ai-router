-- A group may restrict models for all its keys (JSON array of globs; NULL = no group restriction).
-- A key must satisfy both its own allowed models and its group's.
ALTER TABLE key_groups ADD COLUMN allowed_models TEXT;
