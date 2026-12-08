import { execFileSync } from 'child_process'
import {
    copyFileSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    renameSync,
    rmSync,
    unlinkSync,
    writeFileSync
} from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { UpdateChannel, type CurrentBuild, type UpdateState } from '@shared/update'
import { app } from './app'
import { log, logWarn } from './log'
import { broadcast } from './web/bus'

/** The exit code that asks start.cmd, or pm2, to start the updated server. */
export const RESTART_CODE = 75

const RELEASE_URL = `https://api.github.com/repos/${app.getRepo()}/releases/tags/latest`
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000
const FIRST_CHECK_MS = 30_000
const HEADERS = { Accept: 'application/vnd.github+json', 'User-Agent': 'shannon-web' }

// Replaced and removed files go here rather than being deleted; see replaceInPlace.
const PREVIOUS = '.prev'

// Windows' own tar reads zip files; the GNU tar Git puts on PATH does not.
const TAR = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')

let state: UpdateState = { phase: 'idle' }
let latest: { commit: string; zipUrl: string } | null = null

function setState(next: UpdateState): void {
    state = next
    broadcast(UpdateChannel.changed, next)
}

export function updateState(): UpdateState {
    return state
}

/** The build that is running: its commit (empty when not stamped) and when it was made. */
export function currentBuild(): CurrentBuild {
    return { commit: app.getCommit(), builtAt: app.getBuiltAt() }
}

/** Compares this build's commit with the one the `latest` release was built from. */
export async function checkForUpdate(): Promise<UpdateState> {
    if (state.phase === 'applying') return state
    if (!app.getCommit()) {
        setState({
            phase: 'unavailable',
            reason: 'This build was not made from a commit, so it cannot tell whether it is current.'
        })
        return state
    }

    setState({ phase: 'checking' })
    try {
        const response = await fetch(RELEASE_URL, { headers: HEADERS })
        // The release workflow deletes `latest` before it publishes the new one.
        if (response.status === 404) {
            setState({ phase: 'unavailable', reason: 'No release is published right now.' })
            return state
        }
        if (!response.ok) throw new Error(`GitHub answered ${response.status}`)

        const release = (await response.json()) as {
            target_commitish?: unknown
            published_at?: unknown
            assets?: { name?: unknown; browser_download_url?: unknown }[]
        }
        const zip = release.assets?.find(
            (asset) => typeof asset.name === 'string' && asset.name.endsWith('.zip')
        )
        const commit = release.target_commitish
        if (typeof commit !== 'string' || typeof zip?.browser_download_url !== 'string') {
            throw new Error('The release has no build to download.')
        }

        // A different commit published before this build was made is older, not an update:
        // a build made locally from a newer commit than the release.
        const publishedAt = typeof release.published_at === 'string' ? release.published_at : null
        const isNewer = publishedAt === null || Date.parse(publishedAt) > app.getBuiltAt()

        if (commit === app.getCommit() || !isNewer) {
            latest = null
            setState({ phase: 'current', checkedAt: Date.now() })
        } else {
            latest = { commit, zipUrl: zip.browser_download_url }
            setState({
                phase: 'available',
                commit: commit.slice(0, 7),
                publishedAt
            })
        }
    } catch (error) {
        setState({
            phase: 'error',
            message: error instanceof Error ? error.message : String(error)
        })
    }
    return state
}

/** Checks at startup and every few hours, while the setting asks for it. */
export function startUpdateChecks(isWanted: () => boolean): void {
    const check = (): void => {
        if (isWanted()) void checkForUpdate()
    }
    setTimeout(check, FIRST_CHECK_MS)
    setInterval(check, CHECK_EVERY_MS)
}

/**
 * Downloads the release, puts it in place of this build, and asks for a restart.
 *
 * Nothing is replaced until the download has unpacked into a build, so a failed download
 * leaves the running build as it is.
 */
export async function applyUpdate(restart: () => void): Promise<void> {
    if (!latest) throw new Error('No update to apply. Check for updates first.')
    const { commit, zipUrl } = latest
    setState({ phase: 'applying' })

    const work = mkdtempSync(join(tmpdir(), 'shannon-update-'))
    try {
        const response = await fetch(zipUrl, { headers: { 'User-Agent': HEADERS['User-Agent'] } })
        if (!response.ok) throw new Error(`The download answered ${response.status}`)
        const zip = join(work, 'update.zip')
        writeFileSync(zip, Buffer.from(await response.arrayBuffer()))

        const unpacked = join(work, 'build')
        mkdirSync(unpacked)
        execFileSync(TAR, ['-xf', zip, '-C', unpacked], { windowsHide: true })
        if (!existsSync(join(unpacked, 'server.js'))) {
            throw new Error('The download is not a Shannon Web build.')
        }

        replaceInPlace(app.getAppPath(), unpacked)
        log('update.applied', { commit })
    } catch (error) {
        setState({
            phase: 'error',
            message: error instanceof Error ? error.message : String(error)
        })
        throw error
    } finally {
        rmSync(work, { recursive: true, force: true })
    }

    // After the answer to the request that asked for it has gone out.
    setTimeout(restart, 500)
}

/** Every file under `root`, relative to it, leaving out the previous build kept aside. */
function files(root: string, under = ''): string[] {
    return readdirSync(join(root, under), { withFileTypes: true }).flatMap((entry) => {
        const relative = under ? join(under, entry.name) : entry.name
        if (!under && entry.name === PREVIOUS) return []
        return entry.isDirectory() ? files(root, relative) : [relative]
    })
}

/*
 * Replaces the build in `dist` with the one in `fresh`, while this server runs from it.
 *
 * A native addon the process has loaded can be neither overwritten nor deleted on Windows,
 * but it can be renamed. So every file being replaced or removed is moved into .prev, and the
 * new one is written in its place. The .prev of the update before is cleared first: the
 * restart since then has let go of it. It stays as the copy to go back to by hand.
 *
 * If a step fails part way, the files written are removed and the ones moved are put back.
 */
function replaceInPlace(dist: string, fresh: string): void {
    const previous = join(dist, PREVIOUS)
    rmSync(previous, { recursive: true, force: true })

    const moved: string[] = []
    const written: string[] = []
    const moveAside = (relative: string): void => {
        const to = join(previous, relative)
        mkdirSync(dirname(to), { recursive: true })
        renameSync(join(dist, relative), to)
        moved.push(relative)
    }

    try {
        const incoming = files(fresh)
        const keep = new Set(incoming.map((one) => one.toLowerCase()))
        for (const relative of files(dist)) {
            if (!keep.has(relative.toLowerCase())) moveAside(relative)
        }
        for (const relative of incoming) {
            const target = join(dist, relative)
            if (existsSync(target)) moveAside(relative)
            mkdirSync(dirname(target), { recursive: true })
            copyFileSync(join(fresh, relative), target)
            written.push(relative)
        }
    } catch (error) {
        for (const relative of written) {
            try {
                unlinkSync(join(dist, relative))
            } catch (cleanup) {
                logWarn('update.rollbackFailed', { file: relative, error: String(cleanup) })
            }
        }
        for (const relative of moved) {
            try {
                renameSync(join(previous, relative), join(dist, relative))
            } catch (cleanup) {
                logWarn('update.rollbackFailed', { file: relative, error: String(cleanup) })
            }
        }
        throw error
    }
}
