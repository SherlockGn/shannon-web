import { execFileSync } from 'child_process'
import { existsSync } from 'fs'
import { homedir } from 'os'
import { dirname, extname, join } from 'path'
import type { Options } from '@anthropic-ai/claude-agent-sdk'
import { log, logWarn } from './log'

export const SDK_OPTIONS: Options = {
    systemPrompt: { type: 'preset', preset: 'claude_code' },

    forwardSubagentText: true
}

export function resolveClaudeBinary(): string | null {
    const fromEnvironment = process.env.CLAUDE_BIN
    if (fromEnvironment) {
        if (existsSync(fromEnvironment)) {
            log('claude.resolved', { via: 'CLAUDE_BIN', path: fromEnvironment })
            return fromEnvironment
        }
        logWarn('claude.envMissing', { path: fromEnvironment })
    }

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
    if (fromPath) log('claude.resolved', { via: 'PATH', path: fromPath })
    else logWarn('claude.notFound', { triedInstaller: installerPath })
    return fromPath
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

    const viaNpmPrefix = join(
        dirname(candidate),
        'node_modules',
        '@anthropic-ai',
        'claude-code',
        'cli.js'
    )
    return existsSync(viaNpmPrefix) ? viaNpmPrefix : null
}
