// What may wait until the page is there: the service worker fetches some 60 files to keep for
// offline use, and on a first visit they took the connections the page's own files needed (a
// reload then stayed white for seconds; J7, #45). So it starts after the page has loaded, at a
// quiet moment of the browser.

/** Resolves once the page has loaded and the browser has a quiet moment; at most 5 s after. */
export function afterFirstLoad(win: Window = window): Promise<void> {
  const loaded =
    win.document.readyState === 'complete' ? Promise.resolve() : new Promise<void>((resolve) => win.addEventListener('load', () => resolve(), { once: true }))
  return loaded.then(
    () =>
      new Promise<void>((resolve) => {
        // Safari says no quiet moment: a second after the load is one.
        if ('requestIdleCallback' in win) win.requestIdleCallback(() => resolve(), { timeout: 5000 })
        else (win as Window).setTimeout(() => resolve(), 1000)
      }),
  )
}

/** Resolves once what the page has just put in it is painted (the frame after the one it is laid out for) and the browser has a quiet moment. */
export async function afterDrawn(win: Window = window): Promise<void> {
  for (let frame = 0; frame < 2; frame++) await new Promise<void>((resolve) => win.requestAnimationFrame(() => resolve()))
  await afterFirstLoad(win)
}
