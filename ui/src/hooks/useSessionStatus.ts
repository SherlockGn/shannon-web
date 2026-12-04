import { useCallback, useEffect, useState } from 'react'
import type { ContextUsage, McpServer } from '@shared/session-events'

const MCP_POLL_MS = 5000

interface Keyed<T> {
    key: string | null
    value: T
}

export function useMcpStatus(sessionKey: string | null, isLive: boolean): McpServer[] | null {
    const [found, setFound] = useState<Keyed<McpServer[]> | null>(null)

    useEffect(() => {
        if (!isLive) return

        let isStale = false
        const poll = (): void => {
            void window.api.session.mcpStatus().then((servers) => {
                if (!isStale && servers) setFound({ key: sessionKey, value: servers })
            })
        }

        poll()
        const timer = setInterval(poll, MCP_POLL_MS)
        return () => {
            isStale = true
            clearInterval(timer)
        }
    }, [sessionKey, isLive])

    return isLive && found?.key === sessionKey ? found.value : null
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
