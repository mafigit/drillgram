-- From 0.52.0 on: the links people were given, and Ben, who opened one.
INSERT INTO workspace_links (id, workspace_id, kind, role, token, created_at) VALUES
  ('00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-000000000002', 'view', 'viewer', 'a-view-link-from-before', '2026-12-11 10:00:00+00'),
  ('00000000-0000-4000-8000-000000000022', '00000000-0000-4000-8000-000000000002', 'invite', 'editor', 'an-invite-link-from-before', '2026-12-11 10:01:00+00');
INSERT INTO workspace_link_viewers (link_id, user_id) VALUES
  ('00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-00000000000b');
