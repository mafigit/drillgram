import { firstTokenOffsets } from './editor'
import type { SysmlNode } from './cst'
import type { SysmlTextDocument, SysmlTextElement, SysmlTextReference } from './document'
import type { SysmlEditTarget, SysmlTextEditor } from './editor'

// The names of an edited SysML v2 text that must still find what they found (SysML 3/10, #95). An
// edit can leave a name of the text pointing at nothing, or at another element: a box moved to
// another owner (its name no longer found from where it is written, or `Vehicles::Engine` no longer
// its place), a short name changed (`<V2>` for `<V1>`), a rename that an inherited member of the same
// name now hides. After the edits, each name of the text is read again, as SysML resolves it in the
// file (KerML 8.2.3.5: owned, inherited, imported, then outward), and one that no longer finds its
// element is written anew: the shortest name that finds it from there, a qualified one qualified,
// else from the top (`$::`). A name that found nothing before (the standard library's) stays.
// Each step of a chain is looked at: where a later step no longer finds its element (`car.engine`,
// the engine moved out of the car's type), the chain goes on to it through the features of the step
// before where a way leads there (`car.powertrain.engine`, the engine moved into the type of the
// car's powertrain). Else, where that element stands in a package or at the top, the chain starts
// anew at it, by the shortest name that finds it, the steps after it kept (`Spares::engine.fuelIn`);
// where it is a feature of another type, the name is cut after the last step that still finds its
// element (`car`): started anew there it would be no accessible feature, which SysML refuses, as a
// connection's end and in an expression alike. `sysml.connection-chain` says so on the line in the
// workspace. The names a header the export rewrote gives (`writtenNames`) are read
// again too, each against the element it was written for.

/** A name the export wrote into a header, and the element it was written for (one of the text before, or one the export added); undefined: no element of the text. */
export interface SysmlWrittenName {
  name: SysmlEditTarget
  target: () => { readonly node: SysmlNode } | undefined
}

/** Writes anew, in an editor's text, each name that no longer finds what it found in the text the editor was made from, and each name written that does not find what it was written for. */
export function keepNamesFound(before: SysmlTextDocument, editor: SysmlTextEditor, writtenNames: readonly SysmlWrittenName[] = []): void {
  let after: SysmlTextDocument
  try {
    after = editor.document()
  } catch {
    // An edit left the text unreadable: nothing is found in it, and the export says so elsewhere.
    return
  }
  const where = editor.locator()
  const firsts = firstTokenOffsets(after.root)
  const elementsAt = new Map<number, SysmlTextElement[]>()
  const referencesAt = new Map<number, SysmlTextReference[]>()
  for (const element of after.all()) {
    const at = firsts.get(element.node)
    if (at !== undefined) elementsAt.set(at, [...(elementsAt.get(at) ?? []), element])
    for (const reference of element.references) {
      const from = firsts.get(reference.node)
      if (from !== undefined) referencesAt.set(from, [...(referencesAt.get(from) ?? []), reference])
    }
  }
  /** The element of the edited text that an element of the text before, or one an edit added, is now. */
  const now = (element: { readonly node: SysmlNode }) => {
    const at = where(element.node)
    return at === undefined ? undefined : elementsAt.get(at)?.find((one) => one.node.kind === element.node.kind)
  }
  /** Whether a name finds an element, itself or by what stands for it there, which is no box of its own (`:>> c` beside `assume c;`). */
  const finds = (found: SysmlTextElement | undefined, wanted: SysmlTextElement) => after.standingFor(found, (one) => one === wanted || one.metaclass === 'PerformActionUsage') === wanted
  /** The reference of the edited text written where a node of the editor's is. */
  const referenceAt = (node: SysmlNode, role?: string) => {
    const at = where(node)
    return at === undefined ? undefined : referencesAt.get(at)?.find((one) => one.node.kind === node.kind && (role === undefined || one.role === role))
  }
  const edits: (() => void)[] = []
  for (const element of before.all()) {
    for (const reference of element.references) {
      const steps = before.resolveSteps(reference)
      if (steps[0] === undefined) continue
      const moved = referenceAt(reference.node, reference.role)
      if (moved === undefined) continue
      // The first step that no longer finds what it found.
      const found = after.resolveSteps(moved)
      let step = -1
      for (let i = 0; i < steps.length; i++) {
        const wanted = steps[i] === undefined ? undefined : now(steps[i]!)
        if (wanted === undefined) break
        if (!finds(found[i], wanted)) {
          step = i
          break
        }
      }
      if (step < 0) continue
      const target = steps[step]!
      const wanted = now(target)!
      // A later step: on through the features of the step before, where a way still leads there (`car.powertrain.engine`).
      const way = step > 0 ? after.featurePath(found[step - 1]!, wanted) : undefined
      if (way !== undefined) {
        edits.push(() => editor.setReferenceStep(reference, step, way))
        continue
      }
      // No way leads there. Started anew at a feature of another type (`Chassis::engine`), the name
      // would be no feature accessible from where it is written, which SysML refuses (a connection's
      // end, an expression alike): it is cut after the last step that still finds its element
      // (`car`), which is where a line is drawn to. A box in a package (a feature of no type) starts anew.
      const accessible = wanted.owner === undefined || wanted.owner.metaclass === 'Package' || wanted.owner.metaclass === 'LibraryPackage'
      if (step > 0 && !accessible) {
        edits.push(() => editor.setReferenceLength(reference, step))
        continue
      }
      const written = reference.path[step] ?? []
      const last = written[written.length - 1]
      const short = last !== undefined && last === target.shortName && last !== target.calledName
      const name =
        step === 0 && reference.global
          ? { names: nameOf(after, wanted), global: true }
          : after.nameFrom(moved, wanted, { qualified: written.length > 1, short })
      if (name === undefined || name.names.length === 0) continue
      edits.push(() => editor.setReferenceSteps(reference, step, name.names, name.global))
    }
  }
  for (const { name, target } of writtenNames) {
    const moved = referenceAt(name.node)
    const element = target()
    const wanted = element === undefined ? undefined : now(element)
    if (moved === undefined || wanted === undefined || finds(after.resolveSteps(moved)[0], wanted)) continue
    const first = moved.path[0] ?? []
    const found = after.nameFrom(moved, wanted, { qualified: first.length > 1 })
    if (found === undefined || found.names.length === 0) continue
    edits.push(() => editor.setReferenceStart(name, found.names, found.global))
  }
  for (const edit of edits) edit()
}

/** The names of an element's owners and its own, from the top of the text. */
function nameOf(document: SysmlTextDocument, element: SysmlTextElement): string[] {
  const names: string[] = []
  for (let at: SysmlTextElement | undefined = element; at !== undefined; at = at.owner) {
    if (at.calledName === undefined) return []
    names.unshift(at.calledName)
  }
  return document.find(names) === element ? names : []
}
