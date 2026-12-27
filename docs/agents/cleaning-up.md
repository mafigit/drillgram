# Cleaning up after the work

Owner's rule, 2026-12-27: once the work is on `main` and GitHub's run of it is green, what it left
behind goes. Some seventy worktrees once held 85 GB, and full disks stopped checks half-way.

**When.** After the push, wait for GitHub's run on that commit ([testing](testing.md)). Green: clean up
in the same sitting, as the last step of the work. Red: keep everything until the fault is found and
mended. Work that is given up is cleaned up too, once the owner knows what is lost with it.

**What.** All that you, or a helper you started, made for the work, on every machine it ran on:

- the worktree, and its local branch: `git worktree remove --force <path>`, `git branch -D <name>`.
  Git asks for `--force` here always, as `packages/layout` is a submodule, and then says nothing of
  unsaved work either. `-d` measures a branch by what the main checkout has open, which may be days
  old, and refuses one that is on `main`. So both only after the look below;
- in a worktree that stays: `target`, `packages/core/corpus/out`, `packages/core/pkg`,
  `apps/apple/build`, and `node_modules` if nobody goes on there;
- containers, images and volumes of your checks, by name; files in `/tmp`, scratch folders and
  `~/.cache/drillgram`; downloaded artifacts of GitHub's runs; servers and watchers still running;
- simulators you created. One you only used is not yours: erasing it needs the owner's yes
  ([apple](apple.md)).

**First look.** `git status --short` says nothing in the worktree nor in its `packages/layout`, nothing
running uses it, and after a `git fetch` `git log origin/main..<branch>` is empty. Commits that went to
`main` under other hashes show as `-` in `git cherry origin/main <branch>`. Files git ignores
(`git status --short --ignored`) are builds, or a note somebody will miss. Anything that is nowhere
else stays and is named to the owner.

**Never** `rm -rf` on a worktree, `-f` for a container or an image, `docker … prune`, or a removal by a
pattern. What somebody else made, or what you cannot place, stays: list it with its size and age and
ask the owner.

Whoever hands out work sees to it that its helpers do this, and says at the end what went, how much
room it gave and what is left.
