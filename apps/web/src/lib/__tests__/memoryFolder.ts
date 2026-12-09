import type { FolderHandle } from '../folderServer'

/** A folder in memory, as the browser hands one out: for the tests of folderServer.ts. */
export function memoryFolder(): FolderHandle {
  const files = new Map<string, string>()
  return {
    name: 'diagrams',
    async *keys() {
      yield* [...files.keys()]
    },
    async getFileHandle(name, options) {
      if (!files.has(name)) {
        if (!options?.create) throw new DOMException('A requested file or directory could not be found.', 'NotFoundError')
        files.set(name, '')
      }
      return {
        getFile: async () => ({ text: async () => files.get(name) ?? '' }),
        async createWritable() {
          let text = ''
          return { write: async (data: string) => void (text += data), close: async () => void files.set(name, text) }
        },
      }
    },
    async removeEntry(name) {
      files.delete(name)
    },
  }
}
