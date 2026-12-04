import { useEffect, useState } from 'react'
import type { LiveSession } from '@shared/session-events'

export function useLiveSessions(): Map<string, LiveSession> {
    const [live, setLive] = useState<Map<string, LiveSession>>(() => new Map())

    useEffect(() => {
        return window.api.onLiveSessionsChange((sessions) =>
            setLive(new Map(sessions.map((session) => [session.sessionId, session])))
        )
    }, [])

    return live
}
