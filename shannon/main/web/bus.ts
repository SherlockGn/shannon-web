type Listener = (channel: string, payload: unknown) => void

/** One event stream per connected tab, by client id. A tab may hold several. */
const listeners = new Map<string, Set<Listener>>()

export function onEvents(clientId: string, listener: Listener): () => void {
    const set = listeners.get(clientId) ?? new Set<Listener>()
    set.add(listener)
    listeners.set(clientId, set)
    return () => {
        set.delete(listener)
        if (set.size === 0) listeners.delete(clientId)
    }
}

/** Push to every connected tab. */
export function broadcast(channel: string, payload?: unknown): void {
    for (const set of listeners.values()) deliver(set, channel, payload)
}

/** Push to every tab but one. */
export function broadcastExcept(
    clientId: string | undefined,
    channel: string,
    payload?: unknown
): void {
    for (const [id, set] of listeners) {
        if (id !== clientId) deliver(set, channel, payload)
    }
}

/** Push to one tab only: what it opened is nobody else's business. */
export function sendToClient(clientId: string, channel: string, payload?: unknown): void {
    const set = listeners.get(clientId)
    if (set) deliver(set, channel, payload)
}

function deliver(set: Set<Listener>, channel: string, payload: unknown): void {
    for (const listener of set) {
        try {
            listener(channel, payload)
        } catch (error) {
            console.error(`web listener failed for ${channel}:`, error)
        }
    }
}
