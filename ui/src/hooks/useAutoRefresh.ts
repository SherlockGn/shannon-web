import { useEffect } from 'react'
import { AUTO_REFRESH_MS } from '@shared/settings'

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

        const tick = (): void => {
            if (document.hidden) return
            const viewport = document.querySelector<HTMLElement>(
                '[data-transcript-viewport="active"]'
            )
            if (viewport) {
                const fromBottom =
                    viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight
                if (fromBottom > 40) return
            }

            refresh()
        }

        const timer = setInterval(tick, AUTO_REFRESH_MS)
        return () => clearInterval(timer)
    }, [isEnabled, sessionId, isLive, refresh])
}
