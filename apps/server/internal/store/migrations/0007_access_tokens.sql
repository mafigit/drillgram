-- What lets an agent in without an open tab (J201): a token a person makes, with that person's
-- rights and no more, until its end. The table has its SHA-256 only, so a copy of the table lets
-- nobody in. may_change: the agent may change what the person may change; else it reads.
CREATE TABLE access_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  name text NOT NULL,
  token_hash bytea NOT NULL UNIQUE,
  may_change boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  last_used_at timestamptz
);
CREATE INDEX access_tokens_user ON access_tokens (user_id);
