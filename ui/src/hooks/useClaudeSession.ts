import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react'
import type {
    BackgroundTask,
    OpenOutcome,
    OpenTarget,
    PermissionMode,
    ScheduledSendState
} from '@shared/session-events'
import {
    canBackground,
    currentSession,
    initialSessionsState,
    openPermission,
    openQuestion,
    sessionsReducer,
    type QueuedPrompt,
    type SessionStatus,
    type TranscriptEntry
} from './sessionReducer'
import { newId } from '@renderer/lib/uuid'

export type { TranscriptEntry, SessionStatus, QueuedPrompt } from './sessionReducer'

export interface RetainedSession {
    key: string
    isCurrent: boolean
    entries: TranscriptEntry[]
    isThinking: boolean
    isWaitingForUser: boolean
    turnStartedAt: number | null
    isPartial: boolean
    childEntries: Record<string, TranscriptEntry[]>
    backgroundTasks: BackgroundTask[]
    queuedPrompts: QueuedPrompt[]
}

export interface ClaudeSessionState {
    status: SessionStatus | null
    sessionId: string | null
    entries: TranscriptEntry[]
    isBlocked: boolean
    openPermission: Extract<TranscriptEntry, { kind: 'permission' }> | null
    openQuestion: Extract<TranscriptEntry, { kind: 'question' }> | null
    isThinking: boolean
    isWaitingForUser: boolean
    totalCostUsd: number
    turnStartedAt: number | null
    isPartial: boolean
    retained: RetainedSession[]
    unreadKeys: string[]
    awayKeys: string[]
    loadEarlier: () => void
    refresh: () => void
    returnedPrompt: { text: string; at: number } | null
    scheduled: ScheduledSendState | null
    open: (target: OpenTarget) => Promise<OpenOutcome>
    create: (cwd: string) => void
    send: (prompt: string) => void
    editPrompt: (promptUuid: string, entryId: number, text: string) => void
    answerPermission: (requestId: string, choiceId: string) => void
    answerQuestion: (requestId: string, answers: string[][], response?: string) => void
    setPermissionMode: (mode: PermissionMode) => void
    interrupt: () => void
    background: () => void
    canBackground: boolean
}

export function useClaudeSession(): ClaudeSessionState {
    const [sessions, dispatch] = useReducer(sessionsReducer, initialSessionsState)
    const state = currentSession(sessions)

    useEffect(() => {
        const stopEvents = window.api.session.onEvent(({ key, event }) =>
            dispatch({ type: 'addressed', key, event, wasFocused: document.hasFocus() })
        )

        const onFocus = (): void => dispatch({ type: 'windowFocused' })
        window.addEventListener('focus', onFocus)
        const stopOpened = window.api.session.onOpened((session) =>
            dispatch({ type: 'opened', session })
        )
        const stopRekeyed = window.api.session.onRekeyed(({ from, to }) =>
            dispatch({ type: 'rekeyed', from, to })
        )
        const stopLive = window.api.onLiveSessionsChange((live) =>
            dispatch({ type: 'forgetIdle', liveKeys: live.map((one) => one.sessionId) })
        )
        return () => {
            stopEvents()
            stopOpened()
            stopRekeyed()
            stopLive()
            window.removeEventListener('focus', onFocus)
        }
    }, [])

    const open = useCallback(
        (target: OpenTarget): Promise<OpenOutcome> => window.api.session.open(target),
        []
    )

    const create = useCallback((cwd: string) => {
        void window.api.session.create(cwd)
    }, [])

    const send = useCallback((prompt: string) => {
        const trimmed = prompt.trim()
        if (!trimmed) return

        const uuid = newId()

        dispatch({ type: 'promptSent', text: trimmed, uuid })
        void window.api.session.send(trimmed, uuid)
    }, [])

    const editPrompt = useCallback((promptUuid: string, entryId: number, text: string) => {
        const trimmed = text.trim()
        if (!trimmed) return
        dispatch({ type: 'promptEdited', entryId, text: trimmed })
        void window.api.session.editPrompt(promptUuid, trimmed)
    }, [])

    const answerPermission = useCallback((requestId: string, choiceId: string) => {
        void window.api.session.answerPermission(requestId, choiceId)
    }, [])

    const answerQuestion = useCallback(
        (requestId: string, answers: string[][], response?: string) => {
            void window.api.session.answerQuestion(requestId, answers, response)
        },
        []
    )

    const setPermissionMode = useCallback((mode: PermissionMode) => {
        void window.api.session.setPermissionMode(mode)
    }, [])

    const rereading = useRef(false)

    const refresh = useCallback(() => {
        if (rereading.current) return
        rereading.current = true
        void window.api.session.refresh().finally(() => {
            rereading.current = false
        })
    }, [])

    const loadEarlier = useCallback(() => {
        void window.api.session.loadEarlier()
    }, [])

    const interrupt = useCallback(() => {
        void window.api.session.interrupt()
        dispatch({ type: 'interrupted' })
    }, [])

    const background = useCallback(() => {
        void window.api.session.backgroundForeground()
    }, [])

    const askedPermission = useMemo(() => openPermission(state), [state])
    const askedQuestion = useMemo(() => openQuestion(state), [state])

    const retained = useMemo(
        () =>
            Object.keys(sessions.byKey)
                .sort()
                .map((key) => {
                    const one = sessions.byKey[key]
                    return {
                        key,
                        isCurrent: key === sessions.currentKey,
                        entries: one.entries,
                        isThinking: one.isThinking,
                        isWaitingForUser:
                            one.pendingPermissionId !== null || one.pendingQuestionId !== null,
                        turnStartedAt: one.turnStartedAt,
                        isPartial: one.isPartial,
                        childEntries: one.childEntries,
                        backgroundTasks: one.backgroundTasks,
                        queuedPrompts: one.queuedPrompts
                    }
                }),
        [sessions]
    )

    return {
        status: state.status,
        sessionId: state.sessionId,
        entries: state.entries,
        isBlocked: state.pendingPermissionId !== null,
        openPermission: askedPermission,
        openQuestion: askedQuestion,
        isThinking: state.isThinking,
        isWaitingForUser: state.pendingPermissionId !== null || state.pendingQuestionId !== null,
        totalCostUsd: state.totalCostUsd,
        turnStartedAt: state.turnStartedAt,
        isPartial: state.isPartial,
        retained,
        unreadKeys: sessions.unreadKeys,
        awayKeys: sessions.awayKeys,
        returnedPrompt: state.returnedPrompt,
        scheduled: state.scheduled,
        loadEarlier,
        refresh,
        open,
        create,
        send,
        editPrompt,
        answerPermission,
        answerQuestion,
        setPermissionMode,
        interrupt,
        background,
        canBackground: canBackground(state)
    }
}
