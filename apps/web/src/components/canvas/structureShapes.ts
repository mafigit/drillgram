import type { ElementKind, UmlDeploymentElement, UmlInstance, UmlPackage } from '@drillgram/model'

// The shapes of the deployment, package and object diagrams (J110) in the libraries, the form and
// the key: a node and an execution environment (C4's deployment node, drawn as UML's 3D box), an
// artifact, a package (a folder), an object.

/** A metaclass of the three diagrams. */
export type UmlStructureElement = UmlDeploymentElement | UmlPackage | UmlInstance

/** What the library "UML" offers after the classifiers: the package and the object. */
export const UML_LIBRARY_EXTRAS = ['Package', 'InstanceSpecification'] as const satisfies readonly UmlStructureElement[]

/** The names the libraries and the form give each. */
export const STRUCTURE_LABEL: Record<UmlStructureElement, string> = {
  Node: 'Node',
  ExecutionEnvironment: 'Execution Environment',
  Artifact: 'Artifact',
  Package: 'Package',
  InstanceSpecification: 'Object',
}

/** What each is for, in one line, for the shape picker. */
export const STRUCTURE_ABOUT: Record<UmlStructureElement, string> = {
  Node: 'A device or a server, as a 3D box; opens into what is deployed on it',
  ExecutionEnvironment: 'A runtime in a node, «executionEnvironment»: a JVM, a browser',
  Artifact: 'A file that is deployed, «artifact»: a jar, an image, a script',
  Package: 'A folder of classes and packages; opens into what it holds',
  InstanceSpecification: 'An object of a class, name : Class, with its slots filled in',
}

/** The kind each is made as: a UML node is C4's deployment node (J83), with what it is in UML. */
export const DEPLOYMENT_KIND: Partial<Record<UmlStructureElement, ElementKind>> = {
  Node: 'deploymentNode',
  ExecutionEnvironment: 'deploymentNode',
}

/** An artifact's sign (J110): a sheet with a folded corner, in a box 12 wide and 14 high, drawn in its card's top right corner. */
export const ARTIFACT_SIGN = 'M1.5 0.5h6l4 4v9h-10zM7.5 0.5v4h4'

/** The elements of the three diagrams the key says, in its order (J110). */
export const UML_STRUCTURE_KEY = ['Node', 'ExecutionEnvironment', 'Artifact', 'Package', 'InstanceSpecification'] as const satisfies readonly UmlStructureElement[]
