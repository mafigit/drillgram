import { describe, it, expect } from 'vitest'
import { d2Format } from '../d2'
import { readD2 } from '../d2Read'

// Every D2 text Drillgram's own tests write reads through `readD2` as through `d2Format.parse`:
// the reader of D2 in general takes our own export by the reader made for it, exactly. The specs
// of the export run here once more, with the writer watched, and what it wrote is read both ways.

const written: string[] = []
const serialize = d2Format.serialize
d2Format.serialize = (diagram) => {
  const text = serialize(diagram)
  written.push(text)
  return text
}
await import('./d2.spec')
await import('./d2Uml.spec')
await import('./d2UseCase.spec')

describe('readD2 of what Drillgram writes', () => {
  it('reads every text the D2 tests wrote as d2Format.parse does, leaving nothing out', () => {
    expect(written.length).toBeGreaterThan(50)
    for (const text of written) {
      let parsed
      try {
        parsed = d2Format.parse(text)
      } catch {
        continue
      }
      expect(readD2(text), text).toEqual({ diagram: parsed, left: [] })
    }
  })
})
