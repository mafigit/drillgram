import { applyEvent, emptyWorkspace, iconsImportProblem } from '@drillgram/model'
import { describe, expect, it } from 'vitest'
import { EMPTY_SET, iconImport, setOfFiles, workspaceIconImport } from '../iconImport'

// What "Import icons…" says and allows (J183), which ImportIconsDialog.vue shows; the core's answer is
// compared with it (packages/core/js/__tests__/iconImport.spec.ts).

const svg = (d: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${d}"/></svg>`
const files = [{ name: 'Billing Service.svg', text: svg('M0 0h24') }, { name: 'readme.svg', text: '<html/>' }]
const iconify = { name: 'demo.json', text: JSON.stringify({ prefix: 'demo', info: { name: 'Demo Icons', author: { name: 'Demo Studio' }, license: { spdx: 'WTFPL' } }, icons: { 'a--b': { body: '<path d="M0 0h1"/>' } } }) }
const filled = { ...EMPTY_SET, name: ' Acme symbols ', licence: 'Own work', author: ' ' }
const ws = emptyWorkspace()

describe('"Import icons…"', () => {
  it('asks for files first', () => {
    const menu = workspaceIconImport(ws, [])
    expect(menu).not.toHaveProperty('ready')
    expect([menu.form, menu.skipped, menu.licences.length]).toEqual([EMPTY_SET, [], 8])
    expect(menu.words.about).toBe('SVG files, one icon each, or an Iconify set (`@iconify-json/…`). They go into the workspace, as a set.')
  })

  it('names the icons by their files and the prefix by the name until it is typed', () => {
    const menu = workspaceIconImport(ws, files, filled)
    expect(menu.ready).toBe('1 icon is ready: billing-service.')
    expect(menu.skipped).toEqual([{ name: 'readme.svg', reason: 'This is no SVG.' }])
    expect(menu.form.prefix).toBe('acme-symbols')
    expect(menu.words.cleaned).toContain('`acme-symbols:name`')
    expect([menu.take, menu.tab]).toEqual([{ set: { prefix: 'acme-symbols', name: 'Acme symbols', licence: 'Own work' }, icons: [{ name: 'billing-service', svg: svg('M0 0h24') }] }, 'custom:acme-symbols'])
    expect(workspaceIconImport(ws, files, { ...filled, prefix: '', prefixTyped: true })).not.toHaveProperty('take')
  })

  it('takes what an Iconify set says of itself when it is chosen, and what is typed after', () => {
    const chosen = workspaceIconImport(ws, [iconify], filled, true)
    expect(chosen.form).toEqual({ name: 'Demo Icons', prefix: 'demo', prefixTyped: true, licence: 'WTFPL', author: 'Demo Studio' })
    expect(chosen.licences.at(-1)).toBe('WTFPL')
    expect(chosen.take).toEqual({ set: { prefix: 'demo', name: 'Demo Icons', licence: 'WTFPL', author: 'Demo Studio' }, iconify: iconify.text })
    expect(workspaceIconImport(ws, [iconify], { ...chosen.form, name: 'Mine' }).take?.set.name).toBe('Mine')
    expect(setOfFiles({ icons: {}, skipped: [] }, filled)).toBe(filled)
  })

  it('says what is wrong only once the fields are filled', () => {
    expect(workspaceIconImport(ws, files, { ...filled, name: 'AWS', licence: '' })).not.toHaveProperty('problem')
    expect(workspaceIconImport(ws, files, { ...filled, name: 'AWS' })).toMatchObject({ problem: 'The prefix "aws" is that of one of the app\'s own sets.' })
    const held = applyEvent(ws, { type: 'iconsImported', set: { prefix: 'acme-symbols', name: 'Other', licence: 'MIT' }, icons: { a: svg('M0 0h1') } })
    expect(workspaceIconImport(held, files, filled).problem).toBe('The workspace holds another set with the prefix "acme-symbols": Other, MIT.')
    expect(iconImport(undefined, filled, 'there.', () => 'Not here.')).toMatchObject({ problem: 'Not here.' })
  })

  it('says what is more than a call of the tool takes', () => {
    const many = Array.from({ length: 1001 }, (_, at) => ({ name: `i${at}.svg`, text: svg('M0 0h1') }))
    const menu = workspaceIconImport(ws, many, filled)
    expect(menu.ready).toMatch(/^1,001 icons are ready: i0, i1, i10, .* and 989 more\.$/)
    expect(menu.problem).toBe('These are more than 1,000 icons: bring fewer at a time.')
    expect(workspaceIconImport(ws, many.slice(1), filled)).toHaveProperty('take')
    const padded = { name: 'demo.json', text: iconify.text + ' '.repeat(256 * 1024) }
    const large = workspaceIconImport(ws, [padded], filled)
    expect(large.problem).toBe('This set is larger than 256 KB: choose a smaller one.')
    expect(iconsImportProblem(ws, { prefix: 'demo', name: 'Demo', licence: 'MIT' }, {})).toBeUndefined()
  })
})
