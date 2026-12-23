// How the picture of a view (src/scene/picture.ts) is known to look otherwise than Vue Flow's
// canvas, each by name (#105): compare-canvases.mjs fails on a difference none of these names, and
// on a name nothing differs by any longer: then it is taken out here. All of them are of the
// picture; the canvas that paints it draws it as it is.
// What is to mend it is said first: the `picture` (scene/picture.ts and the core), the `painter`
// (DisplayCanvas.vue), or `none` where it is no difference to who looks at it.
//
// A difference is a word (`moved` by "x y" px, `size`, `weight`, `slant`, `colour`, `only today`: on
// Vue Flow alone, `only painted`) or what is `painted` otherwise: how many pixels, how
// much the most of them (of 255), and whose: the kind of piece (`of`), its `part`, SVG's `tag`, the
// card's shape (`look`), on the `ground` of it or at its edge. A name with 'dark' at its end is of
// the dark alone.

const painted = (one) => one.what === 'painted'
/** Moved by so much at the most. */
const moved = (one, across, down) => one.what === 'moved' && one.by.split(' ').every((by, at) => Math.abs(by) <= [across, down][at])
const is = (one, of, ...parts) => one.of === of && (parts.length === 0 || parts.includes(one.part))
const inView = (one, name) => one.view.includes(name)

const shifted = (one, across, down) => one.what === 'moved' && one.by.split(' ').every((by, at) => Math.abs(by - [across, down][at]) <= 0.5)
const text = (one) => !painted(one)
/** On the ground of a card, or at the edge of it. */
const ground = (one) => painted(one) && is(one, 'card', '') && one.tag === 'rect' && one.ground
const edge = (one) => painted(one) && is(one, 'card', '') && one.tag === 'rect' && !one.ground
const inOne = (one, ...names) => names.some((name) => inView(one, name))

export const KNOWN = [
  // Words, in the picture.
  ['picture', 'A card\'s name stands 1 px lower', (one) => (is(one, 'card', 'title') && (shifted(one, 0, 1) || shifted(one, 0, 1.4))) || (ground(one) && one.pixels <= 13 && one.most <= 13)],
  ['picture', 'The name of a code element stands 12 to 13 px further left, its badge as far right, its icon wider: a logo keeps no proportions', (one) => (is(one, 'card', 'title') && (shifted(one, -13, 1) || shifted(one, -11.6, 1))) || (is(one, 'card', 'icon') && (shifted(one, 13, 0.5) || shifted(one, 11.6, 0.5))) || (ground(one) && one.pixels <= 160 && inOne(one, 'change-kind', 'the kind of each', 'texts cut short', 'what was gathered', 'icons nobody has'))],
  ['picture', 'What is underlined has the line nearer to it, and thicker', (one) => ground(one) && one.pixels <= 130 && inOne(one, 'uml-tests-communication', 'links in Markdown')],
  ['picture', 'A stereotype stands over the name today, under it in the picture', (one) => (is(one, 'card', 'title') && shifted(one, 0, -11)) || (is(one, 'card', 'keywords') && moved(one, 1.5, 8.5))],
  ['picture', 'A name, a type or a row that has not room enough is broken and cut elsewhere', (one) => text(one) && ((inView(one, 'texts cut short') && ['card', 'group', ''].includes(one.of)) || is(one, 'card', 'instances') || (is(one, 'card', 'type') && shifted(one, 1, 0)) || (['sysml-tests-views', 'inside-AmazonWebServices', 'the kind of each', 'what was gathered', 'containers on an'].some((name) => inView(one, name)) && (one.what.startsWith('only') || is(one, 'card', 'title', 'type'))))],
  ['picture', 'A note cut short shows a line more than today, and does not say its kind', (one) => (is(one, 'note', 'text') && one.what === 'only painted' && inView(one, 'texts cut short')) || (inView(one, 'namesOfObjects') && one.what === 'only today' && one.by === '10 px')],
  ['picture', 'A start node of an activity has its name painted on it', (one) => inView(one, 'uml-tests-activity') && is(one, 'card', 'title') && one.what === 'only painted'],
  ['picture', 'A port\'s name, a line\'s ends and a message stand 1 px lower, a port\'s name 1 px nearer', (one) => (is(one, 'line', 'source', 'target') || is(one, 'message', 'label') || is(one, 'port', 'title')) && moved(one, 1.5, 2.1)],
  ['picture', 'The name of a group stands 1 px lower, its type too', (one) => is(one, 'group', 'title', 'type') && moved(one, 0.6, 1.4)],
  ['picture', 'The names of a card\'s interfaces are paler and 1 px further left', (one) => one.part === 'interfaces' && (one.what === 'colour' || moved(one, 1.1, 0.5))],
  ['picture', '"No columns yet" stands 3 px further left, a text under it 16 px higher; "from …" 1 px lower', (one) => (inView(one, 'tables:') && (is(one, 'card', 'compartment') || (is(one, 'card', 'text') && one.what === 'moved'))) || (one.part === 'origin' && moved(one, 0.5, 1))],
  ['picture', 'The words of a sequence and a timing diagram stand up to 3 px off, a level 12', (one) => ['fragment', 'axis', 'constraint', 'timeline'].includes(one.of) && moved(one, 12.5, 3.5)],
  ['picture', 'A card kept as drawn has its lines of text further apart and in its own colour, its type 9 px further left', (one) => inView(one, 'cards kept as drawn') && one.of === 'card' && (painted(one) || one.what === 'colour' || moved(one, 36, 40))],
  ['picture', 'Text too long for a class or a table is cut off at its end, where today it runs out of it; a table and a block of code in it stand 1 px higher', (one) => (inView(one, 'tables:') && one.what === 'only today') || (inView(one, 'Markdown as it is') && ground(one)) || (inView(one, 'Markdown') && text(one) && (one.what === 'only today' || is(one, 'card', 'text', 'title') || is(one, 'note', 'text')))],

  // What is painted, in the picture.
  ['picture', 'A line from a card to itself is not there', (one) => painted(one) && (one.of === 'nothing' || edge(one)) && one.most > 135 && one.most < 148 && inOne(one, 'namesOfObjects', 'sysml-tests-workspace', 'uml-tests-workspace', 'flows view-1')],
  ['picture', 'The ground of a container and of a group in a group is darker', (one) => painted(one) && ((is(one, 'card') && one.container) || (edge(one) && one.most <= 15 && inOne(one, 'namesOfObjects', 'containers on an')) || (ground(one) && one.most <= 6 && inView(one, 'namesOfObjects')))],
  ['picture', 'In the dark: the edge of a card, seen through, has the card\'s ground under half of it, not all', (one) => one.dark && edge(one) && one.most > 62, 'dark'],
  ['picture', 'In the dark: the ground of what is external is darker, and a logo has no white behind it', (one) => one.dark && ground(one) && inOne(one, 'the kind of each', 'icons nobody has'), 'dark'],
  ['picture', 'The dashes of a frame begin elsewhere; a partition is rounded', (one) => painted(one) && ['frame', 'enclosing', 'group'].includes(one.of) && one.part === ''],
  ['picture', 'The ground under a group\'s name is 1 px larger', (one) => painted(one) && is(one, 'group', 'title')],
  ['picture', 'The magnifier, the sign of a kind, an icon and the figure of a person are up to 1 px larger: the page rounds them to whole pixels', (one) => painted(one) && ['open', 'kind', 'icon', 'figure', 'inside'].includes(one.part)],
  ['picture', 'The outline of a device, a folder, a final state and an interaction\'s frame are thicker, square or paler; a fork is longer', (one) => painted(one) && ((is(one, 'card', '') && one.tag === 'path') || (inView(one, 'uml-tests-hints') && (edge(one) || ground(one))))],
  ['picture', 'The line of a compartment stands half a pixel off', (one) => painted(one) && ((is(one, 'card', 'compartment', '') && one.tag === 'line') || (one.look === 'table' && one.part === ''))],
  ['picture', 'The balls and sockets of interfaces stand 1 px off', (one) => painted(one) && (one.part === 'interfaces' || one.part === 'joint')],
  ['picture', 'Lines, their marks and the ends of messages stand up to 1 px off, an arrowhead at the frame is smaller', (one) => painted(one) && (['line', 'frameLine', 'message', 'lifeline', 'destroyed'].includes(one.of) || (one.of === 'nothing' && one.pixels <= 43 && inOne(one, 'inside-OnlineShop', 'inside a system')))],
  ['picture', 'A note\'s pin has no sign in it; its line to the card is darker', (one) => painted(one) && (one.of === 'tether' || is(one, 'note', 'pin'))],
  ['picture', 'The ground of a note is 1 px larger, and its shadow with it', (one) => painted(one) && (is(one, 'note', '') || (one.of === 'nothing' && one.most <= 17))],
  ['picture', 'A port\'s square stands half a pixel off', (one) => painted(one) && is(one, 'port', '')],
  ['picture', 'Fragments, activations and timelines are drawn thicker and darker', (one) => painted(one) && ['fragment', 'activation', 'timeline', 'constraint', 'stateChange', 'axis'].includes(one.of)],
  ['picture', 'The bullets, boxes to tick and quotes of Markdown stand up to 1 px off', (one) => painted(one) && one.part === 'text'],

  // In the canvas that paints it.
  ['painter', 'The edge of a card\'s shadow is painted in steps', (one) => edge(one) && one.most <= 8],
  ['painter', '"Nothing inside … yet" and "Convert to Drillgram shape" are the page\'s own, which it does not have yet', (one) => (painted(one) && one.of === 'nothing' && ['cards kept as drawn', 'inside-Box4'].some((name) => inView(one, name))) || (one.what === 'only today' && (one.by === '14 px' || (inView(one, 'cards kept as drawn') && one.by === '11 px')))],

  // Not a difference: a corner of HTML's border and one of an SVG's stroke are the same arc, but not
  // the same shade at each pixel.
  ['none', 'The round corners of a card are other shades of its edge', (one) => edge(one) && (one.most <= 62 || (one.most <= 218 && inView(one, 'icons nobody has')))],
  // Not a difference: the page writes them by its styles, where no word is to be found.
  ['none', 'The numbers of a list and the guillemets of a type are words in the picture alone', (one) => one.what === 'only painted' && (one.part === 'text' ? /^(\d+|\.)$/.test(one.text) : /^[«»]$/.test(one.text))],
]

/** The differences no name is for, and the names nothing differs by; each difference counts for the first name it fits. */
export function sorted(differences, dark = false) {
  const by = new Map(KNOWN.map(([, name]) => [name, []]))
  const unknown = []
  for (const one of differences) {
    const known = KNOWN.find(([, , fits]) => fits({ ...one, dark }))
    if (known) by.get(known[1]).push(one)
    else unknown.push(one)
  }
  return { by, unknown, gone: KNOWN.filter(([, name, , only]) => by.get(name).length === 0 && (dark || only !== 'dark')).map(([, name]) => name) }
}
