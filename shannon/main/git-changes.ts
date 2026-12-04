import { execFile } from 'child_process'
import { readFile, stat } from 'fs/promises'
import { join } from 'path'
import { promisify } from 'util'
import type { FileDiff } from '@shared/session-events'
import type { GitChange, GitChanges, GitChangeStatus } from '@shared/types'

const run = promisify(execFile)


const UNTRACKED_SIZE_LIMIT = 256 * 1024

const UNTRACKED_LINE_LIMIT = 400

const DIFF_LIMIT = 2 * 1024 * 1024

const GIT_TIMEOUT_MS = 15_000

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/

export function parseUnifiedDiff(text: string): FileDiff[] {
    const files: FileDiff[] = []
    let current: FileDiff | null = null
    let hunk: FileDiff['hunks'][number] | null = null

    const closeFile = (): void => {
        if (current) files.push(current)
        current = null
        hunk = null
    }

    const lines = text.split('\n')
    if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()

    for (const line of lines) {
        if (line.startsWith('diff --git ')) {
            closeFile()
            current = { filePath: '', additions: 0, deletions: 0, hunks: [] }
            continue
        }
        if (!current) continue

        if (line.startsWith('--- ')) {
            const path = line.slice(4)
            if (!current.filePath && path !== '/dev/null') {
                current.filePath = path.replace(/^a\//, '')
            }
            continue
        }
        if (line.startsWith('+++ ')) {
            const path = line.slice(4)
            if (path !== '/dev/null') current.filePath = path.replace(/^b\//, '')
            continue
        }

        const header = HUNK_HEADER.exec(line)
        if (header) {
            hunk = {
                oldStart: Number(header[1]),
                newStart: Number(header[3]),
                lines: []
            }
            current.hunks.push(hunk)
            continue
        }

        if (!hunk) continue

        if (line.startsWith('+')) {
            current.additions += 1
            hunk.lines.push(line)
        } else if (line.startsWith('-')) {
            current.deletions += 1
            hunk.lines.push(line)
        } else if (line.startsWith(' ') || line === '') {
            hunk.lines.push(line === '' ? ' ' : line)
        }
    }

    closeFile()
    return files.filter((file) => file.filePath)
}

function statusFrom(code: string): GitChangeStatus {
    if (code === '?') return 'untracked'
    if (code === 'A') return 'added'
    if (code === 'D') return 'deleted'
    if (code === 'R') return 'renamed'
    return 'modified'
}

export function parseStatus(output: string): Omit<GitChange, 'additions' | 'deletions'>[] {
    const records = output.split('\0').filter((record) => record.length > 0)
    const files: Omit<GitChange, 'additions' | 'deletions'>[] = []

    for (let index = 0; index < records.length; index += 1) {
        const record = records[index]
        if (record.length < 4) continue

        const staged = record[0]
        const worktree = record[1]
        const path = record.slice(3)

        if (path.endsWith('/')) continue

        if (staged === 'R' || worktree === 'R') index += 1

        files.push({
            path,
            status: statusFrom(staged === ' ' || staged === '?' ? worktree : staged),
            staged: staged !== ' ' && staged !== '?'
        })
    }

    return files
}

async function untrackedDiff(cwd: string, path: string): Promise<FileDiff | null> {
    try {
        const full = join(cwd, path)
        const info = await stat(full)
        if (!info.isFile() || info.size > UNTRACKED_SIZE_LIMIT) return null

        const content = await readFile(full, 'utf8')
        const all = content.split('\n')
        if (all.length > 0 && all[all.length - 1] === '') all.pop()
        const lines = all.slice(0, UNTRACKED_LINE_LIMIT)

        return {
            filePath: path,
            additions: lines.length,
            deletions: 0,
            hunks: [
                {
                    oldStart: 0,
                    newStart: 1,
                    lines: lines.map((line) => `+${line}`)
                }
            ]
        }
    } catch {
        return null
    }
}

export async function readGitChanges(cwd: string): Promise<GitChanges> {
    const options = { cwd, timeout: GIT_TIMEOUT_MS, maxBuffer: DIFF_LIMIT, windowsHide: true }

    const [statusOut, diffOut] = await Promise.all([
        run('git', ['status', '--porcelain', '-z', '-uall'], options),
        run('git', ['diff', 'HEAD', '--no-color', '--no-ext-diff'], { ...options }).catch(
            () => ({ stdout: '' })
        )
    ])

    const text = String(diffOut.stdout)
    const entries = parseStatus(String(statusOut.stdout))
    const byPath = new Map(parseUnifiedDiff(text).map((file) => [file.filePath, file]))

    const files: GitChange[] = []
    const diffs: Record<string, FileDiff> = {}

    for (const entry of entries) {
        const diff =
            byPath.get(entry.path) ??
            (entry.status === 'untracked' ? await untrackedDiff(cwd, entry.path) : null)

        files.push({
            ...entry,
            additions: diff?.additions ?? 0,
            deletions: diff?.deletions ?? 0
        })
        if (diff) diffs[entry.path] = diff
    }

    files.sort((left, right) =>
        left.staged === right.staged
            ? left.path.localeCompare(right.path)
            : Number(right.staged) - Number(left.staged)
    )

    return { files, diffs, truncated: text.length >= DIFF_LIMIT }
}
