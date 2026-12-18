// The front matter a Mermaid diagram may start with (mermaid.js.org/config/configuration.html,
// "Frontmatter config"): YAML between two lines of `---`, before the diagram's first word. Its
// `title` is the diagram's; anything else it says (`config`, `displayMode`) sets how Mermaid draws.

export interface MermaidFrontMatter {
  /** The text with the front matter's lines left empty: the diagram's lines keep their numbers. */
  body: string
  title?: string
  /** Whether it says anything besides the title. */
  settings: boolean
}

/** The front matter of a Mermaid text, where it has one; the text as it is otherwise. */
export function mermaidFrontMatter(text: string): MermaidFrontMatter {
  const lines = text.split('\n')
  // It comes first, after empty lines and a Markdown fence.
  const start = lines.findIndex((line) => line.trim() !== '' && !line.trim().startsWith('```'))
  if (start < 0 || lines[start]!.trim() !== '---') return { body: text, settings: false }
  const end = lines.findIndex((line, at) => at > start && line.trim() === '---')
  if (end < 0) return { body: text, settings: false }
  let title: string | undefined
  let settings = false
  for (const line of lines.slice(start + 1, end)) {
    if (line.trim() === '' || line.trim().startsWith('#')) continue
    const said = /^title\s*:\s*(.*)$/.exec(line)
    if (said) {
      const value = said[1]!.trim().replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1').trim()
      if (value !== '') title = value
    } else settings = true
  }
  const body = lines.map((line, at) => (at >= start && at <= end ? '' : line)).join('\n')
  return { body, ...(title !== undefined && { title }), settings }
}
