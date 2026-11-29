import { describe, expect, it } from 'vitest'
import { GROUP_STYLES } from '@drillgram/model'
import allow from '../../../../tech-icons.allow.json' with { type: 'json' }
import { GROUP_STYLE, GROUP_STYLE_CLOUDS } from '../groupStyles'

const shipped = new Set(Object.values(allow.icons as Record<string, Record<string, string[]>>).flatMap((set) => Object.values(set).flat()))

describe('the styles of a frame', () => {
  it('each say their name, their cloud, their colour and their line', () => {
    for (const style of GROUP_STYLES) {
      const drawn = GROUP_STYLE[style]
      expect(drawn.label, style).toBeTruthy()
      expect(GROUP_STYLE_CLOUDS, style).toContain(drawn.cloud)
      expect(drawn.colour, style).toMatch(/^#[0-9a-f]{6}$/i)
      expect(typeof drawn.dashed, style).toBe('boolean')
    }
  })

  it('show only icons the app may ship, unchanged (docs/icon-licences.md)', () => {
    const icons = GROUP_STYLES.flatMap((style) => GROUP_STYLE[style].icon ?? [])
    expect(icons.length).toBeGreaterThan(10)
    for (const icon of icons) expect(shipped.has(icon), icon).toBe(true)
  })

  it('come in the order of their clouds, and each cloud names a style once', () => {
    const clouds = GROUP_STYLES.map((style) => GROUP_STYLE[style].cloud)
    expect([...new Set(clouds)]).toEqual(GROUP_STYLE_CLOUDS)
    for (const cloud of GROUP_STYLE_CLOUDS) {
      const labels = GROUP_STYLES.filter((style) => GROUP_STYLE[style].cloud === cloud).map((style) => GROUP_STYLE[style].label)
      expect(new Set(labels).size, cloud).toBe(labels.length)
    }
  })
})
