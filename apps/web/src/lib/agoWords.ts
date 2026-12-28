/** How long ago something was, in words, from the seconds the server counted: a browser's clock may be wrong. */
export function agoWords(seconds: number): string {
  for (const [name, long] of [['day', 86_400], ['hour', 3600], ['minute', 60]] as const) {
    const count = Math.floor(seconds / long)
    if (count > 0) return `${count} ${name}${count === 1 ? '' : 's'} ago`
  }
  return 'just now'
}
