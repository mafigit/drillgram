// @vitest-environment node
import { writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { describeCourse } from '@drillgram/model/tutorial-integrity'
import { tutorialKey } from '../../export/viewKey'
import { fixtureTutorial } from '../fixture/course'

// The course-integrity test of the fixture course (Tutorial 1/11), one test per step and per
// checkpoint, as every course in this folder has one. The fixture is the course J118 plays.
//
// After a change to the course, write its checkpoints anew:
//   DRILLGRAM_WRITE_TUTORIAL_CHECKPOINTS=1 pnpm --filter @drillgram/web exec vitest run src/tutorials/__tests__/fixture.spec.ts

const CHECKPOINTS = new URL('../fixture/checkpoints.json', import.meta.url)

describeCourse(fixtureTutorial, {
  keyOf: tutorialKey,
  write: process.env.DRILLGRAM_WRITE_TUTORIAL_CHECKPOINTS === '1' ? (snapshots) => writeFileSync(CHECKPOINTS, `${JSON.stringify(snapshots, null, 2)}\n`) : undefined,
})

describe('the fixture course', () => {
  it('has a step to do, a quiz, a step to fix and a quiz of each other kind, in two modules, and a step in a workspace of its own', () => {
    expect(fixtureTutorial.modules.map((module) => module.steps.map((step) => (step.kind === 'quiz' ? step.quiz.type : step.kind)))).toEqual([
      ['do', 'choose'],
      ['fix', 'sort', 'pick', 'order'],
      ['do'],
    ])
  })
})
