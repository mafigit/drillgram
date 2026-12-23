# Verification

Source: [How the Claude Code team thinks about verification](https://claude.dev/blog/how-the-claude-code-team-thinks-about-verification/)
(Addy Osmani, 2026-11-16). Builds on [testing.md](testing.md).

A change is done when there is evidence it works, not when the code is written.

## Run the change

- Passing tests are not enough. Run the app and use the feature as a user would: the dev server
  (`pnpm --filter @drillgram/web dev`) in a browser.
- [journeys.md](../journeys.md) is the feature map: it says what to try and what the result must be.
- Run `bin/ci-check` before you push. Cheap local checks come before CI and review time. It runs
  the parts that what changed since `origin/main` can turn red ([testing](testing.md)); GitHub
  runs every part on every push. So look at GitHub's run after a push: a part that is red there
  and did not run here is, but for WebKit's and the tablet's journeys, a rule of `deploy/changed-parts` that is wrong, mended with the fault.

## Tests that catch real bugs

- Prefer e2e journeys: they are hard to fool. A failure must show the step, a screenshot and a
  trace, not only a timeout.
- Use property tests for invariants, with fast-check (installed in `@drillgram/model`; add it as a
  devDependency of any other package that needs it). Good properties in this repo:
  - round trip: `DiagramFormat` parse then serialise gives back the same `Diagram`;
  - idempotency: applying the same edit twice equals applying it once;
  - equivalence: an optimised path gives the same result as the simple one;
  - validity: any sequence of edits gives a workspace that `validateWorkspace` accepts.
- Check that a test has teeth: break the code on purpose and see the test fail. Remove a guard
  that no test needs.
- For a migration or rewrite, run old and new on the same inputs and compare. Normalise noise such
  as whitespace; list intended differences explicitly.
- Keep tests fast. A slow suite gets run less often.
- A property test has vitest's 5 s on CI, whose runner is about 2.5 times slower than a laptop,
  and slower again in a full run beside the other files. Keep each one under about 1.2 s alone
  (`vitest run <file> --reporter=verbose`). Over it, take out repeated work first (a file parsed
  or written twice, a needless `structuredClone`, a generator that makes huge inputs) and
  profile the code under test; lower `numRuns` last, saying why. Twice an XMI round trip ran
  over on CI (#42) or close to it (#43); then (#44) its profile showed a copy of each diagram
  the writer does not change, which went. Never save time in the app's code for a test: reading
  checks every text for well-formed XML, the one just written too.
- No test states how long something may take: a machine with other work makes it as long as it
  likes, and five such tests failed on nothing but that (#119). That a cost does not grow too
  fast is counted: `growth` in `packages/model/src/testing/work.ts` says how many times as often
  the blocks of our own code run for four times as much to do (V8 counts them), and
  `src/work.rs` the same for the core, where the code says what it looked at. `growth` must be
  the first import of its spec. Check such a test with the slow form put back: it must fail.
- A test that has nothing to leave out and still needs more than about 1.5 s of its 5 s alone gets
  a limit of its own, with the reason beside it. No higher limit for all.

## Saved workspaces

- A change to what the model puts on a diagram by itself (`syncView`, `openView`) must give a
  workspace that `validateWorkspace` accepts, for every model: the editor saves what it shows,
  and a saved workspace that fails the check loads as an empty one. On 2026-11-25 a diagram got
  a card it may not show and the owner's workspace no longer loaded (`mended` in
  `parseWorkspace` now takes such a workspace without that card).
- Try a change on a large real diagram in the browser, and reload the page, before pushing.

## Flaky tests

- Never skip, add a sleep or retry until green. Find the root cause.
- If you cannot find it, delete the test and say why in the PR.

## Do not move the goalposts

- A change must not weaken the checks that judge it. Changes to `bin/ci-check`,
  `e2e/fixtures.ts`, the contract tests or an existing assertion need their own reason in the PR.
- Verification evidence belongs to one commit. New commits make it stale; verify again.

## When stuck

- After three failed rounds on the same check, stop. Write down what you tried and hand it to the
  owner (PR description or issue comment).

## Learn from misses

- A mistake that happens twice becomes a rule in the matching `docs/agents/` file, or a check in
  `bin/ci-check` if it can be automated.
- Review findings carry a grade: must-fix, should-fix, nit or pre-existing. Pre-existing problems
  are not the author's to fix in this PR.
- Prune: remove rules and tests that no longer catch anything.
