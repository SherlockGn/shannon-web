import {
    IndexChannel,
    type DirectoryListing,
    type GitChanges,
    type Project,
    type Session,
    type SessionCost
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
    SettingsChannel,
    ThemeChannel,
    type InstalledTheme,
    type ThemeStylesheet,
    type Preferences,
    type Settings
} from '@shared/settings'
import { AttachmentChannel, type Attachment } from '@shared/attachments'
import { FileChannel, type FileInfo } from '@shared/files'
import { PluginChannel, type PluginList, type PluginReloadResult } from '@shared/plugins'
import {
    ClaudeSettingsChannel,
    type ClaudeResolvedSettings
} from '@shared/claude-settings'
import {
    UpdateChannel,
    type CurrentBuild,
    type UpdateEnded,
    type UpdateProgress,
    type UpdateState
} from '@shared/update'
import { AgentChannel, type BrowserWork } from '@shared/agent'

type DeepPartialSettings = { [K in keyof Settings]?: Partial<Settings[K]> }

/*
 * Bytes as base64 for the JSON of an RPC: about 4/3 of their size, where an array of numbers
 * is about four times. Built in chunks, as one spread of millions of bytes overflows the stack.
 */
function toBase64(bytes: Uint8Array): string {
    let binary = ''
    for (let at = 0; at < bytes.length; at += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
    }
    return btoa(binary)
}

export interface Bridge {
    invoke<T>(channel: string, ...args: unknown[]): Promise<T>
    on<T>(channel: string, listener: (payload: T) => void): () => void
    pathForFile(file: File): string
    /** The stored setting; `system` follows the browser's own preference. */
    colorScheme: 'light' | 'dark' | 'system'
}

export function createApi(bridge: Bridge) {
    const api = {

        colorScheme: bridge.colorScheme,

        listProjects: (): Promise<Project[]> => bridge.invoke(IndexChannel.listProjects),
        listSessions: (projectId: string): Promise<Session[]> =>
            bridge.invoke(IndexChannel.listSessions, projectId),

        listDirectories: (path: string | null): Promise<DirectoryListing> =>
            bridge.invoke(IndexChannel.listDirectories, path),

        deleteSession: (sessionId: string, cwd: string | null): Promise<void> =>
            bridge.invoke(IndexChannel.deleteSession, sessionId, cwd),

        renameSession: (sessionId: string, cwd: string | null, title: string): Promise<string> =>
            bridge.invoke(IndexChannel.renameSession, sessionId, cwd, title),

        generateSessionTitle: (
            projectId: string,
            sessionId: string,
            cwd: string | null
        ): Promise<string> => bridge.invoke(IndexChannel.generateTitle, projectId, sessionId, cwd),

        gitBranch: (cwd: string | null): Promise<string | null> =>
            bridge.invoke(IndexChannel.gitBranch, cwd),

        gitChanges: (cwd: string | null): Promise<GitChanges> =>
            bridge.invoke(IndexChannel.gitChanges, cwd),

        sessionCost: (projectId: string, sessionId: string): Promise<SessionCost | null> =>
            bridge.invoke(IndexChannel.sessionCost, projectId, sessionId),

        sessionPeerName: (sessionId: string): Promise<string | null> =>
            bridge.invoke(IndexChannel.sessionPeerName, sessionId),

        onLiveSessionsChange: (listener: (live: LiveSession[]) => void): (() => void) =>
            bridge.on(SessionChannel.liveChanged, listener),

        attachments: {
            pathForFile: (file: File): string => bridge.pathForFile(file),

            saveImage: (mediaType: string, bytes: Uint8Array): Promise<Attachment | null> =>
                bridge.invoke(AttachmentChannel.saveImage, mediaType, toBase64(bytes)),

            saveFile: (name: string, bytes: Uint8Array): Promise<Attachment | null> =>
                bridge.invoke(AttachmentChannel.saveFile, name, toBase64(bytes))
        },

        files: {
            check: (paths: string[], cwd: string | null): Promise<FileInfo[]> =>
                bridge.invoke(FileChannel.check, paths, cwd)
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
                bridge.on(SessionChannel.rekeyed, listener)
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

        update: {
            current: (): Promise<CurrentBuild> => bridge.invoke(UpdateChannel.current),
            /** Asks GitHub now; nothing is kept from an earlier check. */
            check: (proxy?: string, force?: boolean): Promise<UpdateState> =>
                bridge.invoke(UpdateChannel.check, proxy ?? '', force ?? false),
            /** Downloads the latest release as it is now over this build; the server then restarts. */
            apply: (proxy?: string, force?: boolean): Promise<void> =>
                bridge.invoke(UpdateChannel.apply, proxy ?? '', force ?? false),
            /** Stops the update being put in place. */
            cancel: (): Promise<void> => bridge.invoke(UpdateChannel.cancel),
            /** How much of the download has arrived, as it comes. */
            onProgress: (listener: (progress: UpdateProgress) => void): (() => void) =>
                bridge.on(UpdateChannel.progress, (payload) =>
                    listener(payload as UpdateProgress)
                ),
            /** The update that was running has ended without a restart. */
            onEnded: (listener: (ended: UpdateEnded) => void): (() => void) =>
                bridge.on(UpdateChannel.ended, (payload) => listener(payload as UpdateEnded))
        },

        plugins: {
            list: (): Promise<PluginList> => bridge.invoke(PluginChannel.list),
            install: (name: string): Promise<void> => bridge.invoke(PluginChannel.install, name),
            uninstall: (name: string): Promise<void> =>
                bridge.invoke(PluginChannel.uninstall, name),
            setEnabled: (name: string, enabled: boolean): Promise<void> =>
                bridge.invoke(PluginChannel.setEnabled, name, enabled),
            /** The Claude Code sessions running now, by id. */
            runningSessions: (): Promise<string[]> => bridge.invoke(PluginChannel.runningSessions),
            /** Reloads plugins in every session this server runs; busy ones are skipped. */
            reloadSessions: (): Promise<PluginReloadResult> =>
                bridge.invoke(PluginChannel.reloadSessions),
            onChanged: (listener: () => void): (() => void) =>
                bridge.on(PluginChannel.changed, () => listener())
        },

        themes: {
            list: (): Promise<InstalledTheme[]> => bridge.invoke(ThemeChannel.list),
            remove: (id: string): Promise<void> => bridge.invoke(ThemeChannel.remove, id),
            read: (id: string): Promise<ThemeStylesheet | null> =>
                bridge.invoke(ThemeChannel.read, id)
        },

        claudeSettings: {
            /** The settings a session in this folder runs with, and where each value came from. */
            resolve: (cwd: string | null): Promise<ClaudeResolvedSettings> =>
                bridge.invoke(ClaudeSettingsChannel.resolve, cwd)
        },

        agent: {
            /** Claims the place where work for a browser-triggered remote machine arrives. */
            registerBrowser: (): Promise<boolean> => bridge.invoke(AgentChannel.registerBrowser),
            onWork: (listener: (work: BrowserWork) => void): (() => void) =>
                bridge.on(AgentChannel.browserWork, listener)
        }
    }

    return api
}

export type ShannonApi = ReturnType<typeof createApi>
