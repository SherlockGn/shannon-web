import {
    IndexChannel,
    type GitChanges,
    type Project,
    type Session,
    type SessionCost,
    type SharedSession
} from '@shared/types'
import {
    SessionChannel,
    WechatChannel,
    type AddressedEvent,
    type ContextUsage,
    type McpServer,
    type LiveSession,
    type ModelChoice,
    type SessionRekeyed,
    type OpenedSession,
    type OpenOutcome,
    type OpenTarget,
    type PermissionMode,
    type ScheduledSend,
    type SlashCommand,
    type SubscriptionResult,
    type WechatLoginResult,
    type WechatLoginStatus,
    type WechatQrCode
} from '@shared/session-events'
import {
    LogChannel,
    SettingsChannel,
    ThemeChannel,
    UpdateChannel,
    type InstalledTheme,
    type ThemeStylesheet,
    type Preferences,
    type Settings,
    type UpdateState
} from '@shared/settings'
import { WindowChannel, type CloseAnswer, type FinishedNotice } from '@shared/window-controls'
import { AttachmentChannel, type Attachment } from '@shared/attachments'

type DeepPartialSettings = { [K in keyof Settings]?: Partial<Settings[K]> }

export interface Bridge {
    invoke<T>(channel: string, ...args: unknown[]): Promise<T>
    send(channel: string, ...args: unknown[]): void
    on<T>(channel: string, listener: (payload: T) => void): () => void
    pathForFile(file: File): string
    channel: string
    colorScheme: 'light' | 'dark'
    isBrowser: boolean
    systemLocale: string | undefined
}

export function createApi(bridge: Bridge) {
    const api = {
        systemLocale: bridge.systemLocale,
        channel: bridge.channel,

        colorScheme: bridge.colorScheme,

        isBrowser: bridge.isBrowser,

        listProjects: (): Promise<Project[]> => bridge.invoke(IndexChannel.listProjects),
        listSessions: (projectId: string): Promise<Session[]> =>
            bridge.invoke(IndexChannel.listSessions, projectId),

        deleteSession: (sessionId: string, cwd: string | null): Promise<void> =>
            bridge.invoke(IndexChannel.deleteSession, sessionId, cwd),

        renameSession: (sessionId: string, cwd: string | null, title: string): Promise<string> =>
            bridge.invoke(IndexChannel.renameSession, sessionId, cwd, title),

        gitBranch: (cwd: string | null): Promise<string | null> =>
            bridge.invoke(IndexChannel.gitBranch, cwd),

        gitChanges: (cwd: string | null): Promise<GitChanges> =>
            bridge.invoke(IndexChannel.gitChanges, cwd),

        sessionCost: (projectId: string, sessionId: string): Promise<SessionCost | null> =>
            bridge.invoke(IndexChannel.sessionCost, projectId, sessionId),

        sessionPeerName: (sessionId: string): Promise<string | null> =>
            bridge.invoke(IndexChannel.sessionPeerName, sessionId),

        shareSession: (
            projectId: string,
            sessionId: string,
            title: string | null
        ): Promise<SharedSession | null> =>
            bridge.invoke(IndexChannel.shareSession, projectId, sessionId, title),

        onLiveSessionsChange: (listener: (live: LiveSession[]) => void): (() => void) =>
            bridge.on(SessionChannel.liveChanged, listener),

        logPath: (): Promise<string> => bridge.invoke(LogChannel.path),
        revealLog: (): void => bridge.send(LogChannel.reveal),

        attachments: {
            pathForFile: (file: File): string => bridge.pathForFile(file),

            saveImage: (mediaType: string, bytes: Uint8Array): Promise<Attachment | null> =>
                bridge.invoke(AttachmentChannel.saveImage, mediaType, bytes)
        },

        onIndexChanged: (listener: () => void): (() => void) =>
            bridge.on(IndexChannel.changed, listener),

        wechat: {
            startLogin: (entryId: string): Promise<void> =>
                bridge.invoke(WechatChannel.startLogin, entryId),
            cancelLogin: (entryId: string): Promise<void> =>
                bridge.invoke(WechatChannel.cancelLogin, entryId),
            onQr: (listener: (code: WechatQrCode) => void): (() => void) =>
                bridge.on(WechatChannel.qr, listener),
            onStatus: (listener: (status: WechatLoginStatus) => void): (() => void) =>
                bridge.on(WechatChannel.status, listener),
            onLogin: (listener: (result: WechatLoginResult) => void): (() => void) =>
                bridge.on(WechatChannel.login, listener)
        },

        session: {
            open: (target: OpenTarget): Promise<OpenOutcome> =>
                bridge.invoke(SessionChannel.open, target),
            create: (cwd: string): Promise<void> => bridge.invoke(SessionChannel.create, cwd),
            refresh: (): Promise<void> => bridge.invoke(SessionChannel.refresh),
            loadEarlier: (): Promise<void> => bridge.invoke(SessionChannel.loadEarlier),
            pickDirectory: (): Promise<string | null> =>
                bridge.invoke(SessionChannel.pickDirectory),
            startProcess: (target: OpenTarget): Promise<void> =>
                bridge.invoke(SessionChannel.startProcess, target),
            stopProcess: (sessionId: string): Promise<void> =>
                bridge.invoke(SessionChannel.stopProcess, sessionId),

            send: (prompt: string, uuid?: string): Promise<void> =>
                bridge.invoke(SessionChannel.send, prompt, uuid),
            scheduleSend: (prompt: string, dueAt: number): Promise<ScheduledSend | null> =>
                bridge.invoke(SessionChannel.scheduleSend, prompt, dueAt),
            cancelScheduledSend: (id: string): Promise<void> =>
                bridge.invoke(SessionChannel.cancelScheduledSend, id),
            editPrompt: (promptUuid: string, text: string): Promise<void> =>
                bridge.invoke(SessionChannel.editPrompt, promptUuid, text),
            answerPermission: (requestId: string, choiceId: string): Promise<void> =>
                bridge.invoke(SessionChannel.answerPermission, requestId, choiceId),
            answerQuestion: (
                requestId: string,
                answers: string[][],
                response?: string
            ): Promise<void> =>
                bridge.invoke(SessionChannel.answerQuestion, requestId, answers, response),
            interrupt: (): Promise<void> => bridge.invoke(SessionChannel.interrupt),
            listModels: (): Promise<ModelChoice[]> => bridge.invoke(SessionChannel.listModels),
            refreshModels: (): Promise<ModelChoice[]> =>
                bridge.invoke(SessionChannel.refreshModels),
            listCommands: (): Promise<SlashCommand[]> => bridge.invoke(SessionChannel.listCommands),
            mcpStatus: (): Promise<McpServer[] | null> => bridge.invoke(SessionChannel.mcpStatus),
            contextUsage: (): Promise<ContextUsage | null> =>
                bridge.invoke(SessionChannel.contextUsage),
            reconnectMcpServer: (name: string): Promise<void> =>
                bridge.invoke(SessionChannel.mcpReconnect, name),
            toggleMcpServer: (name: string, enabled: boolean): Promise<void> =>
                bridge.invoke(SessionChannel.mcpToggle, name, enabled),
            stopTask: (taskId: string): Promise<void> =>
                bridge.invoke(SessionChannel.stopTask, taskId),
            taskOutput: (taskId: string): Promise<string | null> =>
                bridge.invoke(SessionChannel.taskOutput, taskId),
            backgroundForeground: (): Promise<boolean> =>
                bridge.invoke(SessionChannel.backgroundForeground),
            setModel: (model: string): Promise<void> =>
                bridge.invoke(SessionChannel.setModel, model),
            setPermissionMode: (mode: PermissionMode): Promise<void> =>
                bridge.invoke(SessionChannel.setPermissionMode, mode),

            onOpened: (listener: (session: OpenedSession) => void): (() => void) =>
                bridge.on(SessionChannel.opened, listener),

            onEvent: (listener: (addressed: AddressedEvent) => void): (() => void) =>
                bridge.on(SessionChannel.event, listener),

            onSubscriptionResult: (listener: (result: SubscriptionResult) => void): (() => void) =>
                bridge.on(SessionChannel.subscriptionResult, listener),

            onRekeyed: (listener: (rekeyed: SessionRekeyed) => void): (() => void) =>
                bridge.on(SessionChannel.rekeyed, listener),

            onSeedPrompt: (listener: (prompt: string) => void): (() => void) =>
                bridge.on(SessionChannel.seedPrompt, listener)
        },

        settings: {
            read: (): Promise<Settings> => bridge.invoke(SettingsChannel.get),
            update: (patch: DeepPartialSettings): Promise<Settings> =>
                bridge.invoke(SettingsChannel.update, patch),
            onChanged: (listener: (next: Settings) => void): (() => void) =>
                bridge.on(SettingsChannel.changed, listener)
        },

        preferences: {
            read: (): Promise<Preferences> => bridge.invoke(SettingsChannel.getPreferences),
            update: (patch: Partial<Preferences>): Promise<Preferences> =>
                bridge.invoke(SettingsChannel.updatePreferences, patch),
            onChanged: (listener: (next: Preferences) => void): (() => void) =>
                bridge.on(SettingsChannel.preferencesChanged, listener)
        },

        themes: {
            import: (): Promise<InstalledTheme | { error: string } | null> =>
                bridge.invoke(ThemeChannel.import),
            list: (): Promise<InstalledTheme[]> => bridge.invoke(ThemeChannel.list),
            remove: (id: string): Promise<void> => bridge.invoke(ThemeChannel.remove, id),
            read: (id: string): Promise<ThemeStylesheet | null> =>
                bridge.invoke(ThemeChannel.read, id),
            directory: (): Promise<string> => bridge.invoke(ThemeChannel.directory)
        },

        update: {
            check: (): Promise<boolean> => bridge.invoke(UpdateChannel.check),
            download: (): Promise<void> => bridge.invoke(UpdateChannel.download),
            apply: (): Promise<void> => bridge.invoke(UpdateChannel.apply),
            onStateChanged: (listener: (state: UpdateState) => void): (() => void) =>
                bridge.on(UpdateChannel.stateChanged, listener)
        },

        window: {
            minimize: (): void => bridge.send(WindowChannel.minimize),
            toggleMaximize: (): void => bridge.send(WindowChannel.toggleMaximize),
            close: (): void => bridge.send(WindowChannel.close),
            isMaximized: (): Promise<boolean> => bridge.invoke(WindowChannel.isMaximized),

            onMaximizeChange: (listener: (isMaximized: boolean) => void): (() => void) =>
                bridge.on(WindowChannel.maximizeChanged, listener),

            onAskClose: (listener: () => void): (() => void) =>
                bridge.on(WindowChannel.askClose, listener),
            answerClose: (answer: CloseAnswer): void =>
                bridge.send(WindowChannel.closeAnswer, answer),

            sessionFinished: (notice: FinishedNotice): void =>
                bridge.send(WindowChannel.finished, notice),

            setBadge: (count: number, icon: string | null): void =>
                bridge.send(WindowChannel.badge, count, icon),

            onOpenFromNotice: (listener: (key: string) => void): (() => void) =>
                bridge.on(WindowChannel.openFromNotice, listener)
        }
    }

    return api
}

export type ShannonApi = ReturnType<typeof createApi>
