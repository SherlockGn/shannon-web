import { readdir, readFile } from 'fs/promises'
import { homedir } from 'os'
import { join } from 'path'


export const SESSIONS_REGISTRY_DIR = join(homedir(), '.claude', 'sessions')

export interface PeerSession {
    pid: number
    sessionId: string
    name: string | null
    nameSource: string | null
    cwd: string | null
    kind: string | null
    status: string | null
}

interface RegistryRecord {
    pid?: number
    sessionId?: string
    name?: string
    nameSource?: string
    cwd?: string
    kind?: string
    status?: string
}

export function parsePeerRecord(text: string): PeerSession | null {
    let record: RegistryRecord
    try {
        record = JSON.parse(text) as RegistryRecord
    } catch {
        return null
    }

    if (typeof record.pid !== 'number' || typeof record.sessionId !== 'string') return null

    return {
        pid: record.pid,
        sessionId: record.sessionId,
        name: typeof record.name === 'string' ? record.name : null,
        nameSource: typeof record.nameSource === 'string' ? record.nameSource : null,
        cwd: typeof record.cwd === 'string' ? record.cwd : null,
        kind: typeof record.kind === 'string' ? record.kind : null,
        status: typeof record.status === 'string' ? record.status : null
    }
}

export function findPeerSession(records: PeerSession[], sessionId: string): PeerSession | null {
    return records.find((record) => record.sessionId === sessionId) ?? null
}

export function isProcessAlive(pid: number): boolean {
    try {
        process.kill(pid, 0)
        return true
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'EPERM'
    }
}

export async function readPeerSessions(
    directory: string = SESSIONS_REGISTRY_DIR
): Promise<PeerSession[]> {
    let names: string[]
    try {
        names = await readdir(directory)
    } catch {
        return []
    }

    const records: PeerSession[] = []
    for (const name of names) {
        if (!/^\d+\.json$/.test(name)) continue

        let text: string
        try {
            text = await readFile(join(directory, name), 'utf8')
        } catch {
            continue
        }

        const record = parsePeerRecord(text)
        if (record === null) continue
        if (!isProcessAlive(record.pid)) continue
        records.push(record)
    }

    return records
}

export async function readPeerName(
    sessionId: string,
    directory: string = SESSIONS_REGISTRY_DIR
): Promise<string | null> {
    const records = await readPeerSessions(directory)
    return findPeerSession(records, sessionId)?.name ?? null
}
