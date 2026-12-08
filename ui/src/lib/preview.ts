import { useSyncExternalStore } from 'react'
import type { FileInfo } from '@shared/files'
import { resolveLanguage } from './highlighter'

/*
 * The file being looked at, shared by everything that can open one: the links
 * in the text and the files the tools touched open the same preview.
 */

let target: FileInfo | null = null
const listeners = new Set<() => void>()

function notify(): void {
    for (const one of listeners) one()
}

export function openPreview(file: FileInfo): void {
    target = file
    notify()
}

export function closePreview(): void {
    target = null
    notify()
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

export function usePreviewTarget(): FileInfo | null {
    return useSyncExternalStore(subscribe, () => target, () => null)
}

/** What the window that looks at the file is opened by. */
export function previewInNewWindow(file: FileInfo): void {
    const url = new URL(window.location.href)
    url.searchParams.set('preview', file.resolved)
    window.open(url.toString(), '_blank')
}

/* What the viewer opens, by the extension of the file. */
const DOCUMENTS: Record<string, string> = {
    pdf: 'pdf',
    docx: 'docx',
    xlsx: 'xlsx',
    csv: 'csv',
    rtf: 'rtf',
    html: 'html',
    htm: 'html',
    png: 'png',
    jpg: 'jpg',
    jpeg: 'jpg',
    gif: 'gif',
    bmp: 'bmp',
    webp: 'webp',
    tif: 'tif',
    tiff: 'tif',
    mp4: 'video/mp4',
    m4v: 'video/mp4',
    mov: 'video/quicktime',
    avi: 'video/x-msvideo'
}

const PLAIN = new Set(['txt', 'log'])

/* Rendered by the app's own Markdown, so tables and code look as they do in a transcript. */
const MARKDOWN = new Set(['md', 'markdown'])

/* Code and plain text, which are shown as text, not handed to the viewer. */
const CODE = new Set([
    'ts',
    'tsx',
    'js',
    'jsx',
    'mjs',
    'cjs',
    'json',
    'jsonc',
    'css',
    'scss',
    'less',
    'xml',
    'yml',
    'yaml',
    'toml',
    'ini',
    'conf',
    'env',
    'sh',
    'bash',
    'bat',
    'ps1',
    'py',
    'rb',
    'go',
    'rs',
    'java',
    'kt',
    'c',
    'h',
    'cpp',
    'hpp',
    'cs',
    'php',
    'swift',
    'sql',
    'vue',
    'svelte',
    'diff',
    'patch'
])

export type PreviewKind = 'doc' | 'text' | 'code' | 'markdown'

function extension(name: string): string {
    const dot = name.lastIndexOf('.')
    return dot < 0 ? '' : name.slice(dot + 1).toLowerCase()
}

/** How the file is shown, or null when it cannot be looked at. */
export function previewKind(name: string): PreviewKind | null {
    const ext = extension(name)
    if (ext in DOCUMENTS) return 'doc'
    if (MARKDOWN.has(ext)) return 'markdown'
    if (PLAIN.has(ext)) return 'text'
    if (CODE.has(ext)) return 'code'
    return null
}

/** The kind of document the viewer is given, for the files it opens. */
export function previewType(name: string): string | null {
    return DOCUMENTS[extension(name)] ?? null
}

/** The language a code file is highlighted as, when there is a grammar for it. */
export function previewLanguage(name: string): string | null {
    const ext = extension(name)
    return resolveLanguage(ext) ? ext : null
}

/* The viewer takes the whole file into the page; past this it is too much. */
const LIMIT = 50 * 1024 * 1024

/** Whether the file can be looked at: of a kind it knows, and not too big. */
export function canPreview(file: FileInfo): boolean {
    return previewKind(file.name) !== null && file.size <= LIMIT
}
