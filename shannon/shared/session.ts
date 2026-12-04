
import type { Session } from './types'

export const SESSION_SORT_KEYS = ['recent', 'diskSize', 'tokens', 'turns'] as const

export type SessionSortKey = (typeof SESSION_SORT_KEYS)[number]

export function sessionDiskBytes(session: Session): number {
    return session.sizeBytes + session.sidecarBytes
}

export function sessionTotalTokens(session: Session): number {
    const { input, output, cacheCreation, cacheRead } = session.usage
    return input + output + cacheCreation + cacheRead
}

export function sessionLabel(session: Session): string {
    return session.title ?? session.firstPrompt ?? '(untitled)'
}

export function filterSessions(sessions: Session[], query: string): Session[] {
    const needle = query.trim().toLowerCase()
    if (!needle) return sessions

    return sessions.filter((session) =>
        [session.title, session.firstPrompt, session.gitBranch, session.id].some((field) =>
            field?.toLowerCase().includes(needle)
        )
    )
}

export function sortSessions(sessions: Session[], sortKey: SessionSortKey): Session[] {
    const rank: Record<SessionSortKey, (session: Session) => number> = {
        recent: (session) => session.endedAt ?? 0,
        diskSize: sessionDiskBytes,
        tokens: sessionTotalTokens,
        turns: (session) => session.userMessages
    }

    const measure = rank[sortKey]
    return [...sessions].sort((left, right) => measure(right) - measure(left))
}
