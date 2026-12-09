-- What a member marks on a workspace for themselves (Home, J131): when they last opened it,
-- and since when it is a favourite of theirs. A member who leaves the workspace takes their
-- marks along, and so does a workspace that is deleted.
CREATE TABLE workspace_marks (
  workspace_id uuid NOT NULL,
  user_id uuid NOT NULL,
  opened_at timestamptz,
  starred_at timestamptz,
  PRIMARY KEY (user_id, workspace_id),
  FOREIGN KEY (workspace_id, user_id) REFERENCES workspace_members ON DELETE CASCADE
);
