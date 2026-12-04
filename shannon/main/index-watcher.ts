import { watch, type FSWatcher } from 'fs'


const QUIET_PERIOD_MS = 700

export function watchProjectIndex(root: string, onChange: () => void): () => void {
    let watcher: FSWatcher | null = null
    let quietTimer: NodeJS.Timeout | null = null

    try {
        watcher = watch(root, { recursive: true }, () => {
            if (quietTimer) clearTimeout(quietTimer)
            quietTimer = setTimeout(onChange, QUIET_PERIOD_MS)
        })
        watcher.on('error', () => undefined)
    } catch {
        return () => undefined
    }

    return () => {
        if (quietTimer) clearTimeout(quietTimer)
        watcher?.close()
    }
}
