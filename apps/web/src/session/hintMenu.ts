import { hintKey } from '@drillgram/model'
import type { Hint, WorkspaceEvent } from '@drillgram/model'

// What the panel of the hints (J87) says and what its buttons change. The core says the same
// (`session_editor`, packages/core/src/session/hint_menu.rs), for the native apps.

/** A rule set the workspace uses, and its switch. */
export interface RuleSetOffered {
  id: string
  name: string
  on: boolean
  /** The switch: "C4 rules", and what a press does. */
  says: string
  about: string
  /** What a press changes; none on a diagram that is only looked at (J66). */
  event?: WorkspaceEvent
}

/** A hint, and what can be done about it. */
export interface HintOffered extends Hint {
  /** What a press on the hint does. */
  go: string
  /** Its pencil and "Ignore here": neither on a diagram that is only looked at. */
  edit?: { says: string; about: string }
  ignore?: { says: string; about: string; event: WorkspaceEvent }
}

export interface HintsMenu {
  title: string
  /** What the button that opens the panel says, and the count in its title. */
  says: string
  count: string
  ruleSets: RuleSetOffered[]
  hints: HintOffered[]
  /** What is said where there are none. */
  none?: string
}

const counted = (n: number) => (n === 1 ? '1 hint' : `${n} hints`)

/** The hints shown, of the rule sets the workspace uses; `locked`: looked at, not changed. */
export function hintsMenu(hints: readonly Hint[], ruleSets: readonly { id: string; name: string; on: boolean }[], locked: boolean): HintsMenu {
  const off = ruleSets.every((set) => !set.on)
  return {
    title: 'Hints',
    says: off ? 'Hints off' : hints.length === 0 ? 'No hints' : counted(hints.length),
    count: counted(hints.length),
    ruleSets: ruleSets.map(({ id, name, on }) => ({
      id,
      name,
      on,
      says: `${name} rules`,
      about: on ? `Switch the ${name} rules off for this workspace` : `Switch the ${name} rules on for this workspace`,
      ...(!locked && { event: { type: 'hintsSwitched', ruleSet: id, on: !on } }),
    })),
    hints: hints.map((hint) => ({
      ...hint,
      go: hint.element.kind === 'object' ? 'Open its view and select it' : 'Open its view and its label',
      ...(!locked && {
        edit: { says: 'Open its form', about: 'Open its form, to put it right' },
        ignore: { says: 'Ignore here', about: 'Ignore here: this hint goes, for this element, and stays gone', event: { type: 'hintIgnored', hint: hintKey(hint) } },
      }),
    })),
    ...(hints.length === 0 && { none: off ? 'The rules are off: switch them on to see the hints.' : 'No hints: the diagrams keep the rules of their notation.' }),
  }
}
