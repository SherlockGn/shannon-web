import { useEffect } from 'react'
import { onTick } from '@renderer/lib/live'

export function useAutoRefresh({
    isEnabled,
    sessionId,
    isLive,
    refresh
}: {
    isEnabled: boolean
    sessionId: string | null
    isLive: boolean
    refresh: () => void
}): void {
    useEffect(() => {
        if (!isEnabled || !sessionId || isLive) return

        return onTick(() => {
            const viewport = document.querySelector<HTMLElement>(
                '[data-transcript-viewport="active"]'
            )
            if (viewport) {
                const fromBottom =
                    viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight
                if (fromBottom > 40) return
            }

            refresh()
        })
    }, [isEnabled, sessionId, isLive, refresh])
}
