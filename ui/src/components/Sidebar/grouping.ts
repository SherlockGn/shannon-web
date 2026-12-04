import { t } from '@shared/i18n'
import type { IndexedSession } from '@renderer/hooks/useSessionIndex'


export interface ProjectGroup {
    name: string
    sessions: IndexedSession[]
}

export function sessionLabel(session: IndexedSession): string {
    return session.customTitle ?? session.title ?? t('Untitled session')
}

export function lastActive(session: IndexedSession): number | null {
    return session.endedAt ?? session.startedAt
}

export interface SidebarLists {
    pinned: IndexedSession[]
    recent: IndexedSession[]
}

export function splitPinned(
    sessions: IndexedSession[],
    pinnedIds: string[],
    recentLimit: number,
    archivedIds: string[]
): SidebarLists {
    const isArchived = new Set(archivedIds)
    const visible =
        archivedIds.length === 0
            ? sessions
            : sessions.filter((session) => !isArchived.has(session.id))

    if (pinnedIds.length === 0) return { pinned: [], recent: visible.slice(0, recentLimit) }

    const byId = new Map(visible.map((session) => [session.id, session]))
    const pinned = pinnedIds
        .map((id) => byId.get(id))
        .filter((session): session is IndexedSession => session !== undefined)

    const isPinned = new Set(pinned.map((session) => session.id))
    return {
        pinned,
        recent: visible.filter((session) => !isPinned.has(session.id)).slice(0, recentLimit)
    }
}

export function groupByProject(sessions: IndexedSession[]): ProjectGroup[] {
    const groups = new Map<string, IndexedSession[]>()
    for (const session of sessions) {
        const existing = groups.get(session.projectName)
        if (existing) existing.push(session)
        else groups.set(session.projectName, [session])
    }

    return [...groups]
        .map(([name, grouped]) => ({ name, sessions: grouped }))
        .sort(
            (left, right) =>
                (lastActive(right.sessions[0]) ?? 0) - (lastActive(left.sessions[0]) ?? 0)
        )
}
