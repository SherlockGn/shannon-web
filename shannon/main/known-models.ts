import { app } from './web/host'
import { readFileSync } from 'fs'
import { join } from 'path'
import type { ModelChoice } from '@shared/session-events'
import { capabilities } from './capabilities'

let models: ModelChoice[] = []

function catalogueFile(): string {
    const base = app.getAppPath().replace(/\.asar$/, '.asar.unpacked')
    return join(base, 'resources', 'known-models.json')
}

export function loadKnownModels(): void {
    const path = catalogueFile()
    try {
        const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
        models = Array.isArray(parsed) ? (parsed as ModelChoice[]) : []
    } catch (error) {
        models = []
        console.error(`Could not read the model list at ${path}:`, error)
    }
}

export function knownModels(): ModelChoice[] {
    const fetched = capabilities()?.models
    return fetched && fetched.length > 0 ? fetched : models
}
