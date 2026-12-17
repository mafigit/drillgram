-- Custom icon sets (#104): a space keeps a library of icon sets for all its workspaces. Its
-- owners and editors add and remove sets, its members read them. A workspace that uses an icon
-- copies it into its own log, so nothing here is ever needed to show a workspace. Each picture is
-- in the narrow form the web app sanitises it into (internal/icons checks it); its size is in
-- bytes, the form being ASCII. A space deleted takes its library along.
CREATE TABLE space_icon_sets (
  space_id uuid NOT NULL REFERENCES spaces ON DELETE CASCADE,
  prefix text NOT NULL,
  name text NOT NULL,
  licence text NOT NULL,
  author text NOT NULL DEFAULT '',
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (space_id, prefix)
);

CREATE TABLE space_icons (
  space_id uuid NOT NULL,
  prefix text NOT NULL,
  name text NOT NULL,
  svg text NOT NULL,
  PRIMARY KEY (space_id, prefix, name),
  FOREIGN KEY (space_id, prefix) REFERENCES space_icon_sets ON DELETE CASCADE
);
