import { existsSync, mkdirSync, renameSync } from 'fs'
import { homedir } from 'os'
import { dirname, join } from 'path'
import { app } from './app'


export function appDirectory(): string {
    const directory = join(homedir(), '.shannon')
    mkdirSync(directory, { recursive: true })
    return directory
}

export function appFile(name: string): string {
    return join(appDirectory(), name)
}

export function migrateFromInstallDirectory(names: readonly string[]): void {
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
