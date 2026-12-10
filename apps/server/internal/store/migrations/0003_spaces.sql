-- Spaces (J133): a team's workspaces under one name, with members of their own. A member of a
-- space may open each workspace in it with their role in the space, unless the workspace gives
-- them more as a member of its own.
CREATE TABLE spaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE space_members (
  space_id uuid NOT NULL REFERENCES spaces ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (space_id, user_id)
);
CREATE INDEX space_members_user ON space_members (user_id);

-- A workspace is in one space or in none; a space that is deleted leaves its workspaces in none.
ALTER TABLE workspaces ADD COLUMN space_id uuid REFERENCES spaces ON DELETE SET NULL;
CREATE INDEX workspaces_space ON workspaces (space_id);

-- A member of a space marks its workspaces as any member does, without being a member of the
-- workspace itself: the marks hang on the workspace and the user now. They still go with the
-- access to the workspace; the store takes them away where that ends (forgetMarks).
ALTER TABLE workspace_marks
  DROP CONSTRAINT workspace_marks_workspace_id_user_id_fkey,
  ADD FOREIGN KEY (workspace_id) REFERENCES workspaces ON DELETE CASCADE,
  ADD FOREIGN KEY (user_id) REFERENCES users ON DELETE CASCADE;
