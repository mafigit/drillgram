-- A workspace kept in a git repository as well (J199). One row for each workspace that is, or that is on its way
-- to it: "Next" makes the row with a key, and "Connect" sets connected_at. The row of a key that was never
-- connected is shown again to the same workspace, so there is one at most, and goes 7 days after it was last asked
-- for. A server that ends in the middle of the first sync leaves connected_at without synced_at: it is taken up again.
CREATE TABLE workspace_git (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces ON DELETE CASCADE,
  asked_at timestamptz NOT NULL DEFAULT now(),
  connected_at timestamptz,

  -- Where: the SSH address (in one form: ssh://user@host/path, or user@host:path for a path from the user's own
  -- folder), one branch, one file. The three are in one index, which takes 2,704 bytes in a row.
  address text NOT NULL CHECK (octet_length(address) BETWEEN 1 AND 1000),
  branch text NOT NULL CHECK (octet_length(branch) BETWEEN 1 AND 250),
  file text NOT NULL CHECK (octet_length(file) BETWEEN 1 AND 1000),

  -- An Ed25519 key of this workspace alone. The private half is sealed (AES-256-GCM, internal/seal) with
  -- DRILLGRAM_GIT_SECRET, which is not in the database, and opens for this workspace's id only.
  public_key bytea NOT NULL,
  private_key bytea NOT NULL,
  -- The host's key by its fingerprint (SHA256:...): the one a person accepted, and another one it shows since.
  -- With another one nothing is sent until an owner accepts it.
  host_key text NOT NULL,
  other_host_key text,

  -- The last sync that came through: the commit, the file as it was in it, and the number of the newest entry of
  -- the workspace's log that was in it. The file is kept, as after a "Start over" the log no longer says what both had.
  synced_at timestamptz,
  synced_commit text,
  synced_file text,
  synced_head bigint,
  -- The workspace's name as of then: only another name since is written into the file.
  synced_name text,

  -- When the next one is due; none: it waits for a person. waiting_since: the first change that has not gone out.
  next_at timestamptz,
  waiting_since timestamptz,
  -- Who works on it now, and until when that counts: a server that ends in the middle leaves a lease that runs out.
  -- No lock of the session, which a pooler in transaction mode would keep on another connection.
  leased_by uuid,
  leased_until timestamptz,

  -- What went wrong last: since when, how often in a row, what (a word of ours) and the other side's own words:
  -- anybody's text, made fit to show and cut to 500 characters before it comes here. In bytes, as a database that is
  -- not in UTF-8 counts each byte as a character.
  failing_since timestamptz,
  tries integer NOT NULL DEFAULT 0,
  error text,
  error_words text CHECK (octet_length(error_words) <= 2000)
);
CREATE INDEX workspace_git_next ON workspace_git (next_at) WHERE next_at IS NOT NULL;
-- A file has one workspace of this server: two would each take their own log for the one that stays.
CREATE UNIQUE INDEX workspace_git_file ON workspace_git (address, branch, file) WHERE connected_at IS NOT NULL;

-- What a sync left out or wrote over (the notice of J199): the last 10 of a workspace. They go when it is
-- disconnected.
CREATE TABLE workspace_git_left (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspace_git ON DELETE CASCADE,
  at timestamptz NOT NULL DEFAULT now(),
  -- The notice in words, as the core says it (brought_notice). json, not jsonb: it has names from a file that others
  -- write, and jsonb refuses some that JSON can say.
  notice json NOT NULL,
  -- The other side's file, to open as a workspace, and its size in bytes; neither where only values were written
  -- over, as nothing is missing. The files of a workspace are 64 MB together at most: a file has 32 MB at most, so
  -- the newest always fits, with one more of the largest, and all 10 fit where they have 6 MB each. Over that the
  -- oldest files go: their notices stay, with a size and no file, and say so.
  file text,
  file_bytes integer,
  CHECK (file IS NULL OR file_bytes IS NOT NULL)
);
CREATE INDEX workspace_git_left_workspace ON workspace_git_left (workspace_id, at DESC);

-- Whether an entry came from a git file: the history then says "git", and nobody of this server made it (user_id
-- is null). This column decides, never a name: a person may be called "git" too.
ALTER TABLE workspace_log ADD COLUMN from_git boolean NOT NULL DEFAULT false;
