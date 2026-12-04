import { useEffect, useRef, useState } from 'react'
import type { IndexedSession } from '@renderer/hooks/useSessionIndex'
import type { Preferences, Settings } from '@shared/settings'

export function useRestoreSessions({
    mode,
    lastRunning,
    sessions,
    isLoaded,
    onStart,
    onAnswered
}: {
    mode: Settings['sessions']['restoreSessions']
    lastRunning: Preferences['lastRunningSessions']
    sessions: IndexedSession[]
    isLoaded: boolean
    onStart: (session: IndexedSession) => void
    onAnswered: () => void
}): {
    offer: IndexedSession[] | null
    dismiss: () => void
} {
    const [offer, setOffer] = useState<IndexedSession[] | null>(null)

    const decided = useRef(false)

    const start = useRef(onStart)
    const answered = useRef(onAnswered)
    useEffect(() => {
        start.current = onStart
        answered.current = onAnswered
    })

    useEffect(() => {
        if (decided.current || !isLoaded) return
        if (mode === 'off' || lastRunning.length === 0) {
            decided.current = true
            return
        }

        const found = lastRunning
            .map((id) => sessions.find((one) => one.id === id))
            .filter((one): one is IndexedSession => one !== undefined)

        if (found.length === 0) return

        decided.current = true
        if (mode === 'all') {
            for (const one of found) start.current(one)
            answered.current()
            return
        }
        setOffer(found)
    }, [isLoaded, mode, lastRunning, sessions])

    return {
        offer,
        dismiss: () => {
            setOffer(null)
            answered.current()
        }
    }
}
