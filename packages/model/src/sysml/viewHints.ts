import { box, called, sysmlOf } from './hintParts'
import type { HintRule, RuleHint } from '../diagram/hints'

// SysML's hints about views (SysML 8/10), beside `hints.ts`: a box a view's filter could not be
// evaluated for stays on the view, and the hint says so, on that box on that view. Said, never refused.

/** A box kept on a view because a filter of it could not be evaluated: "The filter '…' of the view 'v' is not evaluated for Part 'p' (…): it stays on the view". */
const filterUndecided: HintRule = (ws) => {
  const objects = new Map(sysmlOf(ws).objects.map((object) => [object.id, object]))
  return ws.views.flatMap((view) =>
    (view.sysml?.undecided ?? []).flatMap((entry): RuleHint[] => {
      const object = objects.get(entry.box)
      if (object === undefined || !Object.hasOwn(view.positions, entry.box)) return []
      return [
        {
          rule: 'sysml.filter-undecided',
          severity: 'info',
          element: box(entry.box),
          view: view.id,
          message: `The filter '${entry.filter}' of the view '${view.name ?? 'view'}' is not evaluated for ${called(object)} (${entry.why}): it stays on the view`,
        },
      ]
    }),
  )
}

export const VIEW_RULES: readonly HintRule[] = [filterUndecided]
