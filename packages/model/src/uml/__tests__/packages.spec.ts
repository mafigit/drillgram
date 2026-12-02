import { describe, expect, it } from 'vitest'
import {
  CONNECTION_PARTS,
  ROOT_VIEW_ID,
  UML_PACKAGE_RELATIONSHIPS,
  addObject,
  connect,
  drillDown,
  emptyWorkspace,
  isClassifier,
  notationInside,
  parseWorkspace,
  serializeWorkspace,
  setViewNotation,
  tidyUmlConnection,
  umlConnectionProblem,
  umlElementProblem,
  umlLineKeyword,
  umlShape,
  validateWorkspace,
} from '../../index'
import type { Workspace } from '../../index'

// UML 9/15 (J110): the package diagram on the box model. A package is a box with the metaclass
// Package, drawn as a folder; it opens like any box, onto a package diagram of what it holds. A
// package import (public «import», private «access») and a merge («merge») are dependencies with
// their keyword: shown only, nothing is merged.

function sales(): Workspace {
  let ws = setViewNotation(emptyWorkspace(), ROOT_VIEW_ID, 'umlPackage')
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Sales', { uml: { metaclass: 'Package' } })
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Billing', { uml: { metaclass: 'Package' } })
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Shared', { uml: { metaclass: 'Package' } })
  ws = connect(ws, ROOT_VIEW_ID, 'Sales', 'Billing', undefined, { metaclass: 'PackageImport' })
  ws = connect(ws, ROOT_VIEW_ID, 'Billing', 'Shared', undefined, { metaclass: 'PackageImport', visibility: 'private' })
  ws = connect(ws, ROOT_VIEW_ID, 'Sales', 'Shared', undefined, { metaclass: 'PackageMerge' })
  return ws
}

describe('the package diagram on the box model (J110)', () => {
  it('takes a package and its import and merge as well-formed UML', () => {
    expect(UML_PACKAGE_RELATIONSHIPS).toEqual(['PackageImport', 'PackageMerge'])
    expect(umlElementProblem({ metaclass: 'Package' })).toBeUndefined()
    expect(isClassifier('Package')).toBe(false)
    expect(umlConnectionProblem({ metaclass: 'PackageImport', visibility: 'private' })).toBeUndefined()
    expect(umlConnectionProblem({ metaclass: 'PackageImport', visibility: 'public' })).toBeUndefined()
    // A package import is public or private: UML has no other.
    expect(umlConnectionProblem({ metaclass: 'PackageImport', visibility: 'protected' })).toBe('it has an unknown visibility: protected')
    expect(umlConnectionProblem({ metaclass: 'PackageMerge' })).toBeUndefined()
  })

  it('keeps an import private only when it is (an access), and nothing else on an import or a merge', () => {
    expect(CONNECTION_PARTS.PackageImport).toEqual(['visibility'])
    expect(CONNECTION_PARTS.PackageMerge).toEqual([])
    expect(tidyUmlConnection({ metaclass: 'PackageImport', visibility: 'private', source: { multiplicity: '1' } })).toEqual({ metaclass: 'PackageImport', visibility: 'private' })
    // Public is what an import is without saying: kept as nothing.
    expect(tidyUmlConnection({ metaclass: 'PackageImport', visibility: 'public' })).toEqual({ metaclass: 'PackageImport' })
    expect(tidyUmlConnection({ metaclass: 'PackageMerge', visibility: 'private' })).toEqual({ metaclass: 'PackageMerge' })
    expect(tidyUmlConnection({ metaclass: 'Dependency', visibility: 'private' })).toEqual({ metaclass: 'Dependency' })
  })

  it('says «import», «access» and «merge» on the lines', () => {
    expect(umlLineKeyword({ metaclass: 'PackageImport' })).toBe('«import»')
    expect(umlLineKeyword({ metaclass: 'PackageImport', visibility: 'private' })).toBe('«access»')
    expect(umlLineKeyword({ metaclass: 'PackageMerge' }, ['<<', '>>'])).toBe('<<merge>>')
  })

  it('draws a package as a folder and opens it onto a package diagram', () => {
    expect(umlShape({ metaclass: 'Package' })).toBe('folder')
    const ws = sales()
    expect(ws.model.objects.find((o) => o.id === 'Sales')?.shape).toBe('folder')
    expect(notationInside({ metaclass: 'Package' })).toBe('umlPackage')
    const opened = drillDown(ws, ROOT_VIEW_ID, 'Sales')!
    expect(opened.workspace.views.find((view) => view.id === opened.viewId)?.notation).toBe('umlPackage')
    const inside = addObject(opened.workspace, opened.viewId, 'box', 'Order', { uml: { metaclass: 'Class' } })
    expect(inside.model.objects.find((o) => o.id === 'Order')?.parent).toBe('Sales')
    expect(() => validateWorkspace(inside)).not.toThrow()
  })

  it('keeps a package diagram over a save and a load', () => {
    const ws = sales()
    expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
  })
})
