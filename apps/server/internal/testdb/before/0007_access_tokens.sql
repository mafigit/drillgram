-- From 0007 on: a token that was used, and one that ended. The first is "drillgram_" and 64 times "a".
INSERT INTO access_tokens (id, user_id, name, token_hash, may_change, created_at, expires_at, last_used_at) VALUES
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000a', 'Größe & "Laptop"', sha256(convert_to('drillgram_' || repeat('a', 64), 'UTF8')), false,
    '2026-12-29 10:00:00+00', '9999-01-01 00:00:00+00', '2026-12-29 11:00:00+00'),
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-00000000000b', 'Ended', sha256('a token that ended'), true, '2026-12-29 10:00:00+00', '2026-12-29 10:30:00+00', NULL);
