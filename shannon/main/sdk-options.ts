import { execFileSync } from 'child_process'
import { existsSync, readFileSync } from 'fs'
import { homedir } from 'os'
import { dirname, extname, join } from 'path'
import type { Options } from '@anthropic-ai/claude-agent-sdk'
import { log, logWarn } from './log'

export const SDK_OPTIONS: Options = {
    systemPrompt: { type: 'preset', preset: 'claude_code' },

    forwardSubagentText: true
}

export function resolveClaudeBinary(): string | null {
    const home = homedir()
    const isWindows = process.platform === 'win32'
    const installerPath = isWindows
        ? join(home, '.local', 'bin', 'claude.exe')
        : join(home, '.local', 'bin', 'claude')

    if (existsSync(installerPath)) {
        log('claude.resolved', { via: 'installer', path: installerPath })
        return installerPath
    }

    const fromPath = fromSearchPath(isWindows)
    if (fromPath) {
        log('claude.resolved', { via: 'PATH', path: fromPath })
        return fromPath
    }

    const fromNpm = isWindows ? fromNpmFolders() : null
    if (fromNpm) log('claude.resolved', { via: 'npm', path: fromNpm })
    else logWarn('claude.notFound', { triedInstaller: installerPath })
    return fromNpm
}

// npm's global folders, when they are not on PATH: the Node install, then per-user.
function fromNpmFolders(): string | null {
    const folders = [dirname(process.execPath), join(homedir(), 'AppData', 'Roaming', 'npm')]
    for (const folder of folders) {
        const shim = join(folder, 'claude.cmd')
        const target = existsSync(shim) ? shimTarget(shim) : null
        if (target) return target
    }
    return null
}

function fromSearchPath(isWindows: boolean): string | null {
    let found: string[]
    try {
        const output = execFileSync(isWindows ? 'where' : 'which', ['claude'], {
            encoding: 'utf8',
            shell: false,
            timeout: 5_000,
            stdio: ['ignore', 'pipe', 'ignore']
        })
        found = output.split(/\r?\n/).filter(Boolean)
    } catch (error) {
        logWarn('claude.searchFailed', {
            message: error instanceof Error ? error.message : String(error)
        })
        return null
    }

    for (const candidate of found) {
        const spawnable = toSpawnable(candidate, isWindows)
        if (spawnable) return spawnable
        logWarn('claude.unusableCandidate', { candidate })
    }
    return null
}

function toSpawnable(candidate: string, isWindows: boolean): string | null {
    if (!existsSync(candidate)) return null

    const extension = extname(candidate).toLowerCase()
    if (!isWindows) return extension === '' || extension === '.js' ? candidate : null
    if (extension === '.exe' || extension === '.js') return candidate
    if (extension !== '.cmd' && extension !== '.bat') return null
    return shimTarget(candidate)
}

// An npm shim's target (cli.js in 1.x, bin\claude.exe in 2.x); the last %dp0% path, not node.exe.
function shimTarget(shim: string): string | null {
    let text: string
    try {
        text = readFileSync(shim, 'utf8')
    } catch {
        return null
    }

    const named = [...text.matchAll(/"%dp0%\\([^"]+\.(?:exe|js))"/gi)].map((match) => match[1])
    const last = named.at(-1)
    if (!last) return null

    const target = join(dirname(shim), last)
    return existsSync(target) ? target : null
}
