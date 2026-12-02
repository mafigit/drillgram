import { xmiAssociation, xmiClassifier } from './xmiClass'
import { CLASSIFIER_PARTS, connectionHasOnly, hasOnly, PACKAGEABLE_METACLASSES } from './xmiParts'
import { UML_TYPE_METACLASSES } from './xmiWrite'
import type { XmiMapper, XmiNode } from './xmiWrite'

// The deployment diagram in XMI 2.5.1 (UML 9/15, J110; its mapping #37, part A):
//
// - A node is a `uml:Node`, an execution environment a `uml:ExecutionEnvironment`, an artifact a
//   `uml:Artifact`, with their features. A node that stands in a node is its `nestedNode`.
// - A manifestation («manifest», from the artifact to what it manifests) is kept by the artifact
//   (`manifestation`, `utilizedElement`). A deployment («deploy», from the artifact to where it is
//   deployed) is kept by the node (`deployment`, `deployedArtifact`), its client the node, its
//   supplier the artifact, as UML has it.
// - A communication path is an association of its kind between the nodes, with its ends.
// - Each needs ends of what UML has it between; any other is left to the mapping of what no slice maps.

const NODES = ['Node', 'ExecutionEnvironment']
const DEPLOYMENT_METACLASSES = [...NODES, 'Artifact']
/** Where an artifact may be deployed, and what may be deployed (UML's DeploymentTarget, DeployedArtifact). */
const TARGETS = [...NODES, 'InstanceSpecification']
const DEPLOYED = ['Artifact', 'InstanceSpecification']

/** Nodes, execution environments, artifacts, and the manifestations, deployments and paths between them. */
export const xmiDeploymentMapper: XmiMapper = {
  name: 'nodes, artifacts, manifestations, deployments and communication paths',
  takesElement: (element) => DEPLOYMENT_METACLASSES.includes(element.uml?.metaclass ?? '') && hasOnly(element.uml, CLASSIFIER_PARTS),
  metaclass: (element) => element.uml!.metaclass,
  takesRelationship: (link, context) => {
    if (!context || !connectionHasOnly(link)) return false
    const [from, to] = [context.metaclassOf(link.from) ?? '', context.metaclassOf(link.to) ?? '']
    switch (link.uml?.metaclass) {
      case 'Manifestation':
        return from === 'Artifact' && PACKAGEABLE_METACLASSES.includes(to)
      case 'Deployment':
        return DEPLOYED.includes(from) && TARGETS.includes(to)
      case 'CommunicationPath':
        return UML_TYPE_METACLASSES.includes(from) && UML_TYPE_METACLASSES.includes(to)
      default:
        return false
    }
  },
  write: ({ elements, relationships }, context) => [
    ...elements.map((element) => {
      const node = xmiClassifier(context, element, element.uml!.metaclass)
      const owner = context.ownerOf(element.id)
      if (NODES.includes(element.uml!.metaclass) && owner !== undefined && NODES.includes(context.metaclassOf(owner) ?? '')) return { ...node, tag: 'nestedNode', owner }
      return node
    }),
    ...relationships.map((link): XmiNode => {
      const id = context.relationshipId(link)
      const name = link.label
      switch (link.uml!.metaclass) {
        case 'Manifestation':
          return { tag: 'manifestation', owner: link.from, attributes: { 'xmi:type': 'uml:Manifestation', 'xmi:id': id, name, client: link.from, supplier: link.to, utilizedElement: link.to } }
        case 'Deployment':
          return { tag: 'deployment', owner: link.to, attributes: { 'xmi:type': 'uml:Deployment', 'xmi:id': id, name, client: link.to, supplier: link.from, deployedArtifact: link.from } }
        default:
          return xmiAssociation(context, link, 'CommunicationPath')
      }
    }),
  ],
}
