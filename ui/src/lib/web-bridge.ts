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

/** Where a tool-result image is served from. */
export function imageUrl(id: string): string {
    return `${backendOrigin}${WEB_IMAGE_PATH}/${encodeURIComponent(id)}`
}

/*
 * Reloads the page once the server has restarted: it waits for the server to stop answering,
 * then to answer again, so the page loads the new build rather than the one going away.
 */
export async function reloadAfterRestart(): Promise<void> {
    const answers = async (): Promise<boolean> => {
        try {
            return (await fetch(`${backendOrigin}${WEB_INFO_PATH}`, { cache: 'no-store' })).ok
        } catch {
            return false
        }
    }
    const pause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 1000))

    for (let tries = 0; tries < 30 && (await answers()); tries++) await pause()
    for (let tries = 0; tries < 120; tries++) {
        if (await answers()) {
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
