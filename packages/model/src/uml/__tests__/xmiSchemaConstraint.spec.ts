import { describe, expect, it } from 'vitest'
import { xmiProblems } from '../testing/xmiSchema'

// The structural check knows a constraint (UML 10/15): a namespace's ownedRule, a uml:Constraint with
// the elements it constrains and its specification, a value specification (an opaque expression).

const VALID = `<?xml version="1.0" encoding="UTF-8"?>
<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20161101">
  <uml:Model xmi:id="m" name="People">
    <packagedElement xmi:type="uml:Class" xmi:id="P" name="Person">
      <ownedRule xmi:type="uml:Constraint" xmi:id="P.r" name="adult" constrainedElement="P">
        <specification xmi:type="uml:OpaqueExpression" xmi:id="P.r.s"><body>inv: self.age &gt;= 18</body><language>OCL</language></specification>
      </ownedRule>
    </packagedElement>
    <packagedElement xmi:type="uml:Constraint" xmi:id="r" name="loose">
      <specification xmi:type="uml:OpaqueExpression" xmi:id="r.s"><body>context Person inv: true</body><language>OCL</language></specification>
    </packagedElement>
  </uml:Model>
</xmi:XMI>
`

const broken = (from: string, to: string) => {
  expect(VALID).toContain(from)
  return xmiProblems(VALID.replace(from, to))
}

describe('the check of a constraint in XMI', () => {
  it('passes an owned rule and a packaged constraint', () => {
    expect(xmiProblems(VALID)).toEqual([])
  })

  it('finds a constraint of nothing, a specification that is no value, and a rule where no namespace has one', () => {
    expect(broken('constrainedElement="P"', 'constrainedElement="Q"')).toContain('ownedRule P.r: constrainedElement refers to an unknown id: Q')
    expect(broken('xmi:type="uml:OpaqueExpression" xmi:id="P.r.s"', 'xmi:type="uml:Comment" xmi:id="P.r.s"')).toContain('ownedRule P.r: specification must be a ValueSpecification, not a Comment')
    expect(broken('<ownedRule xmi:type="uml:Constraint"', '<ownedRule xmi:type="uml:Comment"')).toContain('packagedElement P: ownedRule must be a Constraint, not a Comment')
  })
})

describe("the check of an operation's rules", () => {
  const RULED = `<?xml version="1.0" encoding="UTF-8"?>
<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20161101">
  <uml:Model xmi:id="m" name="Bank">
    <packagedElement xmi:type="uml:Class" xmi:id="A" name="Account">
      <ownedOperation xmi:type="uml:Operation" xmi:id="A.w" name="withdraw" precondition="A.w.pre" postcondition="A.w.post">
        <ownedRule xmi:type="uml:Constraint" xmi:id="A.w.pre" constrainedElement="A.w">
          <specification xmi:type="uml:OpaqueExpression" xmi:id="A.w.pre.s"><body>amount &gt; 0</body><language>OCL</language></specification>
        </ownedRule>
        <ownedRule xmi:type="uml:Constraint" xmi:id="A.w.post" constrainedElement="A.w">
          <specification xmi:type="uml:OpaqueExpression" xmi:id="A.w.post.s"><body>result &gt;= 0</body><language>OCL</language></specification>
        </ownedRule>
      </ownedOperation>
    </packagedElement>
  </uml:Model>
</xmi:XMI>
`

  it('passes a pre- and a postcondition the operation owns, and finds one that is no constraint', () => {
    expect(xmiProblems(RULED)).toEqual([])
    expect(xmiProblems(RULED.replace('precondition="A.w.pre"', 'precondition="A"'))).toContain('ownedOperation A.w: precondition must be a Constraint, not a Class (A)')
  })
})
