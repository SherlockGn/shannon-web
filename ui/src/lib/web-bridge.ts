import { createApi, type Bridge } from '@shared/api'
import { SessionChannel } from '@shared/session-events'
import {
    WEB_CLIENT_HEADER,
    WEB_CLIENT_PARAM,
    WEB_EVENTS_PATH,
    WEB_FILE_PATH,
    WEB_IMAGE_PATH,
    WEB_INFO_PATH,
    WEB_RPC_PATH
} from '@shared/web'
import { newId } from '@renderer/lib/uuid'

interface WebInfo {
    colorScheme: 'light' | 'dark' | 'system'
    /** The build the server runs, empty when it was not stamped. */
    commit: string | null
}

const CLIENT_KEY = 'shannon.client'

function clientId(): string {
    const stored = localStorage.getItem(CLIENT_KEY)
    if (stored) return stored
    const minted = newId()
    localStorage.setItem(CLIENT_KEY, minted)
    return minted
}

/** The server the page talks to; empty when it is the page's own origin. */
let backendOrigin = ''

/** The build this page was served from; another one means the server was updated. */
let servedCommit: string | null = null

/** Where a tool-result image is served from. */
export function imageUrl(id: string): string {
    return `${backendOrigin}${WEB_IMAGE_PATH}/${encodeURIComponent(id)}`
}

/** A path on the server this page talks to. */
export function backendUrl(path: string): string {
    return `${backendOrigin}${path}`
}

/*
 * Reloads the page once the server has restarted: it waits for the server to run another
 * build, and falls back to waiting for it to go away and come back.
 */
export async function reloadAfterRestart(): Promise<void> {
    const read = async (): Promise<WebInfo | null> => {
        try {
            const response = await fetch(`${backendOrigin}${WEB_INFO_PATH}`, { cache: 'no-store' })
            return (await response.json()) as WebInfo
        } catch {
            return null
        }
    }
    const pause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 2000))
    let gone = false

    for (let tries = 0; tries < 300; tries++) {
        const info = await read()
        if (!info) {
            gone = true
        } else if (gone || (servedCommit !== null && info.commit !== servedCommit)) {
            window.location.reload()
            return
        }
        await pause()
    }
}

/** A bundled plugin's page. */
export function pluginPageUrl(name: string): string {
    return `${backendOrigin}/p/${encodeURIComponent(name)}`
}

/** A file on the machine, as a download. */
export function fileUrl(path: string, cwd?: string | null): string {
    const query = new URLSearchParams({ path })
    if (cwd) query.set('cwd', cwd)
    return `${backendOrigin}${WEB_FILE_PATH}?${query}`
}

export async function installWebApi(): Promise<void> {
    const origin = new URLSearchParams(window.location.search).get('backend') ?? ''
    backendOrigin = origin
    const info = await fetch(`${origin}${WEB_INFO_PATH}`).then((response) => response.json())
    servedCommit = (info as WebInfo).commit ?? null
    window.api = createApi(createWebBridge(origin, clientId(), info as WebInfo))
}

function createWebBridge(origin: string, client: string, info: WebInfo): Bridge {
    const listeners = new Map<string, Set<(payload: unknown) => void>>()
    let stream: EventSource | null = null

    const invoke = async <T>(channel: string, ...args: unknown[]): Promise<T> => {
        const response = await fetch(`${origin}${WEB_RPC_PATH}/${encodeURIComponent(channel)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', [WEB_CLIENT_HEADER]: client },
            body: JSON.stringify({ args })
        })
        const body = (await response.json()) as { ok: boolean; value?: T; error?: string }
        if (!body.ok) throw new Error(body.error ?? `${channel} failed`)
        return body.value as T
    }

    const events = (): EventSource => {
        if (stream) return stream

        const query = new URLSearchParams({ [WEB_CLIENT_PARAM]: client })
        stream = new EventSource(`${origin}${WEB_EVENTS_PATH}?${query}`)
        stream.onmessage = (event) => {
            const { channel, payload } = JSON.parse(event.data) as {
                channel: string
                payload: unknown
            }
            for (const listener of listeners.get(channel) ?? []) listener(payload)
        }
        // Every (re)connect: the page missed what was pushed before it listened.
        stream.onopen = () => {
            invoke(SessionChannel.resync).catch((error: unknown) =>
                console.error(`${SessionChannel.resync} failed:`, error)
            )
        }
        return stream
    }

    return {
        invoke,

        on: <T>(channel: string, listener: (payload: T) => void): (() => void) => {
            const set = listeners.get(channel) ?? new Set<(payload: unknown) => void>()
            set.add(listener as (payload: unknown) => void)
            listeners.set(channel, set)
            events()

            return () => {
                set.delete(listener as (payload: unknown) => void)
            }
        },

        pathForFile: (): string => '',

        colorScheme: info.colorScheme
    }
}
