import { FOUR_TIMES, growth } from '../../../testing/work'
import { describe, expect, it } from 'vitest'
import { parseSysml } from '../index'

// A person waits for a large file to be read (SysML 2/10), 10,000 lines in some 0.15 s on a laptop:
// a file four times as long is four times the work. The file is generated, the same every time:
// packages of parts, ports, attributes, connections, actions, states and requirements.

function largeModel(lines: number): string {
  const out: string[] = []
  let block = 0
  while (out.length < lines) {
    const n = block++
    out.push(
      `package P${n} {`,
      `  private import ScalarValues::*;`,
      `  // block ${n}`,
      `  part def Engine${n} :> Base::Engine {`,
      `    doc /* An engine of block ${n}. */`,
      `    attribute mass : Real = ${n}.5 [kg];`,
      `    attribute power : Real default = mass * 2 + ${n} / 3;`,
      `    port fuelIn : ~FuelPort[1];`,
      `    part cylinders : Cylinder[4..8] ordered;`,
      `  }`,
      `  part def Car${n} {`,
      `    part engine : Engine${n};`,
      `    part tank { port fuelOut; }`,
      `    connect tank.fuelOut to engine.fuelIn;`,
      `    flow of Fuel from tank.fuelOut to engine.fuelIn;`,
      `    :>> engine.mass = 1200;`,
      `  }`,
      `  action def Drive${n} {`,
      `    first start;`,
      `    then action accelerate { in speed : Real; }`,
      `    then decide;`,
      `      if speed > 100 then brake;`,
      `      else accelerate;`,
      `    action brake;`,
      `  }`,
      `  state def Modes${n} {`,
      `    entry; then off;`,
      `    state off;`,
      `    accept Start then on;`,
      `    state on;`,
      `    transition first on accept Stop if speed == 0 then off;`,
      `  }`,
      `  requirement def MassLimit${n} {`,
      `    subject car : Car${n};`,
      `    require constraint { car.engine.mass <= 2000 [kg] and car.engine.power->forAll { in p; p > 0 } }`,
      `  }`,
      `  calc def Power${n} { in f : Real; in v : Real; return : Real; f * v }`,
      `}`,
    )
  }
  return out.join('\n')
}

describe('speed', () => {
  it('reads a longer file, with its elements and every name resolved, with no more work for each line', () => {
    const read = (text: string) => {
      const document = parseSysml(text)
      const elements = document.all()
      const resolved = elements.flatMap(({ references }) => references).filter((reference) => document.resolve(reference) !== undefined)
      return { document, elements, resolved }
    }
    expect(growth(1_000, largeModel, read)).toBeLessThan(FOUR_TIMES)
    // 10,000 lines: the core reads them too, from the corpus this test is recorded into.
    const text = largeModel(10_000)
    const { document, elements, resolved } = read(text)
    expect(document.print()).toBe(text)
    expect(elements.length).toBeGreaterThan(9_000)
    expect(resolved.length).toBeGreaterThan(1_000)
  })
})
