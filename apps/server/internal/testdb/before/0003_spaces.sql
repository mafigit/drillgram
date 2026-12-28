-- From 0.47.0 on: a space with a workspace in it, which Ben opens as a member of the space alone.
INSERT INTO spaces (id, name, created_at) VALUES
  ('00000000-0000-4000-8000-000000000011', 'Platform', '2026-12-10 09:00:00+00');
INSERT INTO space_members (space_id, user_id, role, added_at) VALUES
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-00000000000a', 'owner', '2026-12-10 09:00:00+00'),
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-00000000000b', 'viewer', '2026-12-10 09:01:00+00');
INSERT INTO workspaces (id, name, head, created_at, space_id) VALUES
  ('00000000-0000-4000-8000-000000000004', 'In a space', 0, '2026-12-10 09:02:00+00', '00000000-0000-4000-8000-000000000011');
INSERT INTO workspace_marks (workspace_id, user_id, opened_at, starred_at) VALUES
  ('00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-00000000000b', NULL, '2026-12-10 09:03:00+00');
