import { app } from './web/host'
import { BUILD_ID } from '@shared/build-id'
import {
    appendFileSync,
    copyFileSync,
    existsSync,
    mkdirSync,
    renameSync,
    statSync,
    writeFileSync
} from 'fs'
import { dirname } from 'path'
import { appFile } from './app-directory'


const MAX_BYTES = 2 * 1024 * 1024

export function logFile(): string {
    return appFile('shannon.log')
}

let isBroken = false

function write(level: string, event: string, detail?: Record<string, unknown>): void {
    if (isBroken) return

    const now = new Date()
    const offsetMinutes = -now.getTimezoneOffset()
    const localTime = new Date(now.getTime() + offsetMinutes * 60_000).toISOString().slice(0, -1)
    const offset = Math.abs(offsetMinutes)
    const hours = String(Math.floor(offset / 60)).padStart(2, '0')
    const minutes = String(offset % 60).padStart(2, '0')
    const stamp = `${localTime}${offsetMinutes < 0 ? '-' : '+'}${hours}:${minutes}`
    const body = detail && Object.keys(detail).length > 0 ? ` ${safeJson(detail)}` : ''
    const line = `${stamp} ${level.padEnd(5)} ${event}${body}\n`

    if (!app?.isPackaged) process.stdout.write(line)

    try {
        rotateIfLarge()
        appendFileSync(logFile(), line, 'utf8')
    } catch (error) {
        isBroken = true
        console.error('Logging is off — could not write the log file:', error)
    }
}

function rotateIfLarge(): void {
    const path = logFile()
    try {
        if (statSync(path).size < MAX_BYTES) return
    } catch {
        return
    }
    renameSync(path, `${path}.1`)
}

function safeJson(value: unknown): string {
    try {
        return JSON.stringify(value, (_key, item) => (typeof item === 'bigint' ? `${item}n` : item))
    } catch {
        return '"[unserialisable]"'
    }
}

export function log(event: string, detail?: Record<string, unknown>): void {
    write('info', event, detail)
}

export function logWarn(event: string, detail?: Record<string, unknown>): void {
    write('warn', event, detail)
}

export function logError(event: string, error: unknown, detail?: Record<string, unknown>): void {
    const failure = error as NodeJS.ErrnoException | null
    write('error', event, {
        ...detail,
        message: error instanceof Error ? error.message : String(error),
        code: failure?.code,
        syscall: failure?.syscall,
        path: failure?.path,
        stack: error instanceof Error ? error.stack?.split('\n').slice(0, 6).join(' | ') : undefined
    })
}

export function startLog(): void {
    try {
        mkdirSync(dirname(logFile()), { recursive: true })
    } catch {
    }

    try {
        const current = logFile()
        const previous = appFile('shannon.previous.log')
        try {
            if (existsSync(current)) copyFileSync(current, previous)
        } catch {
        }
        writeFileSync(current, '', 'utf8')
    } catch {
    }

    write('info', 'app.start', {
        version: app?.getVersion() ?? 'dev',
        build: BUILD_ID,
        node: process.versions.node,
        platform: `${process.platform} ${process.arch}`,
        packaged: app?.isPackaged ?? false,
        execPath: process.execPath,
        portableDir: process.env.PORTABLE_EXECUTABLE_DIR,
        logFile: logFile(),
        claudeBinEnv: Boolean(process.env.CLAUDE_BIN)
    })
}
