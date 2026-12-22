import { canonical, firstDifference } from '@drillgram/core/canonical'
import { CoreNotLoaded, coreThere } from './core'
import { besideCore } from './coreBeside'

/** Puts the core beside the model once it has loaded; one that does not load is an error of its own. */
export async function loadCoreBeside(): Promise<void> {
  try {
    besideCore({ ...(await coreThere()), canonical, firstDifference })
  } catch (failure) {
    console.error('The core did not load:', failure instanceof CoreNotLoaded ? (failure.cause ?? failure) : failure)
  }
}
