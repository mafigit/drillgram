import { expect, it } from 'vitest'
import { agoWords } from '../agoWords'

it('says how long ago something was, in the largest unit that fits', () => {
  expect([0, 59, 60, 119, 120, 3599, 3600, 7200, 86_399, 86_400, 900_000].map(agoWords)).toEqual([
    'just now', 'just now', '1 minute ago', '1 minute ago', '2 minutes ago', '59 minutes ago', '1 hour ago', '2 hours ago', '23 hours ago', '1 day ago', '10 days ago',
  ])
})
