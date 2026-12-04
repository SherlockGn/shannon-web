import { createApi, type Bridge } from '@shared/api'
import { SessionChannel } from '@shared/session-events'
import { WindowChannel } from '@shared/window-controls'
import { WEB_EVENTS_PATH, WEB_INFO_PATH, WEB_RPC_PATH } from '@shared/web'


const WINDOW_ONLY = new Set<string>([
    WindowChannel.minimize,
    WindowChannel.toggleMaximize,
    WindowChannel.close,
    WindowChannel.closeAnswer,
    WindowChannel.finished,
    WindowChannel.badge
])

interface WebInfo {
    channel: string
    colorScheme: 'light' | 'dark' | 'system'
}

export async function installWebApi(): Promise<void> {
    const origin = new URLSearchParams(window.location.search).get('backend') ?? ''
    const info = await fetch(`${origin}${WEB_INFO_PATH}`).then((response) => response.json())
    window.api = createApi(createWebBridge(origin, info as WebInfo))
}

function resolveColorScheme(scheme: 'light' | 'dark' | 'system'): 'light' | 'dark' {
    if (scheme !== 'system') return scheme
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function createWebBridge(origin: string, info: WebInfo): Bridge {
    const listeners = new Map<string, Set<(payload: unknown) => void>>()
    let stream: EventSource | null = null

    const invoke = async <T>(channel: string, ...args: unknown[]): Promise<T> => {
        const response = await fetch(`${origin}${WEB_RPC_PATH}/${encodeURIComponent(channel)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ args })
        })
        const body = (await response.json()) as { ok: boolean; value?: T; error?: string }
        if (!body.ok) throw new Error(body.error ?? `${channel} failed`)
        return body.value as T
    }

    const events = (): EventSource => {
        if (stream) return stream

        stream = new EventSource(`${origin}${WEB_EVENTS_PATH}`)
        stream.onmessage = (event) => {
            const { channel, payload } = JSON.parse(event.data) as {
                channel: string
                payload: unknown
            }
            for (const listener of listeners.get(channel) ?? []) listener(payload)
        }
        stream.onopen = () => {
            invoke(SessionChannel.resync).catch((error: unknown) =>
                console.error(`${SessionChannel.resync} failed:`, error)
            )
        }
        return stream
    }

    return {
        invoke,

        send: (channel: string, ...args: unknown[]): void => {
            if (WINDOW_ONLY.has(channel)) return
            void fetch(`${origin}${WEB_RPC_PATH}/${encodeURIComponent(channel)}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ args })
            }).catch((error: unknown) => console.error(`${channel} failed:`, error))
        },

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
        colorScheme: resolveColorScheme(info.colorScheme),
        systemLocale: navigator.language,
        isBrowser: true
    }
}
