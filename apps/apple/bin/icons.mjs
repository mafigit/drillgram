// The icons of the web's library, their bytes as they are one after the other in icons.bin, where
// icons.json says each one starts and how long it is, the web's notice for them, and what the core
// is given of them (`appIcons`: each one's name, title, set and licence, in the web's order) in
// catalogue.json.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { NOTICE, library } from '../../web/tech-icons.vite.ts'

const out = process.argv[2]
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const { icons, file } = library()
const index = {}
const parts = []
let at = 0
for (const [name, path] of file) {
  const bytes = readFileSync(path)
  index[name] = [at, bytes.length]
  parts.push(bytes)
  at += bytes.length
}
writeFileSync(join(out, 'icons.bin'), Buffer.concat(parts))
writeFileSync(join(out, 'icons.json'), JSON.stringify(index))
writeFileSync(join(out, 'NOTICE.txt'), NOTICE)
writeFileSync(join(out, 'catalogue.json'), JSON.stringify(icons.map(({ name, title, set, licence }) => ({ name, title, set, licence }))))
console.log(`apps/apple/bin/icons: ${file.size} icons, ${at} bytes, in ${out}`)
