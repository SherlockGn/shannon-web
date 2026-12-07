import { existsSync, readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { CLAUDE_CONFIG_DIR } from './paths'

/*
 * The Claude Code sessions running now, by id. Each running CLI keeps a record in
 * <config>/sessions/<pid>.json; a record whose process has ended is left over and skipped.
 * One session can have several records, one per process running it, so ids are listed once.
 */
export function runningSessionIds(): string[] {
    const dir = join(CLAUDE_CONFIG_DIR, 'sessions')
    if (!existsSync(dir)) return []

    const ids = new Set<string>()
    for (const name of readdirSync(dir)) {
        if (!name.endsWith('.json')) continue
        try {
            const record: unknown = JSON.parse(readFileSync(join(dir, name), 'utf8'))
            if (typeof record !== 'object' || record === null) continue
            const { sessionId, pid } = record as { sessionId?: unknown; pid?: unknown }
            if (typeof sessionId === 'string' && typeof pid === 'number' && isRunning(pid))
                ids.add(sessionId)
        } catch {
            // Being written, or not a session record.
        }
    }
    return [...ids]
}

function isRunning(pid: number): boolean {
    try {
        // Signal 0 tests that the process exists without touching it.
        process.kill(pid, 0)
        return true
    } catch (error) {
        // EPERM: it exists, under another account.
        return (error as NodeJS.ErrnoException).code === 'EPERM'
    }
}
