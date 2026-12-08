import { createContext, useContext, useEffect, useMemo, useSyncExternalStore } from 'react'
import type { FileInfo } from '@shared/files'

/*
 * The paths written in the text: a drive letter, a UNC share, a home folder, a
 * rooted or a relative folder. What they point at is the machine's business: the
 * server says which of them are files, and only those are offered as a download.
 */

const DRIVE = /^[A-Za-z]:[\\/]/
const HOME = /^~[\\/]/
const UNC = /^\\\\/
const ROOTED = /^\//
const RELATIVE = /^[^\s\\/]+[\\/][^\s\\/]+$/
const RELATIVE_FILE = /^[^\\/:*?"<>|]+\.[A-Za-z0-9]{1,10}$/

/** The folder a session works in, where a relative path is looked for. */
export const SessionCwdContext = createContext<string | null>(null)

export function useSessionCwd(): string | null {
    return useContext(SessionCwdContext)
}

/** A path with spaces in it is only a path when it is written as one. */
function looksLikePath(text: string): boolean {
    if (DRIVE.test(text) || HOME.test(text) || UNC.test(text)) return true
    if (ROOTED.test(text)) return text.includes('/')
    if (RELATIVE.test(text)) return true
    return RELATIVE_FILE.test(text)
}

/** The punctuation that belongs to the sentence, not to the path. */
const LEADING = /^[@("'`（【《]+/
const TRAILING = /[)"'`,.;:!?，。；：！？、）】》]+$/

function clean(token: string): string {
    return token.replace(LEADING, '').replace(TRAILING, '')
}

/** A path as it is written, without the punctuation around it. */
export function cleanPath(text: string): string {
    return clean(text.trim())
}

/** A path on a line of its own: it runs to the end of the line, spaces and all. */
const WHOLE_LINE = /^(?:[A-Za-z]:[\\/]|~[\\/]|\/)[^\n]+$/

/** What a list, a quote or a number puts in front of a line. */
const MARGIN = /^(?:[-*+]\s+|\d+[.)]\s+|>\s?)+/

/** The path a line holds, when the line holds nothing else. */
function wholeLinePath(line: string): string | null {
    const text = clean(line.trim().replace(MARGIN, ''))
    return WHOLE_LINE.test(text) ? text : null
}

/** The separator that makes a word part of a path. */
const SEPARATOR = /[\\/]/

/** The characters a path is made of; a path stops where the sentence carries on. */
const PATH_PART = /^[A-Za-z0-9_.:~\\/@'"`-]+/

/** Where a path starts inside a word: a drive, a home folder, a root. */
const ROOT_START = /[A-Za-z]:[\\/]|~[\\/]|\\\\|\//

/** The path a word holds, without the words that carry on after it. */
function pathPart(word: string): { text: string; at: number } {
    const run = word.match(PATH_PART)?.[0] ?? ''
    const at = word.search(ROOT_START)
    if (at > 0 && at >= run.length) {
        return { text: word.slice(at).match(PATH_PART)?.[0] ?? '', at }
    }
    return { text: run, at: 0 }
}

/** A word goes on the path in front of it when it carries on that path. */
function continues(current: string, next: string): boolean {
    const path = clean(current)
    if (!looksLikePath(path)) return false
    return SEPARATOR.test(next) || path.endsWith('\\') || path.endsWith('/')
}

/** The paths in a line, with the words that go on a path kept together. */
interface Word {
    start: number
    end: number
    path: string
}

function words(value: string): Word[] {
    const found: Word[] = []

    for (const match of value.matchAll(/\S+/g)) {
        const part = pathPart(match[0])
        if (!part.text) continue

        const start = (match.index ?? 0) + part.at
        const last = found[found.length - 1]
        const gap = last ? value.slice(last.end, start) : ''
        if (last && /^\s+$/.test(gap) && !gap.includes('\n') && continues(last.path, part.text)) {
            last.end = start + part.text.length
            last.path = `${last.path} ${part.text}`
            continue
        }
        found.push({ start, end: start + part.text.length, path: part.text })
    }

    return found
}

/** The paths in a piece of text, without the ones that are only part of a word. */
export function candidatesIn(text: string): string[] {
    const found = new Set<string>()

    // A path in backticks is a path as it stands, spaces and all.
    for (const match of text.matchAll(/`([^`\n]+)`/g)) {
        const path = clean(match[1].trim())
        if (path && looksLikePath(path)) found.add(path)
    }

    // A path on a line of its own, in the text or in a code block.
    for (const line of text.split('\n')) {
        const path = wholeLinePath(line)
        if (path) found.add(path)
    }

    const plain = text.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]+`/g, ' ')
    for (const word of words(plain)) {
        const path = clean(word.path)
        if (!path || path.includes('://')) continue
        if (looksLikePath(path)) found.add(path)
    }

    return [...found]
}

interface MdNode {
    type: string
    value?: string
    url?: string
    children?: MdNode[]
    position?: { start?: { offset?: number }; end?: { offset?: number } }
}

/** The text as it was written: markdown eats the backslash in a path like `a\.b`. */
function rawOf(node: MdNode, source: string): string {
    const start = node.position?.start?.offset
    const end = node.position?.end?.offset
    if (start === undefined || end === undefined) return node.value ?? ''
    return source.slice(start, end)
}

function splitText(value: string): MdNode[] {
    return splitTokens(value)
}

function splitTokens(value: string): MdNode[] {
    const parts: MdNode[] = []
    let cursor = 0

    for (const word of words(value)) {
        const path = clean(word.path)
        if (!path || !looksLikePath(path)) continue

        if (cursor < word.start) parts.push({ type: 'text', value: value.slice(cursor, word.start) })
        parts.push({
            type: 'link',
            url: `file:${encodeURIComponent(path)}`,
            children: [{ type: 'text', value: path }]
        })

        cursor = word.end
    }

    if (cursor === 0) return [{ type: 'text', value }]
    if (cursor < value.length) parts.push({ type: 'text', value: value.slice(cursor) })
    return parts
}

function walk(node: MdNode, source: string): void {
    const children = node.children
    if (!children) return

    for (let index = 0; index < children.length; index++) {
        const child = children[index]

        if (child.type === 'link' || child.type === 'linkReference') continue

        if (child.type === 'text') {
            const parts = splitText(rawOf(child, source))
            if (parts.some((part) => part.type === 'link')) {
                children.splice(index, 1, ...parts)
                index += parts.length - 1
            }
            continue
        }

        if (child.type === 'inlineCode') {
            const path = clean((child.value ?? '').trim())
            if (path && looksLikePath(path)) {
                children.splice(index, 1, {
                    type: 'link',
                    url: `file:${encodeURIComponent(path)}`,
                    children: [{ type: 'text', value: path }]
                })
            }
            continue
        }

        walk(child, source)
    }
}

/** Turns the paths in the text into links, which the renderer turns into downloads. */
export function remarkFileLinks(): (tree: MdNode, file: { value?: unknown }) => void {
    return (tree, file) => walk(tree, String(file.value ?? ''))
}

/*
 * Each path's last answer, found or not, kept for a while: a reply that is still streaming
 * renders many times, and a path that is not there must not be asked about on every render.
 * After the while it is asked again, so a file made or deleted since shows as it is.
 */
const CHECK_TTL_MS = 30_000

interface Store {
    checked: Map<string, { file: FileInfo | null; at: number }>
    pending: Map<string, Set<string>>
    listeners: Set<() => void>
    version: number
}

const store: Store = {
    checked: new Map(),
    pending: new Map(),
    listeners: new Set(),
    version: 0
}

function isFresh(cwd: string | null, path: string): boolean {
    const entry = store.checked.get(key(cwd, path))
    return entry !== undefined && Date.now() - entry.at < CHECK_TTL_MS
}

function key(cwd: string | null, path: string): string {
    return `${cwd ?? ''}\u0000${path}`
}

function notify(): void {
    store.version += 1
    for (const listener of store.listeners) listener()
}

let timer: ReturnType<typeof setTimeout> | null = null

function flush(): void {
    timer = null
    for (const [cwd, paths] of store.pending) {
        const list = [...paths]
        store.pending.delete(cwd)
        void window.api.files
            .check(list, cwd || null)
            .then((files) => {
                const at = Date.now()
                const found = new Map(files.map((file) => [file.path, file]))
                for (const path of list) {
                    store.checked.set(key(cwd || null, path), { file: found.get(path) ?? null, at })
                }
                notify()
            })
            .catch(() => {})
    }
}

function request(paths: string[], cwd: string | null): void {
    const name = cwd ?? ''
    const waiting = store.pending.get(name) ?? new Set<string>()
    store.pending.set(name, waiting)

    for (const path of paths) {
        if (isFresh(cwd, path)) continue
        waiting.add(path)
    }

    if (waiting.size === 0) return
    if (timer === null) timer = setTimeout(flush, 60)
}

function subscribe(listener: () => void): () => void {
    store.listeners.add(listener)
    return () => {
        store.listeners.delete(listener)
    }
}

/** The files among `paths` that are there, as the machine sees them. */
export function useFileLinks(paths: string[], cwd: string | null): Map<string, FileInfo> {
    const wanted = useMemo(() => [...new Set(paths)], [paths])

    useEffect(() => {
        request(wanted, cwd)
    }, [wanted, cwd])

    const version = useSyncExternalStore(subscribe, () => store.version)

    return useMemo(() => {
        const found = new Map<string, FileInfo>()
        for (const path of wanted) {
            const file = store.checked.get(key(cwd, path))?.file
            if (file) found.set(path, file)
        }
        return found
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [wanted, cwd, version])
}
