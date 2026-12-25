import { DiagramFormatError, d2Format, mermaidActivityFormat, mermaidClassFormat, mermaidCommunicationFormat, mermaidFormat, mermaidSequenceFormat, mermaidStateFormat, plantumlFormat, sequenceAsD2, sequenceAsMermaid, sequenceDiagramAsD2, writableAsMermaid, xmiFormat } from '@drillgram/model'
import type { Diagram, FlowSequence } from '@drillgram/model'
import type { TextFormat } from './download'

/**
 * The open diagram as text: Mermaid's C4 diagram or D2. A flow (J13) as a sequence diagram, in
 * either. A deployment diagram (J91) as Mermaid's C4Deployment, its nodes nested; D2 writes its cards.
 * PlantUML (issue #41) writes a view drawn in a UML notation, in that notation's dialect. A state
 * machine (J105) is written by Mermaid and PlantUML with what its composite states hold
 * (`states`); D2 writes its cards. XMI (issue #36) writes any view but a flow as a UML model.
 */
export function textOf(diagram: Diagram, format: TextFormat, sequence?: FlowSequence, deployment?: Diagram, states?: Diagram): string {
  if (format === 'plantuml') {
    if (sequence) throw new DiagramFormatError('PlantUML is not written for a flow yet')
    return plantumlFormat.serialize(states ?? diagram)
  }
  if (format === 'xmi') {
    if (sequence) throw new DiagramFormatError('XMI is not written for a flow yet')
    return xmiFormat.serialize(diagram)
  }
  if (format === 'mermaid' && states && !sequence) return mermaidStateFormat.serialize(states)
  if (sequence) return format === 'mermaid' ? sequenceAsMermaid(sequence) : sequenceAsD2(sequence)
  // A UML sequence diagram (J107): Mermaid's sequenceDiagram, D2's sequence_diagram.
  if (diagram.interaction) return format === 'mermaid' ? mermaidSequenceFormat.serialize(diagram) : sequenceDiagramAsD2(diagram)
  if (format === 'mermaid' && deployment) return mermaidFormat.serialize(writableAsMermaid(deployment))
  // A view drawn as a UML class diagram is written as one in Mermaid (J89).
  if (format === 'mermaid' && diagram.notation === 'umlClass') return mermaidClassFormat.serialize(diagram)
  // A view drawn as a UML activity diagram is written as a Mermaid flowchart (J106).
  if (format === 'mermaid' && diagram.notation === 'umlActivity') return mermaidActivityFormat.serialize(diagram)
  // A communication diagram (J112) is a graph: a Mermaid flowchart (#43); D2 draws it as one too.
  if (format === 'mermaid' && diagram.notation === 'umlCommunication') return mermaidCommunicationFormat.serialize(diagram)
  return format === 'mermaid' ? mermaidFormat.serialize(writableAsMermaid(diagram)) : d2Format.serialize(diagram)
}
