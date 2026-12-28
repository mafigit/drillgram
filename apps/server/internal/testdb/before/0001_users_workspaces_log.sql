-- What people kept in the releases that have 0001 (from 0.1.0 on). The hash is as 0.1.0 wrote it, of the
-- password "ada-old-versions"; the token of the session is "a session from before".
INSERT INTO users (id, email, name, role, password_hash, disabled_at, created_at) VALUES
  ('00000000-0000-4000-8000-00000000000a', 'ada@example.org', 'Ada', 'admin', '$argon2id$v=19$m=19456,t=2,p=1$RyIZnS4Ivj2lCkoObQpPSA$5AH1OgXSeU3jiVYK6n4SJ92tneQ0WfB5wG+S08pRKfQ', NULL, '2026-11-26 14:00:00.123456+00'),
  ('00000000-0000-4000-8000-00000000000b', 'ben@example.org', '', 'user', NULL, NULL, '2026-11-26 14:01:00+00'),
  ('00000000-0000-4000-8000-00000000000c', 'cleo@example.org', 'Cleo', 'user', NULL, '2026-11-27 09:00:00+00', '2026-11-26 14:02:00+00');
INSERT INTO identities (provider, subject, user_id) VALUES
  ('https://sign-in.example.org', 'ben-at-the-provider', '00000000-0000-4000-8000-00000000000b');
INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES
  (sha256('a session from before'), '00000000-0000-4000-8000-00000000000a', '2026-11-26 14:03:00+00', '9999-01-01 00:00:00+00');
INSERT INTO workspaces (id, name, head, created_at) VALUES
  ('00000000-0000-4000-8000-000000000001', 'Größe & "Söhne"', 3, '2026-11-26 14:04:00+00'),
  ('00000000-0000-4000-8000-000000000002', 'Started over', 5, '2026-11-26 14:05:00+00'),
  ('00000000-0000-4000-8000-000000000003', 'Empty', 0, '2026-11-26 14:06:00+00');
INSERT INTO workspace_members (workspace_id, user_id, role, added_at) VALUES
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000000a', 'owner', '2026-11-26 14:04:00+00'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000000b', 'editor', '2026-11-26 14:07:00+00'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000000c', 'viewer', '2026-11-26 14:08:00+00'),
  ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-00000000000a', 'owner', '2026-11-26 14:05:00+00'),
  ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-00000000000a', 'owner', '2026-11-26 14:06:00+00');
-- An entry of somebody who is gone has no user. The numbers and signs of an entry come back as they were.
INSERT INTO workspace_log (workspace_id, seq, at, user_id, entry) VALUES
  ('00000000-0000-4000-8000-000000000001', 1, '2026-11-26 14:10:00.000001+00', '00000000-0000-4000-8000-00000000000a', '{"id": "one", "type": "change", "at": "2026-11-26T14:10:00.000Z", "event": {"type": "objectAdded", "view": "landscape", "kind": "softwareSystem", "name": "Größe 😀 \"q\" \\ </script>", "at": {"x": 0.1, "y": 1e-7, "z": 12345678901234567890}, "none": null, "nested": [[], {}, [1, "2"]]}}'),
  ('00000000-0000-4000-8000-000000000001', 2, '2026-11-26 14:11:00+00', '00000000-0000-4000-8000-00000000000b', '{"id": "two", "type": "wentTo", "position": 0}'),
  ('00000000-0000-4000-8000-000000000001', 3, '2026-11-26 14:12:00+00', NULL, '{"id": "three", "type": "a kind of a later version", "more": true}'),
  ('00000000-0000-4000-8000-000000000002', 4, '2026-11-26 14:13:00+00', '00000000-0000-4000-8000-00000000000a', '{"type": "cleared"}'),
  ('00000000-0000-4000-8000-000000000002', 5, '2026-11-26 14:14:00+00', '00000000-0000-4000-8000-00000000000a', '{"id": "five", "type": "change", "at": "2026-11-26T14:14:00.000Z", "event": {"type": "objectAdded", "view": "landscape", "kind": "person", "name": "Customer"}}');
