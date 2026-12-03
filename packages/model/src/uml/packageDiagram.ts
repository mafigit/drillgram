// UML 9/15 (J110): the package diagram on the box model. A package is a box with the metaclass
// Package, drawn as a folder (`METACLASS_SHAPE` in model.ts). What it holds are its parts: it
// opens as any box does, onto a package diagram of its own (`OPENS_AS`). A package import is a
// dependency with «import», or «access» when it is private (UML: PackageImport.visibility); a
// package merge one with «merge». They are shown only: nothing is imported or merged.

/** What a box of a package diagram can be in UML. */
export const UML_PACKAGES = ['Package'] as const
export type UmlPackage = (typeof UML_PACKAGES)[number]

/** The relationships between packages. */
export const UML_PACKAGE_RELATIONSHIPS = ['PackageImport', 'PackageMerge'] as const
export type UmlPackageRelationship = (typeof UML_PACKAGE_RELATIONSHIPS)[number]

/** Who sees what a package import brings: public «import», private «access». */
export const IMPORT_VISIBILITIES = ['public', 'private'] as const
export type ImportVisibility = (typeof IMPORT_VISIBILITIES)[number]
