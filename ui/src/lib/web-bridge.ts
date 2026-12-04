import { createApi, type Bridge } from '@shared/api'
import { SessionChannel } from '@shared/session-events'
import {
    WEB_CLIENT_HEADER,
    WEB_CLIENT_PARAM,
    WEB_EVENTS_PATH,
    WEB_INFO_PATH,
    WEB_RPC_PATH
} from '@shared/web'
import { newId } from '@renderer/lib/uuid'

interface WebInfo {
    channel: string
    colorScheme: 'light' | 'dark' | 'system'
}

const CLIENT_KEY = 'shannon.client'

/**
 * This tab's id, which the server keeps its view under.
 *
 * Per tab and kept across a reload (`sessionStorage`), so a reloaded page
 * comes back to the conversation it had on screen while another tab keeps its
 * own.
 */
function clientId(): string {
    const stored = sessionStorage.getItem(CLIENT_KEY)
    if (stored) return stored
    const minted = newId()
    sessionStorage.setItem(CLIENT_KEY, minted)
    return minted
}

export async function installWebApi(): Promise<void> {
    const origin = new URLSearchParams(window.location.search).get('backend') ?? ''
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
        /*
         * A page that has just connected — a load, a reload, or the stream
         * back after a drop — missed what was pushed before. Asked for once
         * the stream is open, or the answer would be pushed to nobody.
         * `EventSource` fires this again on every reconnect.
         */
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

        channel: info.channel,
        colorScheme: info.colorScheme,
        systemLocale: navigator.language
    }
}
