import { randomUUID } from 'crypto'
import { ClaudeSession } from './claude-session'
import { knownModels } from './known-models'
import { cacheModels, observe } from './capabilities'
import { readSubagentTranscripts, readTranscript, type TranscriptRead } from './transcript-reader'
import { currentBranch } from './git'
import { resolveEditAnchor } from './rewind'
import { liveMessageIds } from './live-chain'
import { mergeModelUsage, readSessionCost } from './session-cost'
import type { SessionCost } from '@shared/types'
import {
    DEFAULT_SESSION_SUBSCRIPTIONS,
    nextAutoContinueTime,
    type Subscription
} from '@shared/settings'
import { listProjects, listSessions, subagentDir, transcriptPath } from './indexer'
import { log, logError, logWarn } from './log'
import { defaultWorkingDirectory, preferences, settings, updatePreferences } from './settings'
import { displayModel, launchableModel } from './model-choice'
import {
    SessionChannel,
    type AddressedEvent,
    type CompactEnded,
    type ContextUsage,
    type McpServer,
    type LiveSession,
    type SessionRekeyed,
    type ModelChoice,
    type PermissionMode,
    type OpenedSession,
    type OpenOutcome,
    type OpenTarget,
    type ScheduledSend,
    type ScheduledSendState,
    type SessionEvent,
    type SlashCommand,
    type UserQuestion
} from '@shared/session-events'
import { broadcast, broadcastExcept, sendToClient } from './web/bus'
import { currentClient } from './web/client'
import type { PluginReloadResult } from '@shared/plugins'

const OPENING_TAIL_BYTES = 4 * 1024 * 1024

const EARLIER_GROWTH = 4

export interface WeChatDelivery {
    send(entryId: string, sessionId: string, message: string): Promise<void>
    ask(sessionId: string, question: UserQuestion): Promise<void>
    expire(requestId: string): void
    answered(requestId: string): void
    compacted(sessionId: string, result: CompactEnded): void
}

interface ScheduledEntry {
    id: string
    sessionKey: string
    target: NonNullable<SessionHost['current']>
    text: string
    dueAt: number
    source: 'manual' | 'auto'
    timer?: NodeJS.Timeout
}

/** The conversation one tab has on screen. */
type OnScreen = {
    key: string
    sessionId: string | null
    cwd: string
    projectId?: string
    model?: string | null
    permissionMode?: PermissionMode | null
}

/** One tab's view: what it has on screen, and which of its opens is the latest. */
interface ClientView {
    current: OnScreen | null
    openToken: number
}

/** Views kept for tabs that have gone; the least recently used is dropped past this. */
const VIEW_LIMIT = 100

export class SessionHost {
    private readonly views = new Map<string, ClientView>()

    // The calling tab's view; undefined outside a request (CLI events, WeChat).
    private view(): ClientView | undefined {
        const client = currentClient()
        if (client === undefined) return undefined

        let view = this.views.get(client)
        if (view) {
            this.views.delete(client)
        } else {
            view = { current: null, openToken: 0 }
            const oldest = this.views.keys().next()
            if (this.views.size >= VIEW_LIMIT && !oldest.done) this.views.delete(oldest.value)
        }
        this.views.set(client, view)
        return view
    }

    private requireView(): ClientView {
        const view = this.view()
        if (!view) throw new Error('No tab is asking; there is no session on screen to change.')
        return view
    }

    /** The asking tab's conversation on screen; null outside a request. */
    private get current(): OnScreen | null {
        return this.view()?.current ?? null
    }

    private set current(next: OnScreen | null) {
        this.requireView().current = next
    }

    private get openToken(): number {
        return this.requireView().openToken
    }

    private set openToken(next: number) {
        this.requireView().openToken = next
    }

    /** Any tab's on-screen entry for this conversation, for work no tab asked for. */
    private onScreen(key: string): OnScreen | undefined {
        for (const view of this.views.values()) {
            if (view.current?.key === key) return view.current
        }
        return undefined
    }

    private readonly liveSessions = new Map<string, ClaudeSession>()

    private readonly scheduled = new Map<string, ScheduledEntry>()

    private readonly lastAssistantText = new WeakMap<ClaudeSession, string>()

    private wechat: WeChatDelivery | null = null

    private readonly sessionProjects = new Map<string, string>()

    private readonly sessionTitles = new Map<string, { title: string; at: number }>()

    private readonly costBaselines = new WeakMap<ClaudeSession, Promise<SessionCost | null>>()

    private readonly closing = new Set<Promise<void>>()

    private newSessionCounter = 0

    private readonly chosenModels = new Map<string, string>()

    private readonly sessionModels = new Map<string, string>()

    private readonly chosenModes = new Map<string, PermissionMode>()

    private readonly readTail = new Map<string, number>()

    private tailFor(key: string): number {
        return this.readTail.get(key) ?? OPENING_TAIL_BYTES
    }

    private readonly stopping = new Set<string>()

    constructor() {
        for (const [sessionId, choice] of Object.entries(preferences().sessionChoices)) {
            if (choice.model) this.chosenModels.set(sessionId, choice.model)
            if (choice.permissionMode) this.chosenModes.set(sessionId, choice.permissionMode)
        }
    }

    private remember(key: string): void {
        if (key.startsWith('new-')) return

        const model = this.chosenModels.get(key)
        const permissionMode = this.chosenModes.get(key)
        if (!model && !permissionMode) return

        const sessionChoices = { ...preferences().sessionChoices }
        delete sessionChoices[key]
        sessionChoices[key] = {
            ...(model !== undefined && { model }),
            ...(permissionMode !== undefined && { permissionMode })
        }
        updatePreferences({ sessionChoices })
    }

    private forgetChoice(key: string): void {
        if (!(key in preferences().sessionChoices)) return

        const sessionChoices = { ...preferences().sessionChoices }
        delete sessionChoices[key]
        updatePreferences({ sessionChoices })
    }

    async open(target: OpenTarget): Promise<OpenOutcome> {
        const token = ++this.openToken

        try {
            const read = await this.readWithSubagents(
                target.projectId,
                target.sessionId,
                this.tailFor(target.sessionId),
                target.cwd
            )

            log('session.read', {
                key: target.sessionId,
                full: false,
                bytes: read.bytes,
                bytesRead: read.bytesRead,
                events: read.events.length,
                isPartial: read.isPartial
            })

            if (token !== this.openToken) return { ok: true }
            const chosen =
                this.chosenModels.get(target.sessionId) ??
                displayModel(knownModels(), read.lastModel ?? target.model)
            const mode = this.chosenModes.get(target.sessionId) ?? read.lastPermissionMode
            this.current = { ...target, key: target.sessionId, model: chosen, permissionMode: mode }

            const live = this.liveSessions.get(target.sessionId)

            this.opened({
                key: this.current?.key ?? 'none',
                sessionId: target.sessionId,
                cwd: target.cwd,
                gitBranch: await currentBranch(target.cwd),
                model: chosen,
                permissionMode: mode,
                events: read.events,
                isPartial: read.isPartial,
                isBusy: live?.busy === true,
                isLive: live !== undefined,
                turnStartedAt: live?.startedAt ?? null,
                scheduled: this.scheduledStateFor(target.sessionId)
            })

            this.liveSessions.get(this.current.key)?.replayPending()
            return { ok: true }
        } catch (error) {
            if (isMissingFile(error)) return { ok: false, reason: 'missing' }
            return { ok: false, reason: 'unreadable', message: describe(error) }
        }
    }

    async loadEarlier(): Promise<void> {
        const target = this.current
        if (!target?.sessionId || !target.projectId) return

        const tailBytes = (this.readTail.get(target.key) ?? OPENING_TAIL_BYTES) * EARLIER_GROWTH

        try {
            const read = await this.readWithSubagents(
                target.projectId,
                target.sessionId,
                tailBytes,
                target.cwd
            )
            this.readTail.set(target.key, tailBytes)
            log('session.read', {
                key: target.key,
                full: !read.isPartial,
                tailBytes,
                bytes: read.bytes,
                bytesRead: read.bytesRead,
                events: read.events.length,
                isPartial: read.isPartial
            })
            this.opened({
                key: this.current?.key ?? 'none',
                sessionId: target.sessionId,
                cwd: target.cwd,
                gitBranch: await currentBranch(target.cwd),
                model: target.model ?? null,
                permissionMode: this.chosenModes.get(target.key) ?? read.lastPermissionMode ?? null,
                events: read.events,
                isPartial: read.isPartial,
                isFullRead: true,
                isBusy: this.currentLive()?.busy === true,
                isLive: this.currentLive() !== undefined,
                turnStartedAt: this.currentLive()?.startedAt ?? null,
                scheduled: this.scheduledStateFor(target.sessionId)
            })
        } catch (error) {
            logError('session.loadEarlierFailed', error, { key: target.key })
            this.fail(`Could not read more of that session. ${describe(error)}`)
        }
    }

    async refresh(): Promise<void> {
        const target = this.current
        if (!target?.sessionId || !target.projectId) return

        try {
            const read = await this.readWithSubagents(
                target.projectId,
                target.sessionId,
                this.tailFor(target.key),
                target.cwd
            )
            log('session.refresh', {
                key: target.key,
                bytes: read.bytes,
                bytesRead: read.bytesRead,
                events: read.events.length
            })
            this.opened({
                key: target.key,
                sessionId: target.sessionId,
                cwd: target.cwd,
                gitBranch: await currentBranch(target.cwd),
                model: target.model ?? null,
                permissionMode: this.chosenModes.get(target.key) ?? read.lastPermissionMode ?? null,
                events: read.events,
                isPartial: read.isPartial,
                isRefresh: true,
                isBusy: this.currentLive()?.busy === true,
                isLive: this.currentLive() !== undefined,
                turnStartedAt: this.currentLive()?.startedAt ?? null,
                scheduled: this.scheduledStateFor(target.key)
            })
        } catch (error) {
            logError('session.refreshFailed', error, { key: target.key })
            this.fail(`Could not re-read that session. ${describe(error)}`)
        }
    }

    async create(cwd: string): Promise<void> {
        this.openToken++
        this.current = { key: `new-${++this.newSessionCounter}`, sessionId: null, cwd }
        await this.announceEmpty(this.current.key, null, cwd)
    }

    async resync(defaultCwd: string): Promise<void> {
        this.publishLive()

        const current = this.current
        if (!current) {
            await this.create(defaultCwd)
            return
        }
        if (current.sessionId === null) {
            await this.announceEmpty(current.key, null, current.cwd)
            return
        }

        const projectId =
            current.projectId ?? (await this.targetFor(current.sessionId))?.projectId
        if (!projectId) {
            await this.announceEmpty(current.key, current.sessionId, current.cwd)
            return
        }

        await this.open({
            projectId,
            sessionId: current.sessionId,
            cwd: current.cwd,
            model: current.model ?? null
        })
    }

    private async announceEmpty(key: string, sessionId: string | null, cwd: string): Promise<void> {
        const live = this.liveSessions.get(key)
        this.opened({
            key,
            sessionId,
            cwd,
            gitBranch: await currentBranch(cwd),
            model: 'default',
            permissionMode: null,
            isBusy: live?.busy === true,
            isLive: live !== undefined,
            turnStartedAt: live?.startedAt ?? null,
            events: [],
            isPartial: false,
            scheduled: null
        })
        live?.replayPending()
    }

    send(text: string, uuid?: string): void {
        if (!this.current) {
            this.fail('Open a session or start a new one first.')
            return
        }

        const session = this.liveFor(this.current)
        if (!session) return

        const id = uuid ?? randomUUID()
        // The sending tab drew the prompt already; other tabs on this session learn of it here.
        const event: SessionEvent = { kind: 'externalPrompt', text, uuid: id, source: 'web' }
        broadcastExcept(currentClient(), SessionChannel.event, { key: this.current.key, event })
        session.send(text, id)
    }

    setWeChatDelivery(delivery: WeChatDelivery | null): void {
        this.wechat = delivery
    }

    async deliverExternalPrompt(
        sessionId: string,
        text: string,
        source: 'wechat' | 'web' = 'wechat',
        isAuthorized: () => boolean = () => true
    ): Promise<boolean> {
        let session = this.liveSessions.get(sessionId)

        if (!session) {
            const target = await this.targetFor(sessionId)
            if (!target || !isAuthorized()) return false
            session = this.liveFor(target)
        }

        if (!session || !isAuthorized()) return false
        this.sendExternal(session, sessionId, text, source)
        return true
    }

    startRemoteSession(
        projectId: string,
        cwd: string,
        text: string,
        watch: (key: string) => void
    ): string {
        const key = `new-${++this.newSessionCounter}`
        const session = this.liveFor({
            key,
            sessionId: null,
            projectId,
            cwd,
            permissionMode: 'default'
        })
        if (!session) throw new Error('Could not start the session')
        watch(key)
        this.sendExternal(session, key, text, 'web')
        return key
    }

    private sendExternal(
        session: ClaudeSession,
        key: string,
        text: string,
        source: 'wechat' | 'web'
    ): void {
        const uuid = randomUUID()
        this.emitTo({ kind: 'externalPrompt', text, uuid, source }, key)
        session.send(text, uuid)
    }

    private async targetFor(
        sessionId: string
    ): Promise<NonNullable<SessionHost['current']> | null> {
        try {
            for (const project of await listProjects()) {
                const sessions = await listSessions(project.id)
                const found = sessions.find((one) => one.id === sessionId)
                if (!found?.cwd) continue

                return {
                    key: sessionId,
                    sessionId,
                    cwd: found.cwd,
                    projectId: project.id,
                    model: found.models[0] ?? null
                }
            }
        } catch (error) {
            logWarn('session.targetLookupFailed', {
                sessionId,
                error: String(error)
            })
        }

        return null
    }

    scheduleSend(text: string, dueAt: number): ScheduledSend | null {
        return this.current ? this.scheduleFor(this.current, text, dueAt, 'manual') : null
    }

    private scheduleFor(
        target: NonNullable<SessionHost['current']>,
        text: string,
        dueAt: number,
        source: 'manual' | 'auto'
    ): ScheduledSend | null {
        if (!target.sessionId) return null

        const trimmed = text.trim()
        if (!trimmed || !Number.isFinite(dueAt) || dueAt <= Date.now()) return null

        for (const [id, entry] of this.scheduled) {
            if (entry.sessionKey === target.key) this.cancelScheduledSend(id)
        }

        const entry: ScheduledEntry = {
            id: randomUUID(),
            sessionKey: target.key,
            target: { ...target },
            text: trimmed,
            dueAt,
            source
        }
        this.scheduled.set(entry.id, entry)
        this.armScheduled(entry)

        this.emitTo(
            { kind: 'scheduledSend', id: entry.id, dueAt, text: trimmed, source },
            entry.sessionKey
        )
        return { id: entry.id, sessionKey: entry.sessionKey, dueAt: entry.dueAt }
    }

    private scheduledStateFor(key: string): ScheduledSendState | null {
        for (const entry of this.scheduled.values()) {
            if (entry.sessionKey !== key) continue
            return {
                id: entry.id,
                dueAt: entry.dueAt,
                text: entry.text,
                source: entry.source
            }
        }
        return null
    }

    private observeAssistantText(session: ClaudeSession, key: string, text: string): void {
        const subscriptions =
            preferences().sessionSubscriptions[key] ?? DEFAULT_SESSION_SUBSCRIPTIONS
        if (!subscriptions.enabled || subscriptions.items.length === 0 || text.trim() === '') return

        if (!subscriptions.allMessages) {
            this.lastAssistantText.set(session, text)
            return
        }

        this.deliverSubscriptions(key, text)
    }

    private flushAssistantText(session: ClaudeSession, key: string): void {
        const text = this.lastAssistantText.get(session)
        if (text === undefined) return
        this.lastAssistantText.delete(session)
        this.deliverSubscriptions(key, text)
    }

    private deliverSubscriptions(key: string, message: string): void {
        void this.deliverToSubscriptions(key, message)
    }

    private async deliverToSubscriptions(key: string, message: string): Promise<void> {
        const subscriptions =
            preferences().sessionSubscriptions[key] ?? DEFAULT_SESSION_SUBSCRIPTIONS
        if (!subscriptions.enabled) return

        const title = await this.sessionTitle(key)
        const library = settings().sessions.subscriptionLibrary
        for (const id of subscriptions.items) {
            const entry = library.find((one) => one.id === id)
            if (!entry) continue
            if (entry.kind === 'webhook') {
                void this.deliverWebhook(key, entry, message, title)
            } else if (entry.kind === 'wechat') {
                void this.wechat?.send(entry.id, key, message)
            }
        }
    }

    noteSessionTitle(key: string, title: string): void {
        this.sessionTitles.set(key, { title, at: Date.now() })
    }

    private async sessionTitle(key: string): Promise<string> {
        const cached = this.sessionTitles.get(key)
        if (cached && Date.now() - cached.at < 60_000) return cached.title

        const projectId = this.sessionProjects.get(key)
        if (!projectId) return cached?.title ?? 'Untitled session'

        try {
            const sessions = await listSessions(projectId)
            const indexed = sessions.find((one) => one.id === key)
            const title = indexed?.customTitle ?? indexed?.title ?? 'Untitled session'
            this.sessionTitles.set(key, { title, at: Date.now() })
            return title
        } catch {
            return cached?.title ?? 'Untitled session'
        }
    }

    private async deliverWebhook(
        key: string,
        item: Extract<Subscription, { kind: 'webhook' }>,
        message: string,
        title: string
    ): Promise<void> {
        if (!item.url.trim() || !item.body.trim()) return

        let url: URL
        try {
            url = new URL(item.url)
        } catch {
            this.reportSubscription(key, item.kind, item.url, false, undefined, 'Invalid URL')
            return
        }

        if (url.protocol !== 'http:' && url.protocol !== 'https:') {
            this.reportSubscription(
                key,
                item.kind,
                item.url,
                false,
                undefined,
                'URL must be http or https'
            )
            return
        }

        const body = fillWebhookTemplate(item.body, message, title)
        try {
            JSON.parse(body)
        } catch {
            this.reportSubscription(
                key,
                item.kind,
                item.url,
                false,
                undefined,
                'Body is not valid JSON'
            )
            return
        }

        try {
            const response = await fetch(url, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body,
                signal: AbortSignal.timeout(10_000)
            })

            this.reportSubscription(
                key,
                item.kind,
                item.url,
                response.ok,
                response.status,
                response.ok ? undefined : `HTTP ${response.status}`
            )
        } catch (error) {
            this.reportSubscription(key, item.kind, item.url, false, undefined, String(error))
        }
    }

    private reportSubscription(
        key: string,
        kind: string,
        target: string,
        ok: boolean,
        status?: number,
        error?: string
    ): void {
        broadcast(SessionChannel.subscriptionResult, { key, kind, target, ok, status, error })
        if (ok) log('subscription.delivered', { key, kind, target, status })
        else logWarn('subscription.failed', { key, kind, target, status, error })
    }

    private noteApiLimit(target: NonNullable<SessionHost['current']>): void {
        const sessionId = target.sessionId
        if (!sessionId) return

        if (!preferences().sessionAutoContinue[sessionId]) return
        const config = settings().sessions.autoContinue

        const dueAt = nextAutoContinueTime(Date.now(), config.windows)
        if (dueAt === null) return

        const message = config.message.trim() || 'continue'
        const scheduled = this.scheduleFor(target, message, dueAt, 'auto')
        log('session.autoContinueScheduled', {
            key: target.key,
            dueAt,
            scheduled: scheduled !== null
        })
    }

    cancelScheduledSend(id: string): void {
        const entry = this.scheduled.get(id)
        if (!entry) return
        clearTimeout(entry.timer)
        this.scheduled.delete(id)
        this.emitTo(
            { kind: 'scheduledSend', id, dueAt: null, text: entry.text, source: entry.source },
            entry.sessionKey
        )
    }

    private armScheduled(entry: ScheduledEntry): void {
        const remaining = entry.dueAt - Date.now()
        if (remaining <= 0) {
            this.fireScheduled(entry.id)
            return
        }

        const limit = 2 ** 31 - 1
        entry.timer = setTimeout(
            () => (remaining > limit ? this.armScheduled(entry) : this.fireScheduled(entry.id)),
            Math.min(remaining, limit)
        )
    }

    private fireScheduled(id: string): void {
        const entry = this.scheduled.get(id)
        if (!entry) return
        this.scheduled.delete(id)

        this.emitTo(
            { kind: 'scheduledSend', id, dueAt: null, text: entry.text, source: entry.source },
            entry.sessionKey
        )

        const session = this.liveFor(entry.target)
        if (!session) return

        const uuid = randomUUID()
        this.emitTo({ kind: 'scheduledPrompt', text: entry.text, uuid }, entry.sessionKey)
        session.send(entry.text, uuid)
    }

    /*
     * An answer goes to the session that asked, found by the request's id. The asking tab's
     * view is not a guide: another tab of the same browser shares it and may have moved on.
     */
    private holderOf(requestId: string): ClaudeSession | undefined {
        for (const session of this.liveSessions.values()) {
            if (session.holdsRequest(requestId)) return session
        }
        return undefined
    }

    answerPermission(requestId: string, choiceId: string): void {
        const session = this.holderOf(requestId)
        if (session) session.answerPermission(requestId, choiceId)
        else this.fail('That permission request was already answered or has expired.')
    }

    answerQuestion(requestId: string, answers: string[][], response?: string): void {
        const session = this.holderOf(requestId)
        if (session) session.answerQuestion(requestId, answers, response)
        else this.fail('That question was already answered or has expired.')
    }

    answerQuestionFor(
        key: string,
        requestId: string,
        answers: string[][],
        response?: string
    ): boolean {
        return this.liveSessions.get(key)?.answerQuestion(requestId, answers, response) ?? false
    }

    async cwdFor(sessionId: string): Promise<string | undefined> {
        const onScreen = this.onScreen(sessionId)
        if (onScreen) return onScreen.cwd
        const target = await this.targetFor(sessionId)
        return target?.cwd
    }

    async interrupt(): Promise<void> {
        await this.currentLive()?.interrupt()
    }

    statusFor(sessionId: string): {
        model: string | null
        busy: boolean
        waiting: boolean
        waitingFor: 'permission' | 'question' | null
    } {
        const live = this.liveSessions.get(sessionId)
        return {
            model: this.chosenModels.get(sessionId) ?? this.sessionModels.get(sessionId) ?? null,
            busy: live?.busy === true,
            waiting: live?.waiting === true,
            waitingFor: live?.waitingFor ?? null
        }
    }

    async interruptSession(sessionId: string): Promise<boolean> {
        const session = this.liveSessions.get(sessionId)
        if (!session) return false
        await session.interrupt()
        return true
    }

    async startProcess(target: OpenTarget): Promise<void> {
        const key = target.sessionId
        if (this.liveSessions.has(key)) return

        const settings = await this.launchSettings(target)

        const model = this.chosenModels.get(key) ?? settings.model
        const session = this.liveFor({
            ...target,
            key,
            model,
            permissionMode: this.chosenModes.get(key) ?? settings.permissionMode
        })
        if (!session) return

        log('session.startRequested', { key })
        await session.listModels().catch((error: unknown) => {
            logError('session.startProcessFailed', error, { key })
            return []
        })
    }

    private async readWithSubagents(
        projectId: string,
        sessionId: string,
        tailBytes: number,
        cwd?: string | null
    ): Promise<TranscriptRead> {
        const path = transcriptPath(projectId, sessionId)
        let read = await readTranscript(path, { tailBytes })

        if (read.hasBranching) {
            const live = await liveMessageIds(sessionId, cwd ?? null)
            if (live) {
                log('session.branchResolved', { key: sessionId, liveMessages: live.size })
                read = await readTranscript(path, { tailBytes, liveUuids: live })
            }
        }

        const children = await readSubagentTranscripts(subagentDir(projectId, sessionId))

        if (children.length === 0) return read
        return { ...read, events: [...read.events, ...children] }
    }

    private async launchSettings(
        target: OpenTarget
    ): Promise<{ model: string | null; permissionMode: PermissionMode | null }> {
        const onScreen = this.onScreen(target.sessionId)
        if (onScreen) {
            return {
                model: onScreen.model ?? null,
                permissionMode: onScreen.permissionMode ?? null
            }
        }

        const read = await readTranscript(transcriptPath(target.projectId, target.sessionId), {
            tailBytes: OPENING_TAIL_BYTES
        }).catch((error: unknown) => {
            logWarn('session.launchSettingsFailed', {
                key: target.sessionId,
                message: String(error)
            })
            return null
        })

        return {
            model: displayModel(knownModels(), read?.lastModel ?? target.model ?? null),
            permissionMode: read?.lastPermissionMode ?? null
        }
    }

    static async fetchCapabilities(
        cwd: string
    ): Promise<{ models: ModelChoice[]; commands: SlashCommand[] }> {
        const session = ClaudeSession.start({
            cwd,
            emit: () => {}
        })

        try {
            const models = await session.listModels()
            const commands = await session.listCommands()
            return { models, commands }
        } finally {
            await session.dispose()
        }
    }

    private pendingResumeAt = new Map<string, string>()

    private takeResumeAt(key: string): string | undefined {
        const found = this.pendingResumeAt.get(key)
        this.pendingResumeAt.delete(key)
        return found
    }

    async editPrompt(promptUuid: string, text: string): Promise<void> {
        const target = this.current
        if (!target?.sessionId || !target.projectId) {
            this.fail('Open a conversation before editing one of its messages.')
            return
        }

        const path = transcriptPath(target.projectId, target.sessionId)
        const anchor = await resolveEditAnchor(path, promptUuid).catch((error: unknown) => {
            logError('session.editAnchorFailed', error, { key: target.sessionId })
            return null
        })

        if (!anchor?.found) {
            this.fail('That message is no longer in this conversation.')
            return
        }

        log('session.editPrompt', {
            key: target.sessionId,
            chars: text.length,
            fromScratch: anchor.resumeThroughId === null
        })

        await this.stopProcess(target.sessionId)
        if (anchor.resumeThroughId) {
            this.pendingResumeAt.set(target.sessionId, anchor.resumeThroughId)
        }

        this.send(text)
    }

    async stopProcess(sessionId: string): Promise<void> {
        const session = this.liveSessions.get(sessionId)
        if (!session) return

        this.stopping.add(sessionId)
        this.publishLive()
        log('session.stopRequested', { key: sessionId })

        try {
            await session.dispose()
        } finally {
            this.stopping.delete(sessionId)
            this.publishLive()
        }
    }

    async listModels(): Promise<ModelChoice[]> {
        return knownModels()
    }

    async refreshModels(): Promise<ModelChoice[]> {
        try {
            const { models } = await SessionHost.fetchCapabilities(
                this.current?.cwd ?? defaultWorkingDirectory()
            )

            if (models.length === 0) return knownModels()

            cacheModels(models)
            await this.restartCurrent()
            return models
        } catch (error) {
            logWarn('session.refreshModelsFailed', { message: String(error) })
            return knownModels()
        }
    }

    private async restartCurrent(): Promise<void> {
        const target = this.current
        if (!target || !this.liveSessions.has(target.key)) return

        await this.stopProcess(target.key)

        if (!target.sessionId || !target.projectId) return

        await this.startProcess({
            projectId: target.projectId,
            sessionId: target.sessionId,
            cwd: target.cwd,
            model: target.model ?? null
        })
        log('session.restartedForModels', { key: target.key })
    }

    async mcpStatus(): Promise<McpServer[] | null> {
        const session = this.current && this.liveSessions.get(this.current.key)
        if (!session?.ready) return null

        return session.mcpStatus().catch((error: unknown) => {
            logWarn('session.mcpStatusFailed', { message: String(error) })
            return null
        })
    }

    async reconnectMcpServer(name: string): Promise<void> {
        const session = this.current && this.liveSessions.get(this.current.key)
        if (!session?.ready) return

        log('session.mcpReconnect', { name })
        await session.reconnectMcpServer(name).catch((error: unknown) => {
            logWarn('session.mcpReconnectFailed', { name, message: String(error) })
        })
    }

    async toggleMcpServer(name: string, enabled: boolean): Promise<void> {
        const session = this.current && this.liveSessions.get(this.current.key)
        if (!session?.ready) return

        log('session.mcpToggle', { name, enabled })
        await session.toggleMcpServer(name, enabled).catch((error: unknown) => {
            logWarn('session.mcpToggleFailed', { name, message: String(error) })
        })
    }

    async contextUsage(): Promise<ContextUsage | null> {
        const session = this.current && this.liveSessions.get(this.current.key)
        if (!session?.ready) return null

        const startedAt = Date.now()
        const usage = await session.contextUsage().catch((error: unknown) => {
            logWarn('session.contextUsageFailed', { message: String(error) })
            return null
        })
        log('session.contextUsage', { ms: Date.now() - startedAt, pct: usage?.percentage })
        return usage
    }

    async stopTask(taskId: string): Promise<void> {
        const session = this.current && this.liveSessions.get(this.current.key)
        if (!session?.ready) return

        log('session.stopTask', { taskId })
        await session.stopTask(taskId).catch((error: unknown) => {
            logWarn('session.stopTaskFailed', { taskId, message: String(error) })
        })
    }

    async sessionCost(projectId: string, sessionId: string): Promise<SessionCost | null> {
        const session = this.liveSessions.get(sessionId)
        const live = session?.ready ? await session.sessionUsage() : null

        if (!live || !session) return readSessionCost(transcriptPath(projectId, sessionId))

        const earlier = (await this.costBaselines.get(session)) ?? null

        return {
            source: earlier ? 'combined' : 'live',
            totalCostUsd: (earlier?.totalCostUsd ?? 0) + live.totalCostUsd,
            totalDurationMs: (earlier?.totalDurationMs ?? 0) + live.totalDurationMs,
            apiDurationMs: (earlier?.apiDurationMs ?? 0) + live.apiDurationMs,
            toolDurationMs: earlier?.toolDurationMs ?? 0,
            linesAdded: (earlier?.linesAdded ?? 0) + live.linesAdded,
            linesRemoved: (earlier?.linesRemoved ?? 0) + live.linesRemoved,
            runCount: (earlier?.runCount ?? 0) + 1,
            hasUnknownModelCost: earlier?.hasUnknownModelCost ?? false,
            byModel: mergeModelUsage(earlier?.byModel ?? [], live.byModel)
        }
    }

    async readTaskOutput(taskId: string): Promise<string | null> {
        const session = this.current && this.liveSessions.get(this.current.key)
        if (!session?.ready) return null

        return session.readTaskOutput(taskId)
    }

    async backgroundForeground(): Promise<boolean> {
        const session = this.current && this.liveSessions.get(this.current.key)
        if (!session?.ready) return false

        const startedAt = Date.now()
        const moved = await session.backgroundEverything().catch((error: unknown) => {
            logWarn('session.backgroundFailed', { message: String(error) })
            return false
        })
        log('session.background', { moved, ms: Date.now() - startedAt })
        return moved
    }

    async setModel(model: string): Promise<void> {
        if (!this.current) return

        this.chosenModels.set(this.current.key, model)
        this.remember(this.current.key)
        this.current = { ...this.current, model }

        const applied = this.currentLive() !== undefined
        log('session.model', { key: this.current.key, model, applied })

        await this.currentLive()?.setModel(model)
        this.emitTo({ kind: 'modelChanged', model })
    }

    async setModelFor(sessionId: string, model: string): Promise<boolean> {
        this.chosenModels.set(sessionId, model)
        this.remember(sessionId)

        const live = this.liveSessions.get(sessionId)
        const applied = live !== undefined
        log('session.model', { key: sessionId, model, applied })

        await live?.setModel(model)
        let shown = false
        for (const view of this.views.values()) {
            if (view.current?.key !== sessionId) continue
            view.current = { ...view.current, model }
            shown = true
        }
        if (shown) this.emitTo({ kind: 'modelChanged', model }, sessionId)
        return true
    }

    async setPermissionMode(mode: PermissionMode): Promise<void> {
        if (!this.current) return

        this.chosenModes.set(this.current.key, mode)
        this.remember(this.current.key)
        const live = this.currentLive()

        log('session.permissionMode', { key: this.current.key, mode, applied: live !== undefined })

        await live?.setPermissionMode(mode)
        this.emitTo({ kind: 'permissionModeChanged', mode })
    }

    /**
     * Reloads plugins in every session this server runs that has its CLI up. A busy one is
     * left alone rather than changed mid-turn, and counted so the caller can try again.
     */
    async reloadPlugins(): Promise<PluginReloadResult> {
        const outcomes = await Promise.all(
            [...this.liveSessions.values()]
                .filter((session) => session.ready)
                .map(async (session) => {
                    try {
                        await session.reloadPlugins()
                        return 'reloaded' as const
                    } catch (error) {
                        const code = (error as { errorCode?: unknown } | null)?.errorCode
                        return code === 'reload_plugins_busy'
                            ? ('busy' as const)
                            : ('failed' as const)
                    }
                })
        )
        const count = (outcome: string): number => outcomes.filter((one) => one === outcome).length
        return { reloaded: count('reloaded'), busy: count('busy'), failed: count('failed') }
    }

    runningSessionIds(): string[] {
        return [...this.liveSessions.keys()].filter((key) => !key.startsWith('new-'))
    }

    async dispose(): Promise<void> {
        for (const entry of this.scheduled.values()) clearTimeout(entry.timer)
        this.scheduled.clear()
        for (const session of this.liveSessions.values()) this.retire(session)
        this.liveSessions.clear()
        await Promise.all([...this.closing])
    }

    /** Only to the tab that opened it: the others are looking at something else. */
    private opened(session: OpenedSession): void {
        const client = currentClient()
        if (client !== undefined) sendToClient(client, SessionChannel.opened, session)
    }

    private emitTo(event: SessionEvent, key = this.current?.key ?? 'none'): void {
        const addressed: AddressedEvent = { key, event }
        broadcast(SessionChannel.event, addressed)
    }

    private fail(message: string, key = this.current?.key ?? 'none'): void {
        this.emitTo({ kind: 'error', message }, key)
    }

    private currentLive(): ClaudeSession | undefined {
        return this.current ? this.liveSessions.get(this.current.key) : undefined
    }

    private liveFor(target: NonNullable<SessionHost['current']>): ClaudeSession | undefined {
        const existing = this.liveSessions.get(target.key)
        if (existing) {
            this.liveSessions.delete(target.key)
            this.liveSessions.set(target.key, existing)
            return existing
        }

        const identity = { key: target.key }

        const launchModel = launchableModel(
            knownModels(),
            this.chosenModels.get(target.key) ?? target.model
        )
        const launchMode = this.chosenModes.get(target.key) ?? target.permissionMode ?? undefined

        let started: ClaudeSession
        try {
            started = ClaudeSession.start({
                cwd: target.cwd,
                resume: target.sessionId ?? undefined,
                resumeAt: this.takeResumeAt(target.key),
                model: launchModel,
                permissionMode: launchMode,
                emit: (event) => {
                    if (event.kind === 'assistantText' && !event.parentToolUseId) {
                        this.observeAssistantText(started, identity.key, event.text)
                    } else if (event.kind === 'turnComplete') {
                        this.flushAssistantText(started, identity.key)
                    }

                    if (event.kind === 'question') {
                        void this.wechat?.ask(identity.key, event.question)
                    } else if (event.kind === 'questionExpired') {
                        this.wechat?.expire(event.requestId)
                    } else if (event.kind === 'questionAnswered') {
                        this.wechat?.answered(event.requestId)
                    } else if (event.kind === 'compactEnded') {
                        this.wechat?.compacted(identity.key, event)
                    }

                    if (event.kind === 'conversationReset') {
                        this.lastAssistantText.delete(started)
                        this.emitTo(event, identity.key)
                        return
                    }
                    if (event.kind === 'ready') {
                        this.adopt(identity, event.sessionId)
                        void observe(event.slashCommands, () => started.listCommands())
                    }
                    this.emitTo(event, identity.key)
                },
                onEnded: () => this.forget(identity.key, started),
                onApiLimit: () => this.noteApiLimit({ ...target, key: identity.key }),
                onActivityChanged: () => this.publishLive()
            })
        } catch (error) {
            logError('session.startFailed', error, {
                cwd: target.cwd,
                resume: Boolean(target.sessionId)
            })
            this.fail(describe(error), target.key)
            return undefined
        }

        log('session.started', {
            key: identity.key,
            resume: Boolean(target.sessionId),
            permissionMode: launchMode ?? '(cli default)',
            model: launchModel ?? '(cli default)'
        })
        this.liveSessions.set(identity.key, started)
        if (target.projectId) this.sessionProjects.set(identity.key, target.projectId)
        if (launchModel) this.sessionModels.set(identity.key, launchModel)

        if (target.sessionId && target.projectId) {
            this.costBaselines.set(
                started,
                readSessionCost(transcriptPath(target.projectId, target.sessionId)).catch(
                    () => null
                )
            )
        }

        this.evictBeyondLimit()
        return started
    }

    private adopt(identity: { key: string }, sessionId: string): void {
        if (identity.key === sessionId) return

        const session = this.liveSessions.get(identity.key)
        if (session) {
            this.liveSessions.delete(identity.key)
            this.liveSessions.set(sessionId, session)
        }

        const chosen = this.chosenModels.get(identity.key)
        if (chosen !== undefined) {
            this.chosenModels.delete(identity.key)
            this.chosenModels.set(sessionId, chosen)
        }

        const mode = this.chosenModes.get(identity.key)
        if (mode !== undefined) {
            this.chosenModes.delete(identity.key)
            this.chosenModes.set(sessionId, mode)
        }

        this.forgetChoice(identity.key)
        this.remember(sessionId)

        for (const view of this.views.values()) {
            if (view.current?.key === identity.key) {
                view.current = { ...view.current, key: sessionId, sessionId }
            }
        }
        const from = identity.key
        const projectId = this.sessionProjects.get(from)
        if (projectId) {
            this.sessionProjects.delete(from)
            this.sessionProjects.set(sessionId, projectId)
        }
        identity.key = sessionId

        const rekeyed: SessionRekeyed = { from, to: sessionId }
        broadcast(SessionChannel.rekeyed, rekeyed)

        this.publishLive()
    }

    private evictBeyondLimit(): void {
        const limit = settings().sessions.maxLiveSessions

        if (limit !== null) {
            for (const [key, session] of [...this.liveSessions]) {
                if (this.liveSessions.size <= limit) break
                if (this.onScreen(key)) continue

                this.liveSessions.delete(key)
                logWarn('session.evicted', { key, limit })
                this.retire(session)
            }
        }

        this.publishLive()
    }

    private publishLive(): void {
        const live: LiveSession[] = [...this.liveSessions].map(([sessionId, session]) => ({
            sessionId,
            isReady: session.ready,
            readyAt: session.readyAt,
            isStopping: this.stopping.has(sessionId),
            isBusy: session.busy && !session.waiting,
            isWaiting: session.waiting,
            waitingFor: session.waitingFor
        }))

        broadcast(SessionChannel.liveChanged, live)
    }

    private forget(key: string, session: ClaudeSession): void {
        if (this.liveSessions.get(key) !== session) return

        this.liveSessions.delete(key)
        log('session.ended', { key })
        this.publishLive()
    }

    private retire(session: ClaudeSession): void {
        const closing = session.dispose().finally(() => this.closing.delete(closing))
        this.closing.add(closing)
    }
}

function describe(error: unknown): string {
    return error instanceof Error ? error.message : String(error)
}

function fillWebhookTemplate(body: string, message: string, title: string): string {
    return body
        .replace(/\{\{\s*message\s*\}\}/g, JSON.stringify(message))
        .replace(/\{\{\s*title\s*\}\}/g, JSON.stringify(title))
}

function isMissingFile(error: unknown): boolean {
    return (error as NodeJS.ErrnoException | null)?.code === 'ENOENT'
}
