import { t } from '@shared/i18n'
import type {
    FileDiff,
    OpenedSession,
    PermissionMode,
    PermissionRequest,
    SessionEvent,
    UserQuestion,
    BackgroundTask,
    ScheduledSendState
} from '@shared/session-events'
import { parseCommandUse, type CommandUse } from '@renderer/lib/slash-command'


export type TranscriptBody =
    | {
          kind: 'prompt'
          text: string
          uuid?: string
          command?: CommandUse
      }
    | { kind: 'assistant'; text: string }
    | { kind: 'thinking'; text: string }
    | {
          kind: 'compact'
          status: 'running' | 'done' | 'failed'
          trigger?: 'manual' | 'auto'
          preTokens?: number
          postTokens?: number
          droppedTokensTotal?: number
          durationMs?: number
          error?: string
      }
    | {
          kind: 'tool'
          toolUseId: string
          toolName: string
          input: Record<string, unknown>
          status: 'running' | 'done' | 'failed'
          result?: string
          elapsedSeconds?: number
          diff?: FileDiff
          planTaskId?: string
          completedAt?: number
          childActions?: number
      }
    | {
          kind: 'question'
          requestId: string
          questions: UserQuestion['questions']
          answers: string[][] | null
          response?: string
          expired?: boolean
      }
    | {
          kind: 'permission'
          request: PermissionRequest
          chosenId: string | null
      }
    | { kind: 'notice'; text: string }
    | { kind: 'error'; message: string }

export type TranscriptEntry = TranscriptBody & { id: number; at: number }

export interface SessionStatus {
    model: string | null
    permissionMode: PermissionMode | null
    cwd: string
    gitBranch: string | null
    isLive: boolean
}

export interface SessionState {
    status: SessionStatus | null
    sessionId: string | null
    entries: TranscriptEntry[]
    pendingPermissionId: string | null
    pendingQuestionId: string | null
    isThinking: boolean
    isPartial: boolean
    hasReadHistory: boolean
    returnedPrompt: { text: string; at: number } | null
    turnStartedAt: number | null
    totalCostUsd: number
    childEntries: Record<string, TranscriptEntry[]>
    backgroundTasks: BackgroundTask[]
    queuedPrompts: QueuedPrompt[]
    scheduled: ScheduledSendState | null
    nextEntryId: number
}

export interface QueuedPrompt {
    uuid: string
    text: string
    at: number
    hasSeenIdleResult?: boolean
}

export const initialSessionState: SessionState = {
    status: null,
    sessionId: null,
    entries: [],
    pendingPermissionId: null,
    pendingQuestionId: null,
    isThinking: false,
    isPartial: false,
    hasReadHistory: false,
    returnedPrompt: null,
    turnStartedAt: null,
    totalCostUsd: 0,
    childEntries: {},
    backgroundTasks: [],
    queuedPrompts: [],
    scheduled: null,
    nextEntryId: 0
}

export function openPermission(
    state: SessionState
): Extract<TranscriptEntry, { kind: 'permission' }> | null {
    if (state.pendingPermissionId === null) return null
    const entry = state.entries.findLast(
        (one) => one.kind === 'permission' && one.request.requestId === state.pendingPermissionId
    )
    return entry?.kind === 'permission' ? entry : null
}

export function openQuestion(
    state: SessionState
): Extract<TranscriptEntry, { kind: 'question' }> | null {
    if (state.pendingQuestionId === null) return null
    const entry = state.entries.findLast(
        (one) => one.kind === 'question' && one.requestId === state.pendingQuestionId
    )
    return entry?.kind === 'question' ? entry : null
}

export type SessionAction =
    | { type: 'event'; event: SessionEvent }
    | { type: 'opened'; session: OpenedSession }
    | { type: 'promptSent'; text: string; uuid: string }
    | { type: 'promptEdited'; entryId: number; text: string }
    | { type: 'interrupted' }

function withEntry(state: SessionState, body: TranscriptBody, at?: number): SessionState {
    return {
        ...state,
        entries: [...state.entries, { ...body, id: state.nextEntryId, at: at ?? Date.now() }],
        nextEntryId: state.nextEntryId + 1
    }
}

function closeUnfinishedTools(state: SessionState): SessionState {
    if (!state.entries.some((entry) => entry.kind === 'tool' && entry.status === 'running')) {
        return state
    }

    return {
        ...state,
        entries: state.entries.map((entry) =>
            entry.kind === 'tool' && entry.status === 'running'
                ? { ...entry, status: 'failed' as const }
                : entry
        )
    }
}

function withChildEntry(
    state: SessionState,
    parentToolUseId: string,
    body: TranscriptBody,
    at?: number
): SessionState {
    const entry = { ...body, id: state.nextEntryId, at: at ?? Date.now() }
    return {
        ...state,
        childEntries: {
            ...state.childEntries,
            [parentToolUseId]: [...(state.childEntries[parentToolUseId] ?? []), entry]
        },
        nextEntryId: state.nextEntryId + 1
    }
}

function expireOpenQuestion(state: SessionState): SessionState {
    if (state.pendingQuestionId === null) return state

    return {
        ...state,
        entries: state.entries.map((entry) =>
            entry.kind === 'question' && entry.requestId === state.pendingQuestionId
                ? { ...entry, expired: true }
                : entry
        ),
        pendingQuestionId: null
    }
}

function updateChildTool(
    state: SessionState,
    parentToolUseId: string,
    toolUseId: string,
    change: (entry: Extract<TranscriptEntry, { kind: 'tool' }>) => TranscriptEntry
): SessionState {
    const existing = state.childEntries[parentToolUseId]
    if (!existing) return state

    let found = false
    const entries = existing.map((entry) => {
        if (entry.kind !== 'tool' || entry.toolUseId !== toolUseId) return entry
        found = true
        return change(entry)
    })

    if (!found) return state
    return { ...state, childEntries: { ...state.childEntries, [parentToolUseId]: entries } }
}

function updateTool(
    state: SessionState,
    toolUseId: string,
    change: (entry: Extract<TranscriptEntry, { kind: 'tool' }>) => TranscriptEntry
): SessionState {
    let found = false
    const entries = state.entries.map((entry) => {
        if (entry.kind !== 'tool' || entry.toolUseId !== toolUseId) return entry
        found = true
        return change(entry)
    })

    return found ? { ...state, entries } : state
}

function applyInterruption(state: SessionState, at?: number): SessionState {
    return {
        ...expireOpenQuestion(withEntry(state, { kind: 'notice', text: t('Interrupted') }, at)),
        isThinking: false,
        turnStartedAt: null
    }
}

export interface SessionsState {
    currentKey: string | null
    byKey: Record<string, SessionState>
    liveKeys: string[]
    recentKeys: string[]
    unreadKeys: string[]

    awayKeys: string[]
}

const RETAINED_SESSIONS = 10

const BACKGROUNDABLE = new Set(['Bash', 'Agent', 'Task'])

export function canBackground(state: SessionState): boolean {
    return state.entries.some(
        (one) => one.kind === 'tool' && one.status === 'running' && BACKGROUNDABLE.has(one.toolName)
    )
}

export const initialSessionsState: SessionsState = {
    currentKey: null,
    byKey: {},
    liveKeys: [],
    recentKeys: [],
    unreadKeys: [],
    awayKeys: []
}

function sweep(state: SessionsState, currentKey: string | null): SessionsState {
    const keep = new Set([...state.liveKeys, ...state.recentKeys])
    if (currentKey !== null) keep.add(currentKey)

    const byKey: Record<string, SessionState> = {}
    let dropped = 0
    for (const [key, session] of Object.entries(state.byKey)) {
        if (keep.has(key)) byKey[key] = session
        else dropped++
    }

    return dropped === 0 ? state : { ...state, byKey }
}

export type SessionsAction =
    | {
          type: 'addressed'
          key: string
          event: SessionEvent
          wasFocused: boolean
      }
    | { type: 'opened'; session: OpenedSession }
    | { type: 'rekeyed'; from: string; to: string }
    | { type: 'promptSent'; text: string; uuid: string }
    | { type: 'promptEdited'; entryId: number; text: string }
    | { type: 'interrupted' }
    | { type: 'windowFocused' }
    | { type: 'forgetIdle'; liveKeys: string[] }

export function currentSession(state: SessionsState): SessionState {
    const found = state.currentKey === null ? undefined : state.byKey[state.currentKey]
    return found ?? initialSessionState
}

export function sessionsReducer(state: SessionsState, action: SessionsAction): SessionsState {
    switch (action.type) {
        case 'addressed': {
            const before = state.byKey[action.key] ?? initialSessionState
            const after = sessionReducer(before, { type: 'event', event: action.event })
            if (after === before) return state

            const finished = action.event.kind === 'turnComplete'

            const becameUnread =
                finished &&
                action.key !== state.currentKey &&
                !state.unreadKeys.includes(action.key)

            const becameAway =
                finished && !action.wasFocused && !state.awayKeys.includes(action.key)

            return {
                ...state,
                byKey: { ...state.byKey, [action.key]: after },
                unreadKeys: becameUnread ? [...state.unreadKeys, action.key] : state.unreadKeys,
                awayKeys: becameAway ? [...state.awayKeys, action.key] : state.awayKeys
            }
        }

        case 'opened': {
            const { key, isLive } = action.session
            const before = state.byKey[key]

            const replaces = action.session.isFullRead === true || action.session.isRefresh === true

            const next =
                isLive &&
                !replaces &&
                before !== undefined &&
                before.entries.length > 0 &&
                before.hasReadHistory
                    ? {
                          ...before,
                          status: {
                              model: action.session.model,
                              cwd: action.session.cwd,
                              gitBranch: action.session.gitBranch,
                              isLive: true,
                              permissionMode: action.session.permissionMode
                          },
                          sessionId: action.session.sessionId,
                          scheduled: action.session.scheduled ?? before.scheduled
                      }
                    : sessionReducer(before ?? initialSessionState, action)

            const settled = action.session.isBusy ? next : closeUnfinishedTools(next)

            const recentKeys = [key, ...state.recentKeys.filter((one) => one !== key)].slice(
                0,
                RETAINED_SESSIONS
            )

            return sweep(
                {
                    ...state,
                    currentKey: key,
                    recentKeys,
                    unreadKeys: state.unreadKeys.filter((one) => one !== key),
                    awayKeys: state.awayKeys.filter((one) => one !== key),
                    byKey: { ...state.byKey, [key]: settled }
                },
                key
            )
        }

        case 'rekeyed': {
            const moved = state.byKey[action.from]
            if (moved === undefined) return state

            const byKey = { ...state.byKey, [action.to]: moved }
            delete byKey[action.from]

            return {
                ...state,
                currentKey: state.currentKey === action.from ? action.to : state.currentKey,
                byKey,
                liveKeys: state.liveKeys.map((key) => (key === action.from ? action.to : key)),
                recentKeys: state.recentKeys.map((key) => (key === action.from ? action.to : key)),
                unreadKeys: state.unreadKeys.map((key) => (key === action.from ? action.to : key)),
                awayKeys: state.awayKeys.map((key) => (key === action.from ? action.to : key))
            }
        }

        case 'windowFocused':
            return state.awayKeys.length === 0 ? state : { ...state, awayKeys: [] }

        case 'forgetIdle':
            return sweep({ ...state, liveKeys: action.liveKeys }, state.currentKey)

        default: {
            if (state.currentKey === null) return state
            const before = state.byKey[state.currentKey] ?? initialSessionState
            const after = sessionReducer(before, action)
            if (after === before) return state
            return { ...state, byKey: { ...state.byKey, [state.currentKey]: after } }
        }
    }
}

export function sessionReducer(state: SessionState, action: SessionAction): SessionState {
    switch (action.type) {
        case 'promptSent':
            if (state.isThinking) {
                return {
                    ...state,
                    queuedPrompts: [
                        ...state.queuedPrompts,
                        { uuid: action.uuid, text: action.text, at: Date.now() }
                    ]
                }
            }

            return {
                ...withEntry(state, {
                    kind: 'prompt',
                    text: action.text,
                    uuid: action.uuid,
                    command: parseCommandUse(action.text) ?? undefined
                }),
                isThinking: true,
                turnStartedAt: Date.now()
            }

        case 'promptEdited': {
            const cut = state.entries.findIndex((entry) => entry.id === action.entryId)
            if (cut < 0) return state

            return {
                ...withEntry(
                    {
                        ...state,
                        entries: state.entries.slice(0, cut),
                        pendingPermissionId: null,
                        pendingQuestionId: null,
                        returnedPrompt: null
                    },
                    { kind: 'prompt', text: action.text }
                ),
                isThinking: true,
                turnStartedAt: Date.now()
            }
        }

        case 'interrupted':
            return applyInterruption(state)

        case 'event':
            return applyEvent(state, action.event)

        case 'opened': {
            const { sessionId, cwd, gitBranch, model, permissionMode, events, isPartial } =
                action.session
            const loaded = events.reduce(applyEvent, initialSessionState)

            return {
                ...loaded,
                sessionId,
                hasReadHistory: true,
                status: { model, cwd, gitBranch, isLive: false, permissionMode },
                isPartial,
                isThinking: action.session.isBusy,
                turnStartedAt: action.session.turnStartedAt,
                pendingPermissionId: null,
                pendingQuestionId: null,
                totalCostUsd: 0,
                scheduled: action.session.scheduled ?? null
            }
        }
    }
}

export function entriesFromEvents(events: SessionEvent[]): TranscriptEntry[] {
    return events.reduce(applyEvent, initialSessionState).entries
}

function applyEvent(state: SessionState, event: SessionEvent): SessionState {
    switch (event.kind) {
        case 'scheduledPrompt':
        case 'externalPrompt':
            return sessionReducer(state, {
                type: 'promptSent',
                text: event.text,
                uuid: event.uuid
            })

        case 'scheduledSend':
            return {
                ...state,
                scheduled:
                    event.dueAt === null
                        ? null
                        : {
                              id: event.id,
                              dueAt: event.dueAt,
                              text: event.text,
                              source: event.source
                          }
            }
        case 'conversationReset':
            return {
                ...initialSessionState,
                status: state.status,
                sessionId: state.sessionId,
                nextEntryId: state.nextEntryId
            }

        case 'ready':
            return {
                ...state,
                sessionId: event.sessionId,
                status: {
                    ...state.status,
                    model: event.model,
                    cwd: event.cwd,
                    gitBranch: state.status?.gitBranch ?? null,
                    isLive: true,
                    permissionMode: state.status?.permissionMode ?? null
                }
            }

        case 'permissionModeChanged':
            return state.status
                ? { ...state, status: { ...state.status, permissionMode: event.mode } }
                : state

        case 'modelChanged':
            return state.status
                ? { ...state, status: { ...state.status, model: event.model } }
                : state

        case 'userPrompt':
            return {
                ...withEntry(
                    state,
                    { kind: 'prompt', text: event.text, uuid: event.uuid },
                    event.at
                ),
                isThinking: true,
                turnStartedAt: event.at ?? Date.now()
            }

        case 'promptTaken': {
            const at = state.queuedPrompts.findIndex((one) => one.uuid === event.promptUuid)
            if (at === -1) return state

            const taken = state.queuedPrompts.slice(0, at + 1)

            const withPrompts = taken.reduce(
                (built, queued) =>
                    withEntry(
                        built,
                        {
                            kind: 'prompt',
                            text: queued.text,
                            command: parseCommandUse(queued.text) ?? undefined
                        },
                        queued.at
                    ),
                state
            )

            return {
                ...withPrompts,
                queuedPrompts: state.queuedPrompts.slice(at + 1),
                isThinking: true,
                turnStartedAt: state.turnStartedAt ?? Date.now()
            }
        }

        case 'compactStarted': {
            const isAlreadyOpen = state.entries.some(
                (entry) => entry.kind === 'compact' && entry.status === 'running'
            )
            if (isAlreadyOpen) return state

            return withEntry(state, { kind: 'compact', status: 'running' }, event.at)
        }

        case 'compactEnded': {
            const finished = {
                kind: 'compact' as const,
                status: event.error ? ('failed' as const) : ('done' as const),
                trigger: event.trigger,
                preTokens: event.preTokens,
                postTokens: event.postTokens,
                droppedTokensTotal: event.droppedTokensTotal,
                durationMs: event.durationMs,
                error: event.error
            }

            const openIndex = state.entries.findLastIndex(
                (entry) => entry.kind === 'compact' && entry.status === 'running'
            )
            if (openIndex === -1) return withEntry(state, finished, event.at)

            const entries = [...state.entries]
            entries[openIndex] = { ...entries[openIndex], ...finished }
            return { ...state, entries }
        }

        case 'backgroundTasks': {
            const present = new Set(event.tasks.map((task) => task.id))

            const merged: BackgroundTask[] = state.backgroundTasks.map((task) => {
                if (present.has(task.id)) return { ...task, isBackgrounded: true }
                if (!task.isBackgrounded) return task

                return {
                    ...task,
                    isBackgrounded: false,
                    detail:
                        task.detail?.status && task.detail.status !== 'running'
                            ? task.detail
                            : { ...task.detail, status: 'ended' }
                }
            })

            const known = new Set(merged.map((task) => task.id))
            return {
                ...state,
                backgroundTasks: [
                    ...merged,
                    ...event.tasks
                        .filter((one) => !known.has(one.id))
                        .map((one) => ({ ...one, updatedAt: Date.now() }))
                ]
            }
        }

        case 'backgroundTask': {
            const isKnown = state.backgroundTasks.some((one) => one.id === event.id)

            if (!isKnown) {
                if (!event.task) return state
                return {
                    ...state,
                    backgroundTasks: [
                        ...state.backgroundTasks,
                        { ...event.task, detail: event.detail, updatedAt: Date.now() }
                    ]
                }
            }

            return {
                ...state,
                backgroundTasks: state.backgroundTasks.map((task) =>
                    task.id === event.id
                        ? {
                              ...task,
                              ...event.task,
                              updatedAt: Date.now(),
                              ...(event.isBackgrounded === undefined
                                  ? {}
                                  : { isBackgrounded: event.isBackgrounded }),
                              detail: { ...task.detail, ...event.detail }
                          }
                        : task
                )
            }
        }

        case 'thinking':
            return event.parentToolUseId
                ? withChildEntry(
                      state,
                      event.parentToolUseId,
                      { kind: 'thinking', text: event.text },
                      event.at
                  )
                : withEntry(
                      expireOpenQuestion(state),
                      { kind: 'thinking', text: event.text },
                      event.at
                  )

        case 'assistantText':
            return event.parentToolUseId
                ? withChildEntry(
                      state,
                      event.parentToolUseId,
                      { kind: 'assistant', text: event.text },
                      event.at
                  )
                : withEntry(
                      expireOpenQuestion(state),
                      { kind: 'assistant', text: event.text },
                      event.at
                  )

        case 'toolUse':
            if (event.toolName === 'AskUserQuestion') return state

            if (event.parentToolUseId) {
                const counted = updateTool(state, event.parentToolUseId, (entry) => ({
                    ...entry,
                    childActions: (entry.childActions ?? 0) + 1
                }))
                return withChildEntry(
                    counted,
                    event.parentToolUseId,
                    {
                        kind: 'tool',
                        toolUseId: event.toolUseId,
                        toolName: event.toolName,
                        input: event.input,
                        status: 'running'
                    },
                    event.at
                )
            }

            return withEntry(
                expireOpenQuestion(state),
                {
                    kind: 'tool',
                    toolUseId: event.toolUseId,
                    toolName: event.toolName,
                    input: event.input,
                    status: 'running'
                },
                event.at
            )

        case 'toolProgress':
            return updateTool(state, event.toolUseId, (entry) => ({
                ...entry,
                elapsedSeconds: event.elapsedSeconds
            }))

        case 'toolResult':
            if (event.parentToolUseId) {
                return updateChildTool(state, event.parentToolUseId, event.toolUseId, (entry) => ({
                    ...entry,
                    status: event.isError ? 'failed' : 'done',
                    result: event.content,
                    diff: event.diff,
                    planTaskId: event.planTaskId,
                    completedAt: event.at ?? Date.now()
                }))
            }

            return updateTool(state, event.toolUseId, (entry) => ({
                ...entry,
                status: event.isError ? 'failed' : 'done',
                result: event.content,
                diff: event.diff,
                planTaskId: event.planTaskId,
                completedAt: event.at ?? Date.now()
            }))

        case 'question': {
            const alreadyShown = state.entries.find(
                (entry): entry is Extract<TranscriptEntry, { kind: 'question' }> =>
                    entry.kind === 'question' && entry.requestId === event.question.requestId
            )
            if (alreadyShown) {
                if (alreadyShown.expired || alreadyShown.answers !== null) return state

                return { ...state, pendingQuestionId: event.question.requestId }
            }

            return {
                ...withEntry(
                    state,
                    {
                        kind: 'question',
                        requestId: event.question.requestId,
                        questions: event.question.questions,
                        answers: null
                    },
                    event.at
                ),
                pendingQuestionId: event.question.requestId
            }
        }

        case 'questionAnswered': {
            const entries = state.entries.map((entry) =>
                entry.kind === 'question' && entry.requestId === event.requestId
                    ? { ...entry, answers: event.answers, response: event.response }
                    : entry
            )
            return {
                ...state,
                entries,
                pendingQuestionId:
                    state.pendingQuestionId === event.requestId ? null : state.pendingQuestionId
            }
        }

        case 'questionExpired': {
            const entries = state.entries.map((entry) =>
                entry.kind === 'question' && entry.requestId === event.requestId
                    ? { ...entry, expired: true }
                    : entry
            )
            return {
                ...state,
                entries,
                pendingQuestionId:
                    state.pendingQuestionId === event.requestId ? null : state.pendingQuestionId
            }
        }

        case 'interrupted':
            return applyInterruption(state, event.at)

        case 'permissionRequest': {
            const alreadyShown = state.entries.some(
                (entry) =>
                    entry.kind === 'permission' &&
                    entry.request.requestId === event.request.requestId
            )
            if (alreadyShown) {
                return { ...state, pendingPermissionId: event.request.requestId }
            }

            return {
                ...withEntry(
                    state,
                    { kind: 'permission', request: event.request, chosenId: null },
                    event.at
                ),
                pendingPermissionId: event.request.requestId
            }
        }

        case 'permissionAnswered': {
            const entries = state.entries.map((entry) =>
                entry.kind === 'permission' && entry.request.requestId === event.requestId
                    ? { ...entry, chosenId: event.choiceId }
                    : entry
            )
            return {
                ...state,
                entries,
                pendingPermissionId:
                    state.pendingPermissionId === event.requestId ? null : state.pendingPermissionId
            }
        }

        case 'dialogSkipped':
            return withEntry(
                state,
                { kind: 'notice', text: `Skipped ${event.dialogKind} dialog` },
                event.at
            )

        case 'turnComplete': {
            const isMoreQueued = (event.queuedTurnCount ?? 0) > 0

            const stranded = isMoreQueued
                ? []
                : state.queuedPrompts.filter((one) => one.hasSeenIdleResult)
            const stillWaiting = isMoreQueued
                ? state.queuedPrompts
                : state.queuedPrompts
                      .filter((one) => !one.hasSeenIdleResult)
                      .map((one) => ({ ...one, hasSeenIdleResult: true }))

            const settled = stranded.reduce(
                (built, queued) =>
                    withEntry(
                        built,
                        {
                            kind: 'prompt',
                            text: queued.text,
                            command: parseCommandUse(queued.text) ?? undefined
                        },
                        queued.at
                    ),
                state
            )

            const isWorking = isMoreQueued || stillWaiting.length > 0

            return {
                ...expireOpenQuestion(closeUnfinishedTools(settled)),
                isThinking: isWorking,
                turnStartedAt: isWorking ? state.turnStartedAt : null,
                totalCostUsd: Math.max(state.totalCostUsd, event.costUsd),
                queuedPrompts: stillWaiting
            }
        }

        case 'error': {
            const closed: SessionState = {
                ...state,
                entries: state.entries.map((entry) => {
                    if (entry.kind === 'tool' && entry.status === 'running') {
                        return { ...entry, status: 'failed' as const }
                    }
                    if (entry.kind === 'permission' && entry.chosenId === null) {
                        return { ...entry, chosenId: 'deny' }
                    }
                    if (entry.kind === 'question' && entry.answers === null) {
                        return { ...entry, expired: true }
                    }
                    return entry
                })
            }

            return {
                ...withEntry(closed, { kind: 'error', message: event.message }, event.at),
                isThinking: false,
                turnStartedAt: null,
                pendingPermissionId: null,
                pendingQuestionId: null
            }
        }
    }
}
