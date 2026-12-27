import { EXAMPLES, EXAMPLE_GROUPS } from '@drillgram/model'
import { describe, expect, it } from 'vitest'
import { exampleCatalogue } from '../exampleCatalogue'
import { previewFrame, previewOfWorkspace } from '../previews'

describe('the catalogue of examples as it is shown (J90)', () => {
  it('has every example once, in its section and in the order of the catalogue', () => {
    const shown = exampleCatalogue()
    expect(shown.map(({ group }) => group)).toEqual([...EXAMPLE_GROUPS])
    expect(shown.flatMap(({ examples }) => examples.map(({ id }) => id))).toEqual(EXAMPLES.map(({ id }) => id))
  })

  it('says of an example what it shows, its views, its icons and what is written and said beside them', () => {
    const gke = exampleCatalogue().flatMap(({ examples }) => examples).find(({ id }) => id === 'gcp-gke')!
    const example = EXAMPLES.find(({ id }) => id === 'gcp-gke')!
    expect(gke).toMatchObject({ name: 'Microservices on GKE', about: example.about, brief: 'Services in a GKE cluster, with Pub/Sub', edition: 1 })
    expect(gke.views[0]).toBe('Structure')
    expect(gke.icons).toHaveLength(6)
    expect(new Set(gke.icons).size).toBe(6)
    expect(gke.says).toEqual({ views: `Views: ${gke.views.join(', ')}`, preview: 'Microservices on GKE: its Overview', add: 'Add Microservices on GKE' })
    expect(gke.preview).toEqual(previewOfWorkspace(example.build(1)))
    expect(gke.frame).toEqual(previewFrame(gke.preview!))
  })
})

describe('the frame a small picture is drawn in (J160)', () => {
  it('leaves a tenth of the larger side around the cards', () => {
    expect(previewFrame({ width: 3000, height: 1000, boxes: [], lines: [] })).toEqual({ x: -300, y: -300, width: 3600, height: 1600 })
  })

  it('blows a diagram of a few cards not up: it stands in the middle of a small diagram’s frame', () => {
    expect(previewFrame({ width: 200, height: 100, boxes: [], lines: [] })).toEqual({ x: -800, y: -260, width: 1800, height: 620 })
  })
})
