import { ref } from 'vue'
import type { Ref } from 'vue'

/**
 * How the canvas is previewed (#51): in full colour, in greyscale, or as a reader with one of the
 * common colour-vision deficiencies sees it. A check that colour is not the only signal of a
 * diagram (the C4 course's module on notation). A setting of this browser, as the theme is: never
 * a change of the workspace, nor of what the export draws.
 */
export type ColourPreview = 'none' | 'greyscale' | 'protanopia' | 'deuteranopia' | 'tritanopia'

/** The previews, as the menu of the theme lists them. */
export const COLOUR_PREVIEWS: { id: ColourPreview; name: string; said: string }[] = [
  { id: 'none', name: 'Full colour', said: '' },
  { id: 'greyscale', name: 'Greyscale', said: 'in greyscale' },
  { id: 'protanopia', name: 'Red-blind (protanopia)', said: 'as red-blind readers see it' },
  { id: 'deuteranopia', name: 'Green-blind (deuteranopia)', said: 'as green-blind readers see it' },
  { id: 'tritanopia', name: 'Blue-blind (tritanopia)', said: 'as blue-blind readers see it' },
]

export const COLOUR_PREVIEW_KEY = 'drillgram.colourPreview'

/**
 * The colours a reader with a full deficiency sees, as a matrix over red, green and blue (rows:
 * the colour seen, columns: the colour shown), after Machado, Oliveira and Fernandes, "A
 * Physiologically-based Model for Simulation of Color Vision Deficiency" (IEEE TVCG 15(6), 2009),
 * severity 1. Each row sums to 1, so white stays white and every grey stays itself. Drawn by an
 * SVG filter of the canvas (`feColorMatrix`, ColourVisionFilters.vue).
 */
export const COLOUR_VISION_MATRICES: Record<Exclude<ColourPreview, 'none' | 'greyscale'>, readonly (readonly [number, number, number])[]> = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
}

// One choice for the whole page: the header's menu sets it, and whoever else asks sees it.
const chosen = ref<ColourPreview>('none')

/**
 * The preview of the canvas: the stored choice, else full colour. It is an attribute on `<html>`,
 * `data-colour-preview`, which `assets/main.css` turns into a filter of the canvas alone.
 */
export function useColourPreview(): { preview: Ref<ColourPreview>; set: (preview: ColourPreview) => void } {
  chosen.value = stored()
  apply(chosen.value)

  function set(preview: ColourPreview) {
    chosen.value = preview
    try {
      if (preview === 'none') window.localStorage.removeItem(COLOUR_PREVIEW_KEY)
      else window.localStorage.setItem(COLOUR_PREVIEW_KEY, preview)
    } catch {
      // A browser that keeps nothing (a private window): the preview holds until the page goes.
    }
    apply(preview)
  }

  return { preview: chosen, set }
}

function stored(): ColourPreview {
  try {
    const value = window.localStorage.getItem(COLOUR_PREVIEW_KEY)
    return COLOUR_PREVIEWS.find((preview) => preview.id === value)?.id ?? 'none'
  } catch {
    return 'none'
  }
}

function apply(preview: ColourPreview) {
  if (preview === 'none') delete document.documentElement.dataset.colourPreview
  else document.documentElement.dataset.colourPreview = preview
}
