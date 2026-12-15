// The rule of the server's migrations (docs/agents/server.md): a migration on main is never
// changed, and a new one comes after all of them. A database runs each one once, in the order
// of their names: a changed one would leave the databases that ran it unlike a database made
// anew, and so would a new one that sorts before one that ran.
export interface Change {
  /** git's letter (`git diff --name-status --no-renames`): A added, M changed, D deleted, T changed in type. */
  status: string
  /** The file's name in the folder of the migrations. */
  name: string
}

const fix = 'Put the change to the tables in a new migration, numbered after the last one, and bring this one back as it was.'

/** What breaks the rule, a sentence each; none when the changes keep it. */
export function problems(released: string[], changes: Change[]): string[] {
  const last = [...released].sort().at(-1)
  const found: string[] = []
  for (const { status, name } of changes) {
    if (status === 'A') {
      if (last !== undefined && name <= last) {
        found.push(`${name} is new but sorts before ${last}, which ran already: a database would run it after ${last}, and one made anew before. Number it after ${last}.`)
      }
    } else if (released.includes(name)) {
      const what = status === 'D' ? 'was deleted' : 'was changed'
      found.push(`${name} ${what}, but databases ran it already and keep it as it was. ${fix}`)
    }
  }
  return found
}
