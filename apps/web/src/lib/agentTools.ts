import {
  EXAMPLES,
  DECISION_STATUSES,
  MAX_COMMENT,
  MAX_DECISION_TEXT,
  BOX_SHAPES,
  COLUMN_KEYS,
  ELEMENT_KINDS,
  FILL_COLOURS,
  GROUP_STYLES,
  LINE_COLOURS,
  LINE_STYLES,
  ICON_PART,
  MAX_ICONS,
  MAX_ICONS_EVENT,
  MAX_INSTANCES,
  MAX_KEY_MEANING,
  PARAMETER_DIRECTIONS,
  PSEUDOSTATE_KINDS,
  SYSML_CONNECTION_METACLASSES,
  SYSML_VIEW_METACLASSES,
  LINE_FLOW_KINDS,
  SYSML_DIRECTIONS,
  SYSML_METACLASSES,
  IMPORT_VISIBILITIES,
  UML_AGGREGATIONS,
  UML_CONNECTION_METACLASSES,
  UML_METACLASSES,
  UML_VISIBILITIES,
  VIEW_NOTATIONS,
  FLOW_STYLES,
  INTERACTION_OPERATORS,
  INTERACTION_ID,
  MESSAGE_KINDS,
  CONNECTOR_KINDS,
  TIMELINE_STYLES,
  SEQUENCE_NOTATIONS,
} from '@drillgram/model'
import { z } from 'zod'

const id = z.string().min(1).max(500)
const ids = z.array(id).min(1).max(100).refine((list) => new Set(list).size === list.length, 'Use each ID once.')
const name = z.string().trim().min(1).max(200)
const short = z.string().trim().max(200)
const text = z.string().trim().max(20_000)
const coordinate = z.number().min(-1_000_000).max(1_000_000)
const position = z.object({ x: coordinate, y: coordinate })
/** A part of a diagram (J201), in canvas pixels. */
const extent = z.number().min(1).max(2_000_000)
const area = z.object({ x: coordinate, y: coordinate, width: extent, height: extent })
const frameStyle = z.enum(GROUP_STYLES)
/** How strongly a frame's colour fills it (J86): 0 none, 100 solid. */
const frameOpacity = z.number().int().min(0).max(100)
/** A card's size in canvas pixels (J68). */
const length = z.number().int().min(40).max(5_000)
/** What a step of a flow says (J13). */
const stepText = z.string().trim().min(1).max(1_000)
/** A comment (J17). */
const commentText = z.string().trim().min(1).max(MAX_COMMENT)
/** An architecture decision (J101): its number (1 is ADR-001), title and sections in Markdown. */
const decisionNumber = z.number().int().min(1).max(100_000).describe('The number of the decision: 1 is ADR-001.')
const decisionTitle = z.string().trim().min(1).max(200)
const decisionSection = z.string().trim().max(MAX_DECISION_TEXT)
const decisionSections = {
  context: decisionSection.optional().describe('Markdown: the forces at play, why a decision is needed.'),
  decision: decisionSection.optional().describe('Markdown: what is decided, in full sentences ("We will...").'),
  consequences: decisionSection.optional().describe('Markdown: what becomes easier or harder because of it.'),
}
/** A status an agent sets by itself; superseded goes through supersede_decision. */
const decisionStatus = z.enum(['proposed', 'accepted', 'deprecated'])
const about = { box_ids: ids.optional(), relationship_ids: ids.optional() }
/** A step's number in its flow: 1 is the first. */
const stepNumber = z.number().int().min(1).max(10_000)
/** A time on a timing diagram's axis (J115): 0 or more, in the diagram's own unit. */
const time = z.number().min(0).max(1_000_000_000)
/** UML (J89): what a box or a relationship is in UML, as the workspace keeps it (read_diagram returns the same). */
const umlText = z.string().trim().min(1).max(200)
const multiplicity = z.string().trim().min(1).max(40)
/** An interaction of the workspace by its id (J116), as create_interaction gives it. */
const interactionId = z.string().trim().regex(INTERACTION_ID).max(200)
const visibility = z.enum(UML_VISIBILITIES)
const umlAttribute = z.object({
  name: umlText, type: umlText.optional(), visibility: visibility.optional(), multiplicity: multiplicity.optional(),
  defaultValue: umlText.optional(), isStatic: z.boolean().optional(), isReadOnly: z.boolean().optional(), isDerived: z.boolean().optional(),
})
const umlOperation = z.object({
  name: umlText,
  parameters: z.array(z.object({
    name: umlText, type: umlText.optional(), direction: z.enum(PARAMETER_DIRECTIONS).optional(), multiplicity: multiplicity.optional(), defaultValue: umlText.optional(),
  })).max(30).optional(),
  returnType: umlText.optional(), visibility: visibility.optional(),
  isStatic: z.boolean().optional(), isAbstract: z.boolean().optional(), isQuery: z.boolean().optional(),
})
const umlBox = z.object({
  metaclass: z.enum(UML_METACLASSES),
  kind: z.enum(PSEUDOSTATE_KINDS).optional().describe('The kind of a Pseudostate (UML state machine), which needs one; a FinalState is no pseudostate.'),
  visibility: visibility.optional(),
  isAbstract: z.boolean().optional(),
  stereotypes: z.array(umlText).max(20).optional(),
  attributes: z.array(umlAttribute).max(100).optional(),
  operations: z.array(umlOperation).max(100).optional(),
  literals: z.array(umlText).max(200).optional(),
  classifier: umlText.optional().describe('Of an InstanceSpecification (an object): the name of the class it is an instance of; drawn "name : Class".'),
  slots: z.array(z.object({
    feature: umlText.describe('The attribute of the object\'s class it fills.'),
    value: umlText.optional().describe('Its value as written: 42, "Ann", true, null.'),
  })).max(100).optional().describe('Of an InstanceSpecification: its slots, each an attribute of its class filled in.'),
  taggedValues: z.record(umlText, z.record(umlText, umlText)).optional()
    .describe('The values of the tags of its stereotypes, by stereotype and tag: {"Entity": {"table": "orders"}}. Kept for the stereotypes it has.'),
  applied: z.boolean().optional().describe('A Profile only: applied to the workspace, its stereotypes offered on every box.'),
  type: umlText.optional().describe('Of a Port or a Property (a part): the classifier it is typed by, by name. An object\'s class is its classifier, not a type.'),
  multiplicity: multiplicity.optional().describe('Of a Port or a Property: how many, e.g. 2 or 0..*.'),
  provided: z.array(umlText).max(50).optional().describe('Interfaces a Component, Class or Port provides, by name: drawn as lollipops.'),
  required: z.array(umlText).max(50).optional().describe('Interfaces a Component, Class or Port requires, by name: drawn as sockets.'),
  interaction: interactionId.optional().describe('Of an InteractionUse or an Interaction (a node of an interaction overview): the interaction it stands for, by the '
    + 'interaction_id read_diagram gives a sequence diagram. Omitted: a new one is made the first time open_view opens the node.'),
}).refine((uml) => (uml.metaclass === 'Pseudostate') === (uml.kind !== undefined), 'A Pseudostate needs its kind, and only a Pseudostate has one.')
  .describe('What the box is in UML: a classifier of a class diagram with its compartments, an Actor (drawn as a person when kind is '
    + 'person) or a UseCase (give it shape circle: an oval), a State, FinalState or Pseudostate of a state machine (a pseudostate '
    + 'and a final state are drawn as UML draws them), or a node of an activity (Action, CallBehaviorAction: opens into its activity, '
    + 'ObjectNode; control nodes InitialNode, ActivityFinalNode, FlowFinalNode, DecisionNode, MergeNode, ForkNode, JoinNode: their sign '
    + 'alone, small), or a Component (with UML\'s icon; opens into its composite structure), a Property (a part, drawn name : Type [multiplicity]) '
    + 'or a Port (add one with add_port). A deployment diagram\'s Node and ExecutionEnvironment are C4 deployment nodes (give them kind deploymentNode: they '
    + 'open like one, and an Artifact placed inside is deployed there), drawn as a 3D box; an Artifact is a classifier with «artifact». '
    + 'A Package is drawn as a folder and opens onto a package diagram. An InstanceSpecification is an object: its classifier and slots. '
    + 'A profile diagram: a Profile (a package of stereotypes, drawn as a folder, opens onto its profile diagram), a Stereotype in it '
    + '(its attributes are its tags), a Metaclass named as UML names it (Class) that a stereotype extends. An interaction overview '
    + '(umlInteractionOverview): an InteractionUse (a frame with ref) or an Interaction (inline: a frame with sd and its messages) '
    + 'names an interaction and opens (open_view inside_box_id) onto its sequence diagram, joined by the control nodes and flows of an activity. Independent of kind.')
const umlEnd = z.object({
  multiplicity: multiplicity.optional(), role: umlText.optional(), navigable: z.boolean().optional(), aggregation: z.enum(UML_AGGREGATIONS).optional(),
}).describe('An end: multiplicity (e.g. 1..*), role name, navigable (open arrow; false: a cross), aggregation (a diamond here: this end is the whole).')
const umlRelationship = z.object({
  metaclass: z.enum(UML_CONNECTION_METACLASSES), source: umlEnd.optional(), target: umlEnd.optional(), extensionPoint: umlText.optional(),
  trigger: umlText.optional(), guard: umlText.optional().describe('The guard of a transition or a flow, without brackets: drawn [paid].'),
  effect: umlText.optional(),
  interrupting: z.boolean().optional().describe('A flow that leaves an interruptible region and stops it: drawn with a lightning.'),
  visibility: z.enum(IMPORT_VISIBILITIES).optional().describe('Of a PackageImport: private is an «access», public (the default) an «import».'),
  association: umlText.optional().describe('Of a Link between two objects: the name (label) of the association it is an instance of.'),
  kind: z.enum(CONNECTOR_KINDS).optional().describe('Of a Connector: assembly (from the part or port that requires an interface to the one that provides it: '
    + 'a ball and socket) or delegation (from a port of the box outside to the part or port inside that does the work: «delegate»); a plain connector without.'),
}).describe('What the relationship is in UML. Generalization and Realization point from the specific to the general box. '
  + 'Include points from the base use case to the included one, Extend from the extension to the extended use case, '
  + 'optionally at its extensionPoint. A Transition (state machine) has no ends but a trigger, a guard and an '
  + 'effect, which its label says: trigger [guard] / effect. The flows of an activity, ControlFlow and ObjectFlow (dashed; its '
  + 'label is the object), run the way the activity goes, with a guard and interrupting and no ends. A Connector joins parts and '
  + 'ports of a composite structure, with ends and its kind. A Manifestation (from an artifact to '
  + 'what it manifests, e.g. a component) and a Deployment (from an artifact to its node) are dashed with «manifest» and «deploy»; a '
  + 'CommunicationPath between nodes and a Link between objects have ends as an association. A PackageImport («import», «access» when '
  + 'private) and a PackageMerge («merge») point from the importing package. An Extension runs from a Stereotype to a Metaclass it '
  + 'extends; a ProfileApplication («apply») from a box to a Profile applies it there. Each keeps only what its metaclass has.')
// SysML v2, based on OMG SysML 2.0 (J140): a typed layer of its own beside UML, on any box or relationship.
const sysmlFeature = z.object({
  name: umlText, shortName: umlText.optional(), type: umlText.optional(), multiplicity: multiplicity.optional(),
  direction: z.enum(SYSML_DIRECTIONS).optional(), isConjugated: z.boolean().optional().describe('Of a port: its type conjugated, written ~FuelPort.'),
})
const sysmlConstraint = z.object({ name: umlText.optional(), type: umlText.optional(), expression: z.string().trim().min(1).max(2000).optional() })
  .describe('A constraint of a requirement: a name and type as written, and its Boolean expression without braces, each optional.')
const sysmlRow = z.object({ name: umlText, type: umlText.optional(), multiplicity: multiplicity.optional() })
  .describe('A stakeholder or a concern of a requirement, a concern or a viewpoint: its name, the type and multiplicity as written.')
const sysmlBox = z.object({
  metaclass: z.enum(SYSML_METACLASSES),
  isAbstract: z.boolean().optional(),
  shortName: umlText.optional().describe("Its short name, written <'V1'> before its name."),
  type: umlText.optional().describe('Of a usage: the definition it is typed by, by name (engine : Engine). A port\'s conjugated type with isConjugated, or written ~FuelPort.'),
  multiplicity: multiplicity.optional().describe('Of a usage: how many, e.g. 4 or 0..*.'),
  direction: z.enum(SYSML_DIRECTIONS).optional().describe('Of a usage: in, out or inout.'),
  isConjugated: z.boolean().optional(),
  doc: z.string().trim().min(1).max(2000).optional().describe('Its documentation, as its doc comment says it.'),
  attributes: z.array(sysmlFeature).max(100).optional().describe('Its attributes, listed in its compartment "attributes": mass : Real.'),
  ports: z.array(sysmlFeature).max(100).optional().describe('Its ports, listed in its compartment "ports". A PortUsage box inside a box stands on that box\'s border instead.'),
  subject: z.object({ name: umlText, type: umlText.optional() }).optional().describe('Of a requirement or a case: what it is about, subject v : Vehicle.'),
  require: z.array(sysmlConstraint).max(100).optional().describe('Of a requirement: the constraints it requires, require constraint { v.mass <= 2000 }.'),
  assume: z.array(sysmlConstraint).max(100).optional().describe('Of a requirement: the constraints it assumes.'),
  stakeholders: z.array(sysmlRow).max(100).optional().describe("Of a requirement, a concern or a viewpoint: who has a stake in it, stakeholder se : 'Systems Engineer'; listed in its compartment \"stakeholders\"."),
  concerns: z.array(sysmlRow).max(100).optional().describe('Of a requirement, a concern, a viewpoint or a case (its objective\'s): concerns of its own, concern noise : Noise; listed in its compartment "concerns".'),
  frames: z.array(umlText).max(100).optional().describe("Of a requirement, a concern, a viewpoint or a case (its objective's): the concerns it frames, by name as SysML writes it (frame 'system breakdown'); listed in its compartment \"frames\"."),
  expression: z.string().trim().min(1).max(2000).optional().describe('Of a constraint: its Boolean expression as SysML v2 writes it, without braces: mass <= 2000.'),
  parameters: z.array(sysmlFeature).max(100).optional().describe('Of an action (or a state): its parameters, each with its direction, listed in its compartment "parameters" with a pin at each row: in fuel : Fuel.'),
  isParameter: z.boolean().optional().describe('Of an ItemUsage or AttributeUsage added inside an action or a state (on the view inside it): it is a parameter, a pin standing on that box\'s border on every view as a port does, with its direction (in, out, inout) as an arrow; a flow of items (FlowUsage) runs to it.'),
  isParallel: z.boolean().optional().describe('Of a state: its states run side by side (state s parallel).'),
  entry: umlText.optional().describe('Of a state: its entry action as written after entry, e.g. action ignite.'),
  do: umlText.optional().describe('Of a state: its do action as written after do.'),
  exit: umlText.optional().describe('Of a state: its exit action as written after exit.'),
  payload: umlText.optional().describe('Of a SendActionUsage: what it sends, e.g. Stop(); of an AcceptActionUsage: what it accepts, e.g. sig : Signal or after 5 [s].'),
  via: umlText.optional().describe('Of a send or an accept: the port it goes through.'),
  receiver: umlText.optional().describe('Of a send: whom it sends to.'),
  performs: umlText.optional().describe('Of a PerformActionUsage: the action it performs, as written after perform: steer, providePower.generate.'),
  objective: z.string().trim().min(1).max(2000).optional().describe('Of a case (use case, analysis, verification): what it is for, the doc of its objective.'),
  flows: z.array(z.object({
    name: umlText.optional(),
    type: umlText.optional().describe('A flow def, as written.'),
    item: umlText.optional().describe('What it carries, as written after of: Fuel.'),
    from: umlText.describe('The name of the end it runs from: the label of the EndFeatureMembership to that end.'),
    to: umlText.describe('The name of the end it runs to.'),
  })).max(50).optional().describe('Of a ConnectionUsage or InterfaceUsage box, the junction of an n-ary connection: the flows (no messages: a named end is no occurrence) it carries between '
    + 'two of its ends, by their names (flow of Fuel from s.self to d.self;), in order; drawn on the lines to those ends, a small arrow each. A flow between ends '
    + 'it no longer has is not written. An imported one keeps the text it was read from; leave a flow out to take it away.'),
}).describe('What the box is in SysML v2, independent of its kind and of uml. A definition (PartDefinition, PortDefinition, '
  + 'AttributeDefinition, ItemDefinition, RequirementDefinition, ConstraintDefinition) is drawn with square corners, a usage (PartUsage, '
  + 'PortUsage, AttributeUsage, ItemUsage, RequirementUsage, ConstraintUsage) with rounded ones and its type (engine : Engine), each with '
  + 'its keyword («part def»); a Package as a folder. A requirement shows its id (shortName, <R1> before its name) and its text (doc), '
  + 'its subject, attributes, require and assume constraints, stakeholders, concerns and frames; a constraint its expression. A '
  + 'ConcernDefinition, ConcernUsage, ViewpointDefinition and ViewpointUsage are requirements too, with the same rows. A part owned by another box, or a '
  + 'requirement nested in another, is added on the view inside that box (open_view inside_box_id); a PortUsage there stands on the '
  + 'box\'s border on every view. Each metaclass keeps only what it has: a definition no type, a package only its short name and doc. Behaviour (SysML 6/10): an '
  + 'ActionDefinition, ActionUsage, PerformActionUsage, SendActionUsage, AcceptActionUsage (rounded, «action») with its parameters as '
  + 'pins opens onto a sysmlActionFlow view; a StateDefinition or StateUsage with its entry, do and exit onto a sysmlStateTransition '
  + 'view. Inside them the control nodes StartNode (a filled circle: an action\'s start, a state machine\'s entry), DoneNode, '
  + 'ForkNode, JoinNode, DecisionNode and MergeNode are drawn as their sign. ConnectionDefinition, InterfaceDefinition and '
  + 'FlowDefinition (SysML 4/10) are definitions too, their ports and parts their ends. A ConnectionUsage or InterfaceUsage box is the junction of a '
  + 'connection of more than two ends (connect (a.p, b.q, c.r)): a small diamond, its name, type and multiplicity beside it, with an EndFeatureMembership '
  + 'relationship from it to each end, and the flows it carries between its named ends. Cases (SysML 7/10): a UseCaseDefinition or '
  + 'UseCaseUsage, AnalysisCaseDefinition or AnalysisCaseUsage, VerificationCaseDefinition or VerificationCaseUsage shows its subject and '
  + 'objective; an ActorUsage (actor driver : Driver) is a stick figure, added on the view inside its case; OccurrenceDefinition and '
  + 'OccurrenceUsage own and are the lifelines of a sysmlSequence view.')
// SysML 4/10: a connection's or a flow's ends as feature chains, its type, a flow's item.
const CHAIN = 'as a feature chain from where the line is written down to its box, e.g. powertrain.engine.fuelIn; it may go on into the box\'s '
  + 'type (engine.fuelIn where fuelIn is a port of the part def Engine). Left out, the export names the box from the box both ends stand in.'
const sysmlRelationship = z.object({
  metaclass: z.enum(SYSML_CONNECTION_METACLASSES),
  sourceChain: umlText.optional().describe(`Of a connection, interface, binding, flow or AllocationUsage: its first end, ${CHAIN}`),
  targetChain: umlText.optional().describe(`Of a connection, interface, binding, flow or AllocationUsage: its second end, ${CHAIN}`),
  type: umlText.optional().describe('Of a connection, interface, flow or AllocationUsage: what it is typed by, by name (a ConnectionDefinition, InterfaceDefinition, '
    + 'FlowDefinition, or the allocation def of an allocation: LogicalToPhysical).'),
  item: umlText.optional().describe('Of a flow: what flows, as written after of: Fuel, or fuel : Fuel. Said on the line, "of Fuel".'),
  multiplicity: multiplicity.optional().describe('Of an EndFeatureMembership: the multiplicity of that end of the n-ary connection, e.g. 1 or 0..1, written [1] s ::> a.x. '
    + 'Of a Require or an Assume: how many of what it names, e.g. 0..*; written require c2 [0..*] and said on the line.'),
  flows: z.array(z.object({
    kind: z.enum(LINE_FLOW_KINDS).describe('flow, or message.'),
    name: umlText.optional(),
    type: umlText.optional().describe('A flow def, as written.'),
    item: umlText.optional().describe('What it carries, as written after of: Fuel.'),
    isReversed: z.boolean().optional().describe('It runs from the line\'s target to its source.'),
  })).max(50).optional().describe('Of a ConnectionUsage or InterfaceUsage: the flows and messages it carries, in order, written in its body (flow of Fuel from a to b;): '
    + 'listed on its line after its name, a small arrow each the way it runs. An imported one keeps the text it was read from; leave a flow out to take it away.'),
  trigger: umlText.optional().describe('Of a Transition: what fires it, as written after accept: StartSignal, after 5 [s].'),
  guard: umlText.optional().describe('Of a Succession or a Transition: what must hold, as written after if, without brackets: fuelOk. A Succession from a decision whose guard is else is its else (else b), drawn [else].'),
  effect: umlText.optional().describe('Of a Transition: what it does, as written after do: action report.'),
  // SysML 8/10: an allocation def's ends.
  sourceEnd: umlText.optional().describe('Of an AllocationDefinition: the name of its first end, logical.'),
  targetEnd: umlText.optional().describe('Of an AllocationDefinition: the name of its second end, physical.'),
})
  .describe('What the relationship is in SysML v2, independent of uml. Specialization (:>) points from the specific definition to the '
    + 'general one, FeatureTyping (:) from a usage to its definition, Subsetting (:>) and Redefinition (:>>) from the usage that subsets '
    + 'or redefines to the other, Dependency from the client to the supplier (dashed), FeatureMembership from an owner to a part it owns '
    + 'where the owner is not drawn around it (a filled diamond at the owner). Of requirements: Satisfy from what satisfies to the '
    + 'requirement (satisfy R by x), Verify from what verifies to the requirement, Derivation from a derived requirement to the original '
    + 'one, Refinement from what refines to what it refines, Require from a requirement to one it requires (require r1), Assume to one it assumes (assume r1), each with a multiplicity; each dashed with '
    + 'an open arrow and its keyword («satisfy»). A trace is a '
    + 'Dependency. Succession (first a then b) points from an action or node to the next, with its guard; Transition from a state to '
    + 'the next, with its trigger, guard and effect: its line says them, trigger [guard] / effect. '
    + 'The interconnection view\'s lines run between parts and '
    + 'ports: ConnectionUsage (connect a.p to b.q), InterfaceUsage (between ports, «interface»), BindingConnectorAsUsage (bind a = b, "="), '
    + 'FlowUsage (flow of Fuel from a to b: an arrow the way the item flows) and SuccessionFlowUsage (dashed); the label is the line\'s name. '
    + 'EndFeatureMembership runs from the junction of an n-ary connection (a ConnectionUsage or InterfaceUsage box) to one of its ends, in order, '
    + 'its targetChain the end as a chain, its label the end\'s name (s ::> a.x), its multiplicity the end\'s. '
    + 'A Verify from a verification case is written as its objective\'s verify. Of cases (SysML 7/10): Include from the use case that '
    + 'includes to the one included, dashed, «include», its label the name of the included use case usage. '
    + 'AllocationUsage (allocate a to b, «allocate», dashed with an arrow) runs between any boxes, from what is allocated to what it is '
    + 'allocated to, its label its name; AllocationDefinition («allocation def») from the definition its first end is typed by to that of its second. '
    + 'Each keeps only what its metaclass has.')
// SysML 8/10: a SysML v2 view, what create_view makes of a view with sysml.
const sysmlView = z.object({
  metaclass: z.enum(SYSML_VIEW_METACLASSES).optional().describe('ViewUsage (view v, the default) or ViewDefinition (view def V); with view_id it turns one into the other, its type then written as what the view def specializes (:>).'),
  expose: ids.optional().describe('The boxes it exposes: they stand on the view, and the export writes an expose for each.'),
  type: umlText.optional().describe('The view def it is typed by, as written; a standard one (StandardViewDefinitions::ActionFlowView) gives its notation.'),
  render: umlText.optional().describe('Its rendering, as written after render: Views::asInterconnectionDiagram gives the interconnection view, Views::asTreeDiagram the general view.'),
  filters: z.array(umlText).optional().describe('Its filter conditions, each as written after filter: @Safety and (as Safety).isMandatory, @SysML::PartUsage. '
    + 'Applied: a box they leave out is not on the view (metadata tests @T, istype, hastype, casts as T and their features, and, or, not, comparisons); '
    + 'a box a filter cannot be evaluated for stays, with a hint (sysml.filter-undecided).'),
  viewpoints: z.array(umlText).optional().describe('The viewpoints it satisfies, each statement as written: satisfy requirement s : Structure;.'),
  doc: text.nullable().optional().describe('Its doc, the first doc comment of its body; null takes it off.'),
  aliases: z.array(umlText).optional().describe('The aliases in its body, each as written after alias: Eng for Car::engine.'),
}).describe('What the view is in SysML v2 (based on OMG SysML 2.0). Its notation follows from render, else from a standard view def as its type, else the SysML general view.')

/** An example of the catalogue (J90), by its id. */
const exampleId = z.enum(EXAMPLES.map((example) => example.id) as [string, ...string[]])
const exampleList = EXAMPLES.map((example) => `${example.id} (${example.group}: ${example.name})`).join(', ')
const details = {
  description: text.optional(),
  technology: short.optional(),
  /** A deploymentNode's instance count, e.g. "1..10", drawn "x1..10" (J84); empty text clears it. */
  instances: z.string().max(MAX_INSTANCES).optional(),
  external: z.boolean().optional(),
  shape: z.union([z.enum(BOX_SHAPES), z.literal('')]).optional(),
  columns: z.array(z.object({ name, type: short.optional(), key: z.enum(COLUMN_KEYS).optional() })).max(100).optional(),
  uml: umlBox.nullable().optional(),
  sysml: sysmlBox.nullable().optional(),
}

/** An icon's name: one of the app's, or a custom one as prefix:name. */
const iconName = z.string().regex(/^(?:[a-z0-9][a-z0-9-]*:)?[a-z0-9][a-z0-9-]*$/).max(200)

type Effect = 'read' | 'add' | 'edit' | 'navigate'
function tool<S extends z.ZodType>(description: string, schema: S, effect: Effect = 'edit') {
  return { description, schema, effect }
}

/** The MCP input schemas also define the messages the Worker sends to the tab. */
export const agentTools = {
  read_diagram: tool('Read the visible diagram, including canonical box IDs, positions, groups and direct relationships. '
    + 'On a flow, its numbered steps with their ends. A box deployed in deployment nodes lists them all in deployed_in. '
    + 'left_off lists the boxes the view leaves off, which its note names ("Left off this view"); each box lists its tag IDs (tags). '
    + 'A box with architecture decisions names their numbers (decisions). attached names the box each sticky note and port is stuck on; on the view '
    + 'inside a box, on_frame lists the IDs of that box\'s ports, which stand on its frame. '
    + 'positions are the top left corners of the boxes, in canvas pixels; a box that sizes does not name is as large as usual_size says. '
    + 'A box an import kept as drawn (J181: figures a drawing has no shape of ours for) carries its figures as svg, its card marked red; change_box_kind makes it a shape of ours. '
    + 'title is the title: in the notation c4 its C4 type and scope ("Container View: Shop"), else its name; view.diagram_type '
    + 'the C4 diagram type read off what the view shows, only in the notation c4 (none inside a plain box). key lists the entries of its key (every kind, '
    + 'shape, icon, colour and line style on it), each with its ID, label and the meaning the workspace gives it.', z.object({}), 'read'),
  read_workspace: tool('List all boxes, relationships and views in this workspace; a view of kind flow lists its steps. '
    + 'tag_groups lists the groups of tags with their tags; each box lists its tag IDs (tags); a view lists the box IDs it '
    + 'leaves off (left_off). A box deployed in deployment nodes lists them all in deployed_in. Use the returned IDs in editing tools.', z.object({}), 'read'),
  read_model_graph: tool('Read the whole model as a graph, for a graph database or a force-directed drawing: nodes (every box '
    + 'but sticky notes, with kind, technology, description, external and parent) and edges (connection with its ID, label '
    + 'and technology; partOf from a part to its box; deployedIn from a container or software system to its deployment node).',
    z.object({}), 'read'),
  find_usages: tool('Find where a box is used: the views it stands on (as: card, around another box\'s frame, deployed in '
    + 'a node, or lifted where a box holding it carries its relationships one level up), its relationships in and out '
    + 'including those of its parts, the flows whose steps go through it with the step numbers, and the deployment nodes '
    + 'it is deployed in.', z.object({ box_id: id }), 'read'),
  read_dependency_matrix: tool('Read the dependency matrix of the boxes inside a box, or of the Overview when inside_box_id '
    + 'is omitted: one row per box with the number of relationships from it to each column box (same order as columns), '
    + 'parts\' relationships included, and the relationship IDs behind each count by column box ID.',
    z.object({ inside_box_id: id.optional() }), 'read'),
  read_requirements: tool('Read the grid of SysML v2 requirements of the whole workspace, as the dialog Requirements shows it: '
    + 'every box that is a RequirementDefinition or RequirementUsage, an owner before the requirements nested in it, with its id '
    + '(its short name), name, text (its doc), the requirement it is nested in, and the boxes that satisfy and verify it (by Satisfy and '
    + 'Verify relationships to it).', z.object({}), 'read'),
  open_view: tool('Show a view by ID, or drill into a box by ID. The Overview ID is landscape. Supply exactly one ID. A node of an '
    + 'interaction overview (InteractionUse, Interaction) opens onto the sequence diagram of its interaction, made the first time.',
    z.object({ view_id: id.optional(), inside_box_id: id.optional() }).refine(
      (args) => Boolean(args.view_id) !== Boolean(args.inside_box_id), 'Supply either a view ID or a box ID.',
    ), 'navigate'),
  add_box: tool('Add a box to the visible diagram. Use an empty shape to select the default outline. An infrastructureNode '
    + '(C4: DNS, load balancer, firewall) belongs on deployment views: it stands only on views it is added to or placed on. '
    + 'A deploymentNode (C4: server, VM, Docker container) opens like any box: add its nodes inside it, and place_box '
    + 'deploys an existing container, software system or UML artifact on the view inside it. '
    + 'icons: the icon it starts with, a name from search_icons of the app or this workspace; with shape icon it is drawn large, as the shapes of the clouds\' libraries are.',
    z.object({ name, kind: z.enum(ELEMENT_KINDS).default('box'), ...details, icons: z.array(iconName).max(MAX_ICONS).optional(), at: position.optional() }), 'add'),
  edit_box: tool('Change a box by ID. Omit details to keep them. Empty text, an empty shape, or an empty column list clears that field; '
    + 'uml replaces what it is in UML as a whole, null makes it nothing in UML; sysml so in SysML v2.',
    z.object({ box_id: id, name: name.optional(), ...details })),
  delete_boxes: tool('Delete boxes from the workspace, including their contents and relationships. The change can be undone.',
    z.object({ box_ids: ids })),
  set_box_color: tool('Fill a box\'s card with a light colour, on every view. Use null for the theme\'s card again (a sticky note: yellow).',
    z.object({ box_id: id, color: z.enum(FILL_COLOURS).nullable() })),
  resize_box: tool('Give a visible box\'s card another size on this view, in canvas pixels; its top-left corner stays. '
    + 'Refused when the card would reach into another card or a frame it does not stand in. The default is 220 by 120.',
    z.object({ box_id: id, width: length, height: length })),
  attach_note: tool('Stick a sticky note (a box with the shape stickyNote) on another visible box: it then moves with that box.',
    z.object({ note_id: id, box_id: id })),
  detach_note: tool('Take a sticky note off the box it is stuck on; it moves to the nearest free place if it lies over a card.',
    z.object({ note_id: id })),
  add_port: tool('Add a UML port to a visible box, or on the view inside a box to that box (box_id the opened box: the port goes on its frame): '
    + 'a small square box inside it, stuck on its border on this view (it moves '
    + 'with the box) and on every other view of the box, at the point of the border nearest to at, else at the next step clockwise from the middle of the right side. '
    + 'uml: its type and multiplicity and the interfaces it provides and requires. Connect ports with add_relationship (uml Connector).',
    z.object({ box_id: id, name, at: position.optional(), uml: z.object({
      type: umlText.optional(), multiplicity: multiplicity.optional(), provided: z.array(umlText).max(50).optional(), required: z.array(umlText).max(50).optional(),
    }).optional() }), 'add'),
  tag_box: tool('Tag a box with a tag of a group, both by name (e.g. group Ownership, tag Team A); a group or tag that '
    + 'does not exist yet is created. A box has at most one tag per group: the tag replaces its tag of that group. '
    + 'Readers can focus on, hide, or look through a group of tags as a perspective in the editor.',
    z.object({ box_id: id, group: name, tag: name })),
  untag_box: tool('Take a tag off a box by the tag ID (read_workspace lists tag_groups with their tag IDs). The tag itself stays.',
    z.object({ box_id: id, tag_id: id })),
  rename_tag: tool('Rename a tag by ID. A group cannot have two tags of the same name.',
    z.object({ tag_id: id, name })),
  delete_tag: tool('Delete a tag by ID, from every box. The change can be undone.',
    z.object({ tag_id: id })),
  rename_tag_group: tool('Rename a group of tags by ID. Two groups cannot have the same name.',
    z.object({ group_id: id, name })),
  delete_tag_group: tool('Delete a group of tags by ID, with its tags, from every box. The change can be undone.',
    z.object({ group_id: id })),
  leave_off_view: tool('Leave boxes off the visible view: boxes the diagram brings by itself, i.e. any box outside the frame '
    + 'of the opened box, or a top-level box on the Overview\'s first view; on a view added inside a box (create_view) also its '
    + 'parts, such as a cross-cutting one (logging). The view remembers them, does not bring them back, draws none of their '
    + 'relationships and names them in a note beside the key, "Left off this view". The boxes stay in the workspace. Parts on '
    + 'the first view of the opened box are deleted with delete_boxes instead.',
    z.object({ box_ids: ids })),
  show_on_view_again: tool('Show a box that was left off the visible view again (read_diagram lists left_off), where the diagram puts it.',
    z.object({ box_id: id })),
  remove_boxes_from_view: tool('Take boxes off the visible added view only (one made with create_view or create_flow). '
    + 'A box whose last card this is on the views of its scope is deleted. On a first view use delete_boxes; '
    + 'but on the view inside a deployment node, boxes deployed there come off as that one instance, and stay elsewhere.',
    z.object({ box_ids: ids })),
  place_box: tool('Put an existing box on the visible view without duplicating it. Inside a deployment node a container, '
    + 'software system or UML artifact is deployed there: one more instance, its other deployments stay (one deployment view per environment).',
    z.object({ box_id: id, at: position.optional() }), 'add'),
  duplicate_boxes: tool('Copy boxes on the current view, keeping their details but excluding their contents and relationships.',
    z.object({ box_ids: ids }), 'add'),
  move_boxes: tool('Move visible boxes to canvas coordinates in pixels. The move is refused if the requested positions do not fit.',
    z.object({ moves: z.array(z.object({ box_id: id, x: coordinate, y: coordinate })).min(1).max(100)
      .refine((moves) => new Set(moves.map(({ box_id }) => box_id)).size === moves.length, 'Use each box ID once.') })),
  drag_boxes: tool('Drag visible boxes as a person does in the editor and let each go at x, y (its top-left corner, canvas pixels): each lands '
    + 'where the editor lands it, the free place on the grid nearest to it, clear of the other cards and of frames; all in one change. '
    + 'Refused when a frame would then run over a card not in it, or when no place is free near one of them. Says where each landed.',
    z.object({ moves: z.array(z.object({ box_id: id, x: coordinate, y: coordinate })).min(1).max(100)
      .refine((moves) => new Set(moves.map(({ box_id }) => box_id)).size === moves.length, 'Use each box ID once.') })),
  where_box_lands: tool('Where a visible box would land were it dragged alone and let go at x, y (its top-left corner, canvas pixels), as drag_boxes lands it; where it stands when no place is free near there. Changes nothing.',
    z.object({ box_id: id, x: coordinate, y: coordinate }), 'read'),
  pull_box: tool('Pull the corners or sides of a visible box\'s card, as a person does with its handles, to the box x, y, width, height (canvas pixels): '
    + 'the sides that moved land on the grid, the others stay, and the card is never smaller than its text. Refused when it would then reach into another card or take a frame over one.',
    z.object({ box_id: id, x: coordinate, y: coordinate, width: z.number().min(1).max(5_000), height: z.number().min(1).max(5_000) })),
  search_icons: tool('Search the icons by name or title: the app\'s own, the workspace\'s custom icons and the custom sets of the user\'s '
    + 'libraries (this browser\'s, the space\'s). Each says where it is (app, workspace, browser or space) and a custom one its set, licence '
    + 'and author. Use returned names in set_box_icons.',
    z.object({ query: name, limit: z.number().int().min(1).max(50).default(20) }), 'read'),
  set_box_icons: tool('Set the icon on a box using a name from search_icons. An empty list clears it. A custom icon (prefix:name) '
    + 'of a library comes into the workspace with it, in the same change.',
    z.object({ box_id: id, icons: z.array(iconName).max(MAX_ICONS) })),
  import_icons: tool('Bring custom icons straight into the workspace as one set: SVG texts by name, or one set in Iconify\'s JSON form. '
    + 'They are cleaned: scripts, event handlers and anything loaded from elsewhere are left out. Give the set\'s prefix, name, licence '
    + 'and author (an Iconify set may say them itself). At most 256 KB a call. Name its icons prefix:name in set_box_icons.',
    z.object({
      set: z.object({ prefix: z.string().regex(ICON_PART).max(40), name: z.string().trim().min(1).max(120), licence: z.string().trim().min(1).max(120), author: z.string().trim().max(120).optional() }).optional(),
      icons: z.array(z.object({ name: z.string().regex(ICON_PART).max(200), svg: z.string().min(1) })).min(1).max(1000).optional(),
      iconify: z.string().min(1).optional(),
    })
      .refine((args) => (args.icons === undefined) !== (args.iconify === undefined), 'Give icons or iconify, one of them.')
      .refine((args) => (args.icons ?? []).reduce((sum, icon) => sum + icon.svg.length, args.iconify?.length ?? 0) <= MAX_ICONS_EVENT, 'Send at most 256 KB of icons a call.')
      .refine((args) => new Set((args.icons ?? []).map((icon) => icon.name)).size === (args.icons ?? []).length, 'Use each name once.'),
    'add'),
  remove_icon_set: tool('Remove a custom icon set and its icons from the workspace, by its prefix ("Remove from the workspace" in the icon picker). '
    + 'A box that carries one of its icons shows a placeholder until it gets another. A library that has the set keeps it. The change can be undone.',
    z.object({ prefix: z.string().regex(ICON_PART).max(40) })),
  add_relationship: tool('Connect two boxes shown on the current view. The relationship goes from the first box to the second; '
    + 'from a box to itself it loops back to it (a self-transition). With uml it is a UML relationship, drawn with UML\'s ends; with sysml a SysML v2 one, drawn with its ends.',
    z.object({ from: id, to: id, label: short.optional(), technology: short.optional(), uml: umlRelationship.optional(), sysml: sysmlRelationship.optional() }), 'add'),
  edit_relationship: tool('Change a relationship label or technology. Omit a field to keep it; pass empty text to clear it. '
    + 'uml replaces what it is in UML as a whole, null makes it no UML relationship; sysml so in SysML v2, and leaves uml as it is.',
    z.object({ relationship_id: id, label: short.optional(), technology: short.optional(), uml: umlRelationship.nullable().optional(), sysml: sysmlRelationship.nullable().optional() })),
  set_relationship_color: tool('Set the color of a relationship. Use null to restore the default color.',
    z.object({ relationship_id: id, color: z.enum(LINE_COLOURS).nullable() })),
  set_relationship_line: tool('Draw a relationship solid, dashed or dotted (C4: e.g. solid for synchronous, dashed for asynchronous). The key lists the styles in use.',
    z.object({ relationship_id: id, line: z.enum(['solid', ...LINE_STYLES]) })),
  delete_relationships: tool('Delete relationships by ID from all views. The change can be undone.',
    z.object({ relationship_ids: ids })),
  group_boxes: tool('Put boxes in a frame on the visible view. A matching name adds the boxes to that frame. A style draws '
    + 'the frame as AWS, Google Cloud, Azure or Kubernetes draw it, or as a partition of a UML activity (umlPartition, a swimlane: "Arrange" puts '
    + 'the lanes side by side) or interruptible region (umlInterruptibleRegion); without a name the frame takes its style\'s. Boxes that '
    + 'make up whole frames put those frames, with the frames in them, inside the new one. A color goes over the style\'s '
    + 'on its line, name and fill; opacity is how strongly it fills the frame, 0 to 100 (10 when only a color is given).',
    z.object({
      box_ids: ids,
      name: name.optional(),
      description: short.optional(),
      style: frameStyle.optional(),
      color: z.enum(LINE_COLOURS).optional(),
      opacity: frameOpacity.optional(),
    })
      .refine((args) => args.name !== undefined || args.style !== undefined, 'Supply a name or a style.')),
  edit_group: tool('Change a frame on the visible view: its name, description, style (empty: a plain frame), color (empty: '
    + 'its own again), opacity (0 to 100), or the frame it stands in (parent_group_id, empty: none). Omit a field to keep '
    + 'it. A frame never goes in itself or a frame inside it.',
    z.object({
      group_id: id,
      name: name.optional(),
      description: short.optional(),
      style: z.union([frameStyle, z.literal('')]).optional(),
      color: z.union([z.enum(LINE_COLOURS), z.literal('')]).optional(),
      opacity: frameOpacity.optional(),
      parent_group_id: z.union([id, z.literal('')]).optional(),
    })),
  ungroup_boxes: tool('Take visible boxes out of their group frames.',
    z.object({ box_ids: ids })),
  delete_group: tool('Remove a frame from the visible view and keep its boxes.',
    z.object({ group_id: id })),
  create_view: tool('Add and open a view of the current scope, named name. Copy the current cards and layout when copy is true. '
    + 'For a dynamic diagram use create_flow. With context_of instead of name: open the C4 System Context view of a box that '
    + 'stands on the Overview (made the first time, one per box), an added view of the Overview that fills itself with the box '
    + 'and every person and box directly connected to it or to its parts, and stays in sync. With interaction_id and a name: a UML '
    + 'communication diagram of that interaction (the interaction_id a sequence diagram reports), beside a view that shows it: its lifelines '
    + 'as boxes, a line per pair listing their messages numbered by nesting (1, 1.1, 2). The interaction is shared: a message added, changed or '
    + 'deleted on either view (add_message, ...) is on both. With interaction_id and notation umlTiming: a UML timing diagram of it instead, its '
    + 'lifelines as bands along a time axis (add_state_change, add_time_constraint, set_timeline; add_message with at). With sysml and a name: '
    + 'a SysML v2 view (view usage or view def) that exposes the boxes sysml.expose, which stand on it; export_diagram from the view of its '
    + 'scope writes it as a view with an expose for each box on it. With view_id and sysml instead of a name: change that SysML view after it is '
    + 'made, its filters, viewpoints, type, rendering, doc, aliases or metaclass, each given replacing the one there (filters: [] takes them off); changed filters are applied '
    + 'to the boxes on it, and the export writes the change into its text. With view_id and inside_box_id: move that SysML view into that box '
    + '(an empty inside_box_id: to the Overview), with the views inside it; the cards it cannot show there go, and the export writes it there.',
    z.object({ name: name.optional(), copy: z.boolean().default(false), context_of: id.optional(), interaction_id: id.optional(), notation: z.enum(['umlCommunication', 'umlTiming']).optional(), sysml: sysmlView.optional(), view_id: id.optional(), inside_box_id: z.union([id, z.literal('')]).optional() }).refine(
      (args) => args.view_id !== undefined || (args.name === undefined) !== (args.context_of === undefined), 'Supply either a name or context_of.',
    ).refine((args) => args.view_id === undefined || ((args.sysml !== undefined || args.inside_box_id !== undefined) && args.name === undefined && args.context_of === undefined && args.interaction_id === undefined), 'Supply view_id with sysml or inside_box_id alone: it changes that SysML view.')
      .refine((args) => args.inside_box_id === undefined || args.view_id !== undefined, 'Supply inside_box_id with view_id: it moves that view.')
      .refine((args) => args.interaction_id === undefined || args.context_of === undefined, 'Supply interaction_id with a name, not with context_of.')
      .refine((args) => args.notation === undefined || args.interaction_id !== undefined, 'Supply notation with interaction_id.'), 'add'),
  create_flow: tool('Add and open a flow: a C4 dynamic diagram, a view that tells a feature or use case as numbered steps '
    + 'along existing relationships. It belongs to the current scope, or to the inside of the box inside_box_id.',
    z.object({ name, inside_box_id: id.optional() }), 'add'),
  add_flow_step: tool('Add a step to the visible flow along an existing relationship, with its own text; the relationship '
    + 'keeps its label. reverse: the step runs from the relationship target back to its source (a reply). position: the '
    + 'step number it gets, 1 first; the last when omitted. Both ends of the relationship come onto the flow.',
    z.object({ relationship_id: id, text: stepText, technology: short.optional(), reverse: z.boolean().optional(), position: stepNumber.optional() }), 'add'),
  edit_flow_step: tool('Change a step of the visible flow by its ID. Omit a field to keep it; empty technology clears it.',
    z.object({ step_id: id, text: stepText.optional(), technology: short.optional(), reverse: z.boolean().optional() })),
  move_flow_step: tool('Give a step of the visible flow another number in its order, 1 first.',
    z.object({ step_id: id, position: stepNumber })),
  delete_flow_step: tool('Delete a step of the visible flow. A box of the step that no other step goes through leaves the flow with it '
    + '(it stays in the workspace and on its other views); the other boxes stay. The change can be undone.',
    z.object({ step_id: id })),
  set_key_meaning: tool('Say what an entry of the key means, for the whole workspace and every view (C4: every colour, shape, '
    + 'icon and line style needs one, e.g. "Changes in this release" for fill:blue, "Async via Kafka" for line:dashed). entry_id is '
    + 'an ID from read_diagram\'s key of the visible view; empty meaning takes it off.',
    z.object({ entry_id: id, meaning: z.string().trim().max(MAX_KEY_MEANING) })),
  set_enclosing_boundary: tool('On the visible view inside a box that stands in another box (a container in a software system): '
    + 'draw that box as a dashed boundary around the frame and the boxes of its other parts (C4 component diagram), or not. '
    + 'Drawn by default when the box around is a C4 softwareSystem, container or component. read_diagram returns it as enclosing.',
    z.object({ shown: z.boolean() })),
  set_flow_style: tool('Draw the visible flow in one of C4\'s two styles of a dynamic diagram, which show the same steps: '
    + 'collaboration (numbered lines between the boxes) or sequence (the boxes side by side with a lifeline each, the steps '
    + 'top to bottom, replies dashed).',
    z.object({ style: z.enum(FLOW_STYLES) })),
  create_interaction: tool('Add and open a UML sequence diagram: a view whose boxes are lifelines, side by side, with messages between them '
    + 'top to bottom and combined fragments around them. It belongs to the current scope, or to the inside of the box inside_box_id. '
    + 'lifeline_box_ids come onto it as its first lifelines, in that order; any box added to it later (add_box, place_box) is one too. '
    + 'It answers with its interaction_id: create_view draws the same interaction as a communication diagram. notation sysmlSequence '
    + 'makes it a SysML v2 sequence view, drawn the same: its lifelines parts (sysml PartUsage), its messages SysML\'s, their text '
    + '"name of Payload" (start of StartCmd), written by export_diagram sysml as message start of StartCmd from a to b; in their order.',
    z.object({ name, inside_box_id: id.optional(), lifeline_box_ids: ids.optional(), notation: z.enum(SEQUENCE_NOTATIONS).optional() }), 'add'),
  add_message: tool('Add a message to the visible sequence diagram (or communication diagram of one), from the lifeline of one box to another '
    + '(or to itself). kind: sync '
    + '(a call; its sender waits), async, reply, create (makes its receiver, whose head then stands at this row) or destroy (its receiver '
    + 'ends). Boxes that are no lifeline yet become ones. operation: the name of an operation it calls, of the receiver\'s UML class (an object\'s: of its classifier) or one that class inherits. '
    + 'relationship_id: a relationship of the model it goes along. position: the row it gets, 1 first; or fragment_id and operand '
    + '(1 first) to add it at the end of that operand; the last row when omitted. Activations follow from the messages. at: when it '
    + 'is sent on a timing diagram\'s time axis (one without stands at its row number there).',
    z.object({
      from: id, to: id, kind: z.enum(MESSAGE_KINDS), text: stepText, operation: umlText.optional(), relationship_id: id.optional(),
      position: stepNumber.optional(), fragment_id: id.optional(), operand: stepNumber.optional(), at: time.optional(),
    }).refine((args) => args.operand === undefined || args.fragment_id !== undefined, 'Supply operand with fragment_id.'), 'add'),
  edit_message: tool('Change a message of the visible sequence diagram by its ID: its kind, ends, text, operation or relationship, or the '
    + 'time it is sent at on a timing diagram (at). Omit a field to keep it; an empty operation or relationship_id takes it away.',
    z.object({
      message_id: id, kind: z.enum(MESSAGE_KINDS).optional(), from: id.optional(), to: id.optional(), text: stepText.optional(),
      operation: z.string().trim().max(200).optional(), relationship_id: z.string().trim().max(500).optional(), at: time.optional(),
    })),
  move_message: tool('Put a message of the visible sequence diagram at another row, 1 first. It takes the place of the message there '
    + 'and joins the operand that one is in.',
    z.object({ message_id: id, position: stepNumber })),
  delete_message: tool('Delete a message of the visible sequence diagram. A fragment it was in stays. The change can be undone.',
    z.object({ message_id: id })),
  add_fragment: tool('Put a combined fragment around messages of the visible sequence diagram: alt (one operand happens, by its guard), '
    + 'opt, loop, par, break, critical; each operand its guard and its message_ids, which leave where they were. The fragment stands '
    + 'where the first of them stood. ref: an interaction use naming another interaction in text, without operands, over the '
    + 'lifelines in covers (all when omitted), added last; with interaction_id it names that interaction of the workspace, and '
    + 'opens onto its sequence diagram in the editor.',
    z.object({
      operator: z.enum(INTERACTION_OPERATORS),
      operands: z.array(z.object({ guard: short.optional(), message_ids: z.array(id).max(1_000) })).max(50).default([]),
      text: short.optional(), covers: ids.optional(), interaction_id: interactionId.optional(),
    }).refine((args) => (args.operator === 'ref') === (args.operands.length === 0), 'A ref has text and no operands; every other operator has operands.')
      .refine((args) => args.operator !== 'ref' || Boolean(args.text), 'A ref names the interaction it refers to in text.'), 'add'),
  edit_fragment: tool('Change a combined fragment of the visible sequence diagram by its ID: its operator (not to or from ref), the guard '
    + 'of each operand in order (an empty one takes it away), the text of a ref, the lifelines it covers, the interaction_id a ref '
    + 'names (empty takes it away). Omit a field to keep it.',
    z.object({
      fragment_id: id, operator: z.enum(INTERACTION_OPERATORS).optional(), guards: z.array(z.string().trim().max(200)).max(50).optional(), text: short.optional(), covers: ids.optional(),
      interaction_id: z.union([interactionId, z.literal('')]).optional(),
    })),
  delete_fragment: tool('Delete a combined fragment of the visible sequence diagram: its messages stay where they were. The change can be undone.',
    z.object({ fragment_id: id })),
  add_state_change: tool('On the visible view of an interaction (a timing diagram: create_view with interaction_id and notation umlTiming): '
    + 'from the time at on, the lifeline of the box lifeline_id is in state. A lifeline has one state change at a time: one at the time of '
    + 'another changes that one\'s state. Times are numbers, 0 or more, in the diagram\'s own unit; the state changes of an interaction are '
    + 'kept in the order of time, on every view of it.',
    z.object({ lifeline_id: id, at: time, state: name }), 'add'),
  edit_state_change: tool('Move a state change of the visible interaction to another time (at), or give it another state. Omit a field '
    + 'to keep it. Refused onto the time of another state change of its lifeline.',
    z.object({ state_change_id: id, at: time.optional(), state: name.optional() })),
  delete_state_change: tool('Delete a state change of the visible interaction. The change can be undone.',
    z.object({ state_change_id: id })),
  add_time_constraint: tool('On the visible view of an interaction (a timing diagram): a duration constraint over the lifeline of the box '
    + 'lifeline_id from the time from to the time to, or a time constraint at from when to is omitted. text is written in braces as UML '
    + 'writes it: {t..t+3}.',
    z.object({ lifeline_id: id, from: time, to: time.optional(), text: name }).refine((args) => args.to === undefined || args.to >= args.from, 'to is not before from.'), 'add'),
  delete_time_constraint: tool('Delete a duration or time constraint of the visible interaction. The change can be undone.',
    z.object({ constraint_id: id })),
  set_timeline: tool('On a timing diagram: draw the band of the lifeline of the box lifeline_id as a state line (state: a level for each '
    + 'state, the line on the level of the state it is in) or as a value lifeline (value: its value written between two crossings).',
    z.object({ lifeline_id: id, style: z.enum(TIMELINE_STYLES) })),
  set_view_notation: tool('Draw the visible view in a notation: c4 (C4: the view is titled with its C4 type, "Container View: Shop", '
    + 'and so are the views inside its boxes that have no notation of their own; in no notation a view is titled with its name alone), '
    + 'umlClass (a UML class diagram), umlUseCase (a UML use case diagram: '
    + 'its subject is the box the view is inside, the use cases its parts, the actors outside), umlState (a UML state machine diagram), '
    + 'umlActivity (a UML activity diagram), umlComponent (a UML component diagram), umlCompositeStructure (the inside of a component: its '
    + 'parts and ports; a Component opens as one), umlDeployment (nodes, execution environments, artifacts), umlPackage (packages and their '
    + 'imports; a package opens onto one), umlObject (objects of classes with their slots, and links), umlProfile (a UML profile diagram: '
    + 'stereotypes and the metaclasses they extend), umlInteractionOverview (a UML interaction overview: an activity whose nodes '
    + 'are interaction uses and inline interactions), sysmlGeneral (a SysML v2 general view: definitions, usages, ports, packages and '
    + 'their relationships; a box with sysml data opens onto one), sysmlActionFlow (a SysML v2 action flow view: actions, control nodes '
    + 'and successions; an action opens onto one), sysmlStateTransition (a SysML v2 state transition view: states and transitions; a '
    + 'state opens onto one), sysmlInterconnection (a SysML v2 interconnection view: parts with ports on their borders, and the connections, '
    + 'interfaces, bindings and flows between them; a box with sysml data on one opens onto one) or none. A hint only: it picks the shapes offered first and the dialect export_diagram '
    + 'writes (PlantUML: that diagram; Mermaid: a class diagram, a state diagram, a flowchart for an activity), and never limits what the view holds.',
    z.object({ notation: z.enum([...VIEW_NOTATIONS, 'none']) })),
  rename_view: tool('Rename a view that was added to a box or to the Overview.',
    z.object({ view_id: id, name })),
  delete_view: tool('Delete an added view and keep its boxes in the workspace.',
    z.object({ view_id: id })),
  arrange_diagram: tool('Arrange the visible diagram or a selection of at least two boxes with the editor layout engine. short_paths: '
    + 'keep the lines short rather than put boxes in levels and rows of alike ones (some three times the work); without it, the user\'s choice in the editor.',
    z.object({ box_ids: ids.optional(), short_paths: z.boolean().optional() })),
  load_example: tool(`Load an example of the catalogue as one undoable edit: a whole set of diagrams to build on. An empty workspace it fills; else its boxes come onto the visible diagram, to the right of what is there, and its other views come along. The examples: ${exampleList}. Without one, the C4 bookshop.`,
    z.object({ example: exampleId.optional() }), 'add'),
  import_diagram: tool('Import Mermaid C4, Mermaid flowchart, Mermaid class diagram, Mermaid state diagram, Mermaid sequence diagram, D2 text, a Docker Compose file, XMI, an Excalidraw drawing or a draw.io diagram into the visible diagram '
    + 'as one undoable edit. compose: each service is a container (technology: its image without registry and digest, or build: <context>), '
    + 'depends_on and links are relationships "Depends on"; on the Overview they go in a new software system named after the project, '
    + 'in an open software system they become its containers. xmi: a UML model in XMI 2.1 or 2.5 (Drillgram\'s own export comes back without loss; '
    + 'Enterprise Architect, MagicDraw/Cameo and Papyrus as far as Drillgram has their elements), laid out as in the file when it has a layout (UMLDI), '
    + 'else arranged; an open sequence diagram takes the file\'s first interaction. excalidraw: a .excalidraw file\'s JSON, elements copied in Excalidraw '
    + '(type excalidraw/clipboard) or an Excalidraw for Obsidian .excalidraw.md (compressed or not), brought in as drawn: each rectangle, ellipse '
    + '(circle), diamond and sticky note (stuck on the shape it lies on) a box named by its text, with its fill as the nearest paper colour, where it lies and as large (larger only where its text '
    + 'needs it); a text on its own a text box; an Excalidraw frame, or a shape drawn round others, a frame of the view round their boxes; an arrow or '
    + 'line from shape to shape (bound, or ending on or near one) a connection with its label, nearest colour and dashed or dotted line. A group of '
    + 'figures, a free drawing, an image and a line joining no two shapes come in kept as drawn (svg in read_diagram), to be converted with change_box_kind; '
    + 'report says what came and what was left out. drawio: a .drawio file (packed pages too), a .drawio.svg or an mxGraphModel copied in draw.io; its first page that has something '
    + 'comes in as drawn: each shape we have a shape for (rectangle, ellipse, rhombus, cylinder, cloud, document, flowchart shapes, ...; umlActor a '
    + 'person) a box named by its label (HTML taken off, its entities and placeholders read; later lines its description) with its nearest paper colour, where it lies and as large; a swimlane '
    + 'or container a frame round what it holds (as children or where they lie), one holding nothing a box of its shape; a UML class or ER table drawn as a stack '
    + 'of rows one box with its members or columns; an edge between shapes a connection with its label, nearest colour and dashes; a shape of a '
    + 'library we have none for (AWS, Azure, ...), an image and an edge joining no two shapes kept as drawn; report names the other pages, left out. A .drawio.png (the diagram in the picture) is for the Import menu only: this tool takes text. A Miro board likewise keeps its places (the Import menu only). '
    + 'mermaid: true to what it says: a flowchart node\'s shape and fill (style, classDef, class, :::), dotted (-.->) and dashed (linkStyle stroke-dasharray) arrows with their colour, the front matter\'s title, labels without their HTML, Markdown and entity codes; a class diagram\'s namespace a frame '
    + 'round its classes and a note on its own a sticky note; a state diagram\'s note a sticky note on its state; fills as their style or class gives them. report says what came and, counted, '
    + 'what was left out (directions, thick arrows, ends other than one arrowhead, styles of outlines and text, icons, click actions, notes of a sequence diagram, ...). '
    + 'd2: D2 written anywhere (Drillgram\'s own export comes back exactly): a key a box, one with keys inside a box with those inside, its shape ours where we have it '
    + '(person, cylinder, queue, hexagon, sql_table a table with its columns, class a UML class), style.fill its nearest paper, a connection with its label, '
    + 'style.stroke its nearest colour, style.stroke-dash dashed or dotted; vars, classes, globs (with filters) and suspend/unsuspend applied; a whole sequence_diagram (or layout: sequence) an interaction. Only the '
    + 'root board: report counts layers, imports, icons, tooltips, links, positions and other styles left out. plantuml: UML of any tool between @startuml '
    + 'and @enduml, its kind told by what it says (class, object, component, deployment, use case, state, activity, sequence, timing, interaction overview), '
    + 'read off the main thread: shapes, #colour fills (nearest), dashed, dotted and coloured lines, notes as sticky notes, a package a box holding what is in it, an activity\'s lanes and partitions frames; '
    + 'C4-PlantUML (!include of C4_*) is refused in words. Text that starts with @startuml is read so whatever format is named. A sequence diagram (Mermaid\'s sequenceDiagram, or XMI of an '
    + 'interaction and nothing else) imported on a view that is no sequence diagram becomes a sequence diagram of its own beside it, named after '
    + 'its title, which opens: view_id is that view. Its participants are the boxes of their names. A communication diagram as Drillgram\'s D2 or '
    + 'Mermaid export writes it is its interaction again (messages with their kinds, operations and fragments): into an open communication diagram, '
    + 'else a communication diagram of its own the same way. A ref the file names no interaction of (D2 and Mermaid say its text only) '
    + 'names the interaction of the workspace whose name its text gives (its arguments left aside), when exactly one other than its own has it; '
    + 'else none, and read_diagram says why (no_interaction). A message of XMI on a gate (UML\'s, of a ref or of its interaction) keeps it: '
    + 'read_diagram gives the message its gate (end, name, ref_id: the ref, none for the interaction\'s own) and the ref its gates (name, '
    + 'direction in or out, message_id); its end there is the lifeline it reaches through the gate. Answers with report (all but compose): what was read and what was skipped.',
    z.object({ format: z.enum(['mermaid', 'd2', 'compose', 'xmi', 'excalidraw', 'drawio', 'plantuml']), text: z.string().min(1).max(2_000_000) }), 'add'),
  import_sysml: tool('Import SysML v2 text (a .sysml file, based on OMG SysML 2.0) into the visible diagram as one undoable edit. Each package becomes '
    + 'a box (a folder) with what is in it inside, each part, port, attribute and item definition or usage a box with sysml data, nested in its owner '
    + '(a port on its owner\'s border; an attribute a row of its owner\'s compartment where a row says it); specializations, subsettings, '
    + 'redefinitions and dependencies between them are relationships, a usage\'s type its sysml type; a connection, interface or flow definition '
    + 'is a box, and connections, interfaces, bindings and flows between parts and ports are relationships with their feature chains as written. '
    + 'What the views do not draw (actions, '
    + 'states, imports, comments) is no box: it is kept as its text on its owner\'s sysml.unmapped, and each box says where in the text it was '
    + 'read from (sysml.origin). A view of no notation becomes a SysML general view; the layout annotation (package DiagramLayouts) places the boxes, the '
    + 'rest is arranged. Text that does not read is refused with its line and column, and nothing is imported. Answers with the boxes made '
    + '(id, name, metaclass, parent) and kept: how many members were kept as text; and, where a specialization, subsetting or redefinition names a box of the text '
    + 'by a name that finds nothing and can come from nowhere else, left_out: a sentence for each such line left out, the first five, then how many more. '
    + 'A model of several files (a folder): give files, each its path in the folder and its text, in place of text; they are read as one model, '
    + 'one after the other in the order of their paths, so a name of one file is found in another, and a file that does not read is named with its line and column.',
    z.object({
      text: z.string().min(1).max(2_000_000).optional(),
      files: z.array(z.object({ name: z.string().min(1).max(500), text: z.string().max(2_000_000) })).min(1).max(2_000).optional(),
    }).refine((args) => (args.text === undefined) !== (args.files === undefined), 'Supply either text or files.')
      .refine((args) => (args.files ?? []).reduce((sum, file) => sum + file.text.length, 0) <= 2_000_000, 'The files hold more than 2,000,000 characters together.')
      .refine((args) => new Set((args.files ?? []).map((file) => file.name)).size === (args.files ?? []).length, 'Name each file once.'), 'add'),
  gather_workspaces: tool('Gather a landscape (C4 system landscape) from other workspaces the user can open, by name or ID: the people and '
    + 'software systems on each Overview and the relationships between them come onto this Overview as boxes linked to their source, as one '
    + 'undoable edit. A box with the same kind and name in two sources, or already here, is one box. Their name and description stay the source\'s.',
    z.object({ workspaces: z.array(name).min(1).max(50) }), 'add'),
  update_from_sources: tool('Bring in what the source workspaces of gathered boxes say now: renames, new boxes, and boxes they no longer have '
    + '(deleted here unless another source still has them), as one undoable edit. read_workspace lists the sources.', z.object({})),
  compare_with_compose: tool('Compare the containers of a box with a Docker Compose file: services missing from the model (kind missing), '
    + 'containers with an image-like technology that the file lacks (extra), and containers whose technology differs from the file (differing). '
    + 'Fix them with add_box (kind container) or edit_box.',
    z.object({ box_id: id, text: z.string().min(1).max(200_000) }), 'read'),
  export_diagram: tool('Export the visible diagram as Mermaid, D2, SysML v2, SVG, or a PNG image; as PlantUML (plantuml) when the view is drawn in a '
    + 'UML notation (set_view_notation), written in the dialect of that notation: umlClass a class diagram, umlUseCase a use case diagram, '
    + 'umlState a state machine (Mermaid too: a stateDiagram-v2 with the states inside its composite states), umlActivity an activity '
    + 'diagram (Mermaid: a flowchart), umlComponent and umlCompositeStructure a component diagram with ports, lollipops and ball-and-socket assemblies, '
    + 'umlDeployment a deployment diagram, umlPackage a class diagram with packages, umlObject an object diagram, '
    + 'umlInteractionOverview an activity whose steps are the interactions (:ref Checkout;). '
    + 'A sequence diagram (create_interaction) as Mermaid\'s sequenceDiagram, D2\'s sequence_diagram or PlantUML\'s sequence diagram. '
    + 'A communication diagram as PlantUML boxes with numbered links; as a Mermaid flowchart and D2 boxes, a line each way a link carries messages, its arrow at the receiver, a message a row. A timing diagram as PlantUML\'s timing diagram; Mermaid and D2 have none and refuse it, naming PlantUML. '
    + 'As XMI 2.5.1 (xmi), a UML model of any view but a flow: classifiers with their features and relationships, C4 kinds as stereotypes, profiles as uml:Profile with their stereotypes and tagged values. '
    + 'As SysML v2 text (sysml, a .sysml file, based on OMG SysML 2.0), any view but a flow: the boxes on it with all that stands in them, nested; boxes drawn here written fresh, '
    + 'a text imported onto the view (import_sysml) written from that text, changed only where the workspace edited it (byte for byte when nothing was), names pointing to a renamed element renamed too; '
    + 'where each view draws its boxes in a package DiagramLayouts at the end, which import_sysml reads back. '
    + 'As markdown, the whole workspace whatever view is visible, for a language model: every box with its kind, id, description and tags, nested in what it is a part of; '
    + 'the relationships, the views with their boxes and flows, the tag groups and the decisions. No positions. '
    + 'To look at a diagram, take the whole as png first; where its texts are too small to read (scale under 0.6), look closer at boxes or an area. Such a part is drawn without the title and the key, up to twice its size. '
    + 'svg and png answer the area they show and diagram_area, what the whole diagram takes, in canvas pixels: a point of a png is at area.x + its x / scale.',
    z.object({
      format: z.enum(['mermaid', 'd2', 'plantuml', 'svg', 'png', 'xmi', 'sysml', 'markdown']),
      size: z.enum(['model', 'full']).optional().describe('For png alone. model, as without it: at most 2,576 pixels a side and about 3.7 million in all, which is what a model sees of a picture; a larger one is made smaller before it looks. '
        + 'full: as the app exports it, twice the size, at most 16 million pixels, for a file that a person opens.'),
      boxes: z.array(z.string().trim().min(1).max(500)).min(1).max(100).optional().describe('For png and svg: show only what is around these boxes of the view, each by its ID or name.'),
      area: area.optional().describe('For png and svg, instead of boxes: show only this area, in the pixels read_diagram gives positions and sizes in. Where a view lays itself out (a sequence, a timing diagram), take boxes, or go by the area of the whole.'),
    })
      .refine((args) => args.boxes === undefined || args.area === undefined, 'Supply either boxes or an area, not both.')
      .refine((args) => (args.boxes === undefined && args.area === undefined) || args.format === 'png' || args.format === 'svg', 'Only a picture shows a part of the diagram: ask for png or svg, or leave out boxes and area.'), 'read'),
  read_comments: tool('Read the comments of the workspace (pins on its views), with their replies, authors and times. A '
    + 'thread on a box names it (box_id); a resolved one says who resolved it.', z.object({}), 'read'),
  add_comment: tool('Comment on the visible view, as Agent: on a box (box_id; the pin goes where the box goes) or at a point '
    + '(at, canvas pixels). Supply exactly one. Comments are no change of the diagram: undo leaves them alone.',
    z.object({ text: commentText, box_id: id.optional(), at: position.optional() }).refine(
      (args) => (args.box_id === undefined) !== (args.at === undefined), 'Supply either a box ID or a point.',
    ), 'add'),
  reply_to_comment: tool('Reply to a comment thread by its ID, as Agent.',
    z.object({ thread_id: id, text: commentText }), 'add'),
  resolve_comment: tool('Resolve a comment thread (it leaves the canvas), or reopen it with resolved false.',
    z.object({ thread_id: id, resolved: z.boolean() })),
  delete_comment: tool('Delete a comment thread with all its replies. This cannot be undone.',
    z.object({ thread_id: id })),
  list_decisions: tool('List the architecture decisions (ADRs) of the workspace: number, title, status, the decision that '
    + 'superseded it, date, and the IDs of the boxes and relationships each is about. status lists those of one status alone.',
    z.object({ status: z.enum(DECISION_STATUSES).optional() }), 'read'),
  read_decision: tool('Read one architecture decision in full: its context, decision and consequences (Markdown), the boxes '
    + 'and relationships it is about, and the decisions it supersedes.', z.object({ number: decisionNumber }), 'read'),
  add_decision: tool('Record an architecture decision (Nygard\'s ADR format) next to the boxes and relationships it is about. '
    + 'It is numbered after the highest there is and dated today; proposed unless a status is given. Diagrams show the '
    + 'outcome of decisions; the why goes here. Returns the decision.',
    z.object({ title: decisionTitle, ...decisionSections, status: decisionStatus.optional(), ...about }), 'add'),
  edit_decision: tool('Change a decision by its number: title, sections (empty text clears one), date (YYYY-MM-DD) or status. '
    + 'Omit a field to keep it. To supersede a decision use supersede_decision.',
    z.object({
      number: decisionNumber, title: decisionTitle.optional(), ...decisionSections,
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), status: decisionStatus.optional(),
    })),
  link_decision: tool('Say a decision is also about these boxes and relationships, by their IDs.',
    z.object({ number: decisionNumber, ...about }).refine((args) => Boolean(args.box_ids ?? args.relationship_ids), 'Supply box IDs or relationship IDs.')),
  unlink_decision: tool('Say a decision is no longer about these boxes and relationships.',
    z.object({ number: decisionNumber, ...about }).refine((args) => Boolean(args.box_ids ?? args.relationship_ids), 'Supply box IDs or relationship IDs.')),
  supersede_decision: tool('Mark a decision superseded by another one (its status becomes superseded, naming the other). Add the '
    + 'new decision first with add_decision.', z.object({ number: decisionNumber, by: decisionNumber })),
  delete_decision: tool('Delete a decision. The change can be undone. Usually a decision is deprecated or superseded instead.',
    z.object({ number: decisionNumber })),
  check_diagram: tool('Check the workspace, or one view (view_id), against the rules of the notation its boxes come from (C4, for boxes on a view drawn in C4 (set_view_notation c4, or taken on from around it): '
    + 'labels and technologies, descriptions, where nodes stand, what holds containers and components, what is '
    + 'directly connected; UML, for boxes and relationships with uml data: cycles of generalizations, multiplicities, '
    + 'abstract operations in concrete classes, interface attributes, features alike, composite ends above 1, use cases outside their '
    + 'subject, actors with no association with a use case, an actor associated with another actor or an interface, two use cases of one subject associated, an include or extend '
    + 'that does not join two use cases, ports on what owns none, provided or required interfaces that are no interface, connectors to what is no part or port, '
    + 'assemblies of other interfaces, delegations that cross no border, objects of a classifier that is not there, slots of no attribute or not of its type, links of '
    + 'no association or to what is no object, «device» on what is no node, interaction overview nodes that name no interaction, flows into an initial or out of a final '
    + 'node, more than one flow into a fork or out of a join or merge, decisions with unguarded flows, stereotypes applied to a metaclass they do not extend, tagged values that do not fit their tag, profiles not applied where their stereotype is, metaclasses UML does not have; SysML, for boxes and relationships with sysml data: types that name nothing in the workspace (a name of the standard library, ISQ::MassValue or Real, only said to be not checked), usages typed by a usage or by a definition of the wrong kind, multiplicities that do not parse or make no sense, redefinitions of a feature the owner does not inherit, cycles of specializations, a satisfy or verify that ends at no requirement, a derivation between boxes that are no requirements, ends of a connection or a flow that are no feature of its context, the item or flow def of a flow that names nothing in the workspace, or an item that fits no item its ports declare, an include that joins no two use cases, an actor that stands in no case or requirement). Returns the rule sets in use, whether each is on, and the hints: rule, severity, the box_id or '
    + 'relationship_id, the view_id of a hint about a place, and the message. Hints never block an edit; fix what they say '
    + 'with the editing tools, or say that one does not count here (ignore_hint). Rule sets switched off (switch_hints) and hints ignored in the workspace are left out.',
    z.object({ view_id: id.optional() }), 'read'),
  ignore_hint: tool('Ignore a hint where it is, for good: its rule and its box_id or relationship_id as check_diagram says them, and its '
    + 'view_id where it has one (a hint about a place is ignored on that view alone). Every hint of that rule about that element goes, '
    + 'also a later one. Nothing lists what is ignored: only an undo (move_history) brings it back, so fix what a hint says where you '
    + 'can. Returns what is left, as check_diagram does for the workspace.',
    z.object({ rule: id, box_id: id.optional(), relationship_id: id.optional(), view_id: id.optional() })
      .refine((args) => (args.box_id === undefined) !== (args.relationship_id === undefined), 'Supply a box_id or a relationship_id, not both.')),
  switch_hints: tool('Switch the rules of a notation on or off for the whole workspace, for everyone who opens it: rule_set is the id of '
    + 'one the workspace uses (rule_sets of check_diagram: c4, uml, ocl, sysml). Returns the rule sets and the hints there are then, as '
    + 'check_diagram does for the workspace.',
    z.object({ rule_set: id, on: z.boolean() })),
  read_history: tool('Read positions and descriptions from this workspace change history, and with a server who made each change (by).',
    z.object({ after: z.number().int().min(0).default(0), limit: z.number().int().min(1).max(100).default(50) }), 'read'),
  move_history: tool('Undo, redo, or move to a history position. Position 0 is the initial workspace.',
    z.object({
      action: z.enum(['undo', 'redo', 'go_to']),
      position: z.number().int().min(0).optional(),
    }).refine(
      ({ action, position }) => action === 'go_to' ? position !== undefined : position === undefined,
      'Supply a position only for go_to.',
    )),
  add_region: tool('Add a region to a composite state of a UML state machine: a frame, named name, on the view inside the box box_id '
    + 'around states inside that box (box_ids; add them there first, open_view with inside_box_id). The regions of a state run at the same time.',
    z.object({ box_id: id, name: name.optional(), box_ids: ids })),
  define_stereotype: tool('Define a stereotype of a UML profile, both by name, as one undoable edit: the profile is made on the Overview when there is '
    + 'none of that name (shape folder, applied to the workspace), the stereotype on its profile diagram with its tags (a tag of the same '
    + 'name is changed, others added), a Metaclass box for each metaclass it extends (UML 2.5.1 names: Class, Interface, Association, '
    + 'Classifier, Element...) and an Extension to it. What is there already is taken. Returns the profile, its view_id and the stereotype.',
    z.object({ profile: name, name, extends: z.array(umlText).min(1).max(20), tags: z.array(umlAttribute).max(100).optional() }), 'add'),
  apply_stereotype: tool('Apply a stereotype to a box that is a UML element (edit_box uml first), by name, with values of its tags: '
    + 'tagged_values {"table": "orders"}, an empty value takes one away; others stay. A stereotype no profile defines is kept as '
    + 'free text. Returns its stereotypes, tagged values and the hints about it (a stereotype applied to a metaclass it does not '
    + 'extend, a value that does not fit its tag, a profile not applied).',
    z.object({ box_id: id, stereotype: umlText, tagged_values: z.record(umlText, z.string().trim().max(200)).optional() })),
  add_constraint: tool('Add an OCL constraint to a visible box (box_id): a note stuck on it, saying the OCL in braces, the box its '
    + 'context; or to a relationship shown on the current view (relationship_id): a note beside the line, tied to it by a dashed '
    + 'line, the relationship its context (self is the relationship as UML has it: an association\'s memberEnd with name, type, '
    + 'lower, upper, aggregation, isNavigable; endType; source and target). Give one of the two. '
    + 'specification: OCL 2.4 as written, over lines if needed. Without a context its clauses are about the box: on a class '
    + '"inv: self.age >= 0" is checked against each object of the class (InstanceSpecification boxes, their slots), on a '
    + 'Metaclass box (a profile\'s) against each box of that metaclass ("inv: self.provided->notEmpty()"), on a Stereotype '
    + 'against each box it is applied to (its tags, base_Class), on any other box against that box. "context X inv: ..." '
    + 'names a classifier or a UML metaclass itself. Pre- and postconditions and a body ("context Account::withdraw(amount : '
    + 'Integer) : Integer pre: amount <= balance post: result = balance@pre - amount") are checked at each call of the '
    + 'operation in a sequence diagram on an object of the class: the object\'s slots as the state before the call, the '
    + 'message\'s arguments ("withdraw(30)") as the parameters, its reply\'s value ("withdraw: 70") as result; the state after '
    + 'the call is not in the model. A text that does not parse is '
    + 'kept too: the answer says where (line, column). Returns its id, name, specification and whether it parses.',
    z.object({ box_id: id.optional(), relationship_id: id.optional(), specification: z.string().trim().min(1).max(5_000), name: name.optional() })
      .refine((args) => (args.box_id === undefined) !== (args.relationship_id === undefined), 'Supply a box_id or a relationship_id, not both.'), 'add'),
  edit_constraint: tool('Change an OCL constraint (add_constraint): its specification, its name, or both. Returns the same as add_constraint.',
    z.object({ constraint_id: id, specification: z.string().trim().min(1).max(5_000).optional(), name: name.optional() })
      .refine((args) => args.specification !== undefined || args.name !== undefined, 'Supply a specification or a name.')),
  delete_constraint: tool('Delete an OCL constraint and its note. The change can be undone.', z.object({ constraint_id: id })),
  check_constraints: tool('Check the OCL constraints of the workspace, or one (constraint_id): for each its id, name, specification, '
    + 'context (box_id or relationship_id, name, level: instances, model, stereotype or element) and what each element it is '
    + 'about (box_id or relationship_id) says of each invariant and derivation, and of each pre- and postcondition and body at '
    + 'each call (clause_kind, operation, call: interaction_id, message_id, text; via: the ref fragments it was reached through, '
    + 'outermost first, each interaction_id, fragment_id, text; gate: a call that came in through a gate of its interaction, name, and '
    + 'message_id the message into the ref whose arguments it takes), the calls of a sequence diagram in order, each on the state the '
    + 'earlier left, a ref walked into (determines: what a postcondition set of the receiver, attr = expr or end = object over the '
    + 'state before, the parameters and result), each invariant again after a call that changed what it reads (call), '
    + 'and of each initial value at a create message (clause_kind init, initial: the attribute, said and '
    + 'initial_value where it breaks): holds, breaks, or undecided with the reason; what of it is not checked (unchecked: no call '
    + 'of its operation, no create message); what of its definitions is not read (conflicts: a def that takes the name of a '
    + 'feature); or, when it is not checked at all, the problem (where it does not parse: line and column). A constraint that '
    + 'breaks never blocks an edit: check_diagram has it as a hint.',
    z.object({ constraint_id: id.optional() }), 'read'),
  move_box_into: tool('Move a box into another box (into_box_id), or out to the top without into_box_id. It keeps its ID, its parts and its '
    + 'relationships, which show one level up from where it now stands. On the first view of the box it leaves it is no longer a part '
    + '(it comes back around the frame when a relationship brings it); on the first view of the box it goes into it is placed among '
    + 'the parts. Refused into itself or into a box inside it, and where it stands already. The change can be undone.',
    z.object({ box_id: id, into_box_id: id.optional() })),
  list_tutorials: tool('List the tutorials: courses the user takes inside the editor, one small step at a time, with checks on their '
    + 'diagram. For each: its id, name, what it teaches, about how many minutes, whether it can be taken yet (available), whether it '
    + 'was started in this browser, and whether the open workspace is its course (here).',
    z.object({}), 'read'),
  start_tutorial: tool('Start a tutorial (tutorial_id from list_tutorials) in the open workspace, which must be empty: its first module '
    + 'is loaded into it and the lesson opens beside the canvas, at its first step. A course started from the app opens a workspace of '
    + 'its own, which would end this pairing; so in a workspace with boxes this is refused, and the user starts the course with Courses '
    + 'in the workspace menu and pairs the agent again there. Returns the same as tutorial_status.',
    z.object({ tutorial_id: id }), 'add'),
  tutorial_status: tool('Read the lesson of the tutorial of the open workspace, as the user sees it beside the canvas: the module and '
    + 'its step (id, title, kind: read, do, fix or quiz; its text and hints in Markdown; whether it is done), every module with whether it '
    + 'is done, how many steps are done, and each check of a do or fix step with pass and, while it fails, why. A quiz gives its question '
    + 'and options and whether the user answered it right, never its answer: coach the user, do not answer for them. To coach, a choice says '
    + 'whether it takes one answer or several (answers), a sort answered wrong names its cards in a wrong group (misplaced, never the group '
    + 'they belong in), and a pick how many right boxes are found of how many. Opens the lesson when it '
    + 'was closed.',
    z.object({}), 'read'),
  check_tutorial_step: tool('Run the checks of the open step of the tutorial now, as the lesson ticks them: each with pass and, while it '
    + 'fails, why; done when all pass.',
    z.object({}), 'read'),
  solve_tutorial_step: tool('Do the open do or fix step of the tutorial for the user, as "Do it for me" in the lesson does: what is '
    + 'missing is added as one change, which one undo takes back, and what the user did right stays. Nothing changes on a step that is '
    + 'done. Refused on a read step or a quiz. Returns the step\'s checks after it.',
    z.object({}), 'edit'),
  load_tutorial_checkpoint: tool('Jump to a module of the tutorial (module: its number, 0 the first, as tutorial_status lists them): the '
    + 'diagram as that module starts takes the place of the workspace\'s content, as one change that undo takes back, and the lesson opens '
    + 'at its first step; that module\'s steps and the ones after are to be done again, their quiz answers too. In a workspace that holds the '
    + 'user\'s own diagram (a module of the course done in a workspace of its own) it is refused, as it would replace that diagram: ask the user, '
    + 'and only with their yes call again with overwrite: true. Returns the same as tutorial_status.',
    z.object({ module: z.number().int().min(0).max(1_000), overwrite: z.boolean().optional() }), 'edit'),
  change_box_kind: tool('Change what kind a box is (kind, and its outline as shape, what it is in UML as uml, or in SysML v2 as sysml), e.g. a plain box of a '
    + 'sketch into a softwareSystem or a person, or a box an import kept as drawn (svg, J181) into a shape of ours, which drops its drawing. '
    + 'It keeps its ID, name, description, tags, decisions, parts and relationships; shape is the '
    + 'outline of the new kind (none: the plain one). What the new kind cannot carry goes, and dropped lists it in words: a technology on a '
    + 'kind without one, external on what is no person or software system, instances on what is no deploymentNode, columns on what is no '
    + 'table, UML or SysML data the new metaclass has not; a kind without uml (or sysml) has no UML (or SysML) data. technology: what code is in now ("Rust struct"); else the box keeps its own where the new '
    + 'kind has one. icon: the icon it shows, a name from search_icons of the app or this workspace; with shape icon it is a shape of a cloud\'s library; else it keeps its own. The views follow: a deployment node that is one no more deploys nothing. Refused where the model forbids it, in words: '
    + 'the kind it is already, a box gathered from another workspace, a sticky note or port that would hold parts, a port that stands in no '
    + 'box. C4 hints may warn about the result (check_diagram); they never refuse it. The change can be undone.',
    z.object({
      box_id: id,
      kind: z.enum(ELEMENT_KINDS),
      shape: z.enum(BOX_SHAPES).optional(),
      uml: z.object({ metaclass: z.enum(UML_METACLASSES), kind: z.enum(PSEUDOSTATE_KINDS).optional().describe('The kind of a Pseudostate, which needs one.') }).optional(),
      sysml: z.object({ metaclass: z.enum(SYSML_METACLASSES) }).optional(),
      technology: short.optional(),
      icon: iconName.optional(),
    })),
} as const

export type AgentToolName = keyof typeof agentTools
export type AgentTool = {
  [Name in AgentToolName]: { name: Name; args: z.output<(typeof agentTools)[Name]['schema']> }
}[AgentToolName]

/**
 * A call as its tool's schema takes it: defaults filled in, text trimmed. The Worker's MCP SDK
 * checks a call before the tab is asked; the server (apps/server, internal/agent) leaves that
 * to the tab, which throws what is wrong in the SDK's words, so an agent is told the same by
 * both. A call that was checked already comes out as it went in.
 */
export async function parseAgentTool(tool: { name: string; args?: unknown }): Promise<AgentTool> {
  if (!Object.hasOwn(agentTools, tool.name)) throw new Error(`Tool ${tool.name} not found`)
  const name = tool.name as AgentToolName
  const parsed = await agentTools[name].schema.safeParseAsync(tool.args ?? {})
  if (!parsed.success) {
    const said = parsed.error.issues
      .map((issue) => (issue.path.length > 0 ? `${issue.path.map(String).join('.')}: ${issue.message}` : issue.message))
      .join(', ')
    throw new Error(`Input validation error: Invalid arguments for tool ${name}: ${said}`)
  }
  return { name, args: parsed.data } as AgentTool
}
