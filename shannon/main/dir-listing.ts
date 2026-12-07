import { readdir, stat } from 'fs/promises'
import { homedir } from 'os'
import { dirname, join, resolve } from 'path'
import type { DirectoryListing } from '@shared/types'

const DRIVE_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

/* Probing a mapped network drive can block for seconds, so the list is cached
   for a short while rather than probed on every navigation. */
const DRIVE_TTL_MS = 30_000

let cachedDrives: { at: number; drives: string[] } | null = null

async function listDrives(): Promise<string[]> {
    if (process.platform !== 'win32') return []
    if (cachedDrives && Date.now() - cachedDrives.at < DRIVE_TTL_MS) return cachedDrives.drives

    const found = await Promise.all(
        [...DRIVE_LETTERS].map(async (letter) => {
            const root = `${letter}:\\`
            try {
                await stat(root)
                return root
            } catch {
                return null
            }
        })
    )

    const drives = found.filter((root): root is string => root !== null)
    cachedDrives = { at: Date.now(), drives }
    return drives
}

export async function listDirectories(target: string | null): Promise<DirectoryListing> {
    const path = resolve(target?.trim() || homedir())
    const up = dirname(path)
    const parent = up === path ? null : up
    const drives = await listDrives()

    try {
        const entries = await readdir(path, { withFileTypes: true })
        const directories = entries
            .filter((entry) => entry.isDirectory())
            .map((entry) => ({ name: entry.name, path: join(path, entry.name) }))
            .sort((a, b) => a.name.localeCompare(b.name))

        return { path, parent, directories, drives }
    } catch (error) {
        return { path, parent, directories: [], drives, error: listingError(error) }
    }
}

function listingError(error: unknown): NonNullable<DirectoryListing['error']> {
    switch ((error as NodeJS.ErrnoException | null)?.code) {
        case 'ENOENT':
            return 'missing'
        case 'ENOTDIR':
            return 'not-a-folder'
        case 'EACCES':
        case 'EPERM':
            return 'denied'
        default:
            return 'unreadable'
    }
}
