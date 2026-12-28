import { computed, shallowRef } from 'vue'
import type { BroughtNotice } from '@drillgram/model'
import { api } from '../lib/api'

// What did not fit as the open workspace and its git file were brought together (J199): the last notices of the
// workspace, which everybody who opens it gets. One is shown until it is closed; that is this browser's, and "Sync
// with git…" lists it still.

export interface GitNotice {
  id: string
  /** How many seconds ago that was. */
  ago: number | null
  notice: Omit<BroughtNotice, 'open'> & { open?: string }
  /** The other side's file of then: `gone` where it made room for newer ones, empty where nothing was left out. */
  file: 'kept' | 'gone' | ''
}

const CLOSED = 'drillgram.git.closed'
/** As many are remembered: a workspace has ten notices at most. */
const REMEMBERED = 200

function closedBefore(): string[] {
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(CLOSED) ?? '[]')
    return Array.isArray(kept) ? kept.filter((id) => typeof id === 'string') : []
  } catch {
    return []
  }
}

/** The workspace that is open, where it may have notices. */
let open: string | undefined
const notices = shallowRef<readonly GitNotice[]>([])
/** What is left out is this workspace's own, not the file's: with a token, on a device, where the file goes first. */
export const leavesOwnOut = shallowRef(false)
const closed = shallowRef<readonly string[]>(closedBefore())
let asked = 0

/** Reads the notices of a workspace, if it is the open one: as it opens, and after something came from git. */
export async function loadNotices(workspace: string): Promise<void> {
  if (workspace !== open) return
  const mine = ++asked
  try {
    const all = await api.get<GitNotice[]>(`/workspaces/${workspace}/git/notices`)
    if (mine === asked) notices.value = all
  } catch {
    // Nobody waits for them: they are read again with the next sync, or as the workspace is opened.
  }
}

/** The notices are this workspace's from now on (`loadNotices` reads them). Gives what ends that. */
export function followNotices(workspace: string): () => void {
  open = workspace
  notices.value = []
  return () => {
    if (open !== workspace) return
    open = undefined
    asked++
    notices.value = []
  }
}

export function closeNotice(id: string): void {
  closed.value = [...closedBefore().filter((one) => one !== id), id].slice(-REMEMBERED)
  try {
    window.localStorage.setItem(CLOSED, JSON.stringify(closed.value))
  } catch {
    // No storage: it is closed in this page only.
  }
}

export function useBroughtNotices() {
  return {
    /** The newest first. */
    notices,
    /** Those nobody closed here. */
    shown: computed(() => notices.value.filter((one) => !closed.value.includes(one.id))),
    /** The workspace they are of. */
    workspace: () => open,
  }
}
