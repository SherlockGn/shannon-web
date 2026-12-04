import { useCallback, useState } from 'react'
import type { ContextUsage, McpServer } from '@shared/session-events'
import { useLive } from '@renderer/lib/live'
import { topics } from '@renderer/lib/topics'

interface Keyed<T> {
    key: string | null
    value: T
}

export function useMcpStatus(sessionKey: string | null, isLive: boolean): McpServer[] | null {
    return useLive(isLive ? topics.mcpStatus(sessionKey ?? '') : null) ?? null
}

export interface ContextView {
    usage: ContextUsage | null
    isLoading: boolean
    refresh: () => void
}

export function useContextUsage(sessionKey: string | null, isLive: boolean): ContextView {
    const [found, setFound] = useState<Keyed<ContextUsage> | null>(null)
    const [loadingKey, setLoadingKey] = useState<string | null>(null)

    const refresh = useCallback(() => {
        if (!isLive) return

        setLoadingKey(sessionKey)
        void window.api.session.contextUsage().then((usage) => {
            setLoadingKey(null)
            if (usage) setFound({ key: sessionKey, value: usage })
        })
    }, [sessionKey, isLive])

    return {
        usage: found?.key === sessionKey ? found.value : null,
        isLoading: loadingKey === sessionKey && loadingKey !== null,
        refresh
    }
}
