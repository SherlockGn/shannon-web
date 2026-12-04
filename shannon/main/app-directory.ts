import { mkdirSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'


export function appDirectory(): string {
    const directory = join(homedir(), '.shannon')
    mkdirSync(directory, { recursive: true })
    return directory
}

export function appFile(name: string): string {
    return join(appDirectory(), name)
}
