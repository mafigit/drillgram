# Workflow: issue to PR

- The spec is the issue you are working on, plus the issues it links to. Build only what the
  issue asks for.
- Where something is unclear, write down the assumption in the PR description.
- The PR description lists the tests that were added, and the commit history shows the tests
  coming before the implementation (see [testing.md](testing.md)).
- An issue marked as still being designed: leave it alone.
- Every feature that changes or reads a diagram is an MCP tool too, in the same change (owner's
  call, 2026-12-01): `lib/agentTools.ts`, `lib/agentEditor.ts`, a step of J7, and `tools.json`
  written anew (`agentRelay.spec.ts` says how). Settings of one browser (theme, lock, camera
  marks) are not.
