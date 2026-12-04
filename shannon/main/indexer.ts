
import { open, stat } from 'fs/promises'
import { createReadStream } from 'fs'
import { homedir } from 'os'
import { join } from 'path'
import { createInterface } from 'readline'
import {
    deleteSession as sdkDeleteSession,
    renameSession as sdkRenameSession
} from '@anthropic-ai/claude-agent-sdk'
import type { Project, Session } from '@shared/types'

interface ShannonNative {
    listProjects(): Promise<string>
    listSessions(projectId: string): Promise<string>
}

const native = require('shannon-native') as ShannonNative

export async function listProjects(): Promise<Project[]> {
    return JSON.parse(await native.listProjects())
}

export async function listSessions(projectId: string): Promise<Session[]> {
    return JSON.parse(await native.listSessions(projectId))
}

export async function deleteSession(sessionId: string, cwd: string | null): Promise<void> {
    await sdkDeleteSession(sessionId, cwd ? { dir: cwd } : undefined)
}

const MAX_TITLE = 200

export async function renameSession(
    sessionId: string,
    cwd: string | null,
    title: string
): Promise<string> {
    const trimmed = title.trim().slice(0, MAX_TITLE)
    if (!trimmed) throw new Error('A session name cannot be empty.')

    await ensureTrailingNewline(transcriptPath0(cwd, sessionId))
    await sdkRenameSession(sessionId, trimmed, cwd ? { dir: cwd } : undefined)
    return trimmed
}

async function ensureTrailingNewline(path: string | null): Promise<void> {
    if (!path) return

    const info = await stat(path).catch(() => null)
    if (!info || info.size === 0) return

    const handle = await open(path, 'r+').catch(() => null)
    if (!handle) return

    try {
        const last = Buffer.alloc(1)
        await handle.read(last, 0, 1, info.size - 1)
        if (last[0] !== 0x0a) await handle.write('\n', info.size)
    } finally {
        await handle.close()
    }
}

function transcriptPath0(cwd: string | null, sessionId: string): string | null {
    if (!cwd) return null
    return transcriptPath(cwd.replace(/[^a-zA-Z0-9]/g, '-'), sessionId)
}

export const PROJECTS_ROOT = join(homedir(), '.claude', 'projects')

export function transcriptPath(projectId: string, sessionId: string): string {
    return join(PROJECTS_ROOT, projectId, `${sessionId}.jsonl`)
}

const TITLE_LINE = /"type"\s*:\s*"(?:ai-title|custom-title)"/

export async function sessionHasTitle(sessionId: string, cwd: string | null): Promise<boolean> {
    const path = transcriptPath0(cwd, sessionId)
    if (!path) return false

    const input = createReadStream(path, { encoding: 'utf8' })
    const lines = createInterface({ input, crlfDelay: Infinity })

    try {
        for await (const line of lines) {
            if (TITLE_LINE.test(line)) return true
        }
        return false
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
        throw error
    } finally {
        lines.close()
        input.destroy()
    }
}

export function subagentDir(projectId: string, sessionId: string): string {
    return join(PROJECTS_ROOT, projectId, sessionId, 'subagents')
}
