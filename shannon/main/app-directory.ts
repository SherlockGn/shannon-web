import { existsSync, mkdirSync, renameSync } from 'fs'
import { homedir } from 'os'
import { dirname, join } from 'path'
import { app } from './web/host'


export function channel(): string {
    const override = process.env.SHANNON_CHANNEL?.trim().toLowerCase()
    if (override) return override

    const name = app?.getName?.() ?? 'shannon'
    return name
        .toLowerCase()
        .replace(/^shannon/, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
}

export function windowTitle(): string {
    const suffix = channel()
    if (!suffix) return 'Shannon'

    return `Shannon ${suffix.charAt(0).toUpperCase()}${suffix.slice(1)}`
}

export function appUserModelId(): string {
    const suffix = channel()
    return suffix ? `com.shannon.app.${suffix}` : 'com.shannon.app'
}

export function appDirectory(): string {
    const suffix = channel()
    const directory = join(homedir(), suffix ? `.shannon-${suffix}` : '.shannon')
    mkdirSync(directory, { recursive: true })
    return directory
}

export function appFile(name: string): string {
    return join(appDirectory(), name)
}

export function migrateFromInstallDirectory(names: readonly string[]): void {
    if (channel()) return

    const previousBase = app.isPackaged ? dirname(process.execPath) : app.getAppPath()

    for (const name of names) {
        const from = join(previousBase, name)
        const to = appFile(name)
        if (!existsSync(from) || existsSync(to)) continue

        try {
            renameSync(from, to)
        } catch {
        }
    }
}
