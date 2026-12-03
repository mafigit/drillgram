import { describe, expect, it } from 'vitest'
import { xmiProblems } from '../testing/xmiSchema'

// The structural check knows what a timing diagram is written with (UML 2.5.1, 17.12 and 8.4, #42):
// a state invariant on a lifeline, an occurrence that is no message's, time and duration
// constraints with their intervals of time expressions and durations, a literal real.

const VALID = `<?xml version="1.0" encoding="UTF-8"?>
<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20161101">
  <uml:Model xmi:id="m" name="Shop">
    <packagedElement xmi:type="uml:Interaction" xmi:id="i" name="Ordering">
      <ownedRule xmi:type="uml:TimeConstraint" xmi:id="i.at" constrainedElement="i.idle">
        <specification xmi:type="uml:TimeInterval" xmi:id="i.at.i" min="t0" max="t0"/>
      </ownedRule>
      <ownedRule xmi:type="uml:DurationConstraint" xmi:id="i.window" constrainedElement="i.from i.to">
        <specification xmi:type="uml:DurationInterval" xmi:id="i.window.i" min="d0" max="d3"/>
      </ownedRule>
      <lifeline xmi:type="uml:Lifeline" xmi:id="i.c" name="Customer"/>
      <fragment xmi:type="uml:StateInvariant" xmi:id="i.idle" covered="i.c">
        <invariant xmi:type="uml:Constraint" xmi:id="i.idle.c">
          <specification xmi:type="uml:OpaqueExpression" xmi:id="i.idle.s"><body>Idle</body></specification>
        </invariant>
      </fragment>
      <fragment xmi:type="uml:OccurrenceSpecification" xmi:id="i.from" covered="i.c"/>
      <fragment xmi:type="uml:OccurrenceSpecification" xmi:id="i.to" covered="i.c"/>
    </packagedElement>
    <packagedElement xmi:type="uml:TimeExpression" xmi:id="t0">
      <expr xmi:type="uml:LiteralReal" xmi:id="t0.v" value="0.5"/>
    </packagedElement>
    <packagedElement xmi:type="uml:Duration" xmi:id="d0">
      <expr xmi:type="uml:OpaqueExpression" xmi:id="d0.v"><body>t</body></expr>
    </packagedElement>
    <packagedElement xmi:type="uml:Duration" xmi:id="d3">
      <expr xmi:type="uml:OpaqueExpression" xmi:id="d3.v"><body>t+3</body></expr>
    </packagedElement>
    <packagedElement xmi:type="uml:TimeObservation" xmi:id="o" name="t" event="i.from" firstEvent="true"/>
  </uml:Model>
</xmi:XMI>
`

const broken = (from: string, to: string) => {
  expect(VALID).toContain(from)
  return xmiProblems(VALID.replace(from, to))
}

describe('the check of a timing diagram in XMI', () => {
  it('passes state invariants, occurrences, time and duration constraints and what they are made of', () => {
    expect(xmiProblems(VALID)).toEqual([])
  })

  it('finds a state invariant whose invariant is no constraint, an interval of the wrong kind, a bound of the wrong kind, a real that is none', () => {
    expect(broken('<invariant xmi:type="uml:Constraint"', '<invariant xmi:type="uml:Comment"')).toContain('fragment i.idle: invariant must be a Constraint, not a Comment')
    expect(broken('xmi:type="uml:TimeInterval"', 'xmi:type="uml:DurationInterval"')).toContain('ownedRule i.at: specification must be a TimeInterval, not a DurationInterval')
    expect(broken('min="d0"', 'min="t0"')).toContain('specification i.window.i: min must be a Duration, not a TimeExpression (t0)')
    expect(broken('value="0.5"', 'value="half"')).toContain('expr t0.v: value is no Real: half')
    expect(broken('event="i.from"', 'event="nothing"')).toContain('packagedElement o: event refers to an unknown id: nothing')
  })
})
