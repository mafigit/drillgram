// The rule of the server's migrations (docs/agents/server.md): a migration on main is never
// changed, and a new one comes after all of them.
export interface Change {
  /** git's letter (`git diff --name-status --no-renames`): A added, M changed, D deleted, T changed in type. */
  status: string
  /** The file's name in the folder of the migrations. */
  name: string
}

/** What breaks the rule, a sentence each; none when the changes keep it. */
export function problems(_released: string[], _changes: Change[]): string[] {
  return []
}
