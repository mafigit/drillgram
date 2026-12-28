-- From 0006 on: a workspace that is in a git repository and in step with it, one that is held up there, and one
-- with a key that was never connected. The keys are no keys, and nothing is due before the year 9999.
INSERT INTO workspace_git (workspace_id, asked_at, connected_at, address, branch, file, public_key, private_key, host_key, other_host_key,
  synced_at, synced_commit, synced_file, synced_head, synced_name, next_at, waiting_since, leased_by, leased_until, failing_since, tries, error, error_words) VALUES
  ('00000000-0000-4000-8000-000000000001', '2026-12-28 08:00:00+00', '2026-12-28 08:01:00+00', 'ssh://git@git.example.org/acme/drawings.git', 'main', 'Größe & "Söhne".drillgram.json',
    'a public half', 'a sealed private half', 'SHA256:the-key-that-was-accepted', NULL,
    '2026-12-28 08:02:00+00', '0123456789abcdef0123456789abcdef01234567', '{"format": "drillgram",   "name": "Größe"}', 2, 'Größe', '9999-01-01 00:00:00+00', '2026-12-28 08:03:00+00',
    '00000000-0000-4000-8000-0000000000aa', '9999-01-01 00:00:00+00', NULL, 0, NULL, NULL),
  ('00000000-0000-4000-8000-000000000002', '2026-12-28 09:00:00+00', '2026-12-28 09:01:00+00', 'git@git.example.org:acme/drawings.git', 'main', 'started-over.drillgram.json',
    'another public half', 'another sealed private half', 'SHA256:the-key-that-was-accepted', 'SHA256:the-key-it-shows-since',
    NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, '2026-12-28 09:02:00+00', 3, 'hostKey', 'Host key verification failed.'),
  ('00000000-0000-4000-8000-000000000003', '2026-12-28 10:00:00+00', NULL, 'ssh://git@git.example.org/acme/drawings.git', 'main', 'empty.drillgram.json',
    'a third public half', 'a third sealed private half', 'SHA256:the-key-that-was-accepted', NULL,
    NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, NULL, NULL);
-- With the other side's file, with one that went to make room, and with values written over only. The signs of a
-- notice come back as they were.
INSERT INTO workspace_git_left (id, workspace_id, at, notice, file, file_bytes) VALUES
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-000000000001', '2026-12-28 08:02:00+00', '{"left":  ["Größe"]}', '{"format": "drillgram"}', 23),
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-000000000001', '2026-12-28 08:02:01+00', '{"left": ["gone"]}', NULL, 33554432),
  ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-000000000001', '2026-12-28 08:02:02+00', '{"over": ["\u0000"]}', NULL, NULL);
UPDATE workspace_log SET from_git = true WHERE workspace_id = '00000000-0000-4000-8000-000000000001' AND seq = 3;
