// How wide a picture is for its height, as a browser takes it for an `<img>` with one of them given:
// by the size an SVG gives itself, else by its viewBox. The icons of the app say it in their list
// (tech-icons.vite.ts), a workspace's own are read here (#104).

const LENGTH = /^\s*(\d*\.?\d+)(?:px|pt|pc|mm|cm|in|em)?\s*$/

/** The width of an SVG over its height, to thousandths; 1 where it says nothing of use. */
export function svgRatio(svg: string): number {
  const tag = /<svg\b[^>]*>/.exec(svg)?.[0] ?? ''
  const said = (name: string) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`).exec(tag)?.[1]
  const length = (name: string) => Number(LENGTH.exec(said(name) ?? '')?.[1])
  const box = (said('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
  const ratio = [length('width') / length('height'), box[2]! / box[3]!].find((one) => Number.isFinite(one) && one > 0)
  return ratio === undefined ? 1 : Math.round(ratio * 1000) / 1000
}
