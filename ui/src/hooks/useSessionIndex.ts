import { useCallback, useEffect, useState } from 'react'
import type { Session } from '@shared/types'
import { listProjects, listSessions } from '@renderer/lib/api'

export interface IndexedSession extends Session {
    projectName: string
}

export interface SessionIndex {
    sessions: IndexedSession[]
    isLoading: boolean
    error: string | null
    reload: () => void
}

function byRecency(left: IndexedSession, right: IndexedSession): number {
    return (right.endedAt ?? right.startedAt ?? 0) - (left.endedAt ?? left.startedAt ?? 0)
}

export function useSessionIndex(): SessionIndex {
    const [sessions, setSessions] = useState<IndexedSession[]>([])
    const [isLoading, setIsLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [nonce, setNonce] = useState(0)

    const reload = useCallback(() => {
        setIsLoading(true)
        setNonce((value) => value + 1)
    }, [])

    useEffect(() => {
        let isStale = false

        const load = async (): Promise<IndexedSession[]> => {
            const projects = await listProjects()
            const perProject = await Promise.all(
                projects.map(async (project) =>
                    (await listSessions(project.id)).map((session) => ({
                        ...session,
                        projectName: project.name
                    }))
                )
            )
            return perProject.flat().sort(byRecency)
        }

        load()
            .then((loaded) => {
                if (isStale) return
                setSessions(loaded)
                setError(null)
            })
            .catch((cause: unknown) => {
                if (isStale) return
                setError(cause instanceof Error ? cause.message : String(cause))
            })
            .finally(() => {
                if (!isStale) setIsLoading(false)
            })

        return () => {
            isStale = true
        }
    }, [nonce])

    useEffect(() => window.api.onIndexChanged(() => setNonce((value) => value + 1)), [])

    return { sessions, isLoading, error, reload }
}
