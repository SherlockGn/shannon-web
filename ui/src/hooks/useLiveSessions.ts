import { useMemo } from 'react'
import type { LiveSession } from '@shared/session-events'
import { useLive } from '@renderer/lib/live'
import { topics } from '@renderer/lib/topics'

export function useLiveSessions(): Map<string, LiveSession> {
    const sessions = useLive(topics.liveSessions)
    return useMemo(
        () => new Map((sessions ?? []).map((session) => [session.sessionId, session])),
        [sessions]
    )
}
