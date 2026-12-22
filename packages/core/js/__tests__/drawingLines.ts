// What the reference's readers of drawings can say: every line of the reports of Excalidraw's and
// draw.io's import and the words of every refusal, of the XML under draw.io's and of a PNG's too,
// for the ledger at the end of imports.drawings.spec.ts, with texts that make them say what the
// seeded ones come to seldom.

/** One and more of a thing a report counts. */
const both = (one: string, many: string, after = ''): string[] => [`# ${one}${after}`, `# ${many}${after}`]

/** Every line of a report, one and more, as `shapeOf` of the spec has it. */
export const LINES: Record<'excalidraw' | 'drawio', string[]> = {
  excalidraw: [
    ...both('free drawing', 'free drawings'),
    ...both('image', 'images'),
    ...both('embed', 'embeds'),
    ...both('arrow or line that joins no two shapes', 'arrows or lines that join no two shapes'),
    ...both('empty frame', 'empty frames'),
    ...both('element of a kind Drillgram does not read', 'elements of a kind Drillgram does not read'),
    ...both('outline colour', 'outline colours'),
    ...both('dashed outline', 'dashed outlines'),
    ...both('text colour', 'text colours'),
    ...both('rotated shape', 'rotated shapes'),
    ...both('arrow to a frame', 'arrows to a frame', ' (kept as drawn: a frame takes no connection)'),
  ],
  drawio: [
    ...both('other page', 'other pages', ' ("…")'),
    ...both('edge that joins nothing', 'edges that join nothing'),
    ...both('empty container', 'empty containers'),
    ...both('line without an arrowhead', 'lines without an arrowhead', ', drawn with one'),
    ...both('outline colour', 'outline colours'),
    ...both('dashed outline', 'dashed outlines'),
    ...both('text colour', 'text colours'),
    ...both('rotated shape', 'rotated shapes'),
    ...both('gradient', 'gradients'),
    ...both('picture given by address', 'pictures given by address'),
    ...both('edge to a container', 'edges to a container', ' (kept as drawn: a frame takes no connection)'),
  ],
}

const UNPACK = 'This packed draw.io page cannot be unpacked. Open it in draw.io and save it again, or turn "…" off in its File > Properties.'
/** The words of every refusal of a kind, or of a parser's a part that tells it. */
export const REFUSALS: Record<'excalidraw' | 'drawio' | 'png' | 'xml', string[]> = {
  excalidraw: [
    'This is no Excalidraw drawing. Open a .excalidraw file, or copy elements in Excalidraw and paste them here.',
    'This drawing of Excalidraw for Obsidian cannot be unpacked. Open it in Obsidian and save it again, or export it as a .excalidraw file.',
    'This drawing has nothing Drillgram takes: rectangles, ellipses, diamonds, sticky notes, texts and the arrows between them.',
  ],
  drawio: [
    'This is no draw.io diagram. Open a .drawio file, or copy shapes in draw.io and paste them here.',
    UNPACK,
    'This draw.io page has nothing Drillgram takes: shapes, texts, images and the edges between them.',
  ],
  png: [
    'This is no PNG. Open a .drawio.png that draw.io saved, or the .drawio file.',
    'This PNG holds no draw.io diagram. In draw.io, export it as PNG with "…" ticked, or open the .drawio file.',
    'This PNG is cut short: it holds no whole draw.io diagram. Save it from draw.io again, or open the .drawio file.',
    'The draw.io diagram in this PNG cannot be read. Save it from draw.io again, or open the .drawio file.',
    UNPACK,
  ],
  xml: [
    'This is a web page (HTML), not the file',
    'its entities make more than 10,000,000 characters',
    'is outside the file (',
    'refers to itself',
    'holds markup',
    'refers to no character',
    'not one root element',
    // The check for well-formedness.
    'Start tag expected.',
    'Unclosed tag ',
    " found.",
    'XML declaration allowed only at the start of the document.',
    'Multiple possible root nodes found.',
    'Extra text at the end',
    "char '&' is not expected.",
    ' is not expected.',
    "Invalid space after '<'.",
    ' is an invalid name.',
    ' have open quote.',
    " doesn't have proper closing.",
    " can't have attributes or invalid starting.",
    ' has not been opened.',
    'Expected closing tag ',
    ' has no space in starting.',
    ' is without value.',
    'boolean attribute ',
    ' is repeated.',
    // The parser, for what the check lets pass.
    'Pi Tag is not closed.',
    'CDATA is not closed.',
    'readTagExp returned undefined at position ',
    'could cause prototype pollution',
    'Invalid Tag instead of DOCTYPE',
    'Invalid DOCTYPE',
    'Unclosed DOCTYPE',
    'Multiple DOCTYPE declarations found.',
    'Maximum nested tags exceeded',
  ],
}

const laughs = Array.from({ length: 30 }, (_, n) => `<!ENTITY e${n + 1} "&e${n};&e${n};">`).join('')
/** XML that is refused in words the seeded texts come to seldom or never. */
export const SELDOM_XML = [
  `<!DOCTYPE a [<!ENTITY e0 "ha">${laughs}]><a>&e30;</a>`,
  `${'<a>'.repeat(102)}${'</a>'.repeat(102)}`,
  `${'<a>'.repeat(101)}${'</a>'.repeat(101)}`,
  '<a><!DOCTYPE a><!DOCTYPE b></a>',
  '<a><!DOCTYPE a <b>></a>',
  '<a><!DOCTYPE a "></a>',
  '<a><!DATA></a>',
  '<a/><?pi "?>',
  '<a><![x]></a>',
  // An entity's text may hold any character but its quote.
  `<!DOCTYPE a [<!ENTITY b "~'<>">]><a>&b;</a>`,
  `<!DOCTYPE a [<!ENTITY b SYSTEM "~'">]><a>&b;</a>`,
  `<!DOCTYPE a [<!ENTITY b PUBLIC '~' '~"'>]><a>&b;</a>`,
  `<!DOCTYPE a [<!ENTITY c '~"'><!ENTITY d "~">]><a>&c;&d;</a>`,
  // Cut after each character of what may stand in a document, in it and after it.
  ...['<!-- x -->', '<![CDATA[x]]>', '<!DOCTYPE a [<!ENTITY b "c">]>', '<?pi x="1"?>', '<b c="d"/>', '</a>'].flatMap((part) => Array.from(part, (_, n) => part.slice(0, n + 1)).flatMap((cut) => [`<a>${cut}`, `<a/>${cut}`, `<a>${cut}</a>`])),
]

const vertex = (id: string, value: string, style: string, parent = '1') => `<mxCell id="${id}" value="${value}" style="${style}" vertex="1" parent="${parent}"><mxGeometry x="10" y="10" width="40" height="30" as="geometry"/></mxCell>`
/** Pages of draw.io's that say what the seeded ones come to seldom. */
export const SELDOM_DRAWIO = [
  // Two containers round nothing that comes in.
  `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${vertex('a', 'A', '')}${vertex('f', 'F', 'swimlane')}${vertex('t', '', 'text', 'f')}${vertex('g', 'G', 'swimlane')}${vertex('u', '', 'text', 'g')}</root></mxGraphModel>`,
]
