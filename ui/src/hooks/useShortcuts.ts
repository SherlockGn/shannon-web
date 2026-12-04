import { useEffect, useRef } from 'react'
import { spotlight } from '@mantine/spotlight'

export function useShortcuts({
    isThinking,
    onInterrupt,
    onBackground,
    canBackground,
    onRefresh,
    hasSession
}: {
    isThinking: boolean
    onInterrupt: () => void
    onBackground: () => void
    canBackground: boolean
    onRefresh: () => void
    hasSession: boolean
}): void {
    const latest = useRef({
        isThinking,
        onInterrupt,
        onBackground,
        canBackground,
        onRefresh,
        hasSession
    })

    useEffect(() => {
        latest.current = {
            isThinking,
            onInterrupt,
            onBackground,
            canBackground,
            onRefresh,
            hasSession
        }
    })

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent): void => {
            const {
                isThinking: running,
                onInterrupt: stop,
                onBackground: toBack,
                canBackground: anyToMove,
                onRefresh: reread,
                hasSession
            } = latest.current

            if (event.key === 'c' && event.ctrlKey && !event.shiftKey && !event.altKey) {
                if (!running) return
                if ((window.getSelection()?.toString().length ?? 0) > 0) return

                event.preventDefault()
                stop()
                return
            }

            if (event.key === 'b' && event.ctrlKey && !event.shiftKey && !event.altKey) {
                if (!running || !anyToMove) return

                event.preventDefault()
                toBack()
                return
            }

            if (event.key === 'F5' && !event.ctrlKey && !event.shiftKey && !event.altKey) {
                event.preventDefault()
                if (event.repeat) return
                if (hasSession) reread()
                return
            }

            if (event.key === 's' && event.ctrlKey && !event.altKey && !event.metaKey) {
                event.preventDefault()
                spotlight.open()
            }
        }

        document.addEventListener('keydown', onKeyDown, true)
        return () => document.removeEventListener('keydown', onKeyDown, true)
    }, [])
}
