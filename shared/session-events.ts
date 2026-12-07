
export interface PermissionChoice {
    id: string
    label: string
    description?: string
    isDeny?: boolean
    isPersistent?: boolean
}

export interface PermissionRequest {
    requestId: string
    toolName: string
    input: Record<string, unknown>
    title?: string
    displayName?: string
    description?: string
    reason?: string
    blockedPath?: string
    choices: PermissionChoice[]
}

/** An image from a tool result, stored on the server and fetched by id. */
export interface ToolImage {
    id: string
    mediaType: string
}

export interface UserQuestion {
    requestId: string
    questions: {
        question: string
        header: string
        multiSelect: boolean
        options: { label: string; description: string }[]
    }[]
}

export const PERMISSION_MODES = ['default', 'acceptEdits', 'plan', 'bypassPermissions'] as const

export type PermissionMode = (typeof PERMISSION_MODES)[number]

export interface McpServer {
    name: string
    status: 'connected' | 'failed' | 'needs-auth' | 'pending' | 'disabled'
    error?: string
    toolCount?: number
    scope?: string
}

export interface ContextUsage {
    percentage: number
    totalTokens: number
    maxTokens: number
    categories: { name: string; tokens: number }[]
}

export interface BackgroundTaskDetail {
    status?: string
    error?: string
    toolUseId?: string
    prompt?: string
    subagentType?: string
    spawnDepth?: number
    lastTool?: string
    summary?: string
    outputFile?: string
    totalTokens?: number
    toolUses?: number
    durationMs?: number
}

export interface BackgroundTask {
    id: string
    type: string
    description: string
    detail?: BackgroundTaskDetail
    isBackgrounded: boolean
    isAmbient: boolean
    updatedAt?: number
}

export interface ModelChoice {
    value: string
    displayName: string
    description?: string
    resolvedModel?: string
}

export interface FileDiff {
    filePath: string
    additions: number
    deletions: number
    hunks: { oldStart: number; newStart: number; lines: string[] }[]
}

export type SessionEvent = SessionEventBody & { at?: number }

export interface CompactEnded {
    trigger?: 'manual' | 'auto'
    preTokens?: number
    postTokens?: number
    droppedTokensTotal?: number
    durationMs?: number
    error?: string
}

type SessionEventBody =
    | {
          kind: 'ready'
          sessionId: string
          model: string
          cwd: string
          toolCount: number
          mcpServerCount: number
          slashCommands: string[]
          terminalSlashCommands?: string[]
      }
    | { kind: 'conversationReset' }
    | { kind: 'promptTaken'; promptUuid: string }
    | { kind: 'compactStarted' }
    | ({
          kind: 'compactEnded'
      } & CompactEnded)
    | { kind: 'backgroundTasks'; tasks: BackgroundTask[] }
    | {
          kind: 'backgroundTask'
          id: string
          detail: BackgroundTaskDetail
          task?: Omit<BackgroundTask, 'detail'>
          isBackgrounded?: boolean
      }
    | {
          kind: 'userPrompt'
          text: string
          uuid?: string
      }
    | { kind: 'thinking'; text: string; parentToolUseId?: string }
    | { kind: 'assistantText'; text: string; parentToolUseId?: string }
    | {
          kind: 'toolUse'
          toolUseId: string
          toolName: string
          input: Record<string, unknown>
          parentToolUseId?: string
      }
    | { kind: 'toolProgress'; toolUseId: string; elapsedSeconds: number }
    | {
          kind: 'toolResult'
          toolUseId: string
          content: string
          isError: boolean
          images?: ToolImage[]
          diff?: FileDiff
          planTaskId?: string
          parentToolUseId?: string
      }
    | { kind: 'permissionRequest'; request: PermissionRequest }
    | { kind: 'permissionAnswered'; requestId: string; choiceId: string }
    | { kind: 'question'; question: UserQuestion }
    | { kind: 'modelChanged'; model: string }
    | { kind: 'permissionModeChanged'; mode: PermissionMode }
    | {
          kind: 'questionAnswered'
          requestId: string
          answers: string[][]
          response?: string
      }
    | { kind: 'questionExpired'; requestId: string }
    | { kind: 'dialogSkipped'; dialogKind: string; toolUseId?: string }
    | { kind: 'interrupted' }
    | {
          kind: 'turnComplete'
          costUsd: number
          turnCount: number
          queuedTurnCount?: number
      }
    | { kind: 'error'; message: string }
    | { kind: 'scheduledPrompt'; text: string; uuid: string }
    | {
          kind: 'externalPrompt'
          text: string
          uuid: string
          source: 'wechat' | 'web'
      }
    | {
          kind: 'scheduledSend'
          id: string
          dueAt: number | null
          text: string
          source: 'manual' | 'auto'
      }

export interface OpenedSession {
    key: string
    model: string | null
    permissionMode: PermissionMode | null
    sessionId: string | null
    cwd: string
    gitBranch: string | null
    isBusy: boolean
    turnStartedAt: number | null
    isLive: boolean
    events: SessionEvent[]
    isPartial: boolean
    isFullRead?: boolean
    isRefresh?: boolean
    scheduled?: ScheduledSendState | null
}

export interface SlashCommand {
    name: string
    description: string
    argumentHint: string
    aliases?: string[]
    isTerminalOnly?: boolean
}

export interface OpenTarget {
    projectId: string
    sessionId: string
    cwd: string
    model: string | null
}

export interface ScheduledSend {
    id: string
    sessionKey: string
    dueAt: number
}

export interface SubscriptionResult {
    key: string
    kind: string
    target: string
    ok: boolean
    status?: number
    error?: string
}

export interface ScheduledSendState {
    id: string
    dueAt: number
    text: string
    source: 'manual' | 'auto'
}

export type OpenOutcome =
    | { ok: true }
    | { ok: false; reason: 'missing' }
    | { ok: false; reason: 'unreadable'; message: string }

export const SessionChannel = {
    event: 'session:event',
    subscriptionResult: 'session:subscription-result',
    send: 'session:send',
    scheduleSend: 'session:schedule-send',
    cancelScheduledSend: 'session:cancel-scheduled-send',
    editPrompt: 'session:edit-prompt',
    answerPermission: 'session:answer-permission',
    answerQuestion: 'session:answer-question',
    setPermissionMode: 'session:set-permission-mode',
    interrupt: 'session:interrupt',
    listModels: 'session:list-models',
    refreshModels: 'session:refresh-models',
    listCommands: 'session:list-commands',
    mcpStatus: 'session:mcp-status',
    contextUsage: 'session:context-usage',
    mcpReconnect: 'session:mcp-reconnect',
    mcpToggle: 'session:mcp-toggle',
    stopTask: 'session:stop-task',
    backgroundForeground: 'session:background-foreground',
    taskOutput: 'session:task-output',
    report: 'session:report',
    setModel: 'session:set-model',
    opened: 'session:opened',
    open: 'session:open',
    loadEarlier: 'session:load-earlier',
    refresh: 'session:refresh',
    create: 'session:create',
    startProcess: 'session:start-process',
    stopProcess: 'session:stop-process',
    liveChanged: 'session:live-changed',
    rekeyed: 'session:rekeyed',
    resync: 'session:resync'
} as const

export const WechatChannel = {
    startLogin: 'wechat:start-login',
    cancelLogin: 'wechat:cancel-login',
    qr: 'wechat:qr',
    status: 'wechat:status',
    login: 'wechat:login'
} as const

export interface WechatQrCode {
    entryId: string
    dataUrl: string
}

export interface WechatLoginStatus {
    entryId: string
    status: string
}

export interface WechatLoginResult {
    entryId: string
    ok: boolean
    error?: string
    botId?: string
    userId?: string
}

export interface AddressedEvent {
    key: string
    event: SessionEvent
}

export interface SessionRekeyed {
    from: string
    to: string
}

export interface LiveSession {
    sessionId: string
    isReady: boolean
    readyAt: number | null
    isStopping: boolean
    isBusy: boolean
    isWaiting: boolean
    waitingFor: 'permission' | 'question' | null
}
