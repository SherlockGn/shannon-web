import { setLanguage } from '@shared/i18n'
import { homedir } from 'os'
import { deleteSession, listProjects, listSessions, renameSession, PROJECTS_ROOT } from './indexer'
import { currentBranch } from './git'
import { readGitChanges } from './git-changes'
import { SessionHost } from './session-host'
import { WeChatBridge } from './wechat'
import { loadKnownModels } from './known-models'
import { capabilities, loadCapabilities, refreshCapabilities } from './capabilities'
import {
    loadSettings,
    preferences,
    settings,
    updatePreferences,
    updateSettings,
    type DeepPartial
} from './settings'
import { channel } from './app-directory'
import { readPeerName } from './session-registry'
import type { SharedSession } from '@shared/types'
import { AttachmentChannel } from '@shared/attachments'
import { saveClipboardImage, sweepAttachments } from './attachments'
import { watchProjectIndex } from './index-watcher'
import { log, logError, logFile, logWarn, startLog } from './log'
import {
    SessionChannel,
    WechatChannel,
    type OpenTarget,
    type PermissionMode
} from '@shared/session-events'
import { IndexChannel } from '@shared/types'
import {
    LogChannel,
    SettingsChannel,
    ThemeChannel,
    UpdateChannel,
    type Preferences,
    type Settings
} from '@shared/settings'
import { listThemes, readTheme, removeTheme, themesPath } from './themes'
import { WindowChannel } from '@shared/window-controls'
import { sendToRenderer } from './web/bus'
import { createHostWindow, type HostWindow } from './web/host'
import { registerRpc, type RpcHandler } from './web/registry'
import { startWebServer, stopWebServer } from './web/server'


let host: SessionHost | null = null

let wechat: WeChatBridge | null = null

let stopWatchingIndex: (() => void) | null = null

function attachWindow(window: HostWindow): SessionHost {
    stopWatchingIndex?.()
    stopWatchingIndex = watchProjectIndex(PROJECTS_ROOT, () => {
        sendToRenderer(window, IndexChannel.changed)
    })

    const windowHost = new SessionHost(window)
    attachWeChat(window, windowHost)
    return windowHost
}

function attachWeChat(window: HostWindow, windowHost: SessionHost): void {
    const bridge = new WeChatBridge({
        sendToWindow: (channel, payload) => {
            sendToRenderer(window, channel, payload)
        },
        deliverPrompt: (sessionId, text) => windowHost.deliverExternalPrompt(sessionId, text),
        reportSubscription: (result) => {
            sendToRenderer(window, SessionChannel.subscriptionResult, result)
        },
        answerQuestion: (sessionId, requestId, answers, response) =>
            windowHost.answerQuestionFor(sessionId, requestId, answers, response),
        cwdFor: (sessionId) => windowHost.cwdFor(sessionId),
        interrupt: (sessionId) => windowHost.interruptSession(sessionId),
        status: (sessionId) => windowHost.statusFor(sessionId),
        models: () => windowHost.listModels(),
        setModel: (sessionId, model) => windowHost.setModelFor(sessionId, model)
    })
    wechat = bridge
    windowHost.setWeChatDelivery(bridge)
    void bridge.init().catch((error) => logWarn('wechat.initFailed', { error: String(error) }))
}

function defaultWorkingDirectory(): string {
    return process.env.SHANNON_CWD || settings().sessions.newSessionDirectory || homedir()
}

function seedFirstPrompt(window: HostWindow): void {
    const prompt = process.env.SHANNON_SEED_PROMPT
    if (!prompt) return

    const deliver = (): void => {
        sendToRenderer(window, SessionChannel.seedPrompt, prompt)
    }
    if (window.webContents.isLoading()) window.webContents.once('did-finish-load', deliver)
    else deliver()
}

function handleLogged<Args extends unknown[], Result>(
    channel: string,
    describeArgs: (...args: Args) => Record<string, unknown>,
    handler: (...args: Args) => Result
): void {
    handle(channel, async (_event, ...args: Args) => {
        log(`ipc ${channel}`, describeArgs(...args))
        try {
            return await handler(...args)
        } catch (error) {
            logError(`ipc ${channel} failed`, error)
            throw error
        }
    })
}

function handle<A extends unknown[]>(
    channel: string,
    fn: (event: unknown, ...args: A) => unknown
): void {
    registerRpc(channel, fn as unknown as RpcHandler)
}

function listen<A extends unknown[]>(
    channel: string,
    fn: (event: unknown, ...args: A) => void
): void {
    registerRpc(channel, fn as unknown as RpcHandler)
}

function toBytes(bytes: Uint8Array | number[] | Record<string, number>): Uint8Array {
    if (bytes instanceof Uint8Array) return bytes
    return Uint8Array.from(Object.values(bytes))
}

function registerIpc(): void {
    listen(WindowChannel.minimize, () => {})
    listen(WindowChannel.close, () => {})
    listen(WindowChannel.toggleMaximize, () => {})
    handle(WindowChannel.isMaximized, () => false)

    handle(LogChannel.path, () => logFile())
    listen(LogChannel.reveal, () => {})

    handle(SettingsChannel.get, () => settings())
    handle(SettingsChannel.update, (_event, patch: DeepPartial<Settings>) => {
        const before = settings()
        let next = updateSettings(patch)

        const remaining = new Set(next.sessions.subscriptionLibrary.map((entry) => entry.id))
        for (const entry of before.sessions.subscriptionLibrary) {
            if (entry.kind === 'wechat' && !remaining.has(entry.id)) wechat?.forget(entry.id)
        }

        const usedUserIds = new Set<string>()
        for (const entry of next.sessions.subscriptionLibrary) {
            if (entry.kind === 'wechat' && entry.userId) usedUserIds.add(entry.userId)
        }
        const users = Object.fromEntries(
            Object.entries(next.sessions.wechatUsers).filter(([userId]) => usedUserIds.has(userId))
        )
        if (Object.keys(users).length !== Object.keys(next.sessions.wechatUsers).length) {
            next = updateSettings({ sessions: { wechatUsers: users } })
        }

        if (next.sessions.serverMode !== before.sessions.serverMode) {
            applyServerMode(next.sessions.serverMode)
        }
        void wechat?.sync().catch((error) => logWarn('wechat.syncFailed', { error: String(error) }))
        sendToRenderer(null, SettingsChannel.changed, next)
        return next
    })

    handle(WechatChannel.startLogin, (_event, entryId: string) => wechat?.startLogin(entryId))
    handle(WechatChannel.cancelLogin, (_event, entryId: string) => wechat?.cancelLogin(entryId))

    handle(SettingsChannel.getPreferences, () => preferences())
    handle(SettingsChannel.updatePreferences, (_event, patch: Partial<Preferences>) => {
        const next = updatePreferences(patch)
        sendToRenderer(null, SettingsChannel.preferencesChanged, next)
        return next
    })

    handle(ThemeChannel.import, () => null)

    handle(ThemeChannel.list, () => listThemes())
    handle(ThemeChannel.remove, (_event, id: string) => removeTheme(id))
    handle(ThemeChannel.read, (_event, id: string) => {
        const theme = readTheme(id)
        return theme ? { css: theme.css, background: theme.background } : null
    })
    handle(ThemeChannel.directory, () => themesPath())

    handle(UpdateChannel.check, () => false)
    handle(UpdateChannel.download, () => undefined)
    handle(UpdateChannel.apply, () => undefined)

    handle(IndexChannel.listProjects, () => listProjects())
    handle(IndexChannel.listSessions, (_event, projectId: string) => listSessions(projectId))
    handle(IndexChannel.sessionCost, (_event, projectId: string, sessionId: string) =>
        (host?.sessionCost(projectId, sessionId) ?? Promise.resolve(null)).catch(
            (error: unknown) => {
                logWarn('index.sessionCostFailed', { sessionId, message: String(error) })
                return null
            }
        )
    )

    handle(IndexChannel.sessionPeerName, (_event, sessionId: string) =>
        readPeerName(sessionId).catch((error: unknown) => {
            logWarn('index.sessionPeerNameFailed', { sessionId, message: String(error) })
            return null
        })
    )

    handle(
        IndexChannel.shareSession,
        async (
            _event,
            projectId: string,
            sessionId: string,
            title: string | null
        ): Promise<SharedSession | null> => null
    )

    handleLogged(
        IndexChannel.renameSession,
        (sessionId: string, cwd: string | null, title: string) => ({
            sessionId,
            scoped: cwd !== null,
            chars: title.trim().length
        }),
        async (sessionId: string, cwd: string | null, title: string) => {
            const stored = await renameSession(sessionId, cwd, title)
            host?.noteSessionTitle(sessionId, stored)
            return stored
        }
    )

    handle(IndexChannel.gitBranch, (_event, cwd: string | null) =>
        cwd ? currentBranch(cwd) : null
    )

    handle(IndexChannel.gitChanges, async (_event, cwd: string | null) => {
        if (!cwd) return { files: [], diffs: {}, truncated: false }
        try {
            return await readGitChanges(cwd)
        } catch {
            return { files: [], diffs: {}, truncated: false }
        }
    })

    handleLogged(
        IndexChannel.deleteSession,
        (sessionId: string, cwd: string | null) => ({ sessionId, scoped: cwd !== null }),
        (sessionId: string, cwd: string | null) => deleteSession(sessionId, cwd)
    )

    handleLogged(
        SessionChannel.open,
        (target: OpenTarget) => ({ projectId: target.projectId, sessionId: target.sessionId }),
        (target: OpenTarget) => host?.open(target)
    )
    handleLogged(
        SessionChannel.create,
        (cwd: string) => ({ cwdGiven: Boolean(cwd) }),
        (cwd: string) => host?.create(cwd || defaultWorkingDirectory())
    )
    handle(SessionChannel.resync, () => host?.resync())
    handleLogged(
        SessionChannel.send,
        (prompt: string) => ({ promptChars: prompt.length }),
        (prompt: string, uuid?: string) => host?.send(prompt, uuid)
    )
    handleLogged(
        SessionChannel.scheduleSend,
        (prompt: string, dueAt: number) => ({ promptChars: prompt.length, dueAt }),
        (prompt: string, dueAt: number) => host?.scheduleSend(prompt, dueAt) ?? null
    )
    handleLogged(
        SessionChannel.cancelScheduledSend,
        (id: string) => ({ id }),
        (id: string) => host?.cancelScheduledSend(id)
    )
    handleLogged(
        SessionChannel.editPrompt,
        (promptUuid: string, text: string) => ({ promptUuid, promptChars: text.length }),
        (promptUuid: string, text: string) => host?.editPrompt(promptUuid, text)
    )
    handleLogged(
        SessionChannel.startProcess,
        (target: OpenTarget) => ({ sessionId: target.sessionId }),
        (target: OpenTarget) => host?.startProcess(target)
    )
    handleLogged(
        SessionChannel.stopProcess,
        (sessionId: string) => ({ sessionId }),
        (sessionId: string) => host?.stopProcess(sessionId)
    )
    handle(SessionChannel.answerPermission, (_event, requestId: string, choiceId: string) =>
        host?.answerPermission(requestId, choiceId)
    )
    handle(
        SessionChannel.answerQuestion,
        (_event, requestId: string, answers: string[][], response?: string) =>
            host?.answerQuestion(requestId, answers, response)
    )
    handleLogged(
        SessionChannel.loadEarlier,
        () => ({}),
        () => host?.loadEarlier()
    )
    handleLogged(
        SessionChannel.refresh,
        () => ({}),
        () => host?.refresh()
    )
    handle(SessionChannel.interrupt, () => host?.interrupt())
    handle(SessionChannel.listModels, () => host?.listModels() ?? [])
    handle(SessionChannel.refreshModels, () => host?.refreshModels() ?? [])
    handle(SessionChannel.listCommands, () => capabilities()?.commands ?? [])
    handle(SessionChannel.mcpStatus, () => host?.mcpStatus() ?? null)
    handle(SessionChannel.contextUsage, () => host?.contextUsage() ?? null)
    handle(SessionChannel.mcpReconnect, (_event, name: string) => host?.reconnectMcpServer(name))
    handle(SessionChannel.mcpToggle, (_event, name: string, enabled: boolean) =>
        host?.toggleMcpServer(name, enabled)
    )
    handle(AttachmentChannel.saveImage, (_event, mediaType: string, bytes: Uint8Array) =>
        saveClipboardImage(mediaType, toBytes(bytes))
    )
    handle(SessionChannel.stopTask, (_event, taskId: string) => host?.stopTask(taskId))
    handle(SessionChannel.backgroundForeground, () => host?.backgroundForeground() ?? false)
    handle(
        SessionChannel.taskOutput,
        (_event, taskId: string) => host?.readTaskOutput(taskId) ?? null
    )
    handleLogged(
        SessionChannel.setModel,
        (model: string) => ({ model }),
        (model: string) => host?.setModel(model)
    )
    handleLogged(
        SessionChannel.setPermissionMode,
        (mode: PermissionMode) => ({ mode }),
        (mode: PermissionMode) => host?.setPermissionMode(mode)
    )

    handle(SessionChannel.pickDirectory, () => null)
}

function applyServerMode(on: boolean): void {
    if (on) startWebServer()
    else stopWebServer()
}

async function start(): Promise<void> {
    setLanguage(Intl.DateTimeFormat().resolvedOptions().locale)

    process.env.SHANNON_CHANNEL = channel()

    startLog()

    loadCapabilities()
    loadKnownModels()
    loadSettings()
    sweepAttachments()
    registerIpc()

    const window = createHostWindow()
    host = attachWindow(window)

    applyServerMode(settings().sessions.serverMode)

    void host.create(defaultWorkingDirectory())

    seedFirstPrompt(window)

    void refreshCapabilities(() => SessionHost.fetchCapabilities(defaultWorkingDirectory()))
}

async function shutdown(): Promise<void> {
    stopWatchingIndex?.()
    stopWatchingIndex = null
    wechat?.dispose()
    wechat = null

    const closing = host
    host = null
    if (!closing) return

    updatePreferences({ lastRunningSessions: closing.runningSessionIds() })

    await closing.dispose()
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
        void shutdown().finally(() => {
            stopWebServer()
            process.exit(0)
        })
    })
}

void start().catch((error: unknown) => {
    logError('app.startFailed', error)
    console.error(error)
    process.exit(1)
})
