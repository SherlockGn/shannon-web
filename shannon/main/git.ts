import { readFile, stat } from 'fs/promises'
import { dirname, isAbsolute, join, resolve } from 'path'


export async function currentBranch(cwd: string): Promise<string | null> {
    const gitDir = await findGitDir(cwd)
    if (!gitDir) return null

    try {
        const head = (await readFile(join(gitDir, 'HEAD'), 'utf8')).trim()
        if (!head) return null
        if (!head.startsWith('ref:')) return head.slice(0, 7)

        return (
            head
                .slice(4)
                .trim()
                .replace(/^refs\/heads\//, '') || null
        )
    } catch {
        return null
    }
}

async function findGitDir(cwd: string): Promise<string | null> {
    let dir = resolve(cwd)

    for (;;) {
        const dotGit = join(dir, '.git')
        try {
            const found = await stat(dotGit)
            if (found.isDirectory()) return dotGit

            if (found.isFile()) {
                const pointer = (await readFile(dotGit, 'utf8')).trim()
                if (!pointer.startsWith('gitdir:')) return null
                const target = pointer.slice('gitdir:'.length).trim()
                if (!target) return null
                return isAbsolute(target) ? target : resolve(dir, target)
            }
        } catch {
        }

        const parent = dirname(dir)
        if (parent === dir) return null
        dir = parent
    }
}
