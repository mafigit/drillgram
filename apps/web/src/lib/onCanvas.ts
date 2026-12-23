import { readonly, ref, shallowReadonly, shallowRef } from 'vue'
import type { Ref, ShallowRef } from 'vue'
import type { CanvasCore } from '@drillgram/core'
import type { Pace, WorkspaceLog as CoreLog } from '@drillgram/core/workspaceLog'
import type { OpenLog } from './workspaceLog'

// The log of the open workspace in the core's canvas build (VITE_CORE_CANVAS, #119): one core of the
// page then has the log, and draws and edits what it shows, so that nothing of the workspace crosses
// after a change. How a log moves is packages/core/js/workspaceLog.ts's, and when is coreCanvas.ts's.

/** Where a canvas takes its pictures and its session from: `core.pictures.keep({ log, … })`, `core.sessions.open({ log })`. */
export interface CanvasPlace {
  core: CanvasCore
  /** The log in it. */
  log: number
  /**
   * What was done on a session of the log (a card dropped or resized, an event) is made in the log,
   * as the change it is: until then only that session shows it, and only until the log goes on.
   */
  take: (session: number) => void
}

export interface OnCanvas {
  /**
   * Where the log is once it has moved. Nothing before that, nor any more after that core broke:
   * its pictures and sessions are gone with it, and the log went back, with nothing lost.
   */
  readonly place: Readonly<ShallowRef<CanvasPlace | undefined>>
  /** No place comes for this log, or no other: that core did not load, did not take it, or broke. */
  readonly gone: Readonly<Ref<boolean>>
  /** The canvas that paints has its picture: only then that core is asked for (coreCanvas.ts), as it is large and the diagram's own parts and fonts go first. */
  readonly drawn: Promise<void>
  isDrawn(): void
  /** Has the log go on in that core, a stretch at a time. One that does not take it leaves the log where it is. */
  moveTo(core: CanvasCore, pace: Pace): Promise<void>
  /** No such core comes: nothing is kept for it any more. */
  stay(): void
}

/** `editors`: the log as the editor has it, through which what is done on a session is made. */
export function onCanvas(log: CoreLog, editors: Pick<OpenLog, 'dispatch'>): OnCanvas {
  const place = shallowRef<CanvasPlace>()
  const gone = ref(false)
  let isDrawn = () => {}
  const drawn = new Promise<void>((resolve) => (isDrawn = resolve))
  return {
    drawn,
    isDrawn,
    place: shallowReadonly(place),
    gone: readonly(gone),
    async moveTo(core, pace) {
      const take = (session: number): void => {
        // One at a time: the session is the log's again as soon as that has the change.
        for (;;) {
          const [entry] = core.sessions.noted(session, ['taken']).entries
          if (!entry) return
          if (entry.type !== 'change') throw new Error(`Nothing takes a ${entry.type} made on a session.`)
          editors.dispatch(entry.event, entry.at, entry.by)
        }
      }
      try {
        const moved = await log.moveTo(core, pace, (there) => {
          place.value = there === undefined ? undefined : { core, log: there, take }
          gone.value = there === undefined
        })
        if (!moved) gone.value = true
      } catch (failure) {
        console.error('The log stays where it is, as the core for the canvas did not take it:', failure)
        gone.value = true
      }
    },
    stay: () => {
      gone.value = true
      log.stay()
    },
  }
}
