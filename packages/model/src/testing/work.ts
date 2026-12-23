import { Session } from 'node:inspector'
import type { Profiler } from 'node:inspector'
import { setFlagsFromString } from 'node:v8'

// How much work code does, for the tests that a cost does not grow too fast (#119). Not measured in
// time, which a busy machine makes as long as it likes: V8 counts how often each block of our own
// code runs, the same in every run and on every machine. What the engine does within one call of
// its own (`indexOf`, a regular expression, a sort without a function of ours) counts as nothing.
//
// V8 counts the blocks only of what it compiles while it is told to count, so a spec imports this
// file first, before the code it is about; one that does not is told so.

const session = new Session()
session.connect()

const post = <Answer>(method: string, params?: object): Answer => {
  let answer: { error: Error | null; result: Answer } | undefined
  // On the thread's own session the answer is there before `post` returns.
  session.post(method, params, (error, result) => (answer = { error, result: result as Answer }))
  if (!answer) throw new Error(`${method} gave no answer`)
  if (answer.error) throw answer.error
  return answer.result
}

/** The functions of our own packages and apps that ran since the last look, tests and what they share aside. */
const ran = (): Profiler.FunctionCoverage[] =>
  post<Profiler.TakePreciseCoverageReturnType>('Profiler.takePreciseCoverage').result.flatMap(({ url, functions }) =>
    /\/(packages|apps)\/[^/]+\/src\//.test(url) && !/\/(node_modules|__tests__|testing)\//.test(url) ? functions : [],
  )

/** Counts from here on, and has the engine forget what it optimised. */
const start = () => post('Profiler.startPreciseCoverage', { callCount: true, detailed: true })

post('Profiler.enable')
start()
const early = ran().length > 0

/** Code the engine has optimised counts no more: none is while it is counted. */
const optimised = (on: boolean) => ['turbofan', 'maglev'].forEach((compiler) => setFlagsFromString(`--${on ? '' : 'no-'}${compiler}`))

/** How often the blocks of our own code run, all together, while `run` does. */
export function workOf(run: () => void): number {
  if (early) throw new Error('testing/work must be the first import of a spec: what was imported before it is not counted')
  optimised(false)
  try {
    start()
    ran()
    run()
    return ran().reduce((all, { ranges }) => ranges.reduce((sum, { count }) => sum + count, all), 0)
  } finally {
    optimised(true)
  }
}

/** Four times as much to do: four times the work, and some room. The square of it would be sixteen times. */
export const FOUR_TIMES = 5.5

/** How many times the work grows when there is four times as much to do: `run` gets what `make` makes of either size. */
export function growth<Input>(small: number, make: (size: number) => Input, run: (input: Input) => void): number {
  const [little, much] = [small, 4 * small].map((size) => {
    const input = make(size)
    return workOf(() => run(input))
  })
  // The code is not where this looks: any cost would pass.
  if (little! < small) throw new Error(`only ${little} blocks of ours ran for ${small}`)
  return much! / little!
}
