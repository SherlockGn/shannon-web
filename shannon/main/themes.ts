import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'fs'
import { join } from 'path'
import { appDirectory } from './app-directory'
import { convertTyporaTheme, type ConvertedTheme } from './typora-theme'
import { log, logWarn } from './log'
import type { InstalledTheme } from '@shared/settings'


const OVERRIDE_SUFFIX = '.override.css'

function themesDirectory(): string {
    const directory = join(appDirectory(), 'themes')
    mkdirSync(directory, { recursive: true })
    return directory
}

function readableName(id: string): string {
    const words = id.replace(/[-_]+/g, ' ').trim()
    return words.charAt(0).toUpperCase() + words.slice(1)
}

export function listThemes(): InstalledTheme[] {
    let files: string[]
    try {
        files = readdirSync(themesDirectory())
    } catch {
        return []
    }

    return files
        .filter((name) => name.endsWith('.css') && !name.endsWith(OVERRIDE_SUFFIX))
        .map((name) => {
            const id = name.replace(/\.css$/, '')
            const converted = readTheme(id)
            return {
                id,
                label: readableName(id),
                scheme: (converted?.scheme ?? 'unknown') as InstalledTheme['scheme']
            }
        })
        .sort((left, right) => left.label.localeCompare(right.label))
}

export function readTheme(
    id: string
): { css: string; scheme: string; background: ConvertedTheme['background'] } | null {
    const path = join(themesDirectory(), `${id}.css`)
    if (!existsSync(path)) return null

    try {
        const source = readFileSync(path, 'utf8')
        const scope = `[data-markdown-root][data-prose-layout='theme:${id}']`
        const converted = convertTyporaTheme(source, scope)

        const overridePath = join(themesDirectory(), `${id}${OVERRIDE_SUFFIX}`)
        const override = existsSync(overridePath) ? readFileSync(overridePath, 'utf8') : ''

        return {
            css: [converted.css, override].filter(Boolean).join('\n\n'),
            scheme: converted.scheme,
            background: converted.background
        }
    } catch (error) {
        logWarn('theme.readFailed', { id, message: String(error) })
        return null
    }
}

export function removeTheme(id: string): void {
    for (const name of [`${id}.css`, `${id}${OVERRIDE_SUFFIX}`]) {
        try {
            rmSync(join(themesDirectory(), name), { force: true })
        } catch (error) {
            logWarn('theme.removeFailed', { id, message: String(error) })
        }
    }
    log('theme.removed', { id })
}
