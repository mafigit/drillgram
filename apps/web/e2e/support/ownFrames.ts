// The browser's own frames, for a journey that counts what a frame has it do (work.ts). The test's clock
// (`page.clock`) has a frame come every 16 ms by a timer, whether the browser draws one or not: on a busy
// machine several came before it did, and what the app had left for a frame each was styled in one go (J193).

type OwnFrames = Window & { ownFrames?: Pick<Window, 'requestAnimationFrame' | 'cancelAnimationFrame'> }

/** Runs in the page before the clock, which puts its own in their place. */
export const keepFrames = () => {
  const { requestAnimationFrame, cancelAnimationFrame } = window
  ;(window as OwnFrames).ownFrames = { requestAnimationFrame: requestAnimationFrame.bind(window), cancelAnimationFrame: cancelAnimationFrame.bind(window) }
}

/** Runs in the page after the clock. What a frame is told of the time is the clock's still, as all else on the page. */
export const giveFramesBack = () => {
  const own = (window as OwnFrames).ownFrames!
  window.requestAnimationFrame = (draw) => own.requestAnimationFrame(() => draw(performance.now()))
  window.cancelAnimationFrame = own.cancelAnimationFrame
}

/** In the page: whether its frames are the browser's own. */
export const hasOwnFrames = () => (window as OwnFrames).ownFrames !== undefined
