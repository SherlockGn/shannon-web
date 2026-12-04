import { AsyncLocalStorage } from 'async_hooks'

/**
 * Which browser tab a request came from.
 *
 * Every tab has its own conversation on screen, so the server has to know who
 * is asking. The tab sends its id with each call; the server runs the handler
 * inside that id here, and anything the handler awaits still sees it — so the
 * session host can ask "whose view is this?" without every method taking an
 * extra argument.
 *
 * Outside a request — a CLI event, a WeChat message, a timer — there is no
 * client, and `currentClient()` is undefined.
 */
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
