import { described, stateCheck } from '@drillgram/model'
import type { Module } from '@drillgram/model'
import { BOXES } from '../bikeShare'
import { part, said, stepTexts } from '../lesson'
import { NAMES, sketchBox } from './m01'
import text from './m00.md?raw'

// Module 0 of the C4 course: how the course works. The lesson panel itself: a step, its checks,
// Show me, a hint and "Do it for me"; the soft gate; pairing an agent as a coach, which is only
// mentioned. Each step's text is in m00.md. The Rider of the course's start says nothing about
// themselves, so the hints have something to show.

const say = stepTexts(text)

const hintsOpen = stateCheck('hints-open', 'Open the hints beside the lesson', (_ws, nav) =>
  nav.panel === 'hints' ? undefined : 'The hints are not open yet: Show me lights the button that opens them',
)

const riderDescribed = described('rider-described', 'Say in a sentence who the Rider is', { kind: 'person', name: NAMES.rider })

export default {
  id: 'how-it-works',
  title: 'How this course works',
  steps: [
    { kind: 'read', id: 'course-welcome', title: 'Welcome', text: say('course-welcome') },
    {
      kind: 'do',
      id: 'course-hints',
      title: 'Show me, and the hints',
      text: say('course-hints'),
      showMe: ['hints'],
      hints: ['The button has a light bulb and the number of hints. On a wide screen it sits at the top right; on a narrow one, among the controls at the bottom right.'],
      checks: [hintsOpen],
      solve: () => [],
      nav: () => ({ panel: 'hints' }),
    },
    {
      kind: 'do',
      id: 'course-describe',
      title: 'A hint, then Do it for me',
      text: say('course-describe'),
      hints: [
        'Select the card of the Rider and press Edit: the description is a field of the form.',
        'One sentence is enough: who riders are and what they come for.',
      ],
      checks: [riderDescribed],
      // The hints the step before opened stay open: the text reads the first one (#62).
      nav: () => ({ panel: 'hints' }),
      solve: part((plan) => {
        const rider = sketchBox(plan.state, 'rider')
        if (rider && !said(rider.description)) plan.do({ type: 'objectEdited', object: rider.id, name: rider.name, details: { description: BOXES.rider.description } })
      }),
    },
    {
      kind: 'quiz',
      id: 'course-gate',
      title: 'When a check stays open',
      text: say('course-gate'),
      quiz: {
        type: 'choose',
        question: 'You press Next while one check of a step is still open. What happens?',
        options: [
          { id: 'asks', text: 'The lesson says what is open and asks whether to go on anyway', right: true, why: 'Right. Next always works. A check can misread what you drew, so it never holds you back; it only says so.' },
          { id: 'blocked', text: 'Next stays locked until every check passes', right: false, why: 'Nothing is locked. If you are sure your drawing is right, go on.' },
          { id: 'solved', text: 'The lesson does the step for you first', right: false, why: 'Only Do it for me changes the diagram, and only when you press it.' },
          { id: 'reset', text: 'The diagram goes back to how the step began', right: false, why: 'The lesson never takes your work away. Undo does, one change at a time, when you ask.' },
        ],
      },
    },
    { kind: 'read', id: 'course-coach', title: 'Jumping, and a coach', text: say('course-coach') },
  ],
  remember: [
    '- Each step is read, do, quiz or fix; the checks tick as you draw.',
    '- Show me points at the control, Hint gives one clue at a time, Do it for me finishes the step.',
    '- Do it for me is a single change: one undo takes it back.',
    '- Next always works: open checks only ask whether you are sure.',
  ].join('\n'),
} satisfies Module
