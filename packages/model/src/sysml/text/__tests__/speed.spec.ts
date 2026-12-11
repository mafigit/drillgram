import { describe, expect, it } from 'vitest'
import { parseSysml } from '../index'

// A large file reads in well under a second (SysML 2/10): the import reads it off the main thread,
// but a person waits for it. The file is generated, the same every time: packages of parts,
// ports, attributes, connections, actions, states and requirements, about 10,000 lines.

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
  it('reads 10,000 lines, with its elements and every name resolved, in well under a second', () => {
    const text = largeModel(10_000)
    expect(text.split('\n').length).toBeGreaterThanOrEqual(10_000)
    parseSysml(largeModel(400)) // warm the engine up, as a page that has read a file before
    const started = performance.now()
    const document = parseSysml(text)
    const elements = document.all()
    let resolved = 0
    for (const element of elements) for (const reference of element.references) if (document.resolve(reference) !== undefined) resolved++
    const elapsed = performance.now() - started
    expect(document.print()).toBe(text)
    expect(elements.length).toBeGreaterThan(9_000)
    expect(resolved).toBeGreaterThan(1_000)
    // About 0.15 s on a laptop; CI's runner is some 2.5 times slower, and busy beside other tests.
    expect(elapsed).toBeLessThan(1_000)
  })
})
