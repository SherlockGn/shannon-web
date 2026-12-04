import type { TranscriptEntry } from '@renderer/hooks/sessionReducer'
import { summarizeTool } from '@renderer/lib/tool-summary'


export type TranscriptNode =
    | { kind: 'entry'; entry: TranscriptEntry }
    | {
          kind: 'steps'
          id: number
          entries: TranscriptEntry[]
          startedAt: number
          endedAt: number
          failures: number
          actions: number
          current: string | null
      }

function isStandalone(entry: TranscriptEntry): boolean {
    return (
        entry.kind === 'prompt' ||
        entry.kind === 'assistant' ||
        entry.kind === 'error' ||
        entry.kind === 'question' ||
        entry.kind === 'permission' ||
        entry.kind === 'compact' ||
        (entry.kind === 'tool' && entry.diff !== undefined)
    )
}

const PLAN_TOOLS = new Set(['TaskCreate', 'TaskUpdate', 'TaskGet', 'TaskList', 'TodoWrite'])

export function isPlanCall(entry: TranscriptEntry): boolean {
    return entry.kind === 'tool' && PLAN_TOOLS.has(entry.toolName)
}

function summarise(
    entries: TranscriptEntry[]
): Omit<Extract<TranscriptNode, { kind: 'steps' }>, 'kind' | 'entries' | 'id'> {
    let failures = 0
    let actions = 0
    let current: string | null = null

    for (const entry of entries) {
        if (entry.kind !== 'tool') continue
        actions += 1
        if (entry.status === 'failed') failures += 1
        current = summarizeTool(entry.toolName, entry.input).subject || entry.toolName
    }

    let endedAt = entries[0].at
    for (const entry of entries) {
        endedAt = Math.max(endedAt, entry.at, entry.kind === 'tool' ? (entry.completedAt ?? 0) : 0)
    }

    return {
        startedAt: entries[0].at,
        endedAt,
        failures,
        actions,
        current
    }
}

export function groupTranscript(
    entries: TranscriptEntry[],
    turnStartedAt?: number | null
): TranscriptNode[] {
    const nodes: TranscriptNode[] = []
    let run: TranscriptEntry[] = []

    const flush = (): void => {
        if (run.length === 0) return
        nodes.push({ kind: 'steps', id: run[0].id, entries: run, ...summarise(run) })
        run = []
    }

    const isLastOfRun = (index: number): boolean => {
        const next = entries[index + 1]
        return next === undefined || !isPlanCall(next)
    }

    for (const [index, entry] of entries.entries()) {
        if (isPlanCall(entry)) {
            if (!isLastOfRun(index)) continue
            flush()
            nodes.push({ kind: 'entry', entry })
            continue
        }

        if (isStandalone(entry)) {
            flush()
            nodes.push({ kind: 'entry', entry })
        } else {
            run.push(entry)
        }
    }

    flush()

    if (turnStartedAt != null && nodes.at(-1)?.kind !== 'steps') {
        nodes.push({
            kind: 'steps',
            id: PENDING_ID,
            entries: [],
            startedAt: turnStartedAt,
            endedAt: turnStartedAt,
            failures: 0,
            actions: 0,
            current: null
        })
    }

    return nodes
}

export const PENDING_ID = -1

export interface TranscriptTurn {
    id: number
    nodes: TranscriptNode[]
}

export function groupTurns(nodes: TranscriptNode[]): TranscriptTurn[] {
    const turns: TranscriptTurn[] = []

    for (const node of nodes) {
        const startsTurn = node.kind === 'entry' && node.entry.kind === 'prompt'
        if (startsTurn || turns.length === 0) {
            turns.push({ id: node.kind === 'entry' ? node.entry.id : node.id, nodes: [node] })
        } else {
            turns[turns.length - 1].nodes.push(node)
        }
    }

    return turns
}
