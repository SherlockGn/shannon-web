import type { HostWindow } from './host'

type Listener = (channel: string, payload: unknown) => void

const listeners = new Set<Listener>()

export function onBroadcast(listener: Listener): () => void {
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

export function broadcast(channel: string, payload: unknown): void {
    for (const listener of listeners) {
        try {
            listener(channel, payload)
        } catch (error) {
            console.error(`web listener failed for ${channel}:`, error)
        }
    }
}

export function sendToRenderer(
    window: HostWindow | null,
    channel: string,
    payload?: unknown
): void {
    if (window && !window.isDestroyed()) window.webContents.send(channel, payload)
    broadcast(channel, payload)
}
