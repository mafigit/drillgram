import { computed, shallowRef } from 'vue'
import { ApiError, api } from '../lib/api'
import { leavesOwnOut, loadNotices, useBroughtNotices } from './useBroughtNotices'

// How the open workspace stands with its git repository (J199), and what its owner asks for: the server says it
// (apps/server/internal/api/git.go), or without one the browser in its place, in the same words.

export interface GitPlace {
  repository: string
  branch: string
  file: string
}

export interface GitState extends GitPlace {
  /** With a key: the public one to let in at the host, and the fingerprints of the host's own. */
  publicKey?: string
  hostKey?: string
  /** What the host shows since, which nobody accepted. */
  otherHostKey?: string
  /** With a token: there is one. */
  hasToken?: boolean
  connected: boolean
  syncing: boolean
  /** Seconds. */
  syncedAgo: number | null
  commit: string
  /** `words`: the other side's own, to be shown as text and as theirs. */
  error: { code: string; message: string; words: string; sinceAgo: number | null } | null
}

/** `with`: what lets Drillgram in at the host, a key it makes (the server) or a token it is given (a browser alone). */
export type GitAnswer = { available: false } | { available: true; with: 'key' | 'token'; git: GitState | null }

export type GitSync = ReturnType<typeof useGitSync>

/** `came`: a sync came to its end, so that the log may have something new. */
export function useGitSync(workspace: string, came: () => void) {
  const path = `/workspaces/${workspace}/git`
  const { notices } = useBroughtNotices()
  const answer = shallowRef<GitAnswer>()
  const git = computed(() => (answer.value?.available ? answer.value.git : null))
  let asked = 0

  /** The answer to what was asked last counts. `synced`: a sync was asked for. */
  async function ask(request: Promise<GitAnswer>, synced = false): Promise<GitState | null> {
    const mine = ++asked
    const now = await request
    const stands = now.available ? now.git : null
    if (mine !== asked) return stands
    const before = git.value
    answer.value = now
    if (now.available) leavesOwnOut.value = now.with === 'token'
    // Or one that nobody asked for here came to its end.
    if (synced || (before && stands && ((before.syncing && !stands.syncing) || before.commit !== stands.commit))) {
      came()
      void loadNotices(workspace)
    }
    return stands
  }

  return {
    answer,
    git,
    /** Looks how it stands. An app that knows nothing of git says that there is nothing here. */
    async look(): Promise<void> {
      try {
        await ask(api.get<GitAnswer>(path))
      } catch (failure) {
        if (!(failure instanceof ApiError && failure.status === 404)) throw failure
        answer.value = { available: false }
      }
    },
    /** Where to. Nothing is sent to the repository yet. */
    prepare: (sent: GitPlace & { token?: string }) => ask(api.put<GitAnswer>(path, sent)),
    sync: () => ask(api.post<GitAnswer>(`${path}/sync`), true),
    acceptHostKey: (accept: string) => ask(api.post<GitAnswer>(`${path}/host-key`, { accept }), true),
    /** With the notices that are shown: where a sync left out more since, it is refused, and that is shown. */
    async disconnect() {
      try {
        await api.delete(path, { seen: notices.value.map(({ id }) => id) })
      } catch (failure) {
        if (failure instanceof ApiError && failure.status === 409) {
          came()
          await loadNotices(workspace)
        }
        throw failure
      }
      await ask(api.get<GitAnswer>(path))
      void loadNotices(workspace)
    },
    /** The repository's file as it is now, where it is another workspace's. */
    file: () => api.post<unknown>(`${path}/file`),
  }
}
