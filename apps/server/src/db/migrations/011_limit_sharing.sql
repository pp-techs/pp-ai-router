-- How a key group's limit is counted: `pool` = one total shared by all member keys; `each` = every member
-- key gets the limit on its own usage. Ignored for a key's own limits.
ALTER TABLE limits ADD COLUMN sharing TEXT NOT NULL DEFAULT 'pool' CHECK (sharing IN ('pool','each'));
