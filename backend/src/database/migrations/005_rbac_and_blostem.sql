ALTER TABLE users ADD COLUMN IF NOT EXISTS team_id UUID REFERENCES teams(id);
ALTER TABLE users ADD COLUMN IF NOT EXISTS role VARCHAR(20) DEFAULT 'user';
ALTER TABLE lookups ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id);

-- Backfill team_id for existing owners
UPDATE users u SET team_id = (SELECT id FROM teams t WHERE t.owner_id = u.id LIMIT 1) WHERE team_id IS NULL;
-- Make existing users admins
UPDATE users SET role = 'admin' WHERE role = 'user' AND id IN (SELECT owner_id FROM teams);

-- Update lookups created_by to the team owner for existing lookups
UPDATE lookups l SET created_by = (SELECT owner_id FROM teams t WHERE t.id = l.team_id) WHERE created_by IS NULL;
