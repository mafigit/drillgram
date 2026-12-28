// Where a workspace is kept: a repository of GitHub or GitLab by its address on the web, one branch, one file.
// Checked before anything is asked.

export interface Repository {
  kind: 'github' | 'gitlab'
  /** With its port, where it has one of its own. */
  host: string
  /** `owner/repository`; on GitLab with the groups around it. */
  path: string
  /** `https://host/path`, however it was typed. */
  address: string
}

export interface Place {
  repository: Repository
  branch: string
  file: string
}

const LONGEST = { address: 1000, branch: 250, file: 1000 }

const bytes = (text: string) => new TextEncoder().encode(text).length

/**
 * A repository by its address: github.com is GitHub, any other host is taken for a GitLab of its own. None
 * for anything but https, for a name or a password in it, and for a page within a repository.
 */
export function parseRepository(text: string): Repository | undefined {
  const typed = text.trim()
  if (!/^https:\/\/[^/@?#\s]+\//i.test(typed) || /[?#%\s\\]/.test(typed) || bytes(typed) > LONGEST.address || !URL.canParse(typed)) return undefined
  const url = new URL(typed)
  const parts = url.pathname.replace(/\/+$/, '').replace(/\.git$/, '').slice(1).split('/')
  if (parts.length < 2 || !parts.every((part) => /^[\w.-]*\w[\w.-]*$/.test(part))) return undefined
  const github = /^(www\.)?github\.com$/.test(url.host)
  if (github && parts.length !== 2) return undefined
  const host = github ? 'github.com' : url.host
  const path = parts.join('/')
  return { kind: github ? 'github' : 'gitlab', host, path, address: `https://${host}/${path}` }
}

/** Whether git takes this for the name of one branch, as the server's client asks it (packages/git, place.rs). */
export function goodBranch(name: string): boolean {
  return (
    bytes(name) <= LONGEST.branch &&
    !/^[-+]/.test(name) &&
    name !== '@' &&
    name !== 'HEAD' &&
    !name.endsWith('.') &&
    // eslint-disable-next-line no-control-regex
    !/\.\.|@\{|[\0-\x20\x7f~^:?*[\\]/.test(name) &&
    name.split('/').every((part) => part !== '' && !part.startsWith('.') && !part.endsWith('.lock'))
  )
}

/** Whether this is the path of a file in a repository, and none in git's own folder by any of the names a Mac or Windows takes for it. */
export function goodFile(path: string): boolean {
  return (
    bytes(path) <= LONGEST.file &&
    path.split('/').every((part) => {
      const seen = part.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '').split(':')[0]!.replace(/[. ]+$/, '').toLowerCase()
      return !['', '.', '..'].includes(part) && seen !== '.git' && seen !== 'git~1' && !/[\p{Cc}\\]/u.test(part)
    })
  )
}
