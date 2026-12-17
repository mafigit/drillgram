// Icon files read and sanitised off the main thread (#104): a set of thousands of icons takes
// longer than a frame or two. One request at a time, each answered.
import { readIconFiles } from '../lib/iconFiles'
import type { IconFile } from '../lib/iconFiles'

addEventListener('message', ({ data }: MessageEvent<{ id: number; files: IconFile[] }>) => {
  try {
    postMessage({ id: data.id, read: readIconFiles(data.files) })
  } catch (error) {
    postMessage({ id: data.id, read: { refused: error instanceof Error ? error.message : String(error) } })
  }
})
