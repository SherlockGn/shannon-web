import { ZipArchive } from 'archiver'
import { createWriteStream } from 'fs'
import { stat } from 'fs/promises'
import { basename } from 'path'
import { subagentDir, transcriptPath } from './indexer'
import { log, logError } from './log'


export interface SessionArchive {
    path: string
    bytes: number
    hasSubagents: boolean
}

async function present(path: string, kind: 'file' | 'directory'): Promise<boolean> {
    const info = await stat(path).catch(() => null)
    if (!info) return false
    return kind === 'file' ? info.isFile() : info.isDirectory()
}

const FORBIDDEN = new Set(['\\', '/', ':', '*', '?', '"', '<', '>', '|'])

const SPACE = ' '

function isSafe(character: string): boolean {
    return character >= SPACE && !FORBIDDEN.has(character)
}

export function archiveName(title: string | null, sessionId: string): string {
    const slug = [...(title ?? '')]
        .map((character) => (isSafe(character) ? character : SPACE))
        .join('')
        .replace(/\s+/g, SPACE)
        .trim()
        .replace(/^\.+/, '')
        .replace(/[. ]+$/, '')
        .slice(0, 60)
        .trim()

    return slug ? `${slug} (${sessionId.slice(0, 8)}).zip` : `${sessionId}.zip`
}

export async function archiveSession(
    projectId: string,
    sessionId: string,
    destination: string
): Promise<SessionArchive> {
    const transcript = transcriptPath(projectId, sessionId)
    if (!(await present(transcript, 'file'))) {
        throw new Error(`No transcript for ${sessionId}`)
    }

    const sidecar = subagentDir(projectId, sessionId)
    const hasSubagents = await present(sidecar, 'directory')

    const output = createWriteStream(destination)
    const zip = new ZipArchive({ zlib: { level: 9 } })

    const done = new Promise<void>((resolve, reject) => {
        output.on('close', resolve)
        output.on('error', reject)
        zip.on('error', reject)
        zip.on('warning', (error: NodeJS.ErrnoException) => {
            if (error.code === 'ENOENT') reject(error)
            else logError('share.warning', error, { sessionId })
        })
    })

    zip.pipe(output)
    zip.file(transcript, { name: basename(transcript) })
    if (hasSubagents) zip.directory(sidecar, `${sessionId}/subagents`)

    await zip.finalize()
    await done

    const { size } = await stat(destination)
    log('share.written', { sessionId, bytes: size, hasSubagents })

    return { path: destination, bytes: size, hasSubagents }
}
