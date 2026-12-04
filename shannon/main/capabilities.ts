import { readFileSync, statSync, writeFileSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'
import type { ModelChoice, SlashCommand } from '@shared/session-events'
import { appFile } from './app-directory'
import { log, logWarn } from './log'
import { resolveClaudeBinary } from './sdk-options'

export interface Capabilities {
    binary: string
    fetchedAt: string
    config?: string
    models: ModelChoice[]
    commands: SlashCommand[]
    commandNames?: string[]
}

const CACHE_FILE = 'capabilities.json'

const MAX_AGE_MS = 24 * 60 * 60 * 1000

let cached: Capabilities | null = null

function binaryStamp(): string | null {
    const path = resolveClaudeBinary()
    if (!path) return null

    try {
        const info = statSync(path)
        return `${path}|${info.size}|${Math.round(info.mtimeMs)}`
    } catch {
        return null
    }
}

function configStamp(): string {
    const home = homedir()
    const files = [
        join(home, '.claude', 'settings.json'),
        join(home, '.claude', 'settings.local.json')
    ]

    return files
        .map((path) => {
            try {
                const info = statSync(path)
                return `${path}|${info.size}|${Math.round(info.mtimeMs)}`
            } catch {
                return `${path}|absent`
            }
        })
        .join(';')
}

export function loadCapabilities(): void {
    try {
        const parsed: unknown = JSON.parse(readFileSync(appFile(CACHE_FILE), 'utf8'))
        cached = isCapabilities(parsed) ? parsed : null
    } catch {
        cached = null
    }
}

export function capabilities(): Capabilities | null {
    return cached
}

export function cacheModels(models: ModelChoice[]): void {
    if (models.length === 0 || !cached) return
    write({ ...cached, models })
}

function isFresh(): boolean {
    if (!cached) return false

    const stamp = binaryStamp()
    if (stamp === null || stamp !== cached.binary) return false

    if (cached.config !== configStamp()) return false

    const age = Date.now() - Date.parse(cached.fetchedAt)
    return Number.isFinite(age) && age >= 0 && age < MAX_AGE_MS
}

export async function refreshCapabilities(
    fetch: () => Promise<{ models: ModelChoice[]; commands: SlashCommand[] }>
): Promise<void> {
    if (isFresh()) {
        log('capabilities.cached', {
            models: cached?.models.length ?? 0,
            commands: cached?.commands.length ?? 0,
            fetchedAt: cached?.fetchedAt
        })
        return
    }

    const startedAt = Date.now()
    try {
        const { models, commands } = await fetch()

        if (models.length === 0 && commands.length === 0) {
            logWarn('capabilities.empty', { ms: Date.now() - startedAt })
            return
        }

        write({
            binary: binaryStamp() ?? '(unidentified)',
            fetchedAt: new Date().toISOString(),
            models,
            commands
        })
        log('capabilities.fetched', {
            models: models.length,
            commands: commands.length,
            ms: Date.now() - startedAt
        })
    } catch (error) {
        logWarn('capabilities.failed', { message: String(error), ms: Date.now() - startedAt })
    }
}

export async function observe(names: string[], ask: () => Promise<SlashCommand[]>): Promise<void> {
    if (names.length === 0 || !cached) return
    if (cached.commandNames && sameNames(names, cached.commandNames)) return

    try {
        const commands = await ask()
        if (commands.length === 0) return

        const was = cached.commands.length
        write({
            ...cached,
            fetchedAt: new Date().toISOString(),
            commands,
            commandNames: names
        })
        log('capabilities.observed', { commands: commands.length, was })
    } catch (error) {
        logWarn('capabilities.observeFailed', { message: String(error) })
    }
}

function sameNames(left: readonly string[], right: readonly string[]): boolean {
    if (left.length !== right.length) return false
    const known = new Set(right)
    return left.every((one) => known.has(one))
}

function write(next: Capabilities): void {
    cached = { ...next, config: configStamp() }
    try {
        writeFileSync(appFile(CACHE_FILE), `${JSON.stringify(next, null, 4)}\n`, 'utf8')
    } catch (error) {
        logWarn('capabilities.writeFailed', { message: String(error) })
    }
}

function isCapabilities(value: unknown): value is Capabilities {
    if (typeof value !== 'object' || value === null) return false
    const one = value as Partial<Capabilities>
    return (
        typeof one.binary === 'string' &&
        typeof one.fetchedAt === 'string' &&
        Array.isArray(one.models) &&
        Array.isArray(one.commands)
    )
}
