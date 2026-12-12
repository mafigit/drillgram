import { beforeEach, describe, expect, it } from 'vitest'
import { forgetRun, keepRun, keptRun } from '../run'

// The tour that is under way in this tab (#92): its step, the workspace it began in and the one
// it is told in. A reload goes on with it; the way back leads to where it began.
describe('the tour under way', () => {
  beforeEach(() => window.sessionStorage.clear())

  it('is none in a tab that never began one', () => {
    expect(keptRun()).toBeUndefined()
  })

  it('is kept for the tab, and forgotten', () => {
    keepRun({ step: 3, from: 'w-1', workspace: 'w-2' })
    expect(keptRun()).toEqual({ step: 3, from: 'w-1', workspace: 'w-2' })
    forgetRun()
    expect(keptRun()).toBeUndefined()
  })

  it('takes nothing that is not a tour under way', () => {
    for (const kept of ['3', 'not JSON', '{"step":"3","from":"w-1"}', '{"step":0,"from":"w-1"}', '{"step":2}', '{"step":2.5,"from":"w-1"}', 'null']) {
      window.sessionStorage.setItem('drillgram.tour.run', kept)
      expect(keptRun(), kept).toBeUndefined()
    }
  })
})
