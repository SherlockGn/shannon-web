import { AsyncLocalStorage } from 'async_hooks'

// The calling tab's id, kept across awaits inside a request.
const store = new AsyncLocalStorage<string>()

/** Ids are minted by the browser; anything else is refused. */
const CLIENT_ID = /^[A-Za-z0-9-]{8,64}$/

export function isClientId(value: unknown): value is string {
    return typeof value === 'string' && CLIENT_ID.test(value)
}

export function runAsClient<T>(clientId: string, action: () => T): T {
    return store.run(clientId, action)
}

export function currentClient(): string | undefined {
    return store.getStore()
}
