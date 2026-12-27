import { EXAMPLES, EXAMPLE_GROUPS } from '@drillgram/model'
import type { Example, ExampleGroup } from '@drillgram/model'
import { previewFrame, previewOfWorkspace } from './previews'
import type { Preview, PreviewFrame } from './previews'

// The catalogue of examples (J90) as its dialog shows it (components/ExampleCatalogue.vue): in sections,
// each example with what it shows, its views, its icons and a small picture. The core has the same list
// for the native apps (packages/core/src/catalogue.rs), held to this one.

export interface CatalogueExample {
  id: string
  name: string
  /** What it shows, in a sentence. */
  about: string
  /** The same in a few words, for a tile on Home (J164). */
  brief: string
  /** The one a change log keeps when it loads it. */
  edition: number
  /** The names of its views of the Overview, the first one first. */
  views: string[]
  /** Some icons of its services, each once: what it is drawn with. */
  icons: string[]
  /** What is written and said of it: its views, its picture for who does not see it, the button that adds it. */
  says: { views: string; preview: string; add: string }
  /** Its Overview, small (J162): what the diagram looks like before it is added; and the part of the plane it is drawn in. */
  preview?: Preview
  frame?: PreviewFrame
}

/** At most this many icons beside a name. */
const MOST_ICONS = 6

function shown({ id, name, about, brief, edition, build, views: viewsOf }: Example): CatalogueExample {
  const ws = build(edition)
  const views = viewsOf(ws)
  const icons = [...new Set(ws.model.objects.flatMap((object) => (object.shape === 'icon' ? (object.icons ?? []) : [])))]
  const preview = previewOfWorkspace(ws)
  return {
    id,
    name,
    about,
    brief,
    edition,
    views,
    icons: icons.slice(0, MOST_ICONS),
    says: { views: `Views: ${views.join(', ')}`, preview: `${name}: its Overview`, add: `Add ${name}` },
    ...(preview && { preview, frame: previewFrame(preview) }),
  }
}

/** The catalogue, a section for each kind of drawing. Builds every example: some milliseconds. */
export function exampleCatalogue(): { group: ExampleGroup; examples: CatalogueExample[] }[] {
  return EXAMPLE_GROUPS.map((group) => ({ group, examples: EXAMPLES.filter((example) => example.group === group).map(shown) }))
}
