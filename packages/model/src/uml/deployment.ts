// UML 9/15 (J110): the deployment diagram on the box model. A UML node and an execution
// environment are no concept of their own: they are C4's deployment node (J83, `isDeploymentNode`,
// `deployedIn`, one diagram per environment J91) with `uml` data, drawn as UML's 3D box (the
// shape `cube`, `METACLASS_SHAPE` in model.ts). What stands in one stands inside it, one level at
// a time, as in any deployment node: its own nodes are its parts, and an artifact put on the view
// inside it is deployed there, as a container is (`isDeployable` in workspace.ts). An artifact is
// a classifier (`«artifact»`, with compartments). A manifestation (an artifact manifests a
// component) and a deployment (an artifact is deployed on a node) are dependencies with their
// keyword; a communication path between two nodes is a plain line with ends, as an association.

/** What a box of a deployment diagram can be in UML: the nodes, then the artifact. */
export const UML_DEPLOYMENT_TARGETS = ['Node', 'ExecutionEnvironment'] as const
export type UmlDeploymentTarget = (typeof UML_DEPLOYMENT_TARGETS)[number]

/** An artifact: a file, a library, an executable; a classifier, drawn with «artifact». */
export const UML_ARTIFACTS = ['Artifact'] as const
export type UmlArtifact = (typeof UML_ARTIFACTS)[number]

export const UML_DEPLOYMENT_ELEMENTS = [...UML_DEPLOYMENT_TARGETS, ...UML_ARTIFACTS] as const
export type UmlDeploymentElement = UmlDeploymentTarget | UmlArtifact

/** The relationships of a deployment diagram. */
export const UML_DEPLOYMENT_RELATIONSHIPS = ['Manifestation', 'Deployment', 'CommunicationPath'] as const
export type UmlDeploymentRelationship = (typeof UML_DEPLOYMENT_RELATIONSHIPS)[number]

export function isDeploymentTarget(metaclass: unknown): metaclass is UmlDeploymentTarget {
  return typeof metaclass === 'string' && (UML_DEPLOYMENT_TARGETS as readonly string[]).includes(metaclass)
}

export function isArtifact(metaclass: unknown): metaclass is UmlArtifact {
  return typeof metaclass === 'string' && (UML_ARTIFACTS as readonly string[]).includes(metaclass)
}
