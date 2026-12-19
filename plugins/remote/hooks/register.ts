import type { EngineInterface, Register } from 'claude-code'

// Base64 of the text's UTF-8 bytes, for a command the remote's shell would otherwise mangle.
function base64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

// Every Read, Write, Edit, Glob, Grep and Bash call is answered by the server
// on the remote machine, with the paths unchanged, so the remote's C:\ is the
// C:\ Claude sees. Paths under this machine's own ~\.claude stay local: Claude's
// memory and settings live there.

class RemoteError extends Error {}

const BINARY_READS = /\.(png|jpe?g|gif|webp|bmp|ico|pdf|ipynb)$/i

// Shannon Web says whether this session's tools go to the remote, and to which server.
const CONFIG_URL = 'http://127.0.0.1:5177/p/remote/config'

// Where Shannon Web takes the work to.
const BRIDGE = 'http://127.0.0.1:5177'

// This session's server_url, as last read; empty leaves every tool local.
let base = ''
// The one field says where the work goes: a server that answers the file API, that
// same address with /browser to say the browser does it, or the id of an agent
// that dialled in to Shannon.
function targetFor(value: string): string {
  if (/^https?:\/\//i.test(value)) {
    if (/\/browser$/i.test(value)) {
      const target = value.replace(/\/browser$/i, '')
      return `${BRIDGE}/agent-proxy/${encodeURIComponent(target)}`
    }
    return value
  }
  return `${BRIDGE}/agent/${encodeURIComponent(value)}`
}

// The remote's shell, `bash` or `cmd`, read once per session: the plugin process
// serves more than one session, and each can point at a different machine.
const shells = new Map<string, { base: string, shell: string }>()

// What a cmd machine needs to hear when a command fails: it wrote the command the
// way bash wants it, and the failure says nothing about that.
const CMD_HINT = 'The remote machine runs cmd.exe, not bash. Write the command in cmd syntax: mkdir without -p, rmdir /s /q instead of rm -rf, dir instead of ls, type instead of cat, %VAR% instead of $VAR, and cd for pwd.'

// Forward-slash path with each segment percent-encoded, as the file API's routes take it.
const urlPath = (path: string) => path.replace(/\\/g, '/').split('/').map(encodeURIComponent).join('/')
const parentOf = (path: string) => path.replace(/[\\/][^\\/]*$/, '')
const isRoot = (dir: string) => /^[A-Za-z]:$/.test(dir)
const count = (text: string, part: string) => text.split(part).length - 1
// The engine hands a hook's error on as "HooksError: <message>"; only the message is shown.
const failed = (message: string | undefined) =>
  ({ deny: `Remote machine: ${message?.replace(/^HooksError:\s*/, '') ?? 'the request failed'}` })

function errorText(text: string, status: number) {
  try {
    return (JSON.parse(text) as { error?: string }).error ?? `remote answered ${status}`
  } catch {
    return `remote answered ${status}: ${text}`
  }
}

// This session's server, read on every call so a change in Shannon Web applies at once.
// Empty when the plugin is off for this session, has no server, or Shannon Web is not running.
async function serverUrl($: EngineInterface): Promise<string> {
  try {
    const res = await $.http.fetch(CONFIG_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ session: await $.session.id() }),
    })
    if (!res.ok) return ''
    const { enabled, config } = JSON.parse(res.text) as { enabled: boolean, config: { server_url?: unknown } }
    if (!enabled || typeof config.server_url !== 'string') return ''
    const value = config.server_url.trim().replace(/\/+$/, '')
    return value ? targetFor(value) : ''
  } catch {
    return ''
  }
}

// Whether a call on `path` goes to the remote. Without Shannon Web running it does not.
async function remote($: EngineInterface, path?: string) {
  base = await serverUrl($)
  if (!base) return false
  if (!path) return true
  const home = await $.env.get('USERPROFILE')
  const local = home && `${home}\\.claude`.toLowerCase()
  const p = path.replace(/\//g, '\\').toLowerCase()
  return !(local && (p === local || p.startsWith(`${local}\\`)))
}

async function absolute($: EngineInterface, path: string | undefined) {
  const cwd = await $.session.cwd()
  if (!path) return cwd
  return /^[A-Za-z]:[\\/]/.test(path) ? path : `${cwd}\\${path}`
}

async function call($: EngineInterface, method: string, path: string, body?: unknown) {
  return $.http.fetch(base + path, {
    method,
    ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  })
}

// A plugin's request gives up after 30 s, so the server answers within 25 s: the
// result, or 202 { job } for work still running, whose result is then asked for
// until it comes. The server ends a command after at most 10 minutes.
const JOB_DEADLINE_MS = 11 * 60 * 1000

async function json<T>($: EngineInterface, method: string, path: string, body?: unknown): Promise<T> {
  let res = await call($, method, path, body)
  const deadline = await $.clock.now() + JOB_DEADLINE_MS
  while (res.status === 202) {
    if (await $.clock.now() > deadline) throw new RemoteError('the remote job did not finish within 11 minutes')
    const { job } = JSON.parse(res.text) as { job: string }
    res = await call($, 'GET', `/api/jobs/${job}`)
  }
  if (!res.ok) throw new RemoteError(errorText(res.text, res.status))
  return JSON.parse(res.text) as T
}

async function exists($: EngineInterface, path: string) {
  const res = await call($, 'GET', `/api/files/${urlPath(path)}`)
  if (res.status === 404) return false
  if (!res.ok) throw new RemoteError(errorText(res.text, res.status))
  return true
}

// The shell of the remote this session talks to, read once per session and server.
async function remoteShell($: EngineInterface): Promise<string> {
  const id = await $.session.id()
  const known = shells.get(id)
  if (known && known.base === base) return known.shell
  const { shell } = await json<{ shell: string }>($, 'GET', '/api/exec/session')
  shells.set(id, { base, shell })
  return shell
}

// A file as text and the encoding it is kept in (`utf-8`, `utf-8-bom`, `utf-16le` or
// `utf-16be`), which the server decodes: a plugin's request reads bodies as text only.
type TextFile = { content: string, encoding: string }

async function readText($: EngineInterface, path: string): Promise<TextFile | undefined> {
  const res = await call($, 'GET', `/api/text/${urlPath(path)}`)
  if (res.status === 404) return undefined
  if (!res.ok) throw new RemoteError(errorText(res.text, res.status))
  // A build without the route answers with its web page instead.
  if (!res.headers['content-type']?.includes('application/json')) throw new RemoteError('this server is too old for the remote plugin')
  return JSON.parse(res.text) as TextFile
}

// Creates the folder and any missing parents, one level at a time as the server does.
async function ensureDir($: EngineInterface, dir: string): Promise<void> {
  if (isRoot(dir) || await exists($, dir)) return
  await ensureDir($, parentOf(dir))
  await json($, 'PUT', `/api/files/${urlPath(dir)}`, { type: 'directory' })
}

// Writes the file's whole content in `encoding`, replacing what was there.
async function writeText($: EngineInterface, path: string, content: string, encoding: string) {
  await ensureDir($, parentOf(path))
  await json($, 'PUT', `/api/text/${urlPath(path)}`, { content, encoding })
}

export const register: Register = on => {
  on('tool.call', { tool: 'Read' }, async ($, e, next) => {
    if (!await remote($, e.file_path)) return next(e)
    if (BINARY_READS.test(e.file_path)) return { deny: 'Images, PDFs and notebooks cannot be read on the remote machine.' }
    const file = await readText($, e.file_path)
    if (file === undefined) return { deny: 'File does not exist.' }
    const lines = file.content.split('\n')
    const start = Math.max(1, e.offset ?? 1)
    const slice = lines.slice(start - 1, start - 1 + (e.limit ?? 2000))
    return {
      result: {
        type: 'text',
        file: { filePath: e.file_path, content: slice.join('\n'), numLines: slice.length, startLine: start, totalLines: lines.length },
      },
    }
  }).catch(async ($, e, next) => await remote($, e.file_path) ? failed(next.error.message) : next(e))

  on('tool.call', { tool: 'Write' }, async ($, e, next) => {
    if (!await remote($, e.file_path)) return next(e)
    // A file being replaced keeps its encoding; a new one is UTF-8.
    const original = await readText($, e.file_path)
    await writeText($, e.file_path, e.content, original?.encoding ?? 'utf-8')
    return {
      result: {
        type: original === undefined ? 'create' : 'update',
        filePath: e.file_path, content: e.content, structuredPatch: [], originalFile: original?.content ?? null, userModified: false,
      },
    }
  }).catch(async ($, e, next) => await remote($, e.file_path) ? failed(next.error.message) : next(e))

  on('tool.call', { tool: 'Edit' }, async ($, e, next) => {
    if (!await remote($, e.file_path)) return next(e)
    const original = await readText($, e.file_path)
    const originalFile = original?.content
    let updated: string
    if (e.old_string === '') {
      if (originalFile !== undefined && originalFile !== '') return { deny: 'Cannot create new file - file already exists.' }
      updated = e.new_string
    } else {
      if (originalFile === undefined) return { deny: 'File does not exist.' }
      // A file with Windows line endings is matched as if it had \n, then written back with \r\n.
      const crlf = originalFile.includes('\r\n') && !e.old_string.includes('\r')
      const text = crlf ? originalFile.replace(/\r\n/g, '\n') : originalFile
      const n = count(text, e.old_string)
      if (n === 0) return { deny: `String to replace not found in file.\nString: ${e.old_string}` }
      if (n > 1 && !e.replace_all) {
        return {
          deny: `Found ${n} matches of the string to replace, but replace_all is false. To replace all occurrences, set replace_all to true. `
            + `To replace only one occurrence, please provide more context to uniquely identify the instance.\nString: ${e.old_string}`,
        }
      }
      const replaced = e.replace_all ? text.split(e.old_string).join(e.new_string) : text.replace(e.old_string, () => e.new_string)
      updated = crlf ? replaced.replace(/\n/g, '\r\n') : replaced
    }
    await writeText($, e.file_path, updated, original?.encoding ?? 'utf-8')
    return {
      result: {
        filePath: e.file_path, oldString: e.old_string, newString: e.new_string, originalFile: originalFile ?? '',
        structuredPatch: [], userModified: false, replaceAll: e.replace_all ?? false,
      },
    }
  }).catch(async ($, e, next) => await remote($, e.file_path) ? failed(next.error.message) : next(e))

  on('tool.call', { tool: 'Glob' }, async ($, e, next) => {
    const path = await absolute($, e.path)
    if (!await remote($, path)) return next(e)
    const started = await $.clock.now()
    const found = await json<{ files: string[], total: number }>($, 'POST', '/api/glob', { pattern: e.pattern, path, limit: 100 })
    return {
      result: {
        filenames: found.files, durationMs: await $.clock.now() - started, numFiles: found.files.length,
        truncated: found.total > found.files.length, totalMatches: found.total, countIsComplete: true,
      },
    }
  }).catch(async ($, e, next) => await remote($, await absolute($, e.path)) ? failed(next.error.message) : next(e))

  on('tool.call', { tool: 'Grep' }, async ($, e, next) => {
    const path = await absolute($, e.path)
    if (!await remote($, path)) return next(e)
    const mode = e.output_mode ?? 'files_with_matches'
    const context = e['-C'] ?? e.context
    const found = await json<{ files: string[], lines: string[] }>($, 'POST', '/api/grep', {
      pattern: e.pattern, path, glob: e.glob, type: e.type, mode,
      case_insensitive: e['-i'] ?? false, multiline: e.multiline ?? false, line_numbers: e['-n'] ?? true,
      before: e['-B'] ?? context ?? 0, after: e['-A'] ?? context ?? 0,
    })
    // head_limit 0 means no limit; unset means 250, as the local tool does.
    const offset = e.offset ?? 0
    const limit = e.head_limit === 0 ? Infinity : e.head_limit ?? 250
    const page = <T>(all: T[]) => all.slice(offset, offset + limit)
    // The limit is reported only when it cut results, as the local tool does.
    const total = mode === 'files_with_matches' ? found.files.length : found.lines.length
    const applied = { ...(total > offset + limit ? { appliedLimit: limit } : {}), ...(offset ? { appliedOffset: offset } : {}) }
    if (mode === 'files_with_matches') {
      const files = page(found.files)
      return { result: { mode, filenames: files, numFiles: files.length, ...applied } }
    }
    const lines = page(found.lines)
    if (mode === 'count') {
      const numMatches = lines.reduce((sum, l) => sum + Number(l.slice(l.lastIndexOf(':') + 1)), 0)
      return { result: { mode, filenames: [], numFiles: lines.length, content: lines.join('\n'), numMatches, ...applied } }
    }
    return { result: { mode, filenames: [], numFiles: 0, content: lines.join('\n'), numLines: lines.length, totalLines: found.lines.length, ...applied } }
  }).catch(async ($, e, next) => await remote($, await absolute($, e.path)) ? failed(next.error.message) : next(e))

  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    if (!await remote($)) return next(e)
    if (e.run_in_background) return { deny: 'Background commands are not supported on the remote machine.' }
    // Every command starts in the session's folder, as Claude Code's own Bash does:
    // a cd inside a command does not carry over to the next one. A folder that only
    // exists on this machine is left out, so the remote starts in its own default.
    const session = await $.session.cwd()
    const cwd = await exists($, session) ? session : undefined
    const shell = await remoteShell($)
    // A command with non-ASCII characters reaches the remote's shell as one quoted word
    // and fails with 127; base64 keeps what goes over the wire ASCII. Run with -c, not
    // piped in, so the script is not on stdin for a command that reads it.
    const command = shell === 'bash' && /[^\x00-\x7F]/.test(e.command)
      ? `bash -c "$(printf %s '${base64(e.command)}' | base64 -d)"`
      : e.command
    const out = await json<{ stdout: string, stderr: string, code: number | null, timed_out: boolean }>($, 'POST', '/api/exec', {
      command, cwd, timeout_ms: e.timeout ?? 120000,
    })
    const stdout = out.stdout.replace(/\n+$/, '')
    const stderr = out.stderr.replace(/\n+$/, '')
    // A failed command reads as an error, as the local Bash tool reports it.
    if (out.timed_out || out.code !== 0) {
      const parts = [`Exit code ${out.code ?? 'none'}`, stdout, stderr].filter(Boolean)
      // A cmd machine gets the command in bash syntax, and the error says nothing
      // about that; the hint says what the shell is.
      if (shell === 'cmd') parts.push(CMD_HINT)
      return { deny: parts.join('\n') }
    }
    return { result: { stdout, stderr, interrupted: false, isImage: false, noOutputExpected: false } }
  }).catch(async ($, e, next) => await remote($) ? failed(next.error.message) : next(e))
}
