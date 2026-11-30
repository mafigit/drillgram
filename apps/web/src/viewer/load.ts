import { DiagramFileError, readDiagramFile } from '@drillgram/model'
import type { DiagramFile } from '@drillgram/model'

/** Why the viewer shows nothing, in words fit to be shown. */
export class ViewerLoadError extends Error {}

/**
 * The file the viewer shows, named by `?src=` of its address (J80): next to the viewer, or
 * anywhere that lets this page read it.
 */
export async function loadDiagram(address: string, read: typeof fetch = fetch): Promise<DiagramFile> {
  const src = new URLSearchParams(new URL(address).search).get('src')
  if (!src) throw new ViewerLoadError('No diagram is named. Add ?src= and the address of a file exported for the viewer.')
  let text: string
  try {
    const answer = await read(new URL(src, address))
    if (!answer.ok) throw new ViewerLoadError(`The diagram ${src} could not be loaded: the site answered ${answer.status}.`)
    text = await answer.text()
  } catch (failure) {
    if (failure instanceof ViewerLoadError) throw failure
    throw new ViewerLoadError(`The diagram ${src} could not be loaded. Check the address, and that this page may read it.`)
  }
  try {
    return readDiagramFile(text)
  } catch (failure) {
    if (failure instanceof DiagramFileError) throw new ViewerLoadError(failure.message)
    throw failure
  }
}
