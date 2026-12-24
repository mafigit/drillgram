/** What is waited for, or the end of the waiting once it is given up. */
export function orGivenUp<T>(waited: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const giveUp = () => reject(signal.reason as Error)
    if (signal.aborted) return giveUp()
    signal.addEventListener('abort', giveUp, { once: true })
    waited.then(resolve, reject).finally(() => signal.removeEventListener('abort', giveUp))
  })
}
