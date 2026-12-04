import { randomUUID } from 'crypto'
import { app } from './web/host'
import { mkdirSync, readFileSync, writeFileSync } from 'fs'
import { basename, dirname, join } from 'path'
import QRCode from 'qrcode'
import type { ParsedMessage, WeixinBot } from 'weixin-bot-sdk'
import {
    WechatChannel,
    type CompactEnded,
    type SubscriptionResult,
    type UserQuestion,
    type WechatLoginResult,
    type WechatLoginStatus,
    type WechatQrCode
} from '@shared/session-events'
import {
    SettingsChannel,
    type Subscription,
    type WeChatChatState,
    type WeChatCredentials
} from '@shared/settings'
import { appFile } from './app-directory'
import { listProjects, listSessions } from './indexer'
import { displayModel } from './model-choice'
import { log, logWarn } from './log'
import { preferences, settings, updatePreferences, updateSettings } from './settings'

type WechatEntry = Extract<Subscription, { kind: 'wechat' }>

type WeixinSdk = typeof import('weixin-bot-sdk')
let sdkPromise: Promise<WeixinSdk> | null = null

function weixinSdk(): Promise<WeixinSdk> {
    sdkPromise ??= import('weixin-bot-sdk')
    return sdkPromise
}

interface PendingQuestion {
    requestId: string
    sessionId: string
    questions: UserQuestion['questions']
    index: number
    answers: string[][]
}

const COMMANDS: { name: string; usage: string }[] = [
    { name: 'shannon', usage: 'shannon — show this list of commands' },
    { name: 'session', usage: 'session — list all sessions; session <number> switches to it' },
    { name: 'status', usage: 'status — the current session name, model, directory and busy/idle' },
    { name: 'model', usage: 'model — list available models; model <name> switches' },
    { name: 'cancel', usage: 'cancel — stop the reply currently running' },
    { name: 'compact', usage: 'compact — summarize the conversation and free the context window' }
]

function commandList(): string {
    return ['Available commands:', ...COMMANDS.map((command) => `· ${command.usage}`)].join('\n')
}

export interface WeChatBridgeOptions {
    sendToWindow: (channel: string, payload: unknown) => void
    deliverPrompt: (sessionId: string, text: string) => Promise<boolean>
    reportSubscription: (result: SubscriptionResult) => void
    answerQuestion: (
        sessionId: string,
        requestId: string,
        answers: string[][],
        response?: string
    ) => boolean
    cwdFor: (sessionId: string) => Promise<string | undefined>
    interrupt: (sessionId: string) => Promise<boolean>
    status: (sessionId: string) => {
        model: string | null
        busy: boolean
        waiting: boolean
        waitingFor: 'permission' | 'question' | null
    }
    models: () => Promise<
        { value: string; displayName: string; description?: string; resolvedModel?: string }[]
    >
    setModel: (sessionId: string, model: string) => Promise<boolean>
}

export class WeChatBridge {
    private readonly bots = new Map<string, WeixinBot>()

    private readonly logins = new Map<string, symbol>()

    private readonly pendingQuestions = new Map<string, PendingQuestion>()

    private tail: Promise<void> = Promise.resolve()

    private ready = false

    private readonly readyPromise: Promise<void>

    private markReady: () => void = () => {}

    constructor(private readonly options: WeChatBridgeOptions) {
        this.readyPromise = new Promise<void>((resolve) => {
            this.markReady = resolve
        })
    }

    private enqueue(action: () => Promise<void>): Promise<void> {
        const run = this.tail.then(async () => {
            if (!this.ready) await this.readyPromise
            await action()
        })
        this.tail = run.catch((error: unknown) => {
            logWarn('wechat.actionFailed', { error: String(error) })
        })
        return this.tail
    }

    async init(): Promise<void> {
        try {
            await this.align()
        } catch (error) {
            logWarn('wechat.initFailed', { error: String(error) })
        } finally {
            this.ready = true
            this.markReady()
        }
    }

    async sync(): Promise<void> {
        await this.enqueue(() => this.align())
    }

    private async align(): Promise<void> {
        const entries = this.reconcile()
        const ids = new Set(entries.map((entry) => entry.id))

        for (const [id, bot] of this.bots) {
            if (ids.has(id)) continue
            bot.stop()
            this.bots.delete(id)
        }

        for (const entry of entries) {
            if (!entry.userId || this.bots.has(entry.id)) continue

            const bot = await this.botFor(entry.id, entry.userId)
            this.bots.set(entry.id, bot)
            if (!bot.isLoggedIn) continue

            try {
                bot.start()
                log('wechat.started', {
                    entryId: entry.id,
                    userId: entry.userId,
                    botId: entry.botId
                })
            } catch (error) {
                logWarn('wechat.startFailed', { entryId: entry.id, error: String(error) })
            }
        }
    }

    dispose(): void {
        for (const bot of this.bots.values()) bot.stop()
        this.bots.clear()
    }

    forget(entryId: string): void {
        this.logins.delete(entryId)
        void this.enqueue(async () => {
            try {
                this.bots.get(entryId)?.stop()
            } catch (error) {
                logWarn('wechat.stopFailed', { entryId, error: String(error) })
            }
            this.bots.delete(entryId)

            const chats = Object.fromEntries(
                Object.entries(preferences().wechatChats).filter(
                    ([, chat]) => chat.botId !== entryId
                )
            )
            updatePreferences({ wechatChats: chats })
        })
    }

    async startLogin(entryId: string): Promise<void> {
        const login = Symbol(entryId)
        this.logins.set(entryId, login)
        const current = (): boolean => this.logins.get(entryId) === login

        const { WeixinBot: Bot } = await weixinSdk()
        const loginBot = new Bot()
        loginBot.on('error', (error) =>
            logWarn('wechat.loginError', { entryId, error: String(error) })
        )

        void loginBot
            .login({
                onQrCode: (url) => {
                    if (!current()) return
                    void QRCode.toDataURL(url, { width: 300, margin: 2 })
                        .then((dataUrl) =>
                            this.options.sendToWindow(WechatChannel.qr, {
                                entryId,
                                dataUrl
                            } satisfies WechatQrCode)
                        )
                        .catch((error: unknown) =>
                            logWarn('wechat.qrFailed', { entryId, error: String(error) })
                        )
                },
                onStatus: (status) => {
                    if (!current()) return
                    this.options.sendToWindow(WechatChannel.status, {
                        entryId,
                        status
                    } satisfies WechatLoginStatus)
                },
                timeoutMs: 300_000,
                maxQrRefresh: 5
            })
            .then(
                (result) => {
                    void this.enqueue(() => this.applyLogin(entryId, login, result))
                },
                (error: unknown) => {
                    void this.enqueue(async () => {
                        if (!current()) return
                        this.logins.delete(entryId)
                        this.emitLogin(entryId, false, undefined, String(error))
                    })
                }
            )
    }

    private async applyLogin(
        entryId: string,
        login: symbol,
        result: { botToken: string; botId?: string; baseUrl?: string; userId?: string }
    ): Promise<void> {
        if (this.logins.get(entryId) !== login) return
        this.logins.delete(entryId)

        try {
            const userId = result.userId
            if (!userId) throw new Error('Login returned no user id')
            this.rememberLogin(entryId, { ...result, userId })

            const bot = await this.botFor(entryId, userId)
            try {
                this.bots.get(entryId)?.stop()
            } catch (error) {
                logWarn('wechat.stopFailed', { entryId, error: String(error) })
            }
            this.bots.set(entryId, bot)
            try {
                bot.start()
            } catch (error) {
                logWarn('wechat.startFailed', { entryId, error: String(error) })
            }
            this.emitLogin(entryId, true, result.botId, undefined, userId)
        } catch (error) {
            this.emitLogin(entryId, false, undefined, String(error))
        }
    }

    cancelLogin(entryId: string): void {
        this.logins.delete(entryId)
    }

    async send(entryId: string, sessionId: string, message: string): Promise<void> {
        await this.enqueue(async () => {
            const bot = this.bots.get(entryId)
            const chat = this.chatFor(entryId)
            if (!bot?.isLoggedIn || !chat || !chat.contextToken) return
            if (chat.lastFailedContext === chat.contextToken) return

            await this.cancelTyping(entryId, chat.userId, chat.contextToken)

            try {
                const { markdownToPlainText } = await weixinSdk()
                await bot.sendText(chat.userId, markdownToPlainText(message), chat.contextToken)
                this.writeChat(chatKey(entryId, chat.userId), {
                    ...chat,
                    lastFailedContext: null
                })
                this.options.reportSubscription({
                    key: sessionId,
                    kind: 'wechat',
                    target: `WeChat ${chat.userId}`,
                    ok: true
                })
            } catch (error) {
                this.writeChat(chatKey(entryId, chat.userId), {
                    ...chat,
                    lastFailedContext: chat.contextToken
                })
                this.options.reportSubscription({
                    key: sessionId,
                    kind: 'wechat',
                    target: `WeChat ${chat.userId}`,
                    ok: false,
                    error: String(error)
                })
            }
        })
    }


    async ask(sessionId: string, question: UserQuestion): Promise<void> {
        await this.enqueue(async () => {
            const targets = this.chatsForSession(sessionId)
            if (targets.length === 0) return

            for (const target of targets) {
                const pending: PendingQuestion = {
                    requestId: question.requestId,
                    sessionId,
                    questions: question.questions,
                    index: 0,
                    answers: []
                }
                this.pendingQuestions.set(chatKey(target.entryId, target.chat.userId), pending)
                await this.sendQuestion(target.entryId, target.chat, pending)
            }
        })
    }

    expire(requestId: string): void {
        void this.enqueue(async () => {
            for (const [key, pending] of [...this.pendingQuestions]) {
                if (pending.requestId === requestId) this.pendingQuestions.delete(key)
            }
        })
    }

    answered(requestId: string): void {
        void this.enqueue(async () => {
            for (const [key, pending] of [...this.pendingQuestions]) {
                if (pending.requestId === requestId) this.pendingQuestions.delete(key)
            }
        })
    }

    private chatsForSession(sessionId: string): Array<{
        entryId: string
        chat: WeChatChatState
    }> {
        const found: Array<{ entryId: string; chat: WeChatChatState }> = []

        for (const chat of Object.values(preferences().wechatChats)) {
            if (chat.activeSessionId !== sessionId) continue
            const entryId = chat.botId
            if (this.entry(entryId)?.userId !== chat.userId) continue
            const enabled = preferences().sessionSubscriptions[sessionId]
            if (!enabled?.enabled || !enabled.items.includes(entryId)) continue
            found.push({ entryId, chat })
        }

        return found
    }

    private async sendQuestion(
        entryId: string,
        chat: WeChatChatState,
        pending: PendingQuestion
    ): Promise<void> {
        const bot = this.bots.get(entryId)
        const asked = pending.questions[pending.index]
        if (!bot?.isLoggedIn || !chat.contextToken || !asked) return

        const lines = asked.options.map((option, index) => {
            return `${index + 1}. ${option.label}${
                option.description ? `\n   ${option.description}` : ''
            }`
        })

        const parts = [`❓ ${asked.question}`, ...lines]
        if (pending.questions.length > 1) {
            parts.push(`(Question ${pending.index + 1}/${pending.questions.length})`)
        }
        parts.push(
            asked.multiSelect
                ? 'Reply with a number, or several separated by commas (e.g. 1,3); reply "skip" to leave this blank; anything else is your answer.'
                : 'Reply with a number (e.g. 1); reply "skip" to leave this blank; anything else is your answer.'
        )

        await this.cancelTyping(entryId, chat.userId, chat.contextToken)

        try {
            await bot.sendText(chat.userId, parts.join('\n'), chat.contextToken)
        } catch (error) {
            logWarn('wechat.questionFailed', { entryId, error: String(error) })
        }
    }

    private async answerPending(
        entryId: string,
        message: ParsedMessage,
        chat: WeChatChatState,
        pending: PendingQuestion,
        text: string
    ): Promise<boolean> {
        const asked = pending.questions[pending.index]
        if (!asked) return false

        const numbers = parseNumbers(text, asked.options.length)
        const picked =
            numbers && (asked.multiSelect || numbers.length === 1)
                ? numbers.map((number) => asked.options[number].label)
                : null
        const skipped = picked === null && isSkip(text)

        pending.answers[pending.index] = picked ?? (skipped ? [] : [text])
        pending.index += 1

        if (pending.index < pending.questions.length) {
            await this.sendQuestion(entryId, chat, pending)
            return true
        }

        const written = picked === null && !skipped
        const single = pending.questions.length === 1

        this.pendingQuestions.delete(chatKey(entryId, chat.userId))
        const took = this.options.answerQuestion(
            pending.sessionId,
            pending.requestId,
            single && written ? pending.answers.map(() => []) : pending.answers,
            single && written ? text : undefined
        )
        await this.reply(
            entryId,
            message,
            took
                ? skipped
                    ? 'Skipped.'
                    : 'Submitted.'
                : 'This question has already been answered.'
        )

        if (took) this.nudgeTyping(entryId, chat)
        return true
    }

    private entry(entryId: string): WechatEntry | undefined {
        return settings().sessions.subscriptionLibrary.find(
            (entry): entry is WechatEntry => entry.kind === 'wechat' && entry.id === entryId
        )
    }

    private async botFor(entryId: string, userId: string): Promise<WeixinBot> {
        const { WeixinBot: Bot } = await weixinSdk()
        const bot = new Bot()
        const creds = settings().sessions.wechatUsers[userId]
        if (creds) {
            bot.api.token = creds.botToken
            if (creds.baseUrl) bot.api.baseUrl = creds.baseUrl
        }
        bot.on('message', (message) => void this.enqueue(() => this.onMessage(entryId, message)))
        bot.on('session:expired', () => {
            logWarn('wechat.sessionExpired', { entryId })
            void this.enqueue(async () => {
                if (this.bots.get(entryId) !== bot) return
                this.bots.delete(entryId)

                const users = { ...settings().sessions.wechatUsers }
                if (users[userId]?.botToken !== bot.api.token) return
                delete users[userId]
                updateSettings({ sessions: { wechatUsers: users } })
                await this.align()
            })
        })
        bot.on('error', (error) => logWarn('wechat.error', { entryId, error: String(error) }))
        return bot
    }

    private emitLogin(
        entryId: string,
        ok: boolean,
        botId?: string,
        error?: string,
        userId?: string
    ): void {
        const result: WechatLoginResult = {
            entryId,
            ok,
            ...(botId !== undefined && { botId }),
            ...(error !== undefined && { error }),
            ...(userId !== undefined && { userId })
        }
        this.options.sendToWindow(WechatChannel.login, result)
    }

    private rememberLogin(
        entryId: string,
        result: {
            botToken: string
            botId?: string
            baseUrl?: string
            userId: string
        }
    ): void {
        const userId = result.userId
        const creds: WeChatCredentials = {
            userId,
            botToken: result.botToken,
            ...(result.botId !== undefined && { botId: result.botId }),
            ...(result.baseUrl !== undefined && { baseUrl: result.baseUrl }),
            savedAt: new Date().toISOString()
        }

        const library = settings().sessions.subscriptionLibrary
        const existing = library.find(
            (entry): entry is WechatEntry => entry.kind === 'wechat' && entry.id === entryId
        )
        const previousUserId = existing?.userId
        const kept: WechatEntry = {
            ...(existing ?? { id: entryId, name: 'WeChat iLink bot', kind: 'wechat' }),
            userId,
            ...(result.botId !== undefined && { botId: result.botId })
        }

        const removed: string[] = []
        const next = library.flatMap((entry): Subscription[] => {
            if (entry.kind !== 'wechat') return [entry]
            if (entry.id === entryId) return [kept]
            if (entry.userId === userId) {
                removed.push(entry.id)
                return []
            }
            return [entry]
        })
        if (!next.some((entry) => entry.kind === 'wechat' && entry.id === entryId)) {
            next.push(kept)
        }

        const users = { ...settings().sessions.wechatUsers, [userId]: creds }
        if (
            previousUserId !== undefined &&
            previousUserId !== userId &&
            !next.some((entry) => entry.kind === 'wechat' && entry.userId === previousUserId)
        ) {
            delete users[previousUserId]
        }

        updateSettings({ sessions: { subscriptionLibrary: next, wechatUsers: users } })
        this.notifySettings()

        if (removed.length > 0) {
            this.remapSubscriptions(new Map(removed.map((id) => [id, entryId])))
        }

        for (const id of removed) {
            try {
                this.bots.get(id)?.stop()
            } catch (error) {
                logWarn('wechat.stopFailed', { entryId: id, error: String(error) })
            }
            this.bots.delete(id)
        }
    }

    private reconcile(): WechatEntry[] {
        const library = settings().sessions.subscriptionLibrary
        const users = settings().sessions.wechatUsers

        const source = library
            .filter((entry): entry is WechatEntry => entry.kind === 'wechat')
            .map((entry) => ({ ...entry }))

        const byBot = new Map<string, string>()
        for (const [userId, creds] of Object.entries(users)) {
            if (creds.botId) byBot.set(creds.botId, userId)
        }

        for (const entry of source) {
            if (entry.userId === undefined && entry.botId) {
                const matched = byBot.get(entry.botId)
                if (matched !== undefined) entry.userId = matched
            }
        }

        for (const userId of Object.keys(users)) {
            if (source.some((entry) => entry.userId === userId)) continue
            source.push({
                id: randomUUID(),
                name: 'WeChat iLink bot',
                kind: 'wechat',
                userId,
                ...(users[userId].botId !== undefined && { botId: users[userId].botId })
            })
        }

        const lastByUser = new Map<string, string>()
        for (const entry of source) {
            if (entry.userId !== undefined) lastByUser.set(entry.userId, entry.id)
        }

        const keep = new Set<string>()
        const remap = new Map<string, string>()
        for (const entry of source) {
            if (entry.userId === undefined) {
                keep.add(entry.id)
                continue
            }

            const last = lastByUser.get(entry.userId)
            if (last !== undefined && last !== entry.id) {
                remap.set(entry.id, last)
                continue
            }
            keep.add(entry.id)
        }

        for (const entry of source) {
            if (!keep.has(entry.id)) continue

            if (entry.userId === undefined) {
                delete entry.botId
                continue
            }

            const creds = users[entry.userId]
            if (!creds) {
                delete entry.userId
                delete entry.botId
                continue
            }

            if (creds.botId !== undefined) entry.botId = creds.botId
        }

        const byId = new Map(source.map((entry) => [entry.id, entry]))
        const next = library.flatMap((entry): Subscription[] => {
            if (entry.kind !== 'wechat') return [entry]
            const kept = byId.get(entry.id)
            return kept !== undefined && keep.has(entry.id) ? [kept] : []
        })
        for (const entry of source) {
            if (
                keep.has(entry.id) &&
                !next.some((one) => one.kind === 'wechat' && one.id === entry.id)
            ) {
                next.push(entry)
            }
        }

        if (remap.size > 0) this.remapSubscriptions(remap)

        if (JSON.stringify(next) !== JSON.stringify(library)) {
            updateSettings({ sessions: { subscriptionLibrary: next } })
            this.notifySettings()
        }

        return next.filter((entry): entry is WechatEntry => entry.kind === 'wechat')
    }

    private remapSubscriptions(remap: Map<string, string>): void {
        const sessions = preferences().sessionSubscriptions
        let changed = false

        const next = Object.fromEntries(
            Object.entries(sessions).map(([sessionId, config]) => {
                const items = [...new Set(config.items.map((id) => remap.get(id) ?? id))]
                if (
                    items.length !== config.items.length ||
                    items.some((id, index) => id !== config.items[index])
                ) {
                    changed = true
                }
                return [sessionId, { ...config, items }]
            })
        )

        if (!changed) return
        updatePreferences({ sessionSubscriptions: next })
        this.options.sendToWindow(SettingsChannel.preferencesChanged, preferences())
    }

    private notifySettings(): void {
        this.options.sendToWindow(SettingsChannel.changed, settings())
    }

    private async onMessage(entryId: string, message: ParsedMessage): Promise<void> {
        const entry = this.entry(entryId)
        if (!entry) return

        if (entry.userId === undefined || entry.userId !== message.from) return

        const key = chatKey(entryId, message.from)
        const previous = preferences().wechatChats[key]
        const chat: WeChatChatState = {
            botId: entryId,
            userId: message.from,
            contextToken: message.contextToken ?? previous?.contextToken ?? '',
            updatedAt: Date.now(),
            activeSessionId: previous?.activeSessionId ?? null,
            lastFailedContext: null
        }
        this.writeChat(key, chat)

        const enabled = this.enabledSessions(entryId)
        if (chat.activeSessionId === null || !enabled.includes(chat.activeSessionId)) {
            chat.activeSessionId = enabled.length === 1 ? enabled[0] : null
            this.writeChat(key, chat)
        }

        const text = (message.textWithQuote ?? message.text ?? '').trim()

        const pending = this.pendingQuestions.get(key)
        if (pending && message.type === 'text' && text) {
            const answered = await this.answerPending(entryId, message, chat, pending, text)
            if (answered) return
        }

        if (message.type === 'text' && text) {
            const handled = await this.command(entryId, message, chat, text)
            if (handled) return
        }

        if (chat.activeSessionId === null) {
            await this.reply(
                entryId,
                message,
                'No active session. Use session to list, then session <number> to switch.'
            )
            return
        }

        let prompt: string | null
        try {
            prompt = await this.promptFor(entryId, message, text)
        } catch (error) {
            logWarn('wechat.mediaFailed', { entryId, error: String(error) })
            await this.reply(entryId, message, 'Failed to download the file.')
            return
        }

        if (prompt === null) {
            await this.reply(entryId, message, 'This message type is not supported.')
            return
        }

        const delivered = await this.options
            .deliverPrompt(chat.activeSessionId, prompt)
            .catch((error: unknown) => {
                logWarn('wechat.deliverFailed', { entryId, error: String(error) })
                return false
            })

        if (!delivered) {
            await this.reply(entryId, message, 'The session does not exist or could not start.')
            return
        }

        this.nudgeTyping(entryId, chat)
    }

    private async promptFor(
        entryId: string,
        message: ParsedMessage,
        text: string
    ): Promise<string | null> {
        if (message.type === 'text') return text || null

        const bot = this.bots.get(entryId)
        if (!bot) return null

        if (message.type === 'image' && message.image) {
            const buffer = await bot.downloadImage(message.image)
            const path = this.saveInbound(entryId, message.from, `image-${Date.now()}.jpg`, buffer)
            return `${text}\n[WeChat image] ${path}`.trim()
        }

        if (message.type === 'file' && message.file) {
            const buffer = await bot.downloadFile(message.file)
            const name = safeName(message.file.file_name ?? `file-${Date.now()}`)
            const path = this.saveInbound(entryId, message.from, `${Date.now()}-${name}`, buffer)
            return `${text}\n[WeChat file] ${path}`.trim()
        }

        if (message.type === 'voice' && message.voice) {
            const transcript = (message.text ?? '').trim()
            if (transcript) return transcript

            const buffer = await bot.downloadVoice(message.voice)
            const path = this.saveInbound(entryId, message.from, `voice-${Date.now()}.silk`, buffer)
            return `${text}\n[WeChat voice] ${path}`.trim()
        }

        if (message.type === 'video' && message.video) {
            const buffer = await bot.downloadVideo(message.video)
            const path = this.saveInbound(entryId, message.from, `video-${Date.now()}.mp4`, buffer)
            return `${text}\n[WeChat video] ${path}`.trim()
        }

        return null
    }

    private saveInbound(entryId: string, userId: string, fileName: string, buffer: Buffer): string {
        const path = appFile(
            join('wechat', 'files', safeName(entryId), safeName(userId), safeName(fileName))
        )
        mkdirSync(dirname(path), { recursive: true })
        writeFileSync(path, buffer)
        return path
    }

    private async command(
        entryId: string,
        message: ParsedMessage,
        chat: WeChatChatState,
        text: string
    ): Promise<boolean> {
        const commandText = text.replace(/^\/+/, '').trim()
        const lower = commandText.toLowerCase()

        const name = lower.split(/\s+/)[0]
        const argument = commandText.slice(name.length).trim()

        const known = COMMANDS.some((command) => command.name === name)
        if (!known) return false

        if (name === 'shannon') {
            await this.reply(entryId, message, commandList())
            return true
        }

        if (name === 'cancel') {
            await this.cancelRun(entryId, message, chat)
            return true
        }

        if (name === 'status') {
            await this.reportStatus(entryId, message, chat)
            return true
        }

        if (name === 'compact' && !argument) {
            await this.compact(entryId, message, chat)
            return true
        }

        if (name === 'model') {
            await this.handleModel(entryId, message, chat, argument)
            return true
        }

        const enabled = this.enabledSessions(entryId)
        const labels = await this.labelsFor([
            ...enabled,
            ...(chat.activeSessionId ? [chat.activeSessionId] : [])
        ])

        if (name === 'session') {
            if (enabled.length === 0) {
                const switched = Object.values(preferences().sessionSubscriptions).some(
                    (config) => config.enabled && !config.items.includes(entryId)
                )
                await this.reply(
                    entryId,
                    message,
                    switched
                        ? 'Subscriptions are enabled but this bot is not ticked.'
                        : 'This bot is not enabled in any session.'
                )
                return true
            }

            if (!argument) {
                const lines = enabled.map((id, index) => {
                    const label = labels.get(id) ?? id.slice(0, 8)
                    const active = id === chat.activeSessionId ? ' ← current' : ''
                    return `${index + 1}. ${label}${active}`
                })
                await this.reply(entryId, message, lines.join('\n'))
                return true
            }

            const asNumber = Number(argument)
            const chosen =
                Number.isInteger(asNumber) && asNumber >= 1 && asNumber <= enabled.length
                    ? enabled[asNumber - 1]
                    : enabled.find((id) => {
                          const label = labels.get(id) ?? ''
                          return label.toLowerCase().includes(argument.toLowerCase())
                      })

            if (!chosen) {
                await this.reply(entryId, message, 'No such session. Use session to list.')
                return true
            }

            chat.activeSessionId = chosen
            this.writeChat(chatKey(entryId, chat.userId), chat)
            await this.reply(entryId, message, `Switched to: ${labels.get(chosen) ?? chosen}`)
            return true
        }

        return false
    }

    private async reportStatus(
        entryId: string,
        message: ParsedMessage,
        chat: WeChatChatState
    ): Promise<void> {
        const sessionId = chat.activeSessionId
        if (!sessionId) {
            await this.reply(entryId, message, 'No active session. Use session to list.')
            return
        }

        const labels = await this.labelsFor([sessionId])
        const name = labels.get(sessionId) ?? sessionId.slice(0, 8)
        const status = this.options.status(sessionId)
        const cwd = await this.options.cwdFor(sessionId)

        const models = await this.options.models()
        const resolved = status.model ? displayModel(models, status.model) : null
        const running = resolved ? matchModel(models, resolved) : undefined
        const model = running?.displayName ?? resolved ?? 'default'

        const state = status.waiting
            ? status.waitingFor === 'question'
                ? 'waiting (for an answer)'
                : 'waiting (for permission)'
            : status.busy
              ? `busy (${randomSpinnerVerb()}…)`
              : 'idle'

        const modelLines = running?.description
            ? [`Model: ${model}`, `       ${running.description}`]
            : [`Model: ${model}`]

        await this.reply(
            entryId,
            message,
            [
                `Session: ${name}`,
                ...modelLines,
                `Directory: ${cwd ?? 'unknown'}`,
                `Status: ${state}`
            ].join('\n')
        )
    }

    private async handleModel(
        entryId: string,
        message: ParsedMessage,
        chat: WeChatChatState,
        argument: string
    ): Promise<void> {
        const sessionId = chat.activeSessionId
        if (!sessionId) {
            await this.reply(entryId, message, 'No active session. Use session to list.')
            return
        }

        if (!argument) {
            const models = await this.options.models()
            const current = this.options.status(sessionId).model
            const resolved = current ? displayModel(models, current) : null
            const currentRow = resolved ? matchModel(models, resolved) : undefined

            const lines = models.map((model, index) => {
                const marker = model === currentRow ? ' ← current' : ''
                const head = `${index + 1}. ${model.displayName}${marker}`
                return model.description ? `${head}\n   ${model.description}` : head
            })
            await this.reply(
                entryId,
                message,
                lines.length > 0 ? lines.join('\n') : 'No model list is available.'
            )
            return
        }

        const asNumber = Number(argument)
        const models = await this.options.models()
        const chosen =
            Number.isInteger(asNumber) && asNumber >= 1 && asNumber <= models.length
                ? models[asNumber - 1]
                : (models.find((model) => model.displayName === argument) ??
                  models.find((model) => model.value === argument))

        if (!chosen) {
            await this.reply(entryId, message, 'No such model. Use model to list.')
            return
        }

        await this.options.setModel(sessionId, chosen.value)
        await this.reply(entryId, message, `Switched model: ${chosen.displayName}`)
    }

    private async cancelRun(
        entryId: string,
        message: ParsedMessage,
        chat: WeChatChatState
    ): Promise<void> {
        const sessionId = chat.activeSessionId
        if (!sessionId) {
            await this.reply(entryId, message, 'No active session.')
            return
        }

        const stopped = await this.options.interrupt(sessionId)
        await this.reply(entryId, message, stopped ? 'Cancelled.' : 'Nothing is running.')
    }

    private async compact(
        entryId: string,
        message: ParsedMessage,
        chat: WeChatChatState
    ): Promise<void> {
        const sessionId = chat.activeSessionId
        if (!sessionId) {
            await this.reply(entryId, message, 'No active session. Use session to list.')
            return
        }

        const delivered = await this.options
            .deliverPrompt(sessionId, '/compact')
            .catch((error: unknown) => {
                logWarn('wechat.compactFailed', { entryId, error: String(error) })
                return false
            })

        if (!delivered) {
            await this.reply(entryId, message, 'The session does not exist or could not start.')
            return
        }

        await this.reply(entryId, message, 'Compacting…')
    }

    compacted(sessionId: string, result: CompactEnded): void {
        void this.enqueue(async () => {
            for (const target of this.chatsForSession(sessionId)) {
                await this.sendCompactStatus(target.entryId, target.chat, result)
            }
        })
    }

    private async sendCompactStatus(
        entryId: string,
        chat: WeChatChatState,
        result: CompactEnded
    ): Promise<void> {
        const bot = this.bots.get(entryId)
        if (!bot?.isLoggedIn || !chat.contextToken) return

        await this.cancelTyping(entryId, chat.userId, chat.contextToken)

        try {
            await bot.sendText(chat.userId, describeCompact(result), chat.contextToken)
        } catch (error) {
            logWarn('wechat.compactStatusFailed', { entryId, error: String(error) })
        }
    }

    private nudgeTyping(entryId: string, chat: WeChatChatState): void {
        const bot = this.bots.get(entryId)
        if (!bot?.isLoggedIn || !chat.contextToken) return
        bot.sendTyping(chat.userId, chat.contextToken).catch((error: unknown) => {
            logWarn('wechat.typingFailed', { entryId, error: String(error) })
        })
    }

    private async cancelTyping(
        entryId: string,
        userId: string,
        contextToken: string | undefined
    ): Promise<void> {
        if (!contextToken) return
        const bot = this.bots.get(entryId)
        if (!bot?.isLoggedIn) return
        try {
            await bot.cancelTyping(userId, contextToken)
        } catch (error) {
            logWarn('wechat.typingCancelFailed', { entryId, error: String(error) })
        }
    }

    private async reply(entryId: string, message: ParsedMessage, text: string): Promise<void> {
        const bot = this.bots.get(entryId)
        if (!bot) return

        const token = message.contextToken ?? this.chatFor(entryId)?.contextToken
        await this.cancelTyping(entryId, message.from, token)

        try {
            await bot.reply(message, text)
        } catch (error) {
            logWarn('wechat.replyFailed', { entryId, error: String(error) })
        }
    }

    private enabledSessions(entryId: string): string[] {
        return Object.entries(preferences().sessionSubscriptions)
            .filter(([, config]) => config.enabled && config.items.includes(entryId))
            .map(([sessionId]) => sessionId)
    }

    private chatFor(entryId: string): WeChatChatState | undefined {
        const userId = this.entry(entryId)?.userId
        if (userId === undefined) return undefined
        return preferences().wechatChats[chatKey(entryId, userId)]
    }

    private writeChat(key: string, chat: WeChatChatState): void {
        updatePreferences({ wechatChats: { ...preferences().wechatChats, [key]: chat } })
    }

    private async labelsFor(ids: string[]): Promise<Map<string, string>> {
        const wanted = new Set(ids)
        const labels = new Map<string, string>()
        if (wanted.size === 0) return labels

        try {
            for (const project of await listProjects()) {
                const sessions = await listSessions(project.id)
                for (const session of sessions) {
                    if (!wanted.has(session.id)) continue
                    labels.set(
                        session.id,
                        session.customTitle ?? session.title ?? 'Untitled session'
                    )
                }
                if (labels.size === wanted.size) break
            }
        } catch (error) {
            logWarn('wechat.labelsFailed', { error: String(error) })
        }

        return labels
    }
}

function chatKey(entryId: string, userId: string): string {
    return `${entryId}:${userId}`
}

function describeCompact(result: CompactEnded): string {
    if (result.error) return `Compaction failed: ${result.error}`

    const before = result.preTokens
    const after = result.postTokens
    const how = result.trigger === 'auto' ? 'Compacted (the context filled up)' : 'Compacted'
    if (before === undefined && after === undefined) return `${how}.`

    const sizes =
        before !== undefined && after !== undefined
            ? `${before.toLocaleString()} → ${after.toLocaleString()} tokens`
            : before !== undefined
              ? `from ${before.toLocaleString()} tokens`
              : `to ${(after ?? 0).toLocaleString()} tokens`

    const seconds =
        result.durationMs !== undefined ? ` in ${Math.round(result.durationMs / 1000)}s` : ''
    return `${how}: ${sizes}${seconds}.`
}

function isSkip(text: string): boolean {
    const trimmed = text.trim().toLowerCase()
    return trimmed === 'skip' || trimmed === 'skip.' || trimmed === 'none'
}

function parseNumbers(text: string, count: number): number[] | null {
    const parts = text
        .split(/[,，、\s]+/)
        .map((part) => part.trim())
        .filter((part) => part !== '')
    if (parts.length === 0) return null

    const picked: number[] = []
    for (const part of parts) {
        if (!/^\d+$/.test(part)) return null
        const number = Number(part)
        if (number < 1 || number > count) return null
        picked.push(number - 1)
    }

    return picked.length > 0 ? picked : null
}

function matchModel<T extends { value: string; resolvedModel?: string }>(
    models: T[],
    current: string
): T | undefined {
    return (
        models.find((model) => model.value === current) ??
        models.find((model) => model.resolvedModel === current)
    )
}

let spinnerVerbs: string[] | null = null

function randomSpinnerVerb(): string {
    if (spinnerVerbs === null) {
        const base = app.getAppPath().replace(/\.asar$/, '.asar.unpacked')
        try {
            const parsed: unknown = JSON.parse(
                readFileSync(join(base, 'resources', 'spinner-verbs.json'), 'utf8')
            )
            spinnerVerbs = Array.isArray(parsed)
                ? parsed.filter((one): one is string => typeof one === 'string')
                : []
        } catch {
            spinnerVerbs = []
        }
        if (spinnerVerbs.length === 0) spinnerVerbs = ['Working']
    }

    return spinnerVerbs[Math.floor(Math.random() * spinnerVerbs.length)]
}

function safeName(value: string): string {
    const name = basename(value)
        .replace(/[^\w.\- ]+/g, '_')
        .slice(0, 120)
    return name || 'file'
}
