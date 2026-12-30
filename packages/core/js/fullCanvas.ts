// What the full build answers of a canvas beside the canvas build (js/canvasCore.ts): for a client
// without the web's code, which moves the view, selects, answers keys and lays text out by itself.
// By itself here, for a page not to load it.
import { canvasRules } from './canvas'
import type { ConnectTarget, SeenPlace, SessionLook } from './canvas'
import { noClient, textRounds, widthsSoFar } from './canvasCore'
import type { CanvasExports } from './canvasCore'
import { CoreError } from './crossing'
import type { Crossing } from './crossing'
import type { CanvasRest, CardFitsAnswer, CardRoomAnswer, ClientMeasure, ClientMeasureLater, CoreText, RoleFont, SessionShown, TextAsk, TextRole, TextRun } from './index'
import type { CorePictures } from './pictures'

/** A text without lone surrogates (half of a character, which JSON for the core cannot carry): each one U+FFFD, as a browser draws it. */
const wellFormed = (text: string) => text.replace(/\p{Cs}/gu, '\ufffd')

/** An ask whose texts are well formed. */
function wellFormedAsk(ask: TextAsk): TextAsk {
  if (ask.op !== 'cardRoom' && ask.op !== 'cardFits') return { ...ask, text: wellFormed(ask.text) }
  const { card } = ask
  return { ...ask, card: { ...card, name: wellFormed(card.name), ...(card.description !== undefined && { description: wellFormed(card.description) }), ...(card.technology !== undefined && { technology: wellFormed(card.technology) }) } }
}

/** The functions of the full build's module that these ask, beside the canvas build's. */
export interface FullCanvasExports extends CanvasExports {
  picture_hit(pointer: number, length: number): bigint
  text_layout(pointer: number, length: number): bigint
  session_shown(pointer: number, length: number): bigint
}

/** The rounds of a layout. */
export function layoutRounds({ core, ask, answered }: Crossing<FullCanvasExports>) {
  type Laid = { answers: unknown[] } | { needs: [TextRole, string][] }
  function layout(given: readonly TextAsk[], measure: ClientMeasure): unknown[] {
    const asks = given.map(wellFormedAsk)
    const so = widthsSoFar()
    for (;;) {
      const answer = answered<Laid>(ask(core.text_layout, { asks, widths: so.widths }))
      if ('answers' in answer) return answer.answers
      const needs = so.lacking(answer.needs)
      so.take(needs, measure(needs))
    }
  }
  async function layoutLater(given: readonly TextAsk[], measure: ClientMeasureLater): Promise<unknown[]> {
    const asks = given.map(wellFormedAsk)
    const so = widthsSoFar()
    for (;;) {
      const answer = answered<Laid>(ask(core.text_layout, { asks, widths: so.widths }))
      if ('answers' in answer) return answer.answers
      const needs = so.lacking(answer.needs)
      so.take(needs, await measure(needs))
    }
  }

  return { layout, layoutLater }
}

export function fullCanvas(crossing: Crossing<FullCanvasExports>): { text: CoreText; hit: CorePictures['hit']; sessions: CanvasRest; canvas: ReturnType<typeof canvasRules<ClientMeasure>> } {
  const { core, ask, answered } = crossing
  const { layout, layoutLater } = layoutRounds(crossing)
  const { measuredRounds } = textRounds(crossing)

  const text: CoreText = {
    roles: () => answered<RoleFont[]>(ask(core.text_roles, '')),
    layout,
    layoutLater,
    width: (role, said, measure) => layout([{ op: 'width', role, text: said }], measure)[0] as number,
    wrap: (role, said, width, most, measure) => layout([{ op: 'wrap', role, text: said, width, ...(most !== undefined && Number.isFinite(most) && { most }) }], measure)[0] as string[],
    truncate: (role, said, width, measure) => layout([{ op: 'truncate', role, text: said, width }], measure)[0] as string,
    cardRoom: (card, measure) => layout([{ op: 'cardRoom', card }], measure)[0] as CardRoomAnswer,
    cardFits: (card, size, measure) => layout([{ op: 'cardFits', card, size }], measure)[0] as CardFitsAnswer,
    runs: (role, said) =>
      layout([{ op: 'runs', role, text: said }], () => {
        throw new CoreError('runs need no widths')
      })[0] as TextRun[],
    forget: () => void answered<object>(ask(core.text_layout, { forget: true })),
  }

  return {
    text,
    hit: (handle, at, how = {}) => answered(ask(core.picture_hit, { handle, at, ...how })),
    sessions: {
      shown: (handle) => {
        const answer = answered<SessionShown | { unported: string }>(ask(core.session_shown, { handle }))
        if ('unported' in answer) throw new CoreError(answer.unported)
        return answer
      },
      look: (handle, step, measure = noClient) => {
        const asked = { ...step, handle, widths: [] }
        return measuredRounds(core.session_look, asked, measure) as SessionLook | { unported: string }
      },
      focus: (handle, played) => {
        const answer = answered<Record<'cards' | 'edges' | 'flowing', string[]> | { unported: string }>(ask(core.session_look, { handle, do: 'focus', played }))
        return 'unported' in answer ? answer : { cards: new Set(answer.cards), edges: new Set(answer.edges), flowing: new Set(answer.flowing) }
      },
      acts: (handle, card) => answered(ask(core.session_look, { handle, do: 'acts', card })),
      placeable: (handle) => answered(ask(core.session_look, { handle, do: 'placeable' })),
      deletion: (handle, cards, left) => answered(ask(core.session_look, { handle, do: 'deletion', cards, left })),
      deletionTitle: (handle) => answered(ask(core.session_look, { handle, do: 'deletionTitle' })),
      placeNew: (handle, event, seen, measure = noClient) => {
        const asked = { ...seen, handle, do: 'placeNew', event, widths: [] }
        return measuredRounds(core.session_look, asked, measure) as SeenPlace | { unported: string }
      },
      connectTargets: (handle, card, measure = noClient) => {
        const asked = { handle, do: 'connectTargets', card, widths: [] }
        return measuredRounds(core.session_look, asked, measure) as ConnectTarget[] | null | { unported: string }
      },
      key: (handle, press, where = {}, open = {}) => answered(ask(core.session_look, { handle, do: 'key', press, where, open })),
    },
    canvas: canvasRules<ClientMeasure>((rule) => answered(ask(core.canvas_rule, rule)), <T,>(rule: object, measure: ClientMeasure) => measuredRounds(core.canvas_rule, rule, measure) as T),
  }
}
