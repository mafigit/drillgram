import type { DiagramElement } from '../diagram/model'

// What every PlantUML writer (diagram/plantuml.ts) writes alike: texts on one line, the name of a
// box with its id, and its description as a note.

/** A text on one line with no double quote, as PlantUML can write it, also between quotes. */
export function plantumlText(value: string): string {
  return value.replace(/"/g, "'").replace(/\s*[\r\n]+\s*/g, ' ').trim()
}

/** How a box is named: its id, or its name in quotes `as` its id when the two differ. */
export function plantumlName(element: Pick<DiagramElement, 'id' | 'name'>): string {
  const name = plantumlText(element.name)
  return name === '' || name === element.id ? element.id : `"${name}" as ${element.id}`
}

/** A box's description as a note under it, its lines kept as `\n`; none without one. */
export function plantumlNote(element: Pick<DiagramElement, 'id' | 'description'>): string[] {
  const said = (element.description ?? '').replace(/"/g, "'").trim().replace(/\s*\r?\n\s*/g, '\\n')
  return said === '' ? [] : [`note bottom of ${element.id} : ${said}`]
}
