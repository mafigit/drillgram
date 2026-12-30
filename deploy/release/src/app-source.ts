// `node deploy/release/src/app-source.ts <folder> <new source> [<old source>]`: writes the source that
// offers the app in the folder (Drillgram.ipa, with what build-app.sh says of it in app.json) beside
// the versions the old one offers, newest first, and prints the name the file is to have there.
// Prints nothing and writes nothing when that version is offered already or older than all kept.
// The format is AltStore's (https://faq.altstore.io/developers/make-a-source), which SideStore and
// Sidelight read too; `sha256` is what Sidelight checks a download against.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** How many versions stay: the newest, and two to go back to. */
const KEPT = 3

interface Built {
  bundleIdentifier: string
  version: string
  buildVersion: string
  minOSVersion: string
}

interface Version {
  version: string
  buildVersion: string
  date: string
  localizedDescription: string
  downloadURL: string
  size: number
  sha256: string
  minOSVersion: string
}

const [folder = '.', to = 'apps.json', from] = process.argv.slice(2)
const env = (name: string) => {
  const value = process.env[name]
  if (!value) throw new Error(`app-source: ${name} is not set`)
  return value
}
const repository = `${env('GITHUB_SERVER_URL')}/${env('GITHUB_REPOSITORY')}`
const commit = env('GITHUB_SHA')

const built = JSON.parse(readFileSync(join(folder, 'app.json'), 'utf8')) as Built
const file = readFileSync(join(folder, 'Drillgram.ipa'))
const name = `Drillgram-${built.version}.ipa`
const offered = from ? (JSON.parse(readFileSync(from, 'utf8')) as { apps: [{ versions: Version[] }] }).apps[0].versions : []

const versions = [
  ...offered,
  {
    version: built.version,
    buildVersion: built.buildVersion,
    date: new Date().toISOString(),
    localizedDescription: `Built from ${repository}/commit/${commit}`,
    downloadURL: `${repository}/releases/download/app/${name}`,
    size: file.length,
    sha256: createHash('sha256').update(file).digest('hex'),
    minOSVersion: built.minOSVersion,
  },
]
  .sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }))
  .slice(0, KEPT)

const isNew = versions.some((each) => each.version === built.version) && !offered.some((each) => each.version === built.version)
if (isNew) {
  const picture = `https://raw.githubusercontent.com/${env('GITHUB_REPOSITORY')}/main/apps/web/public/pwa-512x512.png`
  const source = {
    name: 'Drillgram',
    subtitle: 'Diagrams of software, drawn on one model',
    iconURL: picture,
    website: repository,
    apps: [
      {
        name: 'Drillgram',
        bundleIdentifier: built.bundleIdentifier,
        developerName: 'Drillgram',
        localizedDescription:
          'Opens and edits workspaces kept in Files, without a server or an account. Unsigned: the installer signs it with your own Apple account.',
        iconURL: picture,
        versions,
        // The app asks for nothing beyond what every app may do; AltStore refuses one that does not say so.
        appPermissions: { entitlements: [], privacy: {} },
      },
    ],
    news: [],
  }
  writeFileSync(to, `${JSON.stringify(source, null, 2)}\n`)
  process.stdout.write(`${name}\n`)
}
