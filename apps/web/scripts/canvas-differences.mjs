// How the picture of a view (src/scene/picture.ts) is known to look otherwise than Vue Flow's
// canvas, each by name (#105): compare-canvases.mjs fails on a difference none of these names, and
// on a name nothing differs by any longer: then it is taken out here. Most are of the
// picture; the canvas that paints it draws it as it is.
// What is to mend it is said first: the `picture` (scene/picture.ts and the core), the `painter`
// (DisplayCanvas.vue), or `none` where it is no difference to who looks at it.
//
// A difference is a word (`moved` by "x y" px, `size`, `weight`, `slant`, `colour`, `only today`: on
// Vue Flow alone, `only painted`) or what is `painted` otherwise: how many pixels, how
// much the most of them (of 255), and whose: the kind of piece (`of`), its `part`, SVG's `tag`, the
// card's shape (`look`), on the `ground` of it or at its edge; or what a screen reader finds,
// `heard` otherwise or `heard in another order`: of which `thing`, what it `was` and `is`. A name
// with 'dark' at its end is of the dark alone.
//
// What no picture shows: the browser's find meets a word twice, once painted and once in what a screen
// reader reads (CanvasThings.vue): all a card says, a line's label, an opened box's frame; not the name
// of a group. `user-select` does not take a word out of a find. `inert` on the painting does in
// Chromium, not in WebKit, and then what is found is lit on words nobody sees. `content-visibility:
// hidden` on the read words takes them from the screen reader too. Words written by CSS (`content:
// attr()`) are read and not found, but a link's text cannot be, and a test would not find them on their
// card either.

const painted = (one) => one.what === 'painted'
/** Moved by so much at the most. */
const moved = (one, across, down) => one.what === 'moved' && one.by.split(' ').every((by, at) => Math.abs(by) <= [across, down][at])
const is = (one, of, ...parts) => one.of === of && (parts.length === 0 || parts.includes(one.part))
const heard = (one, what) => one.what === 'heard' && one.thing.endsWith(`: ${what}`)
const inView = (one, name) => one.view.includes(name)

const shifted = (one, across, down) => one.what === 'moved' && one.by.split(' ').every((by, at) => Math.abs(by - [across, down][at]) <= 0.5)
const text = (one) => !painted(one)
/** On the ground of a card, or at the edge of it. */
const ground = (one) => painted(one) && is(one, 'card', '') && one.tag === 'rect' && one.ground
const edge = (one) => painted(one) && is(one, 'card', '') && one.tag === 'rect' && !one.ground
const inOne = (one, ...names) => names.some((name) => inView(one, name))
/** What is said, whatever comes first. */
const signs = (said) => [...said.replace(/[«» ]/g, '')].sort().join('')

export const KNOWN = [
  // Words, in the picture.
  ['picture', 'A card\'s name stands 1 px lower', (one) => (is(one, 'card', 'title') && (shifted(one, 0, 1) || shifted(one, 0, 1.4))) || (ground(one) && one.pixels <= 13 && one.most <= 13)],
  ['picture', 'The name of a code element stands 12 to 13 px further left, its badge as far right, its icon wider: a logo keeps no proportions', (one) => (is(one, 'card', 'title') && (shifted(one, -13, 1) || shifted(one, -11.6, 1))) || (is(one, 'card', 'icon') && (shifted(one, 13, 0.5) || shifted(one, 11.6, 0.5))) || (ground(one) && one.pixels <= 160 && inOne(one, 'change-kind', 'the kind of each', 'texts cut short', 'what was gathered', 'icons nobody has'))],
  ['picture', 'In the dark: a wide logo of a code element is 2 px wider, so what is beside it stands up to 2 px off, and a name with hardly room enough is broken elsewhere', (one) => one.dark && ((is(one, 'card', 'title', 'icon') && (moved(one, 2, 0.5) || (one.what === 'moved' && inView(one, 'names longer')))) || (edge(one) && one.most > 218 && inOne(one, 'names longer', 'icons nobody has', 'grounds and borders'))), 'dark'],
  ['picture', 'The logo of a table whose name is too long for it stands 10 px further right, and the magnifier over it', (one) => painted(one) && inView(one, 'names longer') && ground(one) && one.pixels <= 800],
  ['picture', 'A stereotype stands over the name today, under it in the picture', (one) => (is(one, 'card', 'title') && shifted(one, 0, -11)) || (is(one, 'card', 'keywords') && moved(one, 1.5, 8.5))],
  ['picture', 'Beside a kind over it a stereotype is 1 px larger, and what is under it 1 px higher', (one) => inView(one, 'names longer than') && ((is(one, 'card', 'keywords') && one.what === 'size') || (is(one, 'card', 'title', 'icon') && moved(one, 0.6, 1.3)))],
  ['picture', 'What is wider or lower than its card is cut off at its edge, where today it runs out of it: a stereotype on a folder, a row, a word broken over lines; a logo in a table stands 5 px further right', (one) => (inView(one, 'names longer than') && (one.what.startsWith('only') || ground(one) || edge(one))) || (inView(one, 'boxes in the outline') && (one.what === 'only today' || (is(one, 'card', 'keywords') && moved(one, 58, 0.5))))],
  ['picture', 'A name, a type or a row that has not room enough is broken and cut elsewhere', (one) => text(one) && ((inView(one, 'texts cut short') && ['card', 'group', ''].includes(one.of)) || is(one, 'card', 'instances') || (is(one, 'card', 'type') && shifted(one, 1, 0)) || (['sysml-tests-views', 'inside-AmazonWebServices', 'the kind of each', 'what was gathered', 'containers on an', 'boxes in the outline'].some((name) => inView(one, name)) && (one.what.startsWith('only') || is(one, 'card', 'title', 'type'))))],
  ['picture', 'A note cut short shows a line more than today, and does not say its kind', (one) => (is(one, 'note', 'text') && one.what === 'only painted' && inView(one, 'texts cut short')) || (inView(one, 'namesOfObjects') && one.what === 'only today' && one.by === '10 px')],
  ['picture', 'The name of a start node of an activity stands 3 px further left', (one) => inView(one, 'uml-tests-activity') && is(one, 'card', 'title') && shifted(one, -3, 0)],
  ['picture', 'A port\'s name, a line\'s ends and a message stand 1 px lower, a port\'s name 1 px nearer', (one) => (is(one, 'line', 'source', 'target') || is(one, 'message', 'label') || is(one, 'port', 'title')) && moved(one, 1.5, 2.1)],
  ['picture', 'The names of a card\'s interfaces are paler and 1 px further left', (one) => one.part === 'interfaces' && (one.what === 'colour' || moved(one, 1.1, 0.5))],
  ['picture', '"No columns yet" stands 3 px further left, a text under it 16 px higher; "from …" 1 px lower', (one) => (inView(one, 'tables:') && (is(one, 'card', 'compartment') || (is(one, 'card', 'text') && one.what === 'moved'))) || (one.part === 'origin' && moved(one, 0.5, 1))],
  ['picture', 'The words of a sequence and a timing diagram stand up to 3 px off, a level 12', (one) => ['fragment', 'axis', 'constraint', 'timeline'].includes(one.of) && moved(one, 12.5, 3.5)],
  ['picture', 'A card kept as drawn has its lines of text further apart and in its own colour, its type 9 px further left', (one) => inView(one, 'cards kept as drawn') && one.of === 'card' && (painted(one) || one.what === 'colour' || moved(one, 36, 40))],
  ['picture', 'Text too long for a class or a table is cut off at its end, where today it runs out of it; a table and a block of code in it stand 1 px higher', (one) => (inOne(one, 'tables:', 'names longer') && one.what === 'only today') || (inView(one, 'Markdown as it is') && ground(one)) || (inView(one, 'Markdown') && text(one) && (one.what === 'only today' || is(one, 'card', 'text', 'title') || is(one, 'note', 'text')))],

  // What is painted, in the picture.
  ['picture', 'The dashes of a frame begin elsewhere; a partition is rounded', (one) => painted(one) && ['frame', 'enclosing', 'group'].includes(one.of) && one.part === ''],
  ['picture', 'The ground under a group\'s name is 1 px larger', (one) => painted(one) && is(one, 'group', 'title')],
  ['picture', 'The magnifier, the sign of a kind, an icon and the figure of a person are up to 1 px larger: the page rounds them to whole pixels', (one) => painted(one) && ['open', 'kind', 'icon', 'figure', 'inside'].includes(one.part)],
  ['picture', 'The outline of a device, a folder and a final state is up to 1 px off, a fork longer; the tag of an interaction\'s frame is smaller, its corner a line', (one) => painted(one) && ((is(one, 'card', '') && one.tag === 'path') || (inOne(one, 'uml-tests-hints', 'grounds and borders') && (edge(one) || ground(one)) && one.most > 62 && one.pixels <= 200))],
  ['picture', 'The line of a compartment stands half a pixel off', (one) => painted(one) && ((is(one, 'card', 'compartment', '') && one.tag === 'line') || (one.look === 'table' && one.part === ''))],
  ['picture', 'The balls and sockets of interfaces stand 1 px off', (one) => painted(one) && (one.part === 'interfaces' || one.part === 'joint')],
  ['picture', 'Lines, their marks and the ends of messages stand up to 1 px off, an arrowhead at the frame is smaller', (one) => painted(one) && (['line', 'frameLine', 'message', 'lifeline', 'destroyed'].includes(one.of) || (one.of === 'nothing' && one.pixels <= 43 && inOne(one, 'inside-OnlineShop', 'inside a system', 'flows view-1')))],
  ['picture', 'A note\'s pin has no sign in it; its line to the card is darker', (one) => painted(one) && (one.of === 'tether' || is(one, 'note', 'pin'))],
  ['none', 'The right and the lower side of a note stand up to half a pixel off, as the page rounds the room of its outline; the shade of its shadow is off by a hundredth', (one) => painted(one) && (is(one, 'note', '') || (one.of === 'nothing' && one.most <= 17))],
  ['picture', 'A port\'s square stands half a pixel off', (one) => painted(one) && is(one, 'port', '')],
  ['picture', 'The name of a port has a light ground behind it today', (one) => ground(one) && one.container && inView(one, 'sysml-tests-inherited')],
  ['picture', 'Fragments, activations and timelines are drawn thicker and darker', (one) => painted(one) && ['fragment', 'activation', 'timeline', 'constraint', 'stateChange', 'axis'].includes(one.of)],
  ['picture', 'The bullets, boxes to tick and quotes of Markdown stand up to 1 px off', (one) => painted(one) && one.part === 'text'],

  // In the canvas that paints it.
  ['painter', 'The line under a link stands 1 px nearer to it: Chromium takes no offset for it in an SVG', (one) => ground(one) && one.pixels <= 130 && inView(one, 'links in Markdown')],
  ['painter', '"Nothing inside … yet" and "Convert to Drillgram shape" are the page\'s own, which it does not have yet', (one) => (painted(one) && one.of === 'nothing' && ['cards kept as drawn', 'inside-Box4'].some((name) => inView(one, name))) || (one.what === 'only today' && (one.by === '14 px' || (inView(one, 'cards kept as drawn') && one.by === '11 px')))],

  // Not a difference: a corner of HTML's border and one of an SVG's stroke are the same arc, but not
  // the same shade at each pixel.
  ['none', 'The round corners of a card are other shades of its edge, the more the darker what is behind it or on it; its shadow is one shade', (one) => edge(one) && (one.most <= 62 || (one.most <= 218 && inOne(one, 'icons nobody has', 'groups in a colour', 'grounds and borders', 'names longer')))],
  // Not a difference: the page writes them by its styles, where no word is to be found.
  // Not a difference: a word broken over lines is one word in the page, a run on each line in the picture.
  ['none', 'A word too long for a line is a run on each in the picture', (one) => one.what === 'only painted' && one.part === 'title' && inView(one, 'names longer')],
  ['none', 'The numbers of a list and the guillemets of a type are words in the picture alone', (one) => one.what === 'only painted' && (one.part === 'text' ? /^(\d+|\.)$/.test(one.text) : /^[«»]$/.test(one.text))],

  // What a screen reader finds.
  ['picture', 'The words of a card are read as they are painted: a stereotype under the name, a table\'s kind before its columns', (one) => one.what === 'heard in another order'],
  ['picture', 'A code element says its kind first, as a keyword', (one) => heard(one, 'says') && /«(Go ?struct|Java ?(class|interface))»/.test(one.is) && signs(one.is) === signs(one.was)],
  ['picture', 'A note does not say its kind', (one) => heard(one, 'says') && one.was === `${one.is}Softwaresystem`],
  ['picture', 'A control node says its name in words too, not as its label alone', (one) => heard(one, 'says') && one.was === '' && one.thing === `card ${one.is}: says`],
  ['picture', 'Rows a card has no room for at all are not in its picture', (one) => (heard(one, 'list Columns') || heard(one, 'list Operations')) && one.is === ''],
  ['painter', '"Convert to Drillgram shape" is the page\'s own, which it does not have yet', (one) => heard(one, 'button') && one.was === `Convert to Drillgram shape / ${one.is}`],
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
