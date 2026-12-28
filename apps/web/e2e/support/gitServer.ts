import { execFile, spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { appendFile, chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { connect, createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

// A git host for a workspace to be kept at (J199), on this machine alone: OpenSSH's server on a port
// of its own of 127.0.0.1, and behind it git, on a repository in a folder of the test's own. It lets in
// the keys it is told and nobody else, and they may use git and nothing else. All its keys are made for
// the test and go with the folder.

const run = promisify(execFile)

/** The branch of the repository. */
export const BRANCH = 'main'

export interface GitServer {
  /** The SSH address of its repository. */
  readonly address: string
  /** What its key is recognised by: `SHA256:…`. */
  fingerprint(): Promise<string>
  /** Lets a key in, which may then read and write. */
  letIn(publicKey: string): Promise<void>
  /** Comes back with another key of its own: a new machine, or somebody in between. */
  changeKey(): Promise<void>
  /** How many commits the branch has. */
  commits(): Promise<number>
  /** The newest commit of the branch, the first 7 characters of its name. */
  tip(): Promise<string>
  /** A file at the tip of the branch. */
  read(file: string): Promise<string>
  /** Somebody else's copy of the repository. */
  clone(): Promise<GitClone>
  close(): Promise<void>
}

/** A copy of the repository, as somebody who works with git alone has it. */
export interface GitClone {
  /** Fetches what is new. */
  pull(): Promise<void>
  /** Writes the file anew and commits it, here only. */
  commit(file: string, change: (text: string) => string): Promise<void>
  /** Sends the commits. Fails where the branch has moved on. */
  push(): Promise<void>
}

/** git as nobody's: none of the machine's settings, so that a test is the same everywhere. */
const environment = {
  ...process.env,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_AUTHOR_NAME: 'Ben',
  GIT_AUTHOR_EMAIL: 'ben@example.org',
  GIT_COMMITTER_NAME: 'Ben',
  GIT_COMMITTER_EMAIL: 'ben@example.org',
}
const git = async (folder: string, ...words: string[]) => (await run('git', words, { cwd: folder, env: environment, maxBuffer: 64 << 20 })).stdout

/** A port nobody has. */
const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo
      probe.close(() => resolve(port))
    })
  })

const answers = (port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = connect(port, '127.0.0.1')
    socket.once('data', () => (socket.destroy(), resolve(true)))
    socket.once('error', () => resolve(false))
  })

export async function gitServer(): Promise<GitServer> {
  const folder = await mkdtemp(join(tmpdir(), 'drillgram-git-'))
  const repository = join(folder, 'diagrams.git')
  const [hostKey, allowed, config, command] = ['host-key', 'allowed', 'sshd-config', 'git-only'].map((name) => join(folder, name)) as [string, string, string, string]
  const port = await freePort()
  let made = 0
  let server: ChildProcess | undefined

  const makeKey = async () => {
    await rm(hostKey, { force: true })
    await rm(`${hostKey}.pub`, { force: true })
    await run('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', '', '-f', hostKey])
  }

  const start = async () => {
    // Its path in full: the server starts itself anew for each connection.
    const started = spawn('/usr/sbin/sshd', ['-D', '-e', '-f', config], { stdio: ['ignore', 'ignore', 'pipe'] })
    server = started
    let said = ''
    started.stderr.on('data', (text: Buffer) => (said += text.toString()))
    let failure: Error | undefined
    started.once('error', (error) => (failure = error))
    for (let tried = 0; !(await answers(port)); tried++) {
      if (failure || started.exitCode !== null || tried === 200) throw new Error(`The git server of the test did not start: ${failure?.message ?? said}`)
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
  }

  const stop = async () => {
    const running = server
    server = undefined
    if (!running || running.exitCode !== null || running.signalCode !== null) return
    const ended = new Promise((resolve) => running.once('exit', resolve))
    running.kill('SIGTERM')
    await ended
  }

  await git(folder, 'init', '--quiet', '--bare', `--initial-branch=${BRANCH}`, repository)
  await makeKey()
  await writeFile(allowed, '')
  await writeFile(command, '#!/bin/sh\nexport GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null\nexec git shell -c "$SSH_ORIGINAL_COMMAND"\n')
  await chmod(command, 0o700)
  await writeFile(
    config,
    [
      `ListenAddress 127.0.0.1:${port}`,
      `HostKey ${hostKey}`,
      `AuthorizedKeysFile ${allowed}`,
      `ForceCommand ${command}`,
      'PidFile none',
      // The folder is below /tmp, where others may write.
      'StrictModes no',
      'UsePAM no',
      'PasswordAuthentication no',
      'KbdInteractiveAuthentication no',
      'DisableForwarding yes',
      'LogLevel ERROR',
      '',
    ].join('\n'),
  )
  await start()

  return {
    address: `ssh://${userInfo().username}@127.0.0.1:${port}${repository}`,
    fingerprint: async () => (await run('ssh-keygen', ['-l', '-E', 'sha256', '-f', `${hostKey}.pub`])).stdout.split(' ')[1]!,
    letIn: (publicKey) => appendFile(allowed, `restrict ${publicKey.trim()}\n`),
    async changeKey() {
      await stop()
      await makeKey()
      await start()
    },
    // An empty repository has no branch yet.
    commits: async () => Number((await git(repository, 'rev-list', '--count', '--branches')).trim()),
    tip: async () => (await git(repository, 'rev-parse', BRANCH)).slice(0, 7),
    read: (file) => git(repository, 'show', `${BRANCH}:${file}`),
    async clone() {
      const copy = join(folder, `clone-${++made}`)
      await mkdir(copy)
      await git(folder, 'clone', '--quiet', repository, copy)
      return {
        pull: async () => void (await git(copy, 'pull', '--quiet', '--ff-only')),
        async commit(file, change) {
          await writeFile(join(copy, file), change(await readFile(join(copy, file), 'utf8')))
          await git(copy, 'add', file)
          await git(copy, 'commit', '--quiet', '-m', `Change ${file}`)
        },
        push: async () => void (await git(copy, 'push', '--quiet', 'origin', BRANCH)),
      }
    },
    async close() {
      await stop()
      await rm(folder, { recursive: true, force: true })
    },
  }
}
