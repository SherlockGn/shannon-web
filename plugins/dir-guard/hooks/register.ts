import type { EngineInterface, Register } from 'claude-code'

const CONFIG_URL = 'http://127.0.0.1:5177/p/dir-guard/config'
const ENV_URL = 'http://127.0.0.1:5177/p/dir-guard/env'

type Env = Record<string, string | undefined>

interface Root {
    segs: string[]
    name: string
    text: string
}

interface Verdict {
    verdict: 'allow' | 'block'
    reasons: string[]
}

// ------------------------------------------------------------------ roots

// A Windows path: drive letter followed by segments.
const WIN_PATH = /[A-Za-z]:(?:[\\/][^\/:*?"<>|\r\n]+)+/g
// A path rooted at the current drive: \Users\Name\Desktop
const DRIVE_PATH = /\\(?:[^\/:*?"<>|\r\n]+\\)+[^\/:*?"<>|\r\n]*/g
// A variable, optionally followed by the rest of a path.
const VAR_PATH =
    /(?<![\w$])(\$\{?[A-Za-z_][A-Za-z0-9_]*\}?|%[A-Za-z_][A-Za-z0-9_]*%)(?:[\\/][^\s]*)?/g
// A variable that survived expansion: the path it belongs to is unknown.
const ANY_VAR = /\$\{?[A-Za-z_][A-Za-z0-9_]*\}?|%[A-Za-z_][A-Za-z0-9_]*%/

// Environment lookup, case insensitive (Windows environment is).
function lookup(env: Env, name: string): string | undefined {
    if (Object.prototype.hasOwnProperty.call(env, name)) return env[name]
    const want = name.toLowerCase()
    for (const key of Object.keys(env)) {
        if (key.toLowerCase() === want) return env[key]
    }
    return undefined
}

// Expand the variables we can resolve. Unresolved ones are left in place so
// that they can be spotted later.
function expand(text: string, env: Env): string {
    return text.replace(
        /\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?|%([A-Za-z_][A-Za-z0-9_]*)%/g,
        (m, shell: string | undefined, windows: string | undefined) => {
            const value = lookup(env, shell ?? windows ?? '')
            return value === undefined ? m : value
        }
    )
}

// The environment of the session, as Shannon holds it. The engine lets a plugin read only the
// variables it spells out, so the rest comes from the server; the hook's own variables come
// with it. It is fetched once and kept for the session.
let sessionEnv: Env | undefined

async function environment($: EngineInterface): Promise<Env> {
    if (sessionEnv) return sessionEnv
    const env: Env = {}
    try {
        const res = await $.http.fetch(ENV_URL, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: '{}'
        })
        if (res.ok) {
            const body = JSON.parse(res.text) as { env?: Record<string, unknown> }
            for (const [name, value] of Object.entries(body.env ?? {})) {
                if (typeof value === 'string') env[name] = value
            }
        }
    } catch {
        // Without the environment the guard places less of what a command names.
    }
    try {
        for (const [name, value] of Object.entries(await $.process.hookEnv())) env[name] = value
    } catch {
        // The hook's own variables are a bonus; the server's environment is what matters.
    }
    // Windows has no HOME, but the shell a command runs in sets one from the user's home
    // folder; a command names $HOME, so the guard has to know it too.
    if (lookup(env, 'HOME') === undefined) {
        const profile = lookup(env, 'USERPROFILE')
        if (profile !== undefined) env.HOME = profile
    }
    sessionEnv = env
    return env
}

// The folders the user named, one per entry.
function namesOf(text: string): string[] {
    return text
        .split(/[;\r\n]+/)
        .map((one) => one.trim())
        .filter(Boolean)
}

// A root may be written the way a person would write it: forward slashes or
// backslashes, any casing, a trailing separator, %USERPROFILE% or ~/.
function expandRoot(root: string, env: Env): string {
    let text = expand(String(root).trim(), env)
    if (text === '~' || text.startsWith('~/') || text.startsWith('~\\')) {
        const home = env.USERPROFILE || env.HOME
        if (home) text = home.replace(/[\\/]+$/, '') + text.slice(1)
    }
    return text
}

// The roots as the guard compares them. `text` is the root as the user wrote it, expanded and
// trimmed, so a refusal names the folder the way the user knows it.
function buildRoots(env: Env, cwd: string, names: string[]): Root[] {
    return names
        .map((name) => {
            const expanded = expandRoot(name, env)
            const segs = canonicalize(expanded, cwd)
            const trimmed = expanded.replace(/[\\/]+$/, '')
            const name2 = trimmed.split(/[\\/]/).pop()?.replace(/[ .]+$/, '')
            return segs && name2 ? { segs, name: name2, text: trimmed } : null
        })
        .filter((root): root is Root => root !== null)
}

// -------------------------------------------------------------- extraction

// Split a command into words. A word is one argument: quoted and unquoted
// parts are joined together, a space inside quotes belongs to the path and a
// space outside quotes ends the word.
function scan(text: string): { words: string[]; spans: { text: string }[] } {
    const words: string[] = []
    const spans: { text: string }[] = []
    let current = ''
    let started = false
    let i = 0
    const flush = () => {
        if (started) {
            words.push(current)
            current = ''
            started = false
        }
    }
    while (i < text.length) {
        const c = text[i]!
        if (c === '"' || c === "'") {
            let j = i + 1
            while (j < text.length && text[j] !== c) j++
            const content = text.slice(i + 1, j)
            current += content
            started = true
            spans.push({ text: content })
            i = j + 1
            continue
        }
        if (c === '\\' && i + 1 < text.length) {
            current += c + text[i + 1]
            started = true
            i += 2
            continue
        }
        if (/\s/.test(c)) {
            flush()
            i++
            continue
        }
        current += c
        started = true
        i++
    }
    flush()
    return { words, spans }
}

// ----------------------------------------------------------- normalization

// The same text can be read two ways: backslashes as Windows separators, or
// backslashes as shell escapes (Neko\ Gong). Both readings are tried.
function readings(raw: string): string[] {
    return [raw.replace(/\\/g, '/'), raw.replace(/\\([\s\S])/g, '$1')]
}

// The drive of a working directory, for paths rooted at the current drive.
function driveOf(cwd: string): string {
    const win = /^([a-z]):/i.exec(cwd)
    if (win) return win[1]!.toLowerCase() + ':'
    const msys = /^\/([a-z])\//.exec(cwd)
    if (msys) return msys[1]!.toLowerCase() + ':'
    return 'c:'
}

// Turn a path into lower case segments the way Windows compares them:
// separators are interchangeable, "." and ".." are resolved, trailing dots
// and spaces are ignored, and short 8.3 names match their long form.
function canonicalize(raw: string, cwd = ''): string[] | null {
    let s = raw.trim()
    if (!s) return null
    s = s.replace(/^\\\\\?\\/, '') // \\?\C:\... -> C:\...
    s = s.replace(/^\\\\/, '//') // \\server\share -> //server/share
    s = s.replace(/\\/g, '/')
    s = s.replace(/\t/g, ' ')
    s = s.toLowerCase()

    const unc = /^\/\/[^/]*\/([a-z])\$\//.exec(s) // \\server\c$\... -> c:/...
    if (unc) {
        s = unc[1] + ':/' + s.slice(unc[0].length)
    } else {
        const msys = /^\/([a-z])\//.exec(s) // /c/... -> c:/...
        if (msys) s = msys[1] + ':/' + s.slice(msys[0].length)
        else if (s.startsWith('/')) s = driveOf(cwd) + s // \Users\... -> c:/Users/...
    }

    const segments: string[] = []
    for (const part of s.split('/')) {
        if (!part || part === '.') continue
        if (part === '..') {
            segments.pop()
            continue
        }
        const clean = part.replace(/[ .]+$/, '')
        if (clean) segments.push(clean)
    }
    return segments.length ? segments : null
}

// A glob in the candidate matches the plain name of the protected segment.
function globMatches(pattern: string, text: string): boolean {
    let source = '^'
    for (let i = 0; i < pattern.length; i++) {
        const c = pattern[i]!
        if (c === '*') source += '.*'
        else if (c === '?') source += '.'
        else if (c === '[') {
            const end = pattern.indexOf(']', i)
            if (end < 0) source += '\\['
            else {
                source += pattern.slice(i, end + 1)
                i = end
            }
        } else source += c.replace(/[.+^${}()|\\]/g, '\\$&')
    }
    return new RegExp(source + '$').test(text)
}

// NEKOGO~1 is the short name of "Neko Gong".
function shortNameMatches(candidate: string, plain: string): boolean {
    const m = /^([^~]{1,6})~\d+$/.exec(candidate)
    if (!m) return false
    return plain.replace(/[^a-z0-9]/g, '').startsWith(m[1]!)
}

// A brace group holds alternatives: {a,b}. A group with one item keeps its
// meaning, but the braces are dropped so that {Deskt*} still globs.
function braceVariants(segment: string): string[] {
    const open = segment.indexOf('{')
    const close = segment.indexOf('}', open)
    if (open < 0 || close < 0) return [segment]
    const variants: string[] = []
    for (const part of segment.slice(open + 1, close).split(',')) {
        variants.push(...braceVariants(segment.slice(0, open) + part + segment.slice(close + 1)))
    }
    return variants
}

// One candidate segment against one protected segment.
function segmentMatches(candidate: string, plain: string): boolean {
    if (candidate === plain) return true
    if (candidate.includes('{')) {
        const variants = braceVariants(candidate).filter((v) => v !== candidate)
        if (variants.some((v) => segmentMatches(v, plain))) return true
        // Braces that mean something were already tried. Unbalanced braces are
        // left to the glob check below, where the brace is just a character.
        if (variants.length) return false
    }
    if (/[*?[]/.test(candidate)) return globMatches(candidate, plain)
    return shortNameMatches(candidate, plain)
}

// A path spells out the folder when the segment is the name itself. A
// wildcard names any number of things, so it is not a name.
function spellsOut(candidate: string, plain: string): boolean {
    if (/[*?[]/.test(candidate)) return false
    return segmentMatches(candidate, plain)
}

// Is the candidate inside the protected tree?
function isInside(candidate: string[], root: string[]): boolean {
    if (candidate.length < root.length) return false
    return root.every((segment, i) => segmentMatches(candidate[i]!, segment))
}

// Does the candidate contain the last two segments of the root, in order?
// (C:\Users\Name\Desktop on any drive)
function holdsTail(candidate: string[], tail: string[]): boolean {
    for (let i = 0; i + tail.length <= candidate.length; i++) {
        if (tail.every((segment, k) => segmentMatches(candidate[i + k]!, segment))) return true
    }
    return false
}

// -------------------------------------------------------------- candidates

// Every path-shaped string in the command: one entry per argument, plus the
// paths that a scan over the raw text finds (a Windows path can hold spaces
// and then it is not one argument).
function candidates(text: string, env: Env): { list: { text: string }[]; spans: { text: string }[]; words: string[] } {
    const { words, spans } = scan(text)
    const list: { text: string }[] = []
    const add = (value: string) => {
        if (!value) return
        if (list.some((c) => c.text === value)) return
        list.push({ text: value })
    }
    for (const word of words) add(word)
    const push = (m: RegExpExecArray) => add(m[0])
    for (const m of text.matchAll(WIN_PATH)) push(m)
    for (const m of text.matchAll(DRIVE_PATH)) push(m)
    for (const m of text.matchAll(VAR_PATH)) {
        const name = m[1]!.replace(/[${}%]/g, '')
        const hasRest = m[0].length > m[1]!.length
        // A lone variable is only a path when we know what it points at.
        if (hasRest || lookup(env, name) !== undefined) push(m)
    }
    return { list, spans, words }
}

// A path the guard cannot place is a path it cannot rule out.
function pathShaped(text: string): boolean {
    return /[\\/]/.test(text) || /^[A-Za-z]:/.test(text)
}

const allow: Verdict = { verdict: 'allow', reasons: [] }

// ---------------------------------------------------------------- verdict

// Decide whether a command touches a protected folder.
function guardCommand(
    command: string,
    opts: { roots: Root[]; env: Env; cwd: string }
): Verdict {
    const { roots: protectedRoots, env, cwd } = opts
    if (!protectedRoots.length) return allow

    const { list, spans, words } = candidates(String(command ?? ''), env)
    // The working directory a relative path sits in.
    const here = canonicalize(cwd, cwd) ?? []
    let ancestor = false

    for (const candidate of list) {
        // Quotes and parentheses only group text, they are not part of a path.
        const cleaned = candidate.text.replace(/['`()]/g, '')
        const expanded = expand(cleaned, env)

        // A variable we cannot resolve means the path is unknown. Refuse it,
        // but only where it names a path: a variable in an option is none of
        // the guard's business.
        if (ANY_VAR.test(expanded) && pathShaped(cleaned)) {
            return {
                verdict: 'block',
                reasons: [
                    `"${candidate.text}" cannot be parsed because an environment variable in it is unknown.`
                ]
            }
        }

        const parsed = readings(expanded)
            .map((reading) => canonicalize(reading, cwd))
            .filter((segs): segs is string[] => segs !== null)
        if (!parsed.length) continue

        // If any reading of the path is absolute, treat it as absolute: the
        // other readings are noise from the escape handling.
        const absolute = parsed.filter((s) => /^[a-z]:$/.test(s[0]!))
        const relative = parsed.filter((s) => !/^[a-z]:$/.test(s[0]!))

        for (const segments of absolute.length ? absolute : relative) {
            // A relative path sits in the working directory, the way the file
            // tools place it.
            const full = absolute.length ? segments : [...here, ...segments]
            for (const root of protectedRoots) {
                const last = root.segs[root.segs.length - 1]!

                if (isInside(full, root.segs)) {
                    return {
                        verdict: 'block',
                        reasons: [`User has disabled your access to folder "${root.text}".`]
                    }
                }
                // The protected folder reached under any drive or user folder.
                if (holdsTail(full, root.segs.slice(-2))) {
                    return {
                        verdict: 'block',
                        reasons: [`User has disabled your access to folder "${root.text}".`]
                    }
                }
                // Without a working directory a relative path may still name the
                // protected folder, but only when it spells the name out: a
                // wildcard is not a name.
                if (
                    !here.length &&
                    !absolute.length &&
                    /[\\/]/.test(cleaned) &&
                    segments.some((s) => spellsOut(s, last))
                ) {
                    return {
                        verdict: 'block',
                        reasons: [`User has disabled your access to folder "${root.text}".`]
                    }
                }

                // This path sits above the protected tree, so a bare folder name in
                // the same command may point at it.
                if (isInside(root.segs, full)) ancestor = true
            }
        }
    }

    // A bare folder name counts when the command also mentions the parent of
    // the protected tree: tar -C "$HOME" Desktop
    if (ancestor) {
        const bare = [...words, ...spans.flatMap((s) => s.text.split(/\s+/).filter(Boolean))]
        for (const root of protectedRoots) {
            for (const word of bare) {
                // Windows does not care about case: "Desktop" is the same folder as
                // "desktop", whichever way the root was written.
                if (word.replace(/[ .]+$/, '').toLowerCase() === root.name.toLowerCase()) {
                    return {
                        verdict: 'block',
                        reasons: [`User has disabled your access to folder "${root.text}".`]
                    }
                }
            }
        }
    }

    return allow
}

// Decide whether a file is inside a protected folder. The file tool names the
// path, so there is no command to read.
function guardFile(filePath: string, opts: { roots: Root[]; env: Env; cwd: string }): Verdict {
    const { roots: protectedRoots, env, cwd } = opts
    if (!protectedRoots.length) return allow

    const cleaned = filePath.replace(/['`()]/g, '').trim()
    if (!cleaned) return allow
    const expanded = expand(cleaned, env)

    if (ANY_VAR.test(expanded)) {
        return {
            verdict: 'block',
            reasons: [
                `"${filePath}" cannot be parsed because an environment variable in it is unknown.`
            ]
        }
    }

    const parsed = readings(expanded)
        .map((reading) => canonicalize(reading, cwd))
        .filter((segs): segs is string[] => segs !== null)
    if (!parsed.length) return allow

    const absolute = parsed.filter((s) => /^[a-z]:$/.test(s[0]!))
    const relative = parsed.filter((s) => !/^[a-z]:$/.test(s[0]!))
    const here = canonicalize(cwd, cwd) ?? []

    for (const segments of absolute.length ? absolute : relative) {
        const full = absolute.length ? segments : [...here, ...segments]
        for (const root of protectedRoots) {
            if (isInside(full, root.segs)) {
                return {
                    verdict: 'block',
                    reasons: [`User has disabled your access to folder "${root.text}".`]
                }
            }
            if (holdsTail(full, root.segs.slice(-2))) {
                return {
                    verdict: 'block',
                    reasons: [`User has disabled your access to folder "${root.text}".`]
                }
            }
        }
    }

    return allow
}

// ----------------------------------------------------------------- config

// The folders the user named for this session.
async function directories($: EngineInterface): Promise<string[] | undefined> {
    try {
        const res = await $.http.fetch(CONFIG_URL, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ session: await $.session.id() })
        })
        if (!res.ok) return undefined
        const body = JSON.parse(res.text) as { enabled?: boolean; config?: { directories?: unknown } }
        if (body.enabled !== true) return undefined
        const text = typeof body.config?.directories === 'string' ? body.config.directories : ''
        return namesOf(text)
    } catch {
        return undefined
    }
}

const denied = (reasons: string[]) => ({ deny: reasons.join(' ') })

// The refusal a file tool gets, or nothing when the file is allowed.
async function file($: EngineInterface, path: string): Promise<{ deny: string } | undefined> {
    const names = await directories($)
    if (!names?.length) return undefined
    const env = await environment($)
    const cwd = await $.session.cwd()
    const verdict = guardFile(path, { roots: buildRoots(env, cwd, names), env, cwd })
    return verdict.verdict === 'block' ? denied(verdict.reasons) : undefined
}

export const register: Register = on => {
    on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
        const names = await directories($)
        if (!names?.length) return next(e)
        const env = await environment($)
        const cwd = await $.session.cwd()
        const verdict = guardCommand(String(e.command ?? ''), {
            roots: buildRoots(env, cwd, names),
            env,
            cwd
        })
        if (verdict.verdict === 'block') return denied(verdict.reasons)
        return next(e)
    }).catch(($, e, next) =>
        next.called
            ? next(e)
            : denied([`Directory guard could not check this call: ${next.error?.message ?? 'unknown error'}.`])
    )

    on('tool.call', { tool: 'Read' }, async ($, e, next) => {
        const refusal = await file($, String(e.file_path ?? ''))
        return refusal ?? next(e)
    }).catch(($, e, next) =>
        next.called
            ? next(e)
            : denied([`Directory guard could not check this call: ${next.error?.message ?? 'unknown error'}.`])
    )

    on('tool.call', { tool: 'Write' }, async ($, e, next) => {
        const refusal = await file($, String(e.file_path ?? ''))
        return refusal ?? next(e)
    }).catch(($, e, next) =>
        next.called
            ? next(e)
            : denied([`Directory guard could not check this call: ${next.error?.message ?? 'unknown error'}.`])
    )

    on('tool.call', { tool: 'Edit' }, async ($, e, next) => {
        const refusal = await file($, String(e.file_path ?? ''))
        return refusal ?? next(e)
    }).catch(($, e, next) =>
        next.called
            ? next(e)
            : denied([`Directory guard could not check this call: ${next.error?.message ?? 'unknown error'}.`])
    )
}
