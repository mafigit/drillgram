import type { UmlDeploymentTarget, UmlInstance, UmlMetaclass, UmlPackage, UmlProfilePackage } from '@drillgram/model'

// The shapes of the deployment, package, object and profile diagrams (J110, J111) that are no
// classifier, in the libraries, the form and the key: a node and an execution environment (C4's
// deployment node, drawn as UML's 3D box), a package and a profile (a folder), an object. An
// artifact, a stereotype and a metaclass are classifiers (`CLASSIFIER_LABEL` in umlForm.ts). Which
// library offers which is `UML_LIBRARY_METACLASSES` in kinds.ts.

/** A metaclass of those diagrams that is no classifier. */
export type UmlStructureElement = UmlDeploymentTarget | UmlPackage | UmlInstance | UmlProfilePackage

/** The names the libraries and the form give each. */
export const STRUCTURE_LABEL: Record<UmlStructureElement, string> = {
  Node: 'Node',
  ExecutionEnvironment: 'Execution Environment',
  Package: 'Package',
  InstanceSpecification: 'Object',
  Profile: 'Profile',
}

/** What each is for, in one line, for the shape picker. */
export const STRUCTURE_ABOUT: Record<UmlStructureElement, string> = {
  Node: 'A device or a server, as a 3D box; opens into what is deployed on it',
  ExecutionEnvironment: 'A runtime in a node, «executionEnvironment»: a JVM, a browser',
  Package: 'A folder of classes and packages; opens into what it holds',
  InstanceSpecification: 'An object of a class, name : Class, with its slots filled in',
  Profile: 'A package of stereotypes: opens onto its profile diagram',
}

/** An artifact's sign (J110): a sheet with a folded corner, in a box 12 wide and 14 high, drawn in its card's top right corner. */
export const ARTIFACT_SIGN = 'M1.5 0.5h6l4 4v9h-10zM7.5 0.5v4h4'

/** The elements of the deployment, package and object diagrams the key says, in its order (J110). */
export const UML_STRUCTURE_KEY = ['Node', 'ExecutionEnvironment', 'Artifact', 'Package', 'InstanceSpecification'] as const satisfies readonly UmlMetaclass[]
