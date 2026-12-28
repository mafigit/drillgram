import { describe, expect, it } from 'vitest'
import { catalogueSets } from '../../lib/iconPick'
import { ICONS_SHOWN, iconMenu } from '../iconMenu'

// What the icon picker offers (J36, J76, J183), which IconPicker.vue shows; the core's answer is compared
// with it (packages/core/js/__tests__/boxMenus.spec.ts).

const app = (name: string, title: string, set: string) => ({ name, title, set, licence: 'MIT' })
const ICONS = [app('postgresql', 'PostgreSQL', 'brands'), app('aws-lambda', 'AWS Lambda', 'aws'), app('azure-lambda', 'My Lambda', 'azure'), app('aws', 'AWS ', 'aws'), app('odd', 'Lambda odd', 'other')]
const SETS = catalogueSets([{ prefix: 'acme', name: 'Acme symbols', licence: 'Own work', author: 'Acme Ltd', icons: { lambda: '<svg/>' } }], [{ place: 'browser', sets: [{ prefix: 'acme', name: 'Other', licence: 'MIT', names: ['safe'] }, { prefix: 'zoo', name: 'Zoo', licence: '', names: ['lion'] }] }])
const names = (text: string, attached: string[] = [], set?: string) => iconMenu(ICONS, SETS, attached, text, set).icons.map((icon) => icon.name)

describe('the icon picker’s offer', () => {
  it('has a tab for all, for each of the app’s sets and for each custom one', () => {
    expect(iconMenu(ICONS, SETS, [], '').tabs.map((tab) => tab.name)).toEqual(['All', 'Brands and tools', 'Community', 'AWS', 'Azure', 'Google Cloud', 'Kubernetes', 'Cloudflare', 'Acme symbols', 'Zoo'])
  })

  it('finds by every word, in the title or the name, the attached first, then what starts with it', () => {
    expect(names('lambda')).toEqual(['odd', 'acme:lambda', 'aws-lambda', 'azure-lambda'])
    expect(names('LAMBDA  aws')).toEqual(['aws-lambda'])
    expect(names('lambda', ['azure-lambda'])).toEqual(['azure-lambda', 'odd', 'acme:lambda', 'aws-lambda'])
    expect(names('nothing has this')).toEqual([])
  })

  it('leaves the set’s name off a name where that set is chosen, and ranks by what is left', () => {
    const { set, icons } = iconMenu(ICONS, SETS, [], 'l', 'aws')
    expect([set, icons.map((icon) => icon.short)]).toEqual(['aws', ['Lambda']])
    expect(iconMenu(ICONS, SETS, [], '', 'aws').icons.map((icon) => icon.short)).toEqual(['Lambda', 'AWS '])
  })

  it('says of a custom set whose it is and where it is, and shows all where it is gone', () => {
    const acme = iconMenu(ICONS, SETS, ['acme:safe'], '', 'custom:acme')
    expect(acme.chosen).toEqual({ prefix: 'acme', says: 'Acme symbols · Own work · by Acme Ltd', places: ['workspace', 'browser'] })
    expect(acme.icons).toEqual([
      { name: 'acme:safe', title: 'acme:safe', set: 'custom:acme', short: 'safe', said: 'acme:safe · Acme symbols · Own work · by Acme Ltd', custom: true, attached: true, to: [] },
      { name: 'acme:lambda', title: 'acme:lambda', set: 'custom:acme', short: 'lambda', said: 'acme:lambda · Acme symbols · Own work · by Acme Ltd', custom: true, attached: false, to: ['acme:lambda'] },
    ])
    expect(iconMenu(ICONS, SETS, [], '', 'custom:zoo').chosen?.says).toBe('Zoo · no licence said')
    const gone = iconMenu(ICONS, SETS, [], '', 'custom:gone')
    expect(['set' in gone, gone.count]).toEqual([false, 8])
  })

  it('shows 72 and says how many there are', () => {
    const many = Array.from({ length: ICONS_SHOWN + 1 }, (_, at) => app(`i${at}`, `Icon ${at}`, 'brands'))
    const menu = iconMenu(many, [], [], '')
    expect([menu.icons.length, menu.count, menu.more]).toEqual([72, 73, '72 of 73 shown. Type more to narrow them down.'])
    expect(iconMenu(many.slice(1), [], [], '')).not.toHaveProperty('more')
  })
})
