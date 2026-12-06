-- Key groups: a named set of virtual keys. A limit on a group is shared by its members, so it counts
-- the usage of every key in the group together.
CREATE TABLE key_groups (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
) STRICT;

-- A key belongs to at most one group; deleting the group frees its keys.
ALTER TABLE virtual_keys ADD COLUMN group_id TEXT REFERENCES key_groups(id) ON DELETE SET NULL;
CREATE INDEX virtual_keys_group ON virtual_keys(group_id);

-- A limit now belongs to either a key or a group (exactly one). SQLite cannot relax NOT NULL in place,
-- so the table is rebuilt; nothing references it.
CREATE TABLE limits_new (
  id         TEXT PRIMARY KEY,
  key_id     TEXT REFERENCES virtual_keys(id) ON DELETE CASCADE,
  group_id   TEXT REFERENCES key_groups(id) ON DELETE CASCADE,
  metric     TEXT NOT NULL CHECK (metric IN ('usd','input_tokens','output_tokens','total_tokens','requests')),
  window_sec INTEGER CHECK (window_sec IS NULL OR window_sec >= 60),
  mode       TEXT NOT NULL DEFAULT 'fixed' CHECK (mode IN ('fixed','rolling')),
  max_value  REAL NOT NULL CHECK (max_value >= 0),
  created_at INTEGER NOT NULL,
  model      TEXT,
  CHECK ((key_id IS NULL) <> (group_id IS NULL))
) STRICT;
INSERT INTO limits_new (id, key_id, group_id, metric, window_sec, mode, max_value, created_at, model)
SELECT id, key_id, NULL, metric, window_sec, mode, max_value, created_at, model FROM limits;
DROP TABLE limits;
ALTER TABLE limits_new RENAME TO limits;
CREATE INDEX limits_key ON limits(key_id);
CREATE INDEX limits_group ON limits(group_id);
