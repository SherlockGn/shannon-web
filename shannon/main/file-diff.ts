import type { FileDiff } from '@shared/session-events'


interface RawHunk {
    oldStart?: unknown
    newStart?: unknown
    lines?: unknown
}

interface RawFileOutput {
    filePath?: unknown
    structuredPatch?: unknown
    type?: unknown
    originalFile?: unknown
    content?: unknown
}

const NEW_FILE_LINE_LIMIT = 400

function newFileDiff(filePath: string, output: RawFileOutput): FileDiff | null {
    if (output.type !== 'create' || typeof output.content !== 'string') return null

    const lines = output.content.split('\n')
    if (lines.at(-1) === '') lines.pop()
    if (lines.length === 0) return null

    const shown = lines.slice(0, NEW_FILE_LINE_LIMIT).map((line) => `+${line}`)
    if (lines.length > shown.length) {
        shown.push(` … ${lines.length - shown.length} more lines`)
    }

    return {
        filePath,
        additions: lines.length,
        deletions: 0,
        hunks: [{ oldStart: 0, newStart: 1, lines: shown }]
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null
}

function toHunk(raw: unknown): FileDiff['hunks'][number] | null {
    if (!isRecord(raw)) return null
    const { oldStart, newStart, lines } = raw as RawHunk
    if (!Array.isArray(lines)) return null

    return {
        oldStart: typeof oldStart === 'number' ? oldStart : 1,
        newStart: typeof newStart === 'number' ? newStart : 1,
        lines: lines.filter((line): line is string => typeof line === 'string')
    }
}

export function extractFileDiff(toolOutput: unknown): FileDiff | null {
    if (!isRecord(toolOutput)) return null

    const { filePath, structuredPatch } = toolOutput as RawFileOutput
    if (typeof filePath !== 'string' || !Array.isArray(structuredPatch)) return null

    const hunks = structuredPatch.map(toHunk).filter((hunk) => hunk !== null)
    if (hunks.length === 0) return newFileDiff(filePath, toolOutput as RawFileOutput)

    let additions = 0
    let deletions = 0
    for (const hunk of hunks) {
        for (const line of hunk.lines) {
            if (line.startsWith('+')) additions += 1
            else if (line.startsWith('-')) deletions += 1
        }
    }

    return { filePath, additions, deletions, hunks }
}

export function extractPlanTaskId(result: unknown): string | undefined {
    if (typeof result !== 'object' || result === null) return undefined
    const task = (result as { task?: unknown }).task
    if (typeof task !== 'object' || task === null) return undefined
    const id = (task as { id?: unknown }).id
    return typeof id === 'string' && id ? id : undefined
}
