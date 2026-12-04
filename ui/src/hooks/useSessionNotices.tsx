import { t } from '@shared/i18n'
import { useEffect, useRef } from 'react'
import { notifications } from '@mantine/notifications'
import { sessionLabel } from '@renderer/components/Sidebar/grouping'
import type { IndexedSession } from '@renderer/hooks/useSessionIndex'
import type { LiveSession } from '@shared/session-events'
import classes from './useSessionNotices.module.css'


type Kind = 'permission' | 'question' | 'completed'

const WORDING: Record<Kind, string> = {
    permission: t('Needs permission'),
    question: t('Asked you a question'),
    completed: t('Completed')
}

const LINGER_MS = 8_000

export const TOAST_LIMIT = 3

export function useSessionNotices({
    unreadKeys,
    liveSessions,
    currentKey,
    sessions,
    onOpen,
    mode
}: {
    unreadKeys: string[]
    liveSessions: Map<string, LiveSession>
    currentKey: string | null
    sessions: IndexedSession[]
    onOpen: (session: IndexedSession) => void
    mode: 'off' | 'app' | 'system'
}): void {
    const announced = useRef<Map<string, Kind> | null>(null)

    const latest = useRef({ sessions, onOpen, mode })
    useEffect(() => {
        latest.current = { sessions, onOpen, mode }
    })

    const open = (key: string): void => {
        const found = latest.current.sessions.find((one) => one.id === key)
        if (found) latest.current.onOpen(found)
    }

    useEffect(() => {
        const wanted = new Map<string, Kind>()
        for (const key of unreadKeys) {
            if (key !== currentKey) wanted.set(key, 'completed')
        }
        for (const [key, live] of liveSessions) {
            if (key === currentKey || !live.waitingFor) continue
            wanted.set(key, live.waitingFor)
        }

        const fresh = [...wanted].filter(([key, kind]) => announced.current?.get(key) !== kind)

        if (announced.current === null) {
            announced.current = wanted
            return
        }

        if (latest.current.mode === 'off') {
            announced.current = wanted
            return
        }

        for (const [key, kind] of fresh) {
            const session = latest.current.sessions.find((one) => one.id === key)
            const title = session ? sessionLabel(session) : t('A session')
            const id = `notice:${key}`

            notifications.hide(id)
            notifications.show({
                id,
                title,
                message: WORDING[kind],
                autoClose: LINGER_MS,
                withCloseButton: true,
                classNames: {
                    root: `${classes.toast} ${classes[kind]}`,
                    title: classes.title,
                    description: classes.message,
                    closeButton: classes.close
                },
                onClick: () => {
                    notifications.hide(id)
                    open(key)
                }
            })
        }

        for (const key of announced.current.keys()) {
            if (!wanted.has(key)) notifications.hide(`notice:${key}`)
        }

        announced.current = wanted
    }, [unreadKeys, liveSessions, currentKey])
}
