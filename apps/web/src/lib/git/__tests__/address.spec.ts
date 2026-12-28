import { describe, expect, it } from 'vitest'
import { goodBranch, goodFile, parseRepository } from '../address'

describe('the address of a repository', () => {
  it.each([
    ['https://github.com/team/diagrams', 'github', 'github.com', 'team/diagrams'],
    ['  https://github.com/team/diagrams.git/ ', 'github', 'github.com', 'team/diagrams'],
    ['https://www.github.com/Team/dia.grams_1-2', 'github', 'github.com', 'Team/dia.grams_1-2'],
    ['https://gitlab.com/team/diagrams', 'gitlab', 'gitlab.com', 'team/diagrams'],
    ['https://git.example.org:8443/a/b/c/diagrams.git', 'gitlab', 'git.example.org:8443', 'a/b/c/diagrams'],
  ])('%s is %s at %s', (text, kind, host, path) => {
    expect(parseRepository(text)).toEqual({ kind, host, path, address: `https://${host}/${path}` })
  })

  it.each([
    '', 'team/diagrams', 'github.com/team/diagrams', 'http://github.com/team/diagrams', 'git@github.com:team/diagrams.git', 'ssh://git@github.com/team/diagrams',
    'https://ada:secret@github.com/team/diagrams', 'https://ada@gitlab.com/team/diagrams', 'https://github.com/team', 'https://github.com/team/diagrams/tree/main', 'https://gitlab.com/diagrams',
    'https://gitlab.com/team/diagrams/-/tree/main', 'https://github.com/team/diagrams?tab=readme', 'https://github.com/team/diagrams#readme', 'https://gitlab.com/team/dia%2Fgrams', 'https://gitlab.com/team/.git', 'https://gitlab.com/te am/diagrams',
    'javascript:alert(1)', 'file:///team/diagrams', `https://gitlab.com/team/${'x'.repeat(1000)}`,
  ])('refuses %s', (text) => {
    expect(parseRepository(text)).toBeUndefined()
  })
})

describe('the names in it', () => {
  it('takes branches as git does', () => {
    for (const name of ['main', 'team/diagrams', 'v1.2', 'ümlaut', 'a#b', 'a%b']) expect(goodBranch(name), name).toBe(true)
    for (const name of ['', '-x', '+x', '@', 'HEAD', 'a.', 'a..b', 'a@{1}', 'a b', 'a~', 'a^', 'a:b', 'a?', 'a*', 'a[', 'a\\b', 'a/', '/a', 'a//b', '.a', 'a/.b', 'a.lock', 'a\nb', 'x'.repeat(251)]) expect(goodBranch(name), JSON.stringify(name)).toBe(false)
  })

  it('takes a file in the repository and none out of it or in git\'s own folder', () => {
    for (const name of ['a.json', 'diagrams/Shop 1.drillgram.json', '.github/x', 'ä/ö', '.gitignore']) expect(goodFile(name), name).toBe(true)
    for (const name of ['', '/a', 'a/', 'a//b', '.', '..', '../a', 'a/../b', '.git/config', '.GIT/x', 'a/.git', '.git ', '.git.', '.g\u200bit', '.git::$INDEX_ALLOCATION', 'git~1/x', 'a\\b', 'a\nb', 'x'.repeat(1001)]) expect(goodFile(name), JSON.stringify(name)).toBe(false)
  })
})
