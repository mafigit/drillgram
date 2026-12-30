import { SYSML_METACLASSES, UML_METACLASSES, tidySysmlElement, tidyUmlElement } from '@drillgram/model'
import type { SysmlElement, UmlElement } from '@drillgram/model'

// Boxes that say everything a box can: what must still be there after a form is saved or a tool has run.

/** Everything a box can say in UML; each metaclass keeps its own of it (`tidyUmlElement`). */
const ALL_UML = {
  visibility: 'private', isAbstract: true, stereotypes: ['entity'], taggedValues: { entity: { table: 'orders' } }, applied: true,
  attributes: [{ name: 'id', type: 'UUID', visibility: 'private', isStatic: true }], operations: [{ name: 'place', parameters: [{ name: 'at', type: 'Date' }], isQuery: true }], literals: ['RED'],
  classifier: 'Order', slots: [{ feature: 'total', value: '42' }, { feature: 'lines' }], type: 'Engine', multiplicity: '1..*', provided: ['IOrders'], required: ['IPay', 'IShip'],
  interaction: 'interaction-1', specification: 'inv: self.age >= 0\ninv: true', connection: 'connection-1',
}

/** A box of each UML metaclass, saying all it can. */
export const umlBoxes: UmlElement[] = UML_METACLASSES.map((metaclass) => tidyUmlElement({ ...ALL_UML, metaclass, ...(metaclass === 'Pseudostate' && { kind: 'deepHistory' }) })!)

/** Everything a box can say in SysML, but what only the model says of it (`inherited`: its form is read-only, J172). */
const ALL_SYSML = {
  isAbstract: true, shortName: 'V 1', type: 'Engine', multiplicity: '2..*', direction: 'inout', isConjugated: true, doc: 'What it is.\nOver two lines.',
  attributes: [{ name: 'mass', shortName: 'm', type: 'Real', multiplicity: '1', direction: 'in' }, { name: 'dry mass' }], ports: [{ name: 'fuel', type: 'FuelPort', isConjugated: true, direction: 'in' }],
  subject: { name: 'v', type: 'Vehicle' }, require: [{ name: 'light', type: 'Light', expression: 'v.mass <= 2000' }, { written: 'require constraint :>> c { x }' }], assume: [{ expression: 'v.fuel > 0' }],
  stakeholders: [{ name: 'se', type: "'Systems Engineer'" }, { name: 'owner', written: 'stakeholder :>> owner;' }], concerns: [{ name: 'noise', type: 'Noise', multiplicity: '0..1' }],
  frames: ['modularity', { written: 'frame concern c { doc /* why */ }' }], expression: 'mass <= 2000', objective: 'What the case is for',
  parameters: [{ name: 'fuel', type: 'Fuel', direction: 'in' }], isParameter: true, isParallel: true, entry: 'action ignite', do: 'action burn', exit: 'action stop',
  payload: 'Stop()', via: 'p', receiver: 'driver', performs: 'drive.steer', flows: [{ kind: 'flow', name: 'feed', type: 'Feed', item: 'Fuel', from: 'supply', to: 'demand' }],
  origin: { source: 'source-1', path: [0, 2], qualifiedName: 'Plant::Rig' }, unmapped: ['alias a for b;'],
}

/** A box of each SysML metaclass, saying all it can. */
export const sysmlBoxes: SysmlElement[] = SYSML_METACLASSES.map((metaclass) => tidySysmlElement({ ...ALL_SYSML, metaclass })!)
