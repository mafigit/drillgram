// An order quiz (Tutorial 2/11) is shown out of order, the same way each time: the right order
// is the one the quiz gives. The lesson shows it so, and so does tutorial_status to an agent
// (Tutorial 3/11), which must not learn the answer from the order.

export function outOfOrder(ids: readonly string[]): string[] {
  const weight = (id: string) => [...id].reduce((sum, letter, at) => (sum * 31 + letter.charCodeAt(0) * (at + 7)) % 9973, 17)
  const mixed = [...ids].sort((a, b) => weight(a) - weight(b))
  return mixed.length > 1 && mixed.every((id, at) => id === ids[at]) ? [...mixed.slice(1), mixed[0]!] : mixed
}
