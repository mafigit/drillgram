// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { isSanitisedSvg } from '@drillgram/model'

// The narrow form of a sanitised icon (#104) is checked in the browser and on the server, which
// must answer alike: the cases are the server's (apps/server/internal/icons/testdata/svg.json,
// played there by icons_test.go); here they are played on the model's check.

type Cases = { cases: { name: string; svg: string; ok: boolean }[] }
const file = JSON.parse(readFileSync(new URL('../../../../server/internal/icons/testdata/svg.json', import.meta.url), 'utf8')) as Cases

describe('the check of a sanitised icon', () => {
  it('answers as the server does', () => {
    expect(file.cases.length).toBeGreaterThan(40)
    for (const { name, svg, ok } of file.cases) expect(isSanitisedSvg(svg), name).toBe(ok)
  })
})
