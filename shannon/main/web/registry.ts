export type RpcHandler = (event: unknown, ...args: unknown[]) => unknown

const handlers = new Map<string, RpcHandler>()

export function registerRpc(channel: string, handler: RpcHandler): void {
    handlers.set(channel, handler)
}

export function rpcHandler(channel: string): RpcHandler | undefined {
    return handlers.get(channel)
}
