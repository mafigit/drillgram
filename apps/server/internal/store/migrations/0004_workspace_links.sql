-- Links to a workspace (J137), one of each kind at most: whoever opens the view link may look at
-- the workspace while that link is on; whoever opens the invite link becomes a member, with the
-- link's role. The token is kept as it is, not hashed: the owner copies the link again later.
CREATE TABLE workspace_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('view', 'invite')),
  role text NOT NULL CHECK (role IN ('editor', 'viewer') AND (kind = 'invite' OR role = 'viewer')),
  token text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, kind)
);

-- Who opened a view link: a viewer of its workspace for as long as that link is on. A new link,
-- or none, takes them all out.
CREATE TABLE workspace_link_viewers (
  link_id uuid NOT NULL REFERENCES workspace_links ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  PRIMARY KEY (link_id, user_id)
);
CREATE INDEX workspace_link_viewers_user ON workspace_link_viewers (user_id);
