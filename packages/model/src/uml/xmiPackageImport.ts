import { connectionHasOnly } from './xmiParts'
import type { XmiContext, XmiMapper, XmiNode } from './xmiWrite'

// The package diagram's lines in XMI 2.5.1 (UML 9/15, J110; their mapping #37, part A), and what
// stands in a package nested in it:
//
// - An import is kept by the importing package (`packageImport`, `importedPackage`, its
//   `visibility`: private is an «access»), a merge by the merging one (`packageMerge`,
//   `mergedPackage`). Neither has a name: a label is Drillgram's. Both need packages at their ends;
//   any other is left to the mapping of what no slice maps.
// - A box that stands in a box written as a `uml:Package` (`inside`, or a member of the frame of a
//   package diagram opened inside it) is one of its packaged elements (`nestInPackages`, which
//   diagram/xmi.ts calls once every mapping has written).

/** Package imports and merges between packages. */
export const xmiPackageImportMapper: XmiMapper = {
  name: "packages' imports and merges",
  takesElement: () => false,
  metaclass: () => 'Package',
  takesRelationship: (link, context) =>
    (link.uml?.metaclass === 'PackageImport' || link.uml?.metaclass === 'PackageMerge') &&
    connectionHasOnly(link) &&
    context?.metaclassOf(link.from) === 'Package' &&
    context.metaclassOf(link.to) === 'Package',
  write: ({ relationships }, context) =>
    relationships.map((link): XmiNode => {
      const id = context.relationshipId(link)
      const kept = { label: link.label }
      return link.uml!.metaclass === 'PackageImport'
        ? { tag: 'packageImport', owner: link.from, attributes: { 'xmi:type': 'uml:PackageImport', 'xmi:id': id, importedPackage: link.to, visibility: link.uml!.visibility }, drillgram: kept }
        : { tag: 'packageMerge', owner: link.from, attributes: { 'xmi:type': 'uml:PackageMerge', 'xmi:id': id, mergedPackage: link.to }, drillgram: kept }
    }),
}

/**
 * Nests each packaged element of a box in the package it stands in: its node is then kept by that
 * package's (`owner`). The nodes of what a mapping keeps elsewhere already (an `owner`) stay.
 */
export function nestInPackages(written: readonly XmiNode[], context: XmiContext): void {
  for (const node of written) {
    const id = node.attributes?.['xmi:id']
    if (node.owner !== undefined || node.tag !== 'packagedElement' || id === undefined || !context.boxOf(id)) continue
    const owner = context.ownerOf(id)
    if (owner !== undefined && owner !== id && context.metaclassOf(owner) === 'Package') node.owner = owner
  }
}
