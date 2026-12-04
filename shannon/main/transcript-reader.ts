import { createReadStream } from 'fs'
import { readdir, readFile, stat } from 'fs/promises'
import { join } from 'path'
import { createInterface } from 'readline'
import type { PermissionMode, SessionEvent } from '@shared/session-events'
import { extractFileDiff, extractPlanTaskId } from './file-diff'
import { splitToolResult } from './tool-images'


const MAX_RESULT_CHARS = 12_000

interface RawLine {
    type?: string
    uuid?: string
    parentUuid?: string | null
    subtype?: string
    isSidechain?: boolean
    timestamp?: string
    origin?: { kind?: string }
    promptSource?: string
    message?: { content?: unknown; stop_reason?: string | null; model?: string }
    permissionMode?: string
    interruptedMessageId?: string
    toolUseResult?: unknown
    attachment?: {
        type?: string
        prompt?: string
        commandMode?: string
        source_uuid?: string
        origin?: { kind?: string }
    }
    compactMetadata?: {
        trigger?: 'manual' | 'auto'
        preTokens?: number
        postTokens?: number
        cumulativeDroppedTokens?: number
        durationMs?: number
    }
}

const MODES: string[] = ['default', 'acceptEdits', 'plan', 'bypassPermissions']

const SYNTHETIC_MODEL = '<synthetic>'

const HUMAN_PROMPT_SOURCES = new Set(['typed', 'queued', 'sdk'])

interface RawBlock {
    type: string
    text?: string
    thinking?: string
    id?: string
    name?: string
    input?: unknown
    tool_use_id?: string
    is_error?: boolean
    content?: unknown
}

function isHumanTurn(line: RawLine): boolean {
    if (line.origin?.kind !== undefined) return line.origin.kind === 'human'
    return HUMAN_PROMPT_SOURCES.has(line.promptSource ?? '')
}

function toBlocks(content: unknown): RawBlock[] {
    return Array.isArray(content) ? (content as RawBlock[]) : []
}

function flattenResult(text: string): string {
    return text.length > MAX_RESULT_CHARS ? `${text.slice(0, MAX_RESULT_CHARS)}\n… truncated` : text
}

function eventsFromLine(
    line: RawLine,
    includeSidechain: boolean,
    parentToolUseId?: string
): SessionEvent[] {
    if (line.isSidechain && !includeSidechain) return []

    if (line.type === 'user') {
        const content = line.message?.content
        const blocks = toBlocks(content)

        const results = blocks
            .filter((block) => block.type === 'tool_result' && block.tool_use_id)
            .map((block) => {
                const split = splitToolResult(block.content)
                return {
                    kind: 'toolResult' as const,
                    toolUseId: block.tool_use_id as string,
                    content: flattenResult(split.text),
                    isError: block.is_error === true,
                    images: split.images.length > 0 ? split.images : undefined,
                    diff: extractFileDiff(line.toolUseResult) ?? undefined,
                    planTaskId: extractPlanTaskId(line.toolUseResult),
                    parentToolUseId
                }
            })
        if (results.length > 0) return results

        if (line.interruptedMessageId) return [{ kind: 'interrupted' }]

        if (!isHumanTurn(line)) return []

        if (parentToolUseId) return []

        const text =
            typeof content === 'string'
                ? content
                : blocks
                      .filter((block) => block.type === 'text')
                      .map((block) => block.text ?? '')
                      .join('\n')

        return text.trim() ? [{ kind: 'userPrompt', text, uuid: line.uuid }] : []
    }

    if (line.type === 'assistant') {
        return toBlocks(line.message?.content).flatMap((block): SessionEvent[] => {
            if (block.type === 'thinking' && block.thinking?.trim()) {
                return [{ kind: 'thinking', text: block.thinking, parentToolUseId }]
            }
            if (block.type === 'text' && block.text?.trim()) {
                return [{ kind: 'assistantText', text: block.text, parentToolUseId }]
            }
            if (block.type === 'tool_use' && block.id && block.name) {
                return [
                    {
                        kind: 'toolUse',
                        toolUseId: block.id,
                        toolName: block.name,
                        input: (block.input ?? {}) as Record<string, unknown>,
                        parentToolUseId
                    }
                ]
            }
            return []
        })
    }

    if (line.type === 'system' && line.subtype === 'compact_boundary' && !parentToolUseId) {
        const meta = line.compactMetadata
        return [
            {
                kind: 'compactEnded',
                trigger: meta?.trigger,
                preTokens: meta?.preTokens,
                postTokens: meta?.postTokens,
                droppedTokensTotal: meta?.cumulativeDroppedTokens,
                durationMs: meta?.durationMs
            }
        ]
    }

    if (line.type === 'attachment' && line.attachment?.type === 'queued_command') {
        const attachment = line.attachment
        const text = attachment.prompt ?? ''

        if (!text.trim()) return []
        if (attachment.commandMode !== 'prompt') return []
        if (attachment.origin && attachment.origin.kind !== 'human') return []
        return parentToolUseId ? [] : [{ kind: 'userPrompt', text }]
    }

    return []
}

type PendingPrompt = { index: number; isQueued: boolean } | null

function abandons(
    previous: PendingPrompt,
    nextIsQueued: boolean
): previous is { index: number; isQueued: boolean } {
    return previous !== null && !previous.isQueued && !nextIsQueued
}

export interface TranscriptRead {
    events: SessionEvent[]
    isPartial: boolean
    bytes: number
    bytesRead: number
    lastModel: string | null
    lastPermissionMode: PermissionMode | null

    hasBranching: boolean
}

export async function readTranscript(
    path: string,
    options: {
        tailBytes?: number
        includeSidechain?: boolean
        liveUuids?: Set<string>
        parentToolUseId?: string
    } = {}
): Promise<TranscriptRead> {
    const { size } = await stat(path)
    const start = options.tailBytes ? Math.max(0, size - options.tailBytes) : 0
    const isPartial = start > 0

    const events: SessionEvent[] = []
    let lastPrompt: PendingPrompt = null
    let lastModel: string | null = null
    let lastPermissionMode: PermissionMode | null = null

    const conversationalChildren = new Map<string, number>()
    const seenUuids = new Set<string>()
    const parentRefs: string[] = []
    let branchInWindow = false

    const lines = createInterface({
        input: createReadStream(path, { encoding: 'utf8', start }),
        crlfDelay: Infinity
    })

    let isFirstLine = true

    for await (const raw of lines) {
        const skip = isFirstLine && isPartial
        isFirstLine = false
        if (skip) continue
        if (!raw.trim()) continue

        let line: RawLine
        try {
            line = JSON.parse(raw) as RawLine
        } catch {
            continue
        }

        if (line.uuid) seenUuids.add(line.uuid)
        if (typeof line.parentUuid === 'string') {
            parentRefs.push(line.parentUuid)
            if (line.type === 'user' || line.type === 'assistant') {
                const count = (conversationalChildren.get(line.parentUuid) ?? 0) + 1
                conversationalChildren.set(line.parentUuid, count)
                if (count > 1) branchInWindow = true
            }
        }

        if (options.liveUuids && line.uuid && !options.liveUuids.has(line.uuid)) continue

        const at = line.timestamp ? Date.parse(line.timestamp) : Number.NaN

        if (
            line.type === 'assistant' &&
            typeof line.message?.model === 'string' &&
            line.message.model !== SYNTHETIC_MODEL
        ) {
            lastModel = line.message.model
        }

        if (MODES.includes(line.permissionMode as PermissionMode)) {
            lastPermissionMode = line.permissionMode as PermissionMode
        }

        for (const event of eventsFromLine(
            line,
            options.includeSidechain === true,
            options.parentToolUseId
        )) {
            if (event.kind === 'userPrompt') {
                const isQueued = line.promptSource === 'queued'
                if (abandons(lastPrompt, isQueued)) events.splice(lastPrompt.index, 1)
                lastPrompt = { index: events.length, isQueued }
            } else if (lastPrompt) {
                lastPrompt = null
            }

            events.push(Number.isNaN(at) ? event : { ...event, at })
        }
    }

    const orphans = new Set(parentRefs.filter((uuid) => !seenUuids.has(uuid)))

    return {
        events,
        isPartial,
        bytes: size,
        bytesRead: size - start,
        lastModel,
        lastPermissionMode,
        hasBranching: branchInWindow || orphans.size > 1
    }
}

interface SubagentMeta {
    agentType?: string
    description?: string
    toolUseId?: string
    spawnDepth?: number
}

const SUBAGENT_TAIL_BYTES = 512 * 1024

export async function readSubagentTranscripts(directory: string): Promise<SessionEvent[]> {
    let entries: string[]
    try {
        entries = await readdir(directory)
    } catch {
        return []
    }

    const events: SessionEvent[] = []

    for (const entry of entries) {
        if (!entry.endsWith('.jsonl')) continue

        const metaPath = join(directory, `${entry.slice(0, -'.jsonl'.length)}.meta.json`)
        const meta = await readFile(metaPath, 'utf8')
            .then((text) => JSON.parse(text) as SubagentMeta)
            .catch(() => null)

        if (!meta?.toolUseId) continue

        const read = await readTranscript(join(directory, entry), {
            includeSidechain: true,
            parentToolUseId: meta.toolUseId,
            tailBytes: SUBAGENT_TAIL_BYTES
        }).catch(() => null)

        if (read) events.push(...read.events)
    }

    return events
}
