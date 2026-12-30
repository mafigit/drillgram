// What a build of the core answers beside that for a canvas (`CanvasCore`, src/wasm.rs): pictures,
// sessions worked on by hand. By itself here: a page loads it after it has drawn. What no page asks is in js/fullCanvas.ts.
import type { CanvasBox, CanvasPoint, CardResized, CardsDropped, CardsHeld, ConnectTarget, ItemDropped, ItemHeld, LineDropped, LineHeld, SessionLook } from './canvas'
import { CoreError, crossingTo, smallCore } from './crossing'
import type { CoreSource, Crossing, SmallExports } from './crossing'
import type { CanvasCore, CanvasLogs, CanvasSessions, ClientMeasure, ClientWidthsGiven, RoleFont, SessionState, TextRole } from './index'
import type { CorePictures } from './pictures'

/** The functions of the canvas build's module: those and src/wasm.rs's. */
export interface CanvasExports extends SmallExports {
  log_fill(pointer: number, length: number): bigint
  picture_keep(pointer: number, length: number): bigint
  picture_pieces(pointer: number, length: number): bigint
  picture_more(pointer: number, length: number): bigint
  picture_free(pointer: number, length: number): bigint
  picture_held(pointer: number, length: number): bigint
  picture_kept(pointer: number, length: number): bigint
  session_event(pointer: number, length: number): bigint
  text_roles(pointer: number, length: number): bigint
  session_open(pointer: number, length: number): bigint
  session_free(pointer: number, length: number): bigint
  session_set(pointer: number, length: number): bigint
  session_state(pointer: number, length: number): bigint
  session_look(pointer: number, length: number): bigint
  canvas_rule(pointer: number, length: number): bigint
  session_noted(pointer: number, length: number): bigint
  session_kept(pointer: number, length: number): bigint
}

/** The widths a client measured of the runs the core needs, as the core takes them. */
const measuredRuns = (needs: [TextRole, string][], measured: readonly number[]) => needs.map(([role, run], i) => [role, run, measured[i]!] as const)

/**
 * The widths of a call, in the rounds of src/text/ask.rs: ask; where the core needs widths of runs,
 * measure them and ask again with every width so far. There is no most of rounds: a round goes on
 * only where the core names a run it was not given the width of yet, and a text has only so many, so
 * it ends. A core that asks for none but those it has would ask for ever: that is an error.
 */
export function widthsSoFar(first: ClientWidthsGiven['widths'] = []) {
  const widths = [...first]
  const known = new Set(widths.map(([role, run]) => `${role} ${run}`))
  return {
    widths,
    /** The runs the client is to measure: all the core names, one of them new at least. */
    lacking(needs: [TextRole, string][]): [TextRole, string][] {
      if (needs.every(([role, run]) => known.has(`${role} ${run}`)))
        throw new CoreError('The text could not be laid out: the core asked again for the widths of texts it had just been given.')
      return needs
    },
    take(needs: [TextRole, string][], measured: readonly number[]) {
      for (const [role, run] of needs) known.add(`${role} ${run}`)
      widths.push(...measuredRuns(needs, measured))
    },
  }
}

/** For what is seldom asked a width of the client: a client that measures none says so. */
export const noClient: ClientMeasure = () => {
  throw new CoreError('a run no font of the core draws needs the width a client measured')
}

/** The rounds of a picture, a scene and a step of a hand. */
export function textRounds({ ask, answered }: Pick<Crossing<unknown>, 'ask' | 'answered'>) {
  // A scene or a display list the core measures, in the rounds of text_layout: where it needs widths
  // of runs and the caller gave a client, measure them and ask again; without one, its `{needs}`.
  function measuredRounds(asked: (pointer: number, length: number) => bigint, request: ClientWidthsGiven, measure?: ClientMeasure): unknown {
    const so = widthsSoFar(request.widths)
    let forget = request.forget
    for (;;) {
      const answer = answered<unknown>(ask(asked, { ...request, widths: so.widths, ...(forget && { forget }) }))
      const needs = typeof answer === 'object' && answer !== null && 'needs' in answer ? (answer as { needs: [TextRole, string][] }).needs : undefined
      if (!needs || !measure) return answer
      so.take(so.lacking(needs), measure(needs))
      forget = undefined
    }
  }

  return { measuredRounds }
}

export function canvasCore(crossing: Crossing<CanvasExports>): CanvasCore {
  const { core, ask, answered } = crossing
  const { measuredRounds } = textRounds(crossing)

  const small = smallCore(crossing)
  return {
    ...small,
    onBroken: crossing.onBroken,
    logs: { ...small.logs, fill: (log, more) => answered<ReturnType<CanvasLogs['fill']>>(ask(core.log_fill, { log, ...more })) },
    text: { roles: () => answered<RoleFont[]>(ask(core.text_roles, '')) },
    pictures: {
      keep: (request, measure) => measuredRounds(core.picture_keep, request, measure) as ReturnType<CorePictures['keep']>,
      pieces: (handle, which = {}, zoom, measure = noClient) => measuredRounds(core.picture_pieces, { handle, ...which, zoom } as object, measure) as ReturnType<CorePictures['pieces']>,
      rest: (handle, measure = noClient) => measuredRounds(core.picture_more, { handle } as object, measure) as ReturnType<CorePictures['rest']>,
      light: (handle, light, zoom, measure = noClient) => (measuredRounds(core.picture_more, { handle, light, zoom } as object, measure) as ReturnType<CorePictures['rest']>).pieces,
      held: (request, measure) => measuredRounds(core.picture_held, request, measure) as ReturnType<CorePictures['held']>,
      free: (handle) => void answered<object>(ask(core.picture_free, { handle })),
      kept: () => answered<{ kept: number }>(ask(core.picture_kept, '')).kept,
    },
    sessions: {
      open: (start) => {
        const answer = answered<{ handle: number } | { unported: string } | { odd: string }>(ask(core.session_open, start ?? {}))
        return 'handle' in answer ? answer.handle : answer
      },
      free: (handle) => void answered<object>(ask(core.session_free, { handle })),
      set: (handle, settings) => void answered<object>(ask(core.session_set, { handle, ...settings })),
      event: (handle, event, at) => answered<{ changed: boolean } | { refused: string } | { unported: string }>(ask(core.session_event, { handle, event, at })),
      noted: (handle, ids) => answered<ReturnType<CanvasSessions['noted']>>(ask(core.session_noted, { handle, ids })),
      state: (handle, from = 0) => answered<SessionState>(ask(core.session_state, { handle, from })),
      look: (handle, step) => answered<SessionLook | { unported: string }>(ask(core.session_look, { ...step, handle })),
      pull: (handle, pull, measure = noClient) => {
        const asked = { ...pull, handle, do: 'pull', widths: [] }
        return measuredRounds(core.session_look, asked, measure) as CanvasBox | null | { unported: string }
      },
      resize: (handle, card, box, at, measure = noClient) => {
        const asked = { handle, do: 'resize', card, box, at, widths: [] }
        return measuredRounds(core.session_look, asked, measure) as CardResized | null | { unported: string }
      },
      sameSizes: (handle, card, box, changed) => answered(ask(core.session_look, { handle, do: 'sameSizes', card, box, changed })),
      drag: (handle, drag, measure = noClient) => {
        const asked = { ...drag, handle, do: 'drag', widths: [] }
        return measuredRounds(core.session_look, asked, measure) as CardsHeld | null | { unported: string }
      },
      drop: (handle, drop, at, measure = noClient) => {
        const asked = { ...drop, handle, do: 'drop', at, widths: [] }
        return measuredRounds(core.session_look, asked, measure) as CardsDropped | null | { unported: string }
      },
      connect: (handle, line, measure = noClient) => {
        const asked = { ...line, handle, do: 'connect', widths: [] }
        return measuredRounds(core.session_look, asked, measure) as LineHeld | null | { unported: string }
      },
      connected: (handle, line, at, measure = noClient) => {
        const asked = { ...line, handle, do: 'connected', at, widths: [] }
        return measuredRounds(core.session_look, asked, measure) as LineDropped | null | { unported: string }
      },
      connectTargets: (handle, card, measure = noClient) => {
        const asked = { handle, do: 'connectTargets', card, widths: [] }
        return measuredRounds(core.session_look, asked, measure) as ConnectTarget[] | null | { unported: string }
      },
      dragItem: (handle, pull, measure = noClient) => {
        const asked = { ...pull, handle, do: 'dragItem', widths: [] }
        return measuredRounds(core.session_look, asked, measure) as ItemHeld | null | { unported: string }
      },
      dropItem: (handle, pull, at, measure = noClient) => {
        const asked = { ...pull, handle, do: 'dropItem', at, widths: [] }
        return measuredRounds(core.session_look, asked, measure) as ItemDropped | null | { unported: string }
      },
      kept: () => answered<{ kept: number }>(ask(core.session_kept, '')).kept,
    },
    canvas: { edgePan: (at, canvas) => answered<CanvasPoint>(ask(core.canvas_rule, { op: 'edgePan', at, canvas })) },
  }
}

/**
 * Start the core from the canvas build's `.wasm` file (`@drillgram/core/canvas.wasm`), less than half
 * of the full one, or from the full one's.
 */
export async function loadCanvasCore(source: CoreSource): Promise<CanvasCore> {
  return canvasCore(await crossingTo<CanvasExports>(source))
}
