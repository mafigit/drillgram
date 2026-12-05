// The text of a module's steps, from its Markdown (docs/agents/tutorials.md): one `##` section per
// step, headed by the step's id, so the prose lives in the `.md` file alone and the `.ts` file
// takes it from there.

/** Each step's text by its id: the `##` sections of a module's Markdown. */
export function stepTexts(markdown: string): Readonly<Record<string, string>> {
  const parts = markdown.split(/^## +(.*)$/m)
  const found: Record<string, string> = {}
  for (let i = 1; i < parts.length; i += 2) found[parts[i]!.trim()] = (parts[i + 1] ?? '').trim()
  return found
}

/** A step's text from its module's sections; a section that is missing is a mistake of the course. */
export function textFor(texts: Readonly<Record<string, string>>, id: string): string {
  const text = texts[id]
  if (text === undefined) throw new Error(`The Markdown of the module has no section "${id}"`)
  return text
}
