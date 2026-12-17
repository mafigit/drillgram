import { inject, provide } from 'vue'
import type { ComputedRef, InjectionKey } from 'vue'
import { customIcon } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { iconUrl } from './useTechIcons'

// Where the picture of an icon on a card is (#104): an icon of the app's is a file it ships; a
// custom one is the workspace's own picture, shown as a `blob:` URL in an `<img>`, where an SVG
// runs no script and loads nothing from outside. One URL per picture, not one per card.

export interface IconPictures {
  /** The URL of an icon's picture; none for a custom icon the workspace does not hold. */
  url(name: string): string | undefined
}

const KEY: InjectionKey<IconPictures> = Symbol('icon pictures')

/** Outside an editor: the app's own icons only. */
const BUILT_IN: IconPictures = { url: (name) => (name.includes(':') ? undefined : iconUrl(name)) }

const urls = new Map<string, string>()

/** A URL of a sanitised picture, one for each picture as long as the page stays. */
export function svgUrl(svg: string): string {
  let url = urls.get(svg)
  if (url === undefined) {
    url = typeof URL.createObjectURL === 'function' ? URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })) : svgDataUrl(svg)
    urls.set(svg, url)
  }
  return url
}

/** A sanitised picture as a `data:` URL, for a file that must stand on its own (the export). Its form is ASCII. */
export const svgDataUrl = (svg: string) => `data:image/svg+xml;base64,${btoa(svg)}`

/** Gives the cards and the key of this editor the pictures of the workspace's custom icons. */
export function provideIconPictures(workspace: ComputedRef<Workspace>): IconPictures {
  const pictures: IconPictures = {
    url(name) {
      if (!name.includes(':')) return iconUrl(name)
      const held = customIcon(workspace.value, name)
      return held && svgUrl(held.svg)
    },
  }
  provide(KEY, pictures)
  return pictures
}

export function useIconPictures(): IconPictures {
  return inject(KEY, BUILT_IN)
}
