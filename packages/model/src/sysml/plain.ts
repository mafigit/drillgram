import type { Diagram } from '../diagram/model'
import { SYSML_KEYWORD } from './model'
import type { SysmlElement } from './model'

// SysML v2 in the formats that are no SysML (SysML 1/10), chosen so and kept so by
// `sysml/__tests__/formats.spec.ts`. Mermaid, D2 and PlantUML write a box that is SysML as a plain
// box with its «keyword» and its name, as the canvas heads its card, and a SysML line as a plain
// line; none of them reads SysML back. A box that is UML too is written as UML, which the canvas
// draws first. XMI is UML: it leaves SysML's data out (`withoutSysml`). SysML's own text is
// written by SysML 3/10 (#95).

/** The keyword over a SysML card's name, in guillemets, as the canvas and the SVG say it: «part def», «abstract part», «in port». */
export function sysmlKeywordOf(sysml: SysmlElement): string {
  return `«${[sysml.direction, sysml.isAbstract ? 'abstract' : undefined, SYSML_KEYWORD[sysml.metaclass]].filter(Boolean).join(' ')}»`
}

/** The keyword a format that is no SysML writes for a box: a box that is SysML and not UML has one; none else. */
export function plainSysmlKeyword(element: { uml?: object; sysml?: SysmlElement }): string | undefined {
  return element.sysml && !element.uml ? sysmlKeywordOf(element.sysml) : undefined
}

/**
 * The diagram with each box that is SysML and not UML named with its «keyword» before its name,
 * `«part def» Vehicle`: for a format that writes a name on one line and nothing of SysML (Mermaid's
 * C4 diagram, PlantUML).
 */
export function sysmlNamed(diagram: Diagram): Diagram {
  if (!diagram.elements.some((element) => plainSysmlKeyword(element) !== undefined)) return diagram
  return {
    ...diagram,
    elements: diagram.elements.map((element) => {
      const keyword = plainSysmlKeyword(element)
      return keyword === undefined ? element : { ...element, name: `${keyword} ${element.name}` }
    }),
  }
}

/**
 * The diagram without SysML, for XMI (UML): no `sysml` on a box or a line, and a port usage that is
 * no UML port stuck on nothing, since only a port or a sticky note is stuck on a box. Its card stays
 * where it was drawn; read back, it is a plain box.
 */
export function withoutSysml(diagram: Diagram): Diagram {
  if (!diagram.elements.some((element) => element.sysml !== undefined) && !diagram.relationships.some((link) => link.sysml !== undefined)) return diagram
  return {
    ...diagram,
    elements: diagram.elements.map(({ sysml, attachedTo, ...rest }) => ({
      ...rest,
      ...(attachedTo !== undefined && (sysml?.metaclass !== 'PortUsage' || rest.uml?.metaclass === 'Port' || rest.shape === 'stickyNote') && { attachedTo }),
    })),
    relationships: diagram.relationships.map(({ sysml: _sysml, ...rest }) => rest),
  }
}
