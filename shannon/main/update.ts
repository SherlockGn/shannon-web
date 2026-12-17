import { execFileSync } from 'child_process'
import {
    copyFileSync,
    createWriteStream,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    renameSync,
    rmSync,
    unlinkSync,
    writeFileSync
} from 'fs'
import { Readable } from 'stream'
import { finished } from 'stream/promises'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import type { CurrentBuild, UpdateState } from '@shared/update'
import { UpdateChannel } from '@shared/update'
import { app } from './app'
import { log, logWarn } from './log'
import { broadcast } from './web/bus'

/** The exit code that asks start.cmd, or pm2, to start the updated server. */
export const RESTART_CODE = 75

const RELEASE_URL = `https://api.github.com/repos/${app.getRepo()}/releases/tags/latest`
const HEADERS = { Accept: 'application/vnd.github+json', 'User-Agent': 'shannon-web' }

// Replaced and removed files go here rather than being deleted; see replaceInPlace.
const PREVIOUS = '.prev'

// Windows' own tar reads zip files; the GNU tar Git puts on PATH does not.
const TAR = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')

// Set while an update is being put in place, so a second click does not start another.
let isApplying = false

// The update being put in place now, so it can be stopped and its progress asked for.
interface ActiveUpdate {
    controller: AbortController
    received: number
    total: number
}

let active: ActiveUpdate | null = null

/** The build that is running: its commit (empty when not stamped) and when it was made. */
export function currentBuild(): CurrentBuild {
    return {
        commit: app.getCommit(),
        builtAt: app.getBuiltAt(),
        applying: isApplying,
        progress: active ? { received: active.received, total: active.total } : null
    }
}

/** Stops the update being put in place, if there is one. */
export function cancelUpdate(): void {
    active?.controller.abort()
}

type Release =
    | { kind: 'none'; reason: string }
    | { kind: 'current'; commit: string; publishedAt: string | null }
    | { kind: 'newer'; commit: string; zipUrl: string; publishedAt: string | null }

/** The release address, behind the proxy when one is set. */
function through(proxy: string, url: string): string {
    const base = proxy.trim()
    if (base === '') return url
    return base.endsWith('/') ? `${base}${url}` : `${base}/${url}`
}

/*
 * Asks GitHub for the latest release, every time: nothing is kept between asks, as the
 * release can be replaced at any moment by a newer one.
 *
 * A forced ask takes the release as it is, newer or not, which is how the update flow is
 * tried without a release to wait for.
 */
async function latestRelease(proxy: string, force = false): Promise<Release> {
    if (!app.getCommit()) {
        return {
            kind: 'none',
            reason: 'This build was not made from a commit, so it cannot tell whether it is current.'
        }
    }

    const response = await fetch(through(proxy, RELEASE_URL), { headers: HEADERS })
    // The release workflow deletes `latest` before it publishes the new one.
    if (response.status === 404) return { kind: 'none', reason: 'No release is published right now.' }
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
    if (!force && (commit === app.getCommit() || !isNewer)) {
        return { kind: 'current', commit, publishedAt }
    }
    return { kind: 'newer', commit, zipUrl: zip.browser_download_url, publishedAt }
}

/** Compares this build with the latest release, asked for now. */
export async function checkForUpdate(proxy: string, force = false): Promise<UpdateState> {
    try {
        const release = await latestRelease(proxy, force)
        if (release.kind === 'none') return { phase: 'unavailable', reason: release.reason }
        if (release.kind === 'current') {
            return {
                phase: 'current',
                checkedAt: Date.now(),
                commit: release.commit.slice(0, 7),
                publishedAt: release.publishedAt
            }
        }
        return {
            phase: 'available',
            commit: release.commit.slice(0, 7),
            publishedAt: release.publishedAt
        }
    } catch (error) {
        return { phase: 'error', message: error instanceof Error ? error.message : String(error) }
    }
}

/**
 * Downloads the latest release as it is now, puts it in place of this build, and asks for a
 * restart.
 *
 * Nothing is replaced until the download has unpacked into a build, so a failed download
 * leaves the running build as it is.
 */
export async function applyUpdate(
    restart: () => void,
    proxy: string,
    force = false
): Promise<void> {
    if (isApplying) throw new Error('An update is already being put in place.')
    isApplying = true
    const controller = new AbortController()
    active = { controller, received: 0, total: 0 }
    try {
        const release = await latestRelease(proxy, force)
        if (release.kind === 'none') throw new Error(release.reason)
        if (release.kind === 'current') throw new Error('This build is already the latest.')
        await install(release.commit, through(proxy, release.zipUrl), controller.signal)
    } catch (error) {
        // The page that asked for it may have been reloaded, so it is told how this ended.
        broadcast(
            UpdateChannel.ended,
            controller.signal.aborted
                ? { reason: 'cancelled' }
                : {
                      reason: 'failed',
                      message: error instanceof Error ? error.message : String(error)
                  }
        )
        throw error
    } finally {
        isApplying = false
        active = null
    }

    // After the answer to the request that asked for it has gone out.
    setTimeout(restart, 500)
}

async function install(
    commit: string,
    zipUrl: string,
    signal: AbortSignal
): Promise<void> {
    const work = mkdtempSync(join(tmpdir(), 'shannon-update-'))
    try {
        const response = await fetch(zipUrl, {
            headers: { 'User-Agent': HEADERS['User-Agent'] },
            signal
        })
        if (!response.ok) throw new Error(`The download answered ${response.status}`)
        if (!response.body) throw new Error('The download had no body.')

        const total = Number(response.headers.get('content-length') ?? '0')
        const zip = join(work, 'update.zip')
        const file = createWriteStream(zip)
        // The proxy can be slow, so the bytes are counted as they come.
        let received = 0
        let reported = 0
        try {
            for await (const chunk of Readable.fromWeb(response.body)) {
                received += chunk.length
                file.write(chunk)
                if (active) {
                    active.received = received
                    active.total = total
                }
                if (received - reported >= 16384) {
                    reported = received
                    broadcast(UpdateChannel.progress, { received, total })
                }
                // The proxy sends the whole file and leaves the connection open, so the length
                // it announced is what says the download is done.
                if (total > 0 && received >= total) break
            }
            // The stream is only finished once it is ended: the download is done, the file is not.
            file.end()
            await finished(file)
        } finally {
            // A file that is still open cannot be removed on Windows.
            file.destroy()
        }
        broadcast(UpdateChannel.progress, { received, total })

        const unpacked = join(work, 'build')
        mkdirSync(unpacked)
        execFileSync(TAR, ['-xf', zip, '-C', unpacked], { windowsHide: true })
        if (!existsSync(join(unpacked, 'server.js'))) {
            throw new Error('The download is not a Shannon Web build.')
        }

        replaceInPlace(app.getAppPath(), unpacked)
        log('update.applied', { commit })
    } finally {
        rmSync(work, { recursive: true, force: true })
    }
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
