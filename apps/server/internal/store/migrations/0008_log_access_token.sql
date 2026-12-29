-- Which access token an agent wrote an entry with (J201): what it may undo is its own. Null for everything
-- a person wrote, and what came from git. No reference: the token may be gone, and to take one back must
-- not look through every log.
ALTER TABLE workspace_log ADD COLUMN access_token_id uuid;
