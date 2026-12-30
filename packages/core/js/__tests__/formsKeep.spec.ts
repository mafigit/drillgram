// The forms of apps/web take nothing away: a UML or SysML box or line of the corpus, its form opened and
// saved with nothing typed, says what it said (`boxDetailsOf` and `boxSaid`, `sysmlOfLineForm`,
// `umlOfKind`). An import or an agent says things a form has no field for: a package's visibility, the
// flows of a connection of three ends. The core's forms are held to the web's (#105, #119), so a loss
// there would be one here. Every metaclass with all its parts, and what the form's own watchers do on
// opening, are apps/web's `boxFormKeeps.spec.ts`.
import { writeFileSync } from 'node:fs'
import { applyEvent, isSysmlBehaviourLine, tidyUmlConnection } from '@drillgram/model'
import type { Connection, ModelObject, Workspace } from '@drillgram/model'
import { describe, expect, it } from 'vitest'
import { boxDetailsOf, boxSaid } from '../../../../apps/web/src/components/canvas/boxForm'
import { sysmlLineFormOf, sysmlOfLineForm } from '../../../../apps/web/src/components/canvas/sysmlLineForm'
import { endsFormOf, relationshipKindOf, umlOfKind } from '../../../../apps/web/src/components/canvas/umlForm'
import { corpusCases } from './corpus'

/** Each box and each line of the corpus that says something in UML or SysML, once, with a workspace it is in. */
function saying() {
  const boxes = new Map<string, { ws: Workspace; object: ModelObject }>()
  const lines = new Map<string, Connection>()
  const seen = new Set<string>()
  for (const { line } of corpusCases()) {
    const name = line.slice(0, line.lastIndexOf(',"event":'))
    if (seen.has(name)) continue
    seen.add(name)
    const ws = (JSON.parse(line) as { workspace: Workspace }).workspace
    // What a part has from its definition is only shown (J172): its form saves nothing.
    for (const object of ws.model.objects) if ((object.uml || object.sysml) && object.sysml?.inherited === undefined) boxes.set(JSON.stringify(object), { ws, object })
    for (const one of ws.model.connections) if (one.uml || one.sysml) lines.set(JSON.stringify([one.uml, one.sysml]), one)
  }
  return { boxes: [...boxes.values()], lines: [...lines.values()] }
}

describe('a form saved with nothing typed, on the boxes and lines of the corpus', () => {
  it('takes nothing away', () => {
    const { boxes, lines } = saying()
    const counts = { umlBoxes: 0, sysmlBoxes: 0, umlLines: 0, sysmlLines: 0 }
    const lost = new Set<string>()
    const told = (what: string, before: unknown, after: unknown) => {
      if (JSON.stringify(after) !== JSON.stringify(before)) lost.add(`${what}: ${JSON.stringify(before)} is now ${JSON.stringify(after)}`)
    }
    for (const { ws, object } of boxes) {
      const after = applyEvent(ws, { type: 'objectEdited', object: object.id, name: object.name, details: boxSaid(boxDetailsOf(object), object) })
      told(object.sysml?.metaclass ?? object.uml!.metaclass, object, after.model.objects.find(({ id }) => id === object.id))
      if (object.uml) counts.umlBoxes++
      if (object.sysml) counts.sysmlBoxes++
    }
    for (const { uml, sysml } of lines) {
      if (uml) {
        told(uml.metaclass, uml, tidyUmlConnection(umlOfKind(relationshipKindOf(uml), endsFormOf(uml), uml)))
        counts.umlLines++
      }
      // A succession's and a transition's label is its trigger, guard and effect: they are edited there, not in a row of fields.
      if (sysml && !isSysmlBehaviourLine(sysml.metaclass)) {
        told(sysml.metaclass, sysml, sysmlOfLineForm(sysmlLineFormOf(sysml), sysml))
        counts.sysmlLines++
      }
    }
    if (process.env['FORMS_KEEP_COUNTS']) writeFileSync(process.env['FORMS_KEEP_COUNTS'], JSON.stringify({ counts, lost: [...lost] }, null, 1))
    expect([...lost].slice(0, 20)).toEqual([])
    for (const [what, floor] of Object.entries(FLOORS)) expect(counts[what as keyof typeof counts], what).toBeGreaterThan(floor)
  })
})

/** Half of what ran on 2026-12-30 (FORMS_KEEP_COUNTS=<file> writes it there). */
const FLOORS = { umlBoxes: 330, sysmlBoxes: 100, umlLines: 100, sysmlLines: 8 }
