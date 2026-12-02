import type { XmiMapper, XmiNode } from './xmiWrite'

// The package in XMI 2.5.1 (UML 9/15 with 15/15): a box with the metaclass `Package` is a
// `uml:Package`, and an «apply» from it to a profile of the file is the package's
// `profileApplication`, where UML keeps the application of a profile. So a stereotype that extends
// Package applies to it by its `base_Package`.
//
// - A package that has features (attributes, operations, literals: UML gives a package none), or
//   that a relationship touches which only joins classifiers (an association, whose ends are
//   typed; a generalization, which a classifier keeps; a realization), is left to the mapping of
//   what no slice maps yet, which writes it as a class and loses nothing.
// - An «apply» from what is no package, or to a box that is not written as a profile, stays a
//   dependency with its metaclass kept (`xmiUnmappedMapper`).
// - What a package holds is nested in it (#37: `nestInPackages`, uml/xmiPackageImport.ts), and its
//   imports and merges are its own.

/** A package's own box: one without features, which a `uml:Package` has no place for. */
const isPlainPackage = (uml: { metaclass: string; attributes?: unknown[]; operations?: unknown[]; literals?: unknown[] } | undefined) =>
  uml?.metaclass === 'Package' && !uml.attributes?.length && !uml.operations?.length && !uml.literals?.length

/** What joins classifiers only, and so no package: as a profile's box is kept to what a package can have (xmiProfile.ts). */
const CLASSIFIERS_ONLY: readonly string[] = ['Association', 'Generalization', 'Realization']

/** Packages, and the profile applications of their «apply» lines. */
export const xmiPackageMapper: XmiMapper = {
  name: 'packages and the profiles they apply',
  takesElement: (element, context) =>
    isPlainPackage(element.uml) &&
    !(context?.diagram.relationships ?? []).some((link) => (link.from === element.id || link.to === element.id) && CLASSIFIERS_ONLY.includes(link.uml?.metaclass ?? '')),
  metaclass: () => 'Package',
  takesRelationship: (link, context) =>
    link.uml?.metaclass === 'ProfileApplication' && context !== undefined && context.metaclassOf(link.from) === 'Package' && context.metaclassOf(link.to) === 'Profile',
  write: ({ elements, relationships }, context) => [
    ...elements.map((element): XmiNode => ({
      tag: 'packagedElement',
      attributes: { 'xmi:type': 'uml:Package', 'xmi:id': element.id, name: element.name, visibility: element.uml?.visibility },
      // A package is not abstract in UML; one said so keeps it in Drillgram's extension.
      drillgram: { isAbstract: element.uml?.isAbstract ? 'true' : undefined },
    })),
    ...relationships.map((link): XmiNode => ({
      tag: 'profileApplication',
      owner: link.from,
      attributes: { 'xmi:type': 'uml:ProfileApplication', 'xmi:id': context.relationshipId(link), appliedProfile: link.to },
      // A profile application has no name: its line's label is Drillgram's.
      drillgram: { label: link.label },
    })),
  ],
}
