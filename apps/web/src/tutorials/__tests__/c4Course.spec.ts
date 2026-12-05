// @vitest-environment node
import { writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace } from '@drillgram/model'
import { describeCourse } from '@drillgram/model/tutorial-integrity'
import { tutorialKey } from '../../export/viewKey'
import { c4Tutorial } from '../c4/course'

// The course-integrity test of the C4 course (Tutorial 6/11 onwards): one test per step and per
// checkpoint. Its modules are written one by one (#53 to #56); each fills its own file in
// c4/modules/ and passes here.
//
// After a change to the course, write its checkpoints anew:
//   DRILLGRAM_WRITE_TUTORIAL_CHECKPOINTS=1 pnpm --filter @drillgram/web exec vitest run src/tutorials/__tests__/c4Course.spec.ts

const CHECKPOINTS = new URL('../c4/checkpoints.json', import.meta.url)

// Checks of the key get the key of the open view as the workspace says it, as the lesson panel does.
describeCourse(c4Tutorial, {
  keyOf: tutorialKey,
  write: process.env.DRILLGRAM_WRITE_TUTORIAL_CHECKPOINTS === '1' ? (snapshots) => writeFileSync(CHECKPOINTS, `${JSON.stringify(snapshots, null, 2)}\n`) : undefined,
})

describe('the C4 course', () => {
  it('has 17 modules, 0 to 16, each with an id of its own and a title', () => {
    expect(c4Tutorial.modules.map((module) => module.title)).toEqual([
      'How this course works',
      'Why diagrams confuse',
      'One vocabulary',
      'System context',
      'Boxes and arrows that explain themselves',
      'Containers',
      'Is it one container?',
      'Components',
      'Code',
      'One feature at runtime',
      'Where it runs',
      'The landscape',
      'Teams, services, queues, devices',
      'Notation in depth',
      'Working at scale',
      'Review like a reader',
      'Your turn',
    ])
    const ids = c4Tutorial.modules.map((module) => module.id)
    expect(new Set(ids).size).toBe(17)
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]+$/)
  })

  it('stores a checkpoint for every module', () => {
    expect(c4Tutorial.checkpoints).toHaveLength(17)
  })

  it('starts on the Overview in C4, with a Rider who says nothing about themselves yet', () => {
    const ws = c4Tutorial.start.reduce(applyEvent, emptyWorkspace())
    expect(ws.model.objects.map((o) => [o.kind, o.name, o.description])).toEqual([['person', 'Rider', undefined]])
    expect(ws.views.find((v) => v.id === ROOT_VIEW_ID)?.notation).toBe('c4')
  })
})
