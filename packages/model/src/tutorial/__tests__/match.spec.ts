import { describe, it, expect } from 'vitest'
import { applyEvent } from '../../diagram/events'
import type { WorkspaceEvent } from '../../diagram/events'
import { ROOT_VIEW_ID, emptyWorkspace } from '../../diagram/workspace'
import {
  GENERIC_NAMES,
  PREPOSITIONS,
  VAGUE_LABELS,
  endsInPreposition,
  findConnection,
  findConnections,
  findObject,
  findObjects,
  isGenericName,
  isVagueLabel,
  looseName,
  sameName,
} from '../match'

const apply = (events: WorkspaceEvent[]) => events.reduce(applyEvent, emptyWorkspace())

/** Bike Share's first picture: a rider, the platform with two containers, and a payment provider. */
const bikeShare = apply([
  { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Rider' },
  { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Ride Platform' },
  { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Payment Provider', details: { external: true } },
  { type: 'objectAdded', view: 'inside-RidePlatform', kind: 'container', name: 'Mobile App', details: { technology: 'Kotlin and Swift' } },
  { type: 'objectAdded', view: 'inside-RidePlatform', kind: 'container', name: 'Ride DB', details: { technology: 'PostgreSQL 17' } },
  { type: 'connected', view: ROOT_VIEW_ID, from: 'Rider', to: 'RidePlatform', label: 'Books rides with' },
  { type: 'connected', view: ROOT_VIEW_ID, from: 'RidePlatform', to: 'PaymentProvider', label: 'uses' },
])

describe('loose names', () => {
  it('match whatever the case, the spaces and the dashes', () => {
    expect(sameName('Ride Platform', 'ride platform')).toBe(true)
    expect(sameName('Ride Platform', '  RidePlatform ')).toBe(true)
    expect(sameName('Ride-Platform', 'ride_platform')).toBe(true)
    expect(sameName('Ride Platform', 'Ride Platforms')).toBe(false)
    expect(sameName('Ride Platform', 'Bike Platform')).toBe(false)
  })

  it('take a few common words for the same', () => {
    expect(sameName('Mobile App', 'Mobile Application')).toBe(true)
    expect(sameName('Ride DB', 'Ride Database')).toBe(true)
    expect(sameName('Admin Console', 'Administrator console')).toBe(true)
    expect(looseName('Mobile App')).toBe(looseName('mobile-application'))
  })

  it('match any one of several names that are right', () => {
    expect(sameName('Fleet Map', ['Map of the fleet', 'Fleet Map'])).toBe(true)
    expect(sameName('Fleet Map', [])).toBe(false)
  })
})

describe('matching boxes by their role', () => {
  it('finds boxes by kind, name, technology and the box they stand in', () => {
    expect(findObjects(bikeShare, { kind: 'container' }).map((o) => o.name)).toEqual(['Mobile App', 'Ride DB'])
    expect(findObject(bikeShare, { kind: 'container', technology: /postgres/i })?.name).toBe('Ride DB')
    expect(findObject(bikeShare, { kind: ['person', 'softwareSystem'], name: 'ride platform' })?.id).toBe('RidePlatform')
    expect(findObject(bikeShare, { name: 'Mobile Application', parent: { name: 'Ride Platform' } })?.id).toBe('MobileApp')
    expect(findObject(bikeShare, { name: 'Mobile App', parent: 'top' })).toBeUndefined()
    expect(findObjects(bikeShare, { parent: 'top' }).map((o) => o.name)).toEqual(['Rider', 'Ride Platform', 'Payment Provider'])
    expect(findObject(bikeShare, { kind: 'softwareSystem', external: true })?.name).toBe('Payment Provider')
    expect(findObject(bikeShare, { kind: 'component' })).toBeUndefined()
  })

  it('finds connections by the boxes at their ends, their label and their technology', () => {
    expect(findConnection(bikeShare, { from: { kind: 'person' }, to: { name: 'Ride Platform' } })?.label).toBe('Books rides with')
    expect(findConnections(bikeShare, { to: { external: true } }).map((c) => c.label)).toEqual(['uses'])
    expect(findConnection(bikeShare, { from: { name: 'Ride Platform' }, to: { kind: 'person' } })).toBeUndefined()
    expect(findConnection(bikeShare, { label: /books/i })?.from).toBe('Rider')
    expect(findConnection(bikeShare, { technology: /https/i })).toBeUndefined()
  })
})

describe('words of a label', () => {
  it('knows the prepositions a label ends in, and says when one does', () => {
    for (const word of ['to', 'from', 'with', 'using', 'via', 'in']) expect(PREPOSITIONS).toContain(word)
    expect(endsInPreposition('Books rides with')).toBe(true)
    expect(endsInPreposition('Sends payment details to.')).toBe(true)
    expect(endsInPreposition('Books rides')).toBe(false)
    expect(endsInPreposition('')).toBe(false)
  })

  it('says when a label tells nothing, whatever its case and blanks', () => {
    for (const label of ['uses', 'Uses', ' calls ', 'talks to', 'Interacts with', 'data']) expect(isVagueLabel(label)).toBe(true)
    expect(VAGUE_LABELS).toContain('uses')
    expect(isVagueLabel('Books rides with')).toBe(false)
    expect(isVagueLabel('Uses the map to find a bike')).toBe(false)
    // Saying nothing at all is no vague label: a check for a missing one says so itself.
    expect(isVagueLabel('')).toBe(false)
  })

  it('says when a name is a generic one that tells nothing of what the box does', () => {
    for (const name of ['System', 'service', 'Database', 'The App', 'backend']) expect(isGenericName(name)).toBe(true)
    expect(GENERIC_NAMES).toContain('system')
    expect(isGenericName('Ride Platform')).toBe(false)
    expect(isGenericName('Ride DB')).toBe(false)
  })
})
