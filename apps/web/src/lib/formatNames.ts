/** What the import calls the formats it reads: their readers, which have the same names, come later (otherFormats.ts). */
export const FORMAT_NAMES = {
  mermaid: { id: 'mermaid', name: 'Mermaid' },
  d2: { id: 'd2', name: 'D2' },
  // J187: read by its own import, off the main thread; the export writes it too.
  plantuml: { id: 'plantuml', name: 'PlantUML' },
  compose: { id: 'compose', name: 'Docker Compose' },
  excalidraw: { id: 'excalidraw', name: 'Excalidraw' },
  drawio: { id: 'drawio', name: 'draw.io' },
  xmi: { id: 'xmi', name: 'XMI' },
  // J141: read in a worker of its own.
  sysml: { id: 'sysml', name: 'SysML v2' },
} as const
