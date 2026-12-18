import { setLanguage } from '@shared/i18n'
import { deleteSession, listProjects, listSessions, renameSession, PROJECTS_ROOT } from './indexer'
import { currentBranch } from './git'
import { readGitChanges } from './git-changes'
import { SessionHost } from './session-host'
import { WeChatBridge } from './wechat'
import { loadKnownModels } from './known-models'
import { capabilities, loadCapabilities, refreshCapabilities } from './capabilities'
import {
    defaultWorkingDirectory,
    loadSettings,
    preferences,
    settings,
    updatePreferences,
    updateSettings,
    type DeepPartial
} from './settings'
import { readPeerName } from './session-registry'
import { generateTitle } from './session-title'
import { AttachmentChannel } from '@shared/attachments'
import { FileChannel } from '@shared/files'
import { checkFiles } from './files'
import { saveAttachedFile, saveClipboardImage, sweepAttachments } from './attachments'
import { watchProjectIndex } from './index-watcher'
import { log, logError, logWarn, startLog } from './log'
import {
    SessionChannel,
    WechatChannel,
    type OpenTarget,
    type PermissionMode
} from '@shared/session-events'
import { IndexChannel } from '@shared/types'
import {
    SettingsChannel,
    ThemeChannel,
    normalizeProxy,
    type Preferences,
    type Settings
} from '@shared/settings'
import { listThemes, readTheme, removeTheme } from './themes'
import { listDirectories } from './dir-listing'
import { applyUpdate, cancelUpdate, checkForUpdate, currentBuild, RESTART_CODE } from './update'
import { UpdateChannel } from '@shared/update'
import { installPlugin, listPlugins, setPluginEnabled, uninstallPlugin } from './plugins/manager'
import { runningSessionIds } from './plugins/running'
import { PluginChannel } from '@shared/plugins'
import { ClaudeSettingsChannel } from '@shared/claude-settings'
import { resolveClaudeSettings } from './claude-settings'
import { broadcast } from './web/bus'
import { registerRpc, type RpcHandler } from './web/registry'
import { startWebServer } from './web/server'
import { currentClient } from './web/client'
import { takeBrowserWork } from './web/agent'
import { AgentChannel } from '@shared/agent'

let host: SessionHost | null = null

let wechat: WeChatBridge | null = null

let stopWatchingIndex: (() => void) | null = null

function createHost(): SessionHost {
    stopWatchingIndex = watchProjectIndex(PROJECTS_ROOT, () => broadcast(IndexChannel.changed))

    const sessionHost = new SessionHost()
    attachWeChat(sessionHost)
    return sessionHost
}

function attachWeChat(sessionHost: SessionHost): void {
    const bridge = new WeChatBridge({
        sendToWindow: (channel, payload) => broadcast(channel, payload),
        deliverPrompt: (sessionId, text) => sessionHost.deliverExternalPrompt(sessionId, text),
        reportSubscription: (result) => broadcast(SessionChannel.subscriptionResult, result),
        answerQuestion: (sessionId, requestId, answers, response) =>
            sessionHost.answerQuestionFor(sessionId, requestId, answers, response),
        cwdFor: (sessionId) => sessionHost.cwdFor(sessionId),
        interrupt: (sessionId) => sessionHost.interruptSession(sessionId),
        status: (sessionId) => sessionHost.statusFor(sessionId),
        models: () => sessionHost.listModels(),
        setModel: (sessionId, model) => sessionHost.setModelFor(sessionId, model)
    })
    wechat = bridge
    sessionHost.setWeChatDelivery(bridge)
    void bridge.init().catch((error) => logWarn('wechat.initFailed', { error: String(error) }))
}

function handleLogged<Args extends unknown[], Result>(
    channel: string,
    describeArgs: (...args: Args) => Record<string, unknown>,
    handler: (...args: Args) => Result
): void {
    handle(channel, async (...args: Args) => {
        log(`rpc ${channel}`, describeArgs(...args))
        try {
            return await handler(...args)
        } catch (error) {
            logError(`rpc ${channel} failed`, error)
            throw error
        }
    })
}

function handle<A extends unknown[]>(channel: string, fn: (...args: A) => unknown): void {
    registerRpc(channel, fn as unknown as RpcHandler)
}

/*
 * Uploaded bytes: base64 text from the current page, or, from a page loaded before that
 * change, a JSON array or an object with a key per byte.
 */
function toBytes(bytes: string | number[] | Record<string, number>): Uint8Array {
    if (typeof bytes === 'string') return new Uint8Array(Buffer.from(bytes, 'base64'))
    return Uint8Array.from(Object.values(bytes))
}

function registerRpcHandlers(): void {
    handle(AgentChannel.registerBrowser, () => {
        takeBrowserWork(currentClient())
        return true
    })

    handle(SettingsChannel.get, () => settings())
    handle(SettingsChannel.update, (patch: DeepPartial<Settings>) => {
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

        void wechat?.sync().catch((error) => logWarn('wechat.syncFailed', { error: String(error) }))
        broadcast(SettingsChannel.changed, next)
        return next
    })

    handle(WechatChannel.startLogin, (entryId: string) => wechat?.startLogin(entryId))
    handle(WechatChannel.cancelLogin, (entryId: string) => wechat?.cancelLogin(entryId))

    handle(SettingsChannel.getPreferences, () => preferences())
    handle(SettingsChannel.updatePreferences, (patch: Partial<Preferences>) => {
        const next = updatePreferences(patch)
        broadcast(SettingsChannel.preferencesChanged, next)
        return next
    })

    handle(ThemeChannel.list, () => listThemes())
    handle(ThemeChannel.remove, (id: string) => removeTheme(id))
    handle(ThemeChannel.read, (id: string) => {
        const theme = readTheme(id)
        return theme ? { css: theme.css, background: theme.background } : null
    })

    handle(UpdateChannel.current, () => currentBuild())
    handle(UpdateChannel.check, (raw: unknown, force: unknown) =>
        checkForUpdate(normalizeProxy(raw), force === true)
    )
    handle(UpdateChannel.cancel, () => cancelUpdate())
    handleLogged(
        UpdateChannel.apply,
        (raw: unknown, force: unknown) => ({ proxy: normalizeProxy(raw), force: force === true }),
        (raw: unknown, force: unknown) => {
            const proxy = normalizeProxy(raw)
            updateSettings({ sessions: { updateProxy: proxy } })
            return applyUpdate(restartForUpdate, proxy, force === true)
        }
    )

    handle(ClaudeSettingsChannel.resolve, (cwd: string | null) => resolveClaudeSettings(cwd))

    handle(PluginChannel.list, () => listPlugins())
    handle(PluginChannel.runningSessions, () => runningSessionIds())
    handleLogged(
        PluginChannel.reloadSessions,
        () => ({}),
        () => host?.reloadPlugins() ?? { reloaded: 0, busy: 0, failed: 0 }
    )
    // Each change is announced, so every open Plugins page shows it.
    const pluginChange = (change: Promise<void>): Promise<void> =>
        change.finally(() => broadcast(PluginChannel.changed))
    handleLogged(
        PluginChannel.install,
        (name: string) => ({ name }),
        (name: string) => pluginChange(installPlugin(name))
    )
    handleLogged(
        PluginChannel.uninstall,
        (name: string) => ({ name }),
        (name: string) => pluginChange(uninstallPlugin(name))
    )
    handleLogged(
        PluginChannel.setEnabled,
        (name: string, enabled: boolean) => ({ name, enabled }),
        (name: string, enabled: boolean) => pluginChange(setPluginEnabled(name, enabled))
    )

    handle(IndexChannel.listProjects, () => listProjects())
    handle(IndexChannel.listSessions, (projectId: string) => listSessions(projectId))
    handle(IndexChannel.listDirectories, (path: string | null) => listDirectories(path))
    handle(IndexChannel.sessionCost, (projectId: string, sessionId: string) =>
        (host?.sessionCost(projectId, sessionId) ?? Promise.resolve(null)).catch(
            (error: unknown) => {
                logWarn('index.sessionCostFailed', { sessionId, message: String(error) })
                return null
            }
        )
    )

    handle(IndexChannel.sessionPeerName, (sessionId: string) =>
        readPeerName(sessionId).catch((error: unknown) => {
            logWarn('index.sessionPeerNameFailed', { sessionId, message: String(error) })
            return null
        })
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

    handleLogged(
        IndexChannel.generateTitle,
        (projectId: string, sessionId: string, cwd: string | null) => ({
            sessionId,
            scoped: cwd !== null
        }),
        async (projectId: string, sessionId: string, cwd: string | null) => {
            const title = await generateTitle(
                projectId,
                sessionId,
                cwd ?? defaultWorkingDirectory()
            )
            const stored = await renameSession(sessionId, cwd, title)
            host?.noteSessionTitle(sessionId, stored)
            return stored
        }
    )

    handle(IndexChannel.gitBranch, (cwd: string | null) => (cwd ? currentBranch(cwd) : null))

    handle(IndexChannel.gitChanges, async (cwd: string | null) => {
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
    handle(SessionChannel.resync, () => host?.resync(defaultWorkingDirectory()))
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
    handle(SessionChannel.answerPermission, (requestId: string, choiceId: string) =>
        host?.answerPermission(requestId, choiceId)
    )
    handle(
        SessionChannel.answerQuestion,
        (requestId: string, answers: string[][], response?: string) =>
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
    handle(SessionChannel.mcpReconnect, (name: string) => host?.reconnectMcpServer(name))
    handle(SessionChannel.mcpToggle, (name: string, enabled: boolean) =>
        host?.toggleMcpServer(name, enabled)
    )
    handle(
        AttachmentChannel.saveImage,
        (mediaType: string, bytes: string | number[] | Record<string, number>) =>
            saveClipboardImage(mediaType, toBytes(bytes))
    )
    handle(
        AttachmentChannel.saveFile,
        (name: string, bytes: string | number[] | Record<string, number>) =>
            saveAttachedFile(name, toBytes(bytes))
    )
    handle(FileChannel.check, (paths: string[], cwd: string | null) =>
        checkFiles(paths ?? [], cwd ?? null)
    )
    handle(SessionChannel.stopTask, (taskId: string) => host?.stopTask(taskId))
    handle(SessionChannel.backgroundForeground, () => host?.backgroundForeground() ?? false)
    handle(SessionChannel.taskOutput, (taskId: string) => host?.readTaskOutput(taskId) ?? null)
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
}

async function start(): Promise<void> {
    setLanguage(Intl.DateTimeFormat().resolvedOptions().locale)

    startLog()

    loadCapabilities()
    loadKnownModels()
    loadSettings()
    sweepAttachments()
    registerRpcHandlers()

    host = createHost()
    startWebServer()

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

// Logged, not fatal: one stray rejection would end every running session.
process.on('unhandledRejection', (reason) => logError('process.unhandledRejection', reason))

/*
 * Ends this server so the updated one starts: start.cmd runs it again on this code, and pm2
 * restarts it on any exit. Run directly, it has to be started again by hand. Running sessions
 * are saved first, so the new server offers them back.
 */
function restartForUpdate(): void {
    console.log('Shannon Web was updated; it starts again on its own under start.cmd or pm2.')
    void shutdown().finally(() => process.exit(RESTART_CODE))
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
        void shutdown().finally(() => process.exit(0))
    })
}

void start().catch((error: unknown) => {
    logError('app.startFailed', error)
    console.error(error)
    process.exit(1)
})
