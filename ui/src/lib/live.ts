import { useEffect, useState } from 'react'
import { isLocalOrigin } from '@renderer/lib/origin'

export const POLL_MS = 5000

export type Source<T> =
    | { kind: 'push'; key: string; on: (listener: (value: T) => void) => () => void }
    | { kind: 'poll'; key: string; read: () => Promise<T>; localOnly?: boolean }

export function push<T>(key: string, on: (listener: (value: T) => void) => () => void): Source<T> {
    return { kind: 'push', key, on }
}

export function poll<T>(
    key: string,
    read: () => Promise<T>,
    { localOnly = false }: { localOnly?: boolean } = {}
): Source<T> {
    return { kind: 'poll', key, read, localOnly }
}

const tickListeners = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | null = null

function tick(): void {
    if (document.hidden) return
    for (const listener of [...tickListeners]) listener()
}

document.addEventListener('visibilitychange', () => {
    if (!document.hidden && tickListeners.size > 0) tick()
})

/** Every POLL_MS while the page is visible, and once when it becomes visible. */
export function onTick(listener: () => void): () => void {
    tickListeners.add(listener)
    timer ??= setInterval(tick, POLL_MS)
    return () => {
        tickListeners.delete(listener)
        if (tickListeners.size === 0 && timer !== null) {
            clearInterval(timer)
            timer = null
        }
    }
}

interface Polled {
    read: () => Promise<unknown>
    listeners: Set<(value: unknown) => void>
    inFlight: Promise<void> | null
    last: { value: unknown; json: string } | null
    stopTicking: () => void
}

// Shared by key: subscribers to the same source share one read.
const polled = new Map<string, Polled>()

function readNow(entry: Polled): Promise<void> {
    entry.inFlight ??= entry
        .read()
        .then(
            (value) => {
                const json = JSON.stringify(value)
                if (entry.last?.json === json) return
                entry.last = { value, json }
                for (const listener of [...entry.listeners]) listener(value)
            },
            (error: unknown) => console.error('poll failed:', error)
        )
        .finally(() => {
            entry.inFlight = null
        })
    return entry.inFlight
}

export function subscribe<T>(
    source: Source<T>,
    listener: (value: T) => void,
    { once = false }: { once?: boolean } = {}
): () => void {
    if (source.kind === 'push') return source.on(listener)

    if (once) {
        let isCurrent = true
        source.read().then(
            (value) => {
                if (isCurrent) listener(value)
            },
            (error: unknown) => console.error('read failed:', error)
        )
        return () => {
            isCurrent = false
        }
    }

    const notify = listener as (value: unknown) => void
    let entry = polled.get(source.key)
    if (entry) {
        entry.listeners.add(notify)
        if (entry.last) notify(entry.last.value)
    } else {
        const created: Polled = {
            read: source.read,
            listeners: new Set([notify]),
            inFlight: null,
            last: null,
            stopTicking: () => {}
        }
        created.stopTicking =
            source.localOnly && !isLocalOrigin() ? () => {} : onTick(() => void readNow(created))
        polled.set(source.key, created)
        entry = created
        void readNow(created)
    }

    const joined = entry
    return () => {
        joined.listeners.delete(notify)
        if (joined.listeners.size > 0) return
        joined.stopTicking()
        polled.delete(source.key)
    }
}

/** Read a polled source now, outside the ticker. */
export function refresh(source: Source<unknown>): Promise<void> {
    if (source.kind === 'push') return Promise.resolve()
    const entry = polled.get(source.key)
    return entry ? readNow(entry) : source.read().then(() => undefined)
}

export function useLive<T>(
    source: Source<T> | null,
    { once = false }: { once?: boolean } = {}
): T | undefined {
    const key = source ? `${source.key}${once ? '#once' : ''}` : null
    const [found, setFound] = useState<{ key: string; value: T } | null>(null)

    useEffect(() => {
        if (!source || key === null) return
        return subscribe(source, (value) => setFound({ key, value }), { once })
        // The key names the source.
    }, [key])

    return found && found.key === key ? found.value : undefined
}
