import { statSync } from 'fs'
import { homedir } from 'os'
import { basename, isAbsolute, join, resolve } from 'path'
import type { FileInfo } from '@shared/files'

/** The path as the machine sees it: ~ is the home folder, a relative path hangs off the session's folder. */
export function resolvePath(path: string, cwd: string | null): string {
    const text = path.trim()
    if (text.startsWith('~')) {
        const rest = text.slice(1).replace(/^[\\/]/, '')
        return rest ? join(homedir(), rest) : homedir()
    }
    if (isAbsolute(text)) return text
    return cwd ? resolve(cwd, text) : resolve(text)
}

/** The files among `paths` that are there, with the path each one lives at. */
export function checkFiles(paths: string[], cwd: string | null): FileInfo[] {
    const found: FileInfo[] = []
    const seen = new Set<string>()

    for (const path of paths) {
        if (seen.has(path)) continue
        seen.add(path)

        const resolved = resolvePath(path, cwd)
        try {
            const info = statSync(resolved)
            if (!info.isFile()) continue
            found.push({ path, resolved, name: basename(resolved), size: info.size })
        } catch {
        }
    }
    return found
}
