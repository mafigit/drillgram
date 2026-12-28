import { computed, reactive, ref, watch } from 'vue'
import type { Ref } from 'vue'
import type { Router } from 'vue-router'
import { WorkspaceFileError, workspaceFileName } from '@drillgram/model'
import { ApiError, failureText } from '../lib/api'
import { loadNotices, useBroughtNotices } from './useBroughtNotices'
import { showError } from './useErrors'
import type { GitState, GitSync } from './useGitSync'
import { useWorkspaces } from './useWorkspaces'

// What "Sync with git…" (J199) asks for and says: it goes on while the dialog is closed over it. With a server that
// takes a key the host is to let in, two steps; a browser alone takes a token, one step. From then on there is no
// difference. It comes with the forms that show it (lib/gitDialog.ts), into the frame (SyncGitDialog.vue).

export type GitWork = 'next' | 'connect' | 'sync' | 'accept' | 'disconnect' | 'token' | 'file'
export type GitField = 'repository' | 'branch' | 'file' | 'token'

/** What the frame has before this is there. */
export interface GitFrame {
  workspace: string
  /** The user owns the workspace: the others look. */
  owner: () => boolean
  router: Router
  sync: GitSync
  opened: Ref<boolean>
  working: Ref<GitWork | undefined>
  /** A sync pressed here goes on after its answer: where the dialog is closed, its end is said on a card. */
  unsaid: Ref<boolean>
}

/** So long (ms) a notice stands in the question before a press counts as one by somebody who saw it. */
const A_MOMENT = 1000

export type GitDialog = ReturnType<typeof useGitDialog>

export function useGitDialog({ workspace, owner, router, sync: { answer, git, look, prepare, sync, acceptHostKey, disconnect, file }, opened, working, unsaid }: GitFrame) {
  const { workspaces, load, fromData } = useWorkspaces()

  /** How it stands is being asked for: a press does not wait for that. */
  const looking = ref(false)
  /** What a press ended in, said in the dialog: it lies over the cards. */
  const problem = ref<string>()
  const wrong = ref<{ field: GitField; text: string }>()

  const withToken = computed(() => answer.value?.available === true && answer.value.with === 'token')
  /** The first of the two steps with a key, or gone back to. */
  const atPlace = ref(true)
  const asking = ref(false)
  const replacing = ref(false)
  const shows = computed(() => {
    if (!answer.value) return 'nothing'
    if (git.value?.connected) return asking.value ? 'asking' : replacing.value ? 'token' : 'state'
    if (!owner()) return 'unconnected'
    return withToken.value || atPlace.value || !git.value ? 'place' : 'key'
  })

  const place = reactive({ repository: '', branch: 'main', file: '' })
  const token = ref('')
  let filled = ''
  function fill() {
    // What was typed meanwhile stays.
    if (filled !== '' && filled !== JSON.stringify(place)) return
    const named = workspaces.value.find((known) => known.id === workspace)?.name ?? 'Workspace'
    const { repository = '', branch = 'main', file = workspaceFileName(named) } = git.value ?? {}
    Object.assign(place, { repository, branch, file })
    filled = JSON.stringify(place)
  }

  /** Under way: pressed here, or anywhere else. */
  const syncing = computed(() => working.value === 'connect' || working.value === 'sync' || working.value === 'accept' || git.value?.syncing === true)
  const busy = computed(() => working.value !== undefined || git.value?.syncing === true)
  /** What is wrong, one thing at a time: what the last press ended in, else why nothing is synced. */
  const failing = computed(() => (syncing.value ? undefined : (git.value?.error ?? undefined)))
  const otherKey = computed(() => (failing.value?.code === 'hostKey' && git.value?.otherHostKey ? git.value.otherHostKey : undefined))
  const host = computed(() => /^(?:[a-z+]+:\/\/)?(?:[^@/]*@)?(\[[^\]]+\]|[^:/]+)/i.exec(git.value?.repository ?? '')?.[1] ?? 'The host')

  async function press(what: GitWork, work: () => Promise<GitState | null | void>) {
    if (working.value) return
    working.value = what
    problem.value = wrong.value = undefined
    try {
      const stands = await work()
      unsaid.value = stands?.syncing === true
      // Else the dialog says it.
      if (!opened.value && stands?.error && !stands.syncing) showError(stands.error.message)
    } catch (failure) {
      const text = failure instanceof WorkspaceFileError ? failure.message : failureText(failure)
      const field = failure instanceof ApiError ? failure.data.field : undefined
      const there: readonly unknown[] = shows.value === 'place' ? ['repository', 'branch', 'file', ...(withToken.value ? ['token'] : [])] : shows.value === 'token' ? ['token'] : []
      if (!opened.value) showError(text)
      else if (there.includes(field)) wrong.value = { field: field as GitField, text }
      else problem.value = text
    } finally {
      working.value = undefined
    }
  }

  const typed = () => ({ repository: place.repository.trim(), branch: place.branch.trim(), file: place.file.trim() })
  /** The token goes out once and is not kept in the page. */
  function sent() {
    const given = token.value
    token.value = ''
    return given === '' ? {} : { token: given }
  }

  const next = () =>
    press('next', async () => {
      await prepare(typed())
      atPlace.value = false
    })
  const connect = () =>
    press('connect', async () => {
      if (withToken.value) await prepare({ ...typed(), ...sent() })
      return sync()
    })
  const syncNow = () => press('sync', sync)
  const accept = (key: string) => press('accept', () => acceptHostKey(key))
  const replaceToken = () =>
    press('token', async () => {
      const { repository, branch, file } = git.value!
      await prepare({ repository, branch, file, ...sent() })
      replacing.value = false
      return sync()
    })
  /** Since when each notice stands in the question "Disconnect?": those it was opened with were there before. */
  const { notices } = useBroughtNotices()
  const since = new Map<string, number>()
  watch([asking, notices], ([asks], [asked]) => {
    if (!asks) return
    if (!asked) since.clear()
    for (const { id } of notices.value) if (!since.has(id)) since.set(id, asked ? performance.now() : -Infinity)
  })
  const seen = () => notices.value.map(({ id }) => id).filter((id) => performance.now() - (since.get(id) ?? Infinity) >= A_MOMENT)
  const leave = () =>
    press('disconnect', async () => {
      await disconnect(seen())
      asking.value = false
      atPlace.value = true
    })
  const openFile = () =>
    press('file', async () => {
      const [data] = await Promise.all([file(), load()])
      await router.push(`/w/${(await fromData(data)).id}`)
    })
  function back() {
    atPlace.value = true
    problem.value = undefined
  }

  const copied = ref(false)
  async function copyKey() {
    try {
      await navigator.clipboard.writeText(git.value?.publicKey ?? '')
      copied.value = true
      setTimeout(() => (copied.value = false), 2000)
    } catch {
      problem.value = 'The browser did not let the key be copied. Select it in its field and copy it by hand.'
    }
  }

  async function lookNow() {
    looking.value = true
    problem.value = undefined
    try {
      const named = workspaces.value.some((known) => known.id === workspace)
      await Promise.all([look(), named ? undefined : load().catch(() => {})])
      // Connected or prepared since, by somebody else: unless something was typed.
      if (git.value && !working.value && filled === JSON.stringify(place)) atPlace.value = false
      fill()
      if (git.value?.connected) void loadNotices(workspace)
    } catch (failure) {
      if (!working.value) problem.value = failureText(failure)
    } finally {
      looking.value = false
    }
  }
  /** The dialog was opened: what was typed or asked the last time is gone. */
  function begin() {
    wrong.value = undefined
    asking.value = replacing.value = false
    token.value = filled = ''
    atPlace.value = !git.value
    fill()
    void lookNow()
  }

  return {
    git,
    withToken,
    shows,
    place,
    token,
    syncing,
    busy,
    failing,
    otherKey,
    host,
    next,
    connect,
    syncNow,
    accept,
    replaceToken,
    leave,
    openFile,
    back,
    copied,
    copyKey,
    lookNow,
    begin,
    looking,
    problem,
    wrong,
    asking,
    replacing,
    working,
    opened,
  }
}
