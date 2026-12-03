import { describe, expect, it } from 'vitest'
import { NOTATION_LABEL, ROOT_VIEW_ID, UML_CLASSIFIERS, UML_RELATIONSHIPS, addObject, applyEvent, emptyWorkspace, isViewNotation, tidyUmlConnection, umlConnectionProblem, umlElementProblem, umlLineKeyword, validateWorkspace } from '../../index'

// A use case diagram (UML 3/15) in the typed layer: actors and use cases are classifiers, include
// and extend are relationships, an extend may name its extension point.

describe('the UML data of a use case diagram', () => {
  it('has actors and use cases among the classifiers, include and extend among the relationships', () => {
    expect(UML_CLASSIFIERS).toEqual(expect.arrayContaining(['Actor', 'UseCase']))
    expect(UML_RELATIONSHIPS).toEqual(expect.arrayContaining(['Include', 'Extend']))
    expect(umlElementProblem({ metaclass: 'Actor' })).toBeUndefined()
    expect(umlElementProblem({ metaclass: 'UseCase', isAbstract: true, stereotypes: ['business'] })).toBeUndefined()
    expect(umlConnectionProblem({ metaclass: 'Include' })).toBeUndefined()
    expect(umlConnectionProblem({ metaclass: 'Extend', extensionPoint: 'Discount' })).toBeUndefined()
  })

  it('checks only the form of an extension point: an extension point on an include is for the hints', () => {
    expect(umlConnectionProblem({ metaclass: 'Include', extensionPoint: 'Discount' })).toBeUndefined()
    expect(umlConnectionProblem({ metaclass: 'Extend', extensionPoint: ' ' })).toContain('empty extension point')
    expect(umlConnectionProblem({ metaclass: 'Extend', extensionPoint: 3 })).toContain('empty extension point')
  })

  it('is tidied: the extension point trimmed, kept on an extend only', () => {
    expect(tidyUmlConnection({ metaclass: 'Extend', extensionPoint: '  Discount ' })).toEqual({ metaclass: 'Extend', extensionPoint: 'Discount' })
    expect(tidyUmlConnection({ metaclass: 'Extend', extensionPoint: '' })).toEqual({ metaclass: 'Extend' })
    expect(tidyUmlConnection({ metaclass: 'Include', extensionPoint: 'Discount' })).toEqual({ metaclass: 'Include' })
  })

  it('says an include and an extend by their keyword, an extend with its extension point', () => {
    expect(umlLineKeyword({ metaclass: 'Include' })).toBe('«include»')
    expect(umlLineKeyword({ metaclass: 'Extend' })).toBe('«extend»')
    expect(umlLineKeyword({ metaclass: 'Extend', extensionPoint: 'Discount' })).toBe('«extend» (Discount)')
    expect(umlLineKeyword({ metaclass: 'Extend', extensionPoint: 'Discount' }, ['<<', '>>'])).toBe('<<extend>> (Discount)')
    expect(umlLineKeyword({ metaclass: 'Association' })).toBeUndefined()
    expect(umlLineKeyword(undefined)).toBeUndefined()
  })

  it('has a notation of its own', () => {
    expect(isViewNotation('umlUseCase')).toBe(true)
    expect(NOTATION_LABEL.umlUseCase).toBe('UML use case diagram')
  })
})

describe('the notation of the view inside a box', () => {
  it('is kept though nothing was changed on that view before: the subject of a use case diagram is opened first', () => {
    const ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', 'Shop')
    const shop = ws.model.objects[0]!.id
    const drawn = applyEvent(ws, { type: 'viewNotationSet', view: `inside-${shop}`, notation: 'umlUseCase' })
    expect(drawn.views.find((view) => view.scope === shop)?.notation).toBe('umlUseCase')
    expect(() => validateWorkspace(drawn)).not.toThrow()
  })
})
