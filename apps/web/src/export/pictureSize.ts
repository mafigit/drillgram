// How large a PNG of a diagram is. The server paints them as large (apps/server/internal/paint/size.go): both are held to
// apps/server/internal/paint/testdata/sizes.json.

/** The largest picture every browser can draw: Safari stops at 16.7 million pixels. */
const MOST_PIXELS = 16_000_000
const MOST_SIDE = 16_000
/** What a model sees of a picture: so many pixels a side, and so many patches of so many pixels a side. A larger one is made smaller before it looks. */
const SEEN = { side: 2576, patches: 4784, patch: 28 }

/** How much larger than the diagram the PNG is: twice, for screens with dense pixels, if it fits. */
export function pngScale(width: number, height: number): number {
  return Math.min(2, Math.sqrt(MOST_PIXELS / (width * height)), MOST_SIDE / width, MOST_SIDE / height)
}

export interface PictureSize {
  width: number
  height: number
  scale: number
}

/** The size of a picture in pixels: as large as the app exports it, or no larger than a model sees. */
export function pictureSize(width: number, height: number, size: 'model' | 'full'): PictureSize {
  const at = (scale: number): PictureSize => ({ width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scale })
  let picture = at(pngScale(width, height))
  if (size === 'full') return picture
  picture = at(Math.min(picture.scale, SEEN.side / Math.max(width, height)))
  for (;;) {
    const patches = Math.ceil(picture.width / SEEN.patch) * Math.ceil(picture.height / SEEN.patch)
    if (patches <= SEEN.patches) return picture
    picture = at(picture.scale * Math.min(0.998, Math.sqrt(SEEN.patches / patches)))
  }
}
