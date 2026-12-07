import {
    query,
    type PermissionUpdate,
    type Query,
    type SDKUserMessage
} from '@anthropic-ai/claude-agent-sdk'
import type {
    ContextUsage,
    McpServer,
    ModelChoice,
    PermissionMode,
    PermissionRequest,
    SessionEvent,
    SlashCommand,
    UserQuestion
} from '@shared/session-events'
import { SDK_OPTIONS, resolveClaudeBinary } from './sdk-options'
import { sessionHasTitle } from './indexer'
import { extractFileDiff, extractPlanTaskId } from './file-diff'
import { splitToolResult } from './tool-images'
import { readFile } from 'fs/promises'
import { randomUUID } from 'crypto'
import { DEFAULT_AUTO_CONTINUE } from '@shared/settings'
import { buildChoices, updateFor } from './permission-choices'
import { settings } from './settings'
import { log, logError, logWarn } from './log'

const TASK_OUTPUT_LIMIT = 64 * 1024

const AUTO_TITLE_PROMPT_LIMIT = 16 * 1024

function limitMatcher(): RegExp {
    try {
        return new RegExp(settings().sessions.autoContinue.errorPattern, 'i')
    } catch {
        return new RegExp(DEFAULT_AUTO_CONTINUE.errorPattern, 'i')
    }
}

const STOP_TASKS_TIMEOUT_MS = 2_000

type PermissionDecision =
    | {
          behavior: 'allow'
          updatedInput: Record<string, unknown>
          updatedPermissions?: PermissionUpdate[]
      }
    | { behavior: 'deny'; message: string }

type PermissionPrompt = {
    title?: string
    displayName?: string
    description?: string
    decisionReason?: string
    blockedPath?: string
    suggestions?: PermissionUpdate[]
    toolUseID?: string
}

const ESCAPE_CHARACTER = String.fromCharCode(27)
const ANSI_ESCAPE = new RegExp(ESCAPE_CHARACTER + '[[]?[0-9;?]*[ -/]*[@-~]', 'g')

function plain(text: string | undefined): string | undefined {
    const stripped = text?.replace(ANSI_ESCAPE, '').trim()
    return stripped ? stripped : undefined
}

interface QuestionAnswer {
    answers: string[][]
    response?: string
    abandoned?: boolean
}

function readQuestions(toolInput: unknown): UserQuestion['questions'] | null {
    if (typeof toolInput !== 'object' || toolInput === null) return null
    const raw = (toolInput as { questions?: unknown }).questions
    if (!Array.isArray(raw)) return null

    const questions = raw.flatMap((entry): UserQuestion['questions'] => {
        if (typeof entry !== 'object' || entry === null) return []
        const { question, header, multiSelect, options } = entry as Record<string, unknown>
        if (typeof question !== 'string' || !Array.isArray(options)) return []

        const choices = options.flatMap((option) => {
            if (typeof option !== 'object' || option === null) return []
            const { label, description } = option as Record<string, unknown>
            if (typeof label !== 'string') return []
            return [{ label, description: typeof description === 'string' ? description : '' }]
        })
        if (choices.length === 0) return []

        return [
            {
                question,
                header: typeof header === 'string' ? header : '',
                multiSelect: multiSelect === true,
                options: choices
            }
        ]
    })

    return questions.length > 0 ? questions : null
}

interface LooseBlock {
    type: string
    tool_use_id?: string
    is_error?: boolean
    text?: string
    content?: unknown
}

function toBlocks(content: unknown): LooseBlock[] {
    return Array.isArray(content) ? (content as LooseBlock[]) : []
}

export class ClaudeSession {
    private readonly query: Query
    private readonly emit: (event: SessionEvent) => void

    private readonly outbox: SDKUserMessage[] = []
    private wake: (() => void) | null = null

    private readonly pendingPermissions = new Map<
        string,
        { request: PermissionRequest; resolve: (choiceId: string) => void }
    >()
    private permissionCounter = 0

    private permissionRequestId(): string {
        return `permission-${this.askScope}-${++this.permissionCounter}`
    }

    private readonly pendingQuestions = new Map<
        string,
        {
            question: UserQuestion
            resolve: (answer: QuestionAnswer) => void
            toolUseId?: string
        }
    >()
    private questionCounter = 0

    private readonly askScope = randomUUID().slice(0, 8)

    private isDisposed = false

    private readonly claudeBinary: string

    private readonly cwd: string

    private sessionId: string | null = null

    private readonly onEnded: () => void

    private readonly onActivityChanged: () => void

    private readonly onApiLimit: () => void

    private limitReported = false

    private isBusy = false

    private titlePrompt: string | null = null

    private titleRequested = false

    private turnStartedAt: number | null = null

    private hasInitialised = false

    private initialisedAt: number | null = null

    private readonly taskOutputFiles = new Map<string, string>()

    private readonly outputFileByToolUse = new Map<string, string>()

    private readonly taskToolUse = new Map<string, string>()

    private taskSetIds = new Set<string>()

    private constructor(options: {
        emit: (event: SessionEvent) => void
        cwd: string
        claudeBinary: string
        resume?: string
        resumeAt?: string
        model?: string
        permissionMode?: PermissionMode
        onEnded?: () => void
        onActivityChanged?: () => void
        onApiLimit?: () => void
    }) {
        this.emit = options.emit
        this.claudeBinary = options.claudeBinary
        this.cwd = options.cwd
        this.onEnded = options.onEnded ?? ((): void => {})
        this.onActivityChanged = options.onActivityChanged ?? ((): void => {})
        this.onApiLimit = options.onApiLimit ?? ((): void => {})

        this.query = query({
            prompt: this.promptStream(),
            options: {
                ...SDK_OPTIONS,
                cwd: options.cwd,
                pathToClaudeCodeExecutable: options.claudeBinary,

                env: { ...process.env, CLAUDE_CODE_ENABLE_TODO_TOOLS: '1' },

                model: options.model,

                permissionMode: options.permissionMode,

                allowDangerouslySkipPermissions: true,

                resume: options.resume,
                resumeSessionAt: options.resumeAt,
                canUseTool: (toolName, input, ask) => this.requestPermission(toolName, input, ask),

                onUserDialog: async (request) => {
                    this.emit({
                        kind: 'dialogSkipped',
                        dialogKind: request.dialogKind,
                        toolUseId: request.toolUseID
                    })
                    return { behavior: 'cancelled' }
                },

            }
        })

        void this.pumpEvents()
    }

    static start(options: {
        cwd: string
        emit: (event: SessionEvent) => void
        resume?: string
        resumeAt?: string
        model?: string
        permissionMode?: PermissionMode
        onEnded?: () => void
        onActivityChanged?: () => void
        onApiLimit?: () => void
    }): ClaudeSession {
        const claudeBinary = resolveClaudeBinary()
        if (!claudeBinary) {
            throw new Error(
                'Claude Code was not found. Install it, or put `claude` on PATH.'
            )
        }
        return new ClaudeSession({ ...options, claudeBinary })
    }

    send(text: string, uuid?: string): void {
        if (this.isDisposed) return

        this.rememberTitlePrompt(text)
        this.limitReported = false


        this.outbox.push({
            type: 'user',
            message: { role: 'user', content: text },
            parent_tool_use_id: null,
            session_id: '',
            origin: { kind: 'human' },
            uuid: (uuid as ReturnType<typeof randomUUID> | undefined) ?? randomUUID()
        })
        this.setBusy(true)
        this.wake?.()
    }

    private rememberTitlePrompt(text: string): void {
        if (this.titlePrompt !== null) return

        const prompt = text.trim()
        if (!prompt || prompt.startsWith('/') || prompt.startsWith('<')) return

        this.titlePrompt = prompt.slice(0, AUTO_TITLE_PROMPT_LIMIT)
    }

    private async requestAutoTitle(): Promise<void> {
        if (this.titleRequested || this.titlePrompt === null) return
        this.titleRequested = true

        const sessionId = this.sessionId
        if (sessionId === null) return

        try {
            if (await sessionHasTitle(sessionId, this.cwd)) return
        } catch (error) {
            logWarn('session.titleCheckFailed', { error: String(error) })
            return
        }

        const generate = (
            this.query as Query & {
                generateSessionTitle?: (
                    description: string,
                    options?: { persist?: boolean }
                ) => Promise<string | null>
            }
        ).generateSessionTitle

        if (typeof generate !== 'function') return

        void generate
            .call(this.query, this.titlePrompt, { persist: true })
            .then((title) => {
                if (title) log('session.autoTitle', { title })
            })
            .catch((error: unknown) => {
                logWarn('session.autoTitleFailed', { error: String(error) })
            })
    }

    private noteApiLimit(): void {
        if (this.limitReported || this.isDisposed) return
        this.limitReported = true
        this.onApiLimit()
    }

    get busy(): boolean {
        return this.isBusy
    }

    get ready(): boolean {
        return this.hasInitialised
    }

    get readyAt(): number | null {
        return this.initialisedAt
    }

    private markInitialised(): void {
        if (this.hasInitialised) return
        this.hasInitialised = true
        this.initialisedAt = Date.now()
        this.onActivityChanged()
    }

    get startedAt(): number | null {
        return this.turnStartedAt
    }

    get waiting(): boolean {
        return this.pendingPermissions.size > 0 || this.pendingQuestions.size > 0
    }

    get waitingFor(): 'permission' | 'question' | null {
        if (this.pendingPermissions.size > 0) return 'permission'
        if (this.pendingQuestions.size > 0) return 'question'
        return null
    }

    private setBusy(next: boolean): void {
        if (this.isBusy === next) return
        this.isBusy = next
        this.turnStartedAt = next ? Date.now() : null
        this.onActivityChanged()
    }

    /** Whether this session is waiting on the permission or question with this id. */
    holdsRequest(requestId: string): boolean {
        return this.pendingPermissions.has(requestId) || this.pendingQuestions.has(requestId)
    }

    answerPermission(requestId: string, choiceId: string): void {
        const pending = this.pendingPermissions.get(requestId)
        if (!pending) return

        this.pendingPermissions.delete(requestId)
        this.onActivityChanged()
        pending.resolve(choiceId)
    }

    answerQuestion(requestId: string, answers: string[][], response?: string): boolean {
        const pending = this.pendingQuestions.get(requestId)
        if (!pending) return false

        this.pendingQuestions.delete(requestId)
        this.onActivityChanged()
        pending.resolve({ answers, response })
        return true
    }

    private abandonQuestion(requestId: string): void {
        const pending = this.pendingQuestions.get(requestId)
        if (!pending) return

        this.pendingQuestions.delete(requestId)
        this.onActivityChanged()
        pending.resolve({ answers: [], abandoned: true })
    }

    private abandonOpenQuestions(): void {
        for (const requestId of [...this.pendingQuestions.keys()]) {
            this.abandonQuestion(requestId)
        }
    }

    private abandonQuestionForTool(toolUseId: string): void {
        for (const [requestId, pending] of this.pendingQuestions) {
            if (pending.toolUseId !== toolUseId) continue
            this.abandonQuestion(requestId)
        }
    }

    replayPending(): void {
        if (this.isDisposed) return

        for (const { request } of this.pendingPermissions.values()) {
            this.emit({ kind: 'permissionRequest', request })
        }
        for (const { question } of this.pendingQuestions.values()) {
            this.emit({ kind: 'question', question })
        }
    }

    async listModels(): Promise<ModelChoice[]> {
        if (this.isDisposed) return []
        const models = await this.query.supportedModels()

        this.markInitialised()

        return models.map((model) => ({
            value: model.value,
            displayName: model.displayName,
            description: model.description,
            resolvedModel: model.resolvedModel
        }))
    }

    /** Re-reads the plugins from disk, as /reload-plugins does; refused while it is busy. */
    async reloadPlugins(): Promise<void> {
        if (this.isDisposed) return
        await this.query.reloadPlugins({ refuseIfBusy: true })
    }

    async listCommands(): Promise<SlashCommand[]> {
        if (this.isDisposed) return []
        const commands = await this.query.supportedCommands()

        this.markInitialised()

        return commands.map((command) => ({
            name: command.name,
            description: command.description,
            argumentHint: command.argumentHint,
            aliases: command.aliases
        }))
    }

    async mcpStatus(): Promise<McpServer[]> {
        if (this.isDisposed) return []

        const servers = await this.query.mcpServerStatus()
        return servers.map((one) => ({
            name: one.name,
            status: one.status,
            error: plain(one.error),
            toolCount: one.tools?.length,
            scope: one.scope
        }))
    }

    private noteBackgroundOutput(toolUseId: string, text: string): void {
        const found = /Output is being written to:\s*(\S+\.output)/.exec(text)
        if (found) this.outputFileByToolUse.set(toolUseId, found[1])
    }

    async readTaskOutput(taskId: string): Promise<string | null> {
        const toolUseId = this.taskToolUse.get(taskId)
        const path =
            this.taskOutputFiles.get(taskId) ??
            (toolUseId ? this.outputFileByToolUse.get(toolUseId) : undefined)
        if (!path) return null

        try {
            const text = await readFile(path, 'utf8')
            if (text.length <= TASK_OUTPUT_LIMIT) return text
            return text.slice(-TASK_OUTPUT_LIMIT)
        } catch (error) {
            logError('session.taskOutput.failed', error, { taskId })
            return null
        }
    }

    async stopTask(taskId: string): Promise<void> {
        if (this.isDisposed) return
        await this.query.stopTask(taskId)
    }

    async backgroundEverything(toolUseId?: string): Promise<boolean> {
        if (this.isDisposed) return false
        return this.query.backgroundTasks(toolUseId)
    }

    async sessionUsage(): Promise<{
        totalCostUsd: number
        apiDurationMs: number
        totalDurationMs: number
        linesAdded: number
        linesRemoved: number
        byModel: { model: string; inputTokens: number; outputTokens: number; costUsd: number }[]
    } | null> {
        if (this.isDisposed) return null

        const ask = (
            this.query as Partial<{
                usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: () => Promise<unknown>
            }>
        ).usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET

        if (typeof ask !== 'function') return null

        const answer = await ask.call(this.query).catch((error: unknown) => {
            logWarn('session.usageFailed', { message: String(error) })
            return null
        })

        const session = (answer as { session?: Record<string, unknown> } | null)?.session
        if (!session || typeof session.total_cost_usd !== 'number') return null

        const count = (value: unknown): number => (typeof value === 'number' ? value : 0)
        const usage = (session.model_usage ?? {}) as Record<string, Record<string, unknown>>

        return {
            totalCostUsd: session.total_cost_usd,
            apiDurationMs: count(session.total_api_duration_ms),
            totalDurationMs: count(session.total_duration_ms),
            linesAdded: count(session.total_lines_added),
            linesRemoved: count(session.total_lines_removed),
            byModel: Object.entries(usage).map(([model, entry]) => ({
                model,
                inputTokens: count(entry?.inputTokens),
                outputTokens: count(entry?.outputTokens),
                costUsd: count(entry?.costUSD)
            }))
        }
    }

    async reconnectMcpServer(name: string): Promise<void> {
        if (this.isDisposed) return
        await this.query.reconnectMcpServer(name)
    }

    async toggleMcpServer(name: string, enabled: boolean): Promise<void> {
        if (this.isDisposed) return
        await this.query.toggleMcpServer(name, enabled)
    }

    async contextUsage(): Promise<ContextUsage | null> {
        if (this.isDisposed) return null

        const usage = await this.query.getContextUsage()
        return {
            percentage: usage.percentage,
            totalTokens: usage.totalTokens,
            maxTokens: usage.maxTokens,
            categories: usage.categories.map((one) => ({ name: one.name, tokens: one.tokens }))
        }
    }

    async setModel(model: string): Promise<void> {
        if (this.isDisposed) return
        await this.query.setModel(model)
    }

    async setPermissionMode(mode: PermissionMode): Promise<void> {
        if (this.isDisposed) return
        await this.query.setPermissionMode(mode)
    }

    async interrupt(): Promise<void> {
        if (this.isDisposed) return
        await this.query.interrupt()
    }

    async dispose(): Promise<void> {
        if (this.isDisposed) return
        this.isDisposed = true

        await this.stopBackgroundTasks()

        for (const pending of this.pendingPermissions.values()) pending.resolve('deny')
        this.pendingPermissions.clear()
        for (const pending of this.pendingQuestions.values()) pending.resolve({ answers: [] })
        this.pendingQuestions.clear()

        this.wake?.()
        await this.query.return().catch(() => undefined)
    }

    private async stopBackgroundTasks(): Promise<void> {
        const running = [...this.taskSetIds]
        this.taskSetIds = new Set()
        if (running.length === 0) return

        const stopped = Promise.all(
            running.map((taskId) =>
                this.query.stopTask(taskId).catch((error: unknown) => {
                    logWarn('session.stopTaskOnDispose', { taskId, message: String(error) })
                })
            )
        )

        let timer: NodeJS.Timeout | undefined
        const expired = new Promise<void>((resolve) => {
            timer = setTimeout(resolve, STOP_TASKS_TIMEOUT_MS)
        })

        const startedAt = Date.now()
        await Promise.race([stopped, expired])
        clearTimeout(timer)

        log('session.stoppedBackgroundTasks', { count: running.length, ms: Date.now() - startedAt })
    }

    private async *promptStream(): AsyncGenerator<SDKUserMessage> {
        while (!this.isDisposed) {
            if (this.outbox.length === 0) {
                await new Promise<void>((resolve) => {
                    this.wake = resolve
                })
                this.wake = null
            }
            while (this.outbox.length > 0) {
                const next = this.outbox.shift()
                if (next) yield next
            }
        }
    }

    private requestPermission(
        toolName: string,
        input: Record<string, unknown>,
        prompt: PermissionPrompt
    ): Promise<PermissionDecision> {
        if (toolName === 'AskUserQuestion') return this.withAnswers(input, prompt.toolUseID)

        const suggestions = prompt.suggestions ?? []
        const request: PermissionRequest = {
            requestId: this.permissionRequestId(),
            toolName,
            input,
            title: plain(prompt.title),
            displayName: plain(prompt.displayName),
            description: plain(prompt.description),
            reason: plain(prompt.decisionReason),
            blockedPath: plain(prompt.blockedPath),
            choices: buildChoices(suggestions)
        }

        const decision = new Promise<PermissionDecision>((resolve) => {
            const settle = (choiceId: string): void => {
                this.emit({ kind: 'permissionAnswered', requestId: request.requestId, choiceId })

                if (choiceId === 'deny') {
                    resolve({ behavior: 'deny', message: 'Denied by the user.' })
                    return
                }

                const chosen = updateFor(choiceId, suggestions, toolName)
                resolve({
                    behavior: 'allow',
                    updatedInput: input,
                    ...(chosen ? { updatedPermissions: [chosen] } : {})
                })
            }

            this.pendingPermissions.set(request.requestId, { request, resolve: settle })
            this.onActivityChanged()
        })

        logWarn('session.permissionAsked', {
            tool: request.toolName,
            reason: request.reason ?? request.description
        })

        this.emit({ kind: 'permissionRequest', request })
        return decision
    }

    /*
     * AskUserQuestion is answered before it runs: the card waits for the user, and the answers
     * go into the tool's input (`answers`, keyed by question text), which is where the CLI
     * reads them. Without any, the tool reports that the user did not answer.
     */
    private async withAnswers(
        input: Record<string, unknown>,
        toolUseId: string | undefined
    ): Promise<PermissionDecision> {
        const answers = await this.askUser(input, toolUseId)
        return { behavior: 'allow', updatedInput: answers ? { ...input, answers } : input }
    }

    /** The answers keyed by question text; null when there is nothing to ask, or it expired. */
    private async askUser(
        toolInput: unknown,
        toolUseId?: string
    ): Promise<Record<string, string> | null> {
        const questions = readQuestions(toolInput)
        if (!questions) {
            logWarn('question.unreadable', { toolUseId })
            return null
        }

        const requestId = `question-${this.askScope}-${++this.questionCounter}`
        const question: UserQuestion = { requestId, questions }

        const chosen = new Promise<QuestionAnswer>((resolve) => {
            this.pendingQuestions.set(requestId, { question, resolve, toolUseId })
            this.onActivityChanged()
        })
        this.emit({ kind: 'question', question })
        log('question.asked', { requestId, toolUseId, questions: questions.length })

        const { answers, response, abandoned } = await chosen

        if (abandoned) {
            this.emit({ kind: 'questionExpired', requestId })
            log('question.expired', { requestId })
            return null
        }

        this.emit({ kind: 'questionAnswered', requestId, answers, response })

        const byQuestion: Record<string, string> = {}
        questions.forEach((one, index) => {
            const picked = answers[index] ?? []
            if (picked.length > 0) byQuestion[one.question] = picked.join(', ')
        })
        // A single question answered in words: the words are its answer.
        const typed = response?.trim()
        if (typed && questions.length === 1 && !byQuestion[questions[0].question]) {
            byQuestion[questions[0].question] = typed
        }

        // Counts only: the log keeps no prompt or answer text.
        log('question.answered', {
            requestId,
            answered: Object.keys(byQuestion).length,
            of: questions.length
        })
        return byQuestion
    }

    private async pumpEvents(): Promise<void> {
        try {
            for await (const message of this.query) {
                const lifecycle = message as unknown as {
                    type?: string
                    command_uuid?: string
                    state?: string
                }
                if (lifecycle.type === 'command_lifecycle') {
                    if (lifecycle.state === 'started' && lifecycle.command_uuid) {
                        this.emit({ kind: 'promptTaken', promptUuid: lifecycle.command_uuid })
                    }
                    continue
                }

                switch (message.type) {
                    case 'system':
                        if (message.subtype === 'background_tasks_changed') {
                            const present = new Set(message.tasks.map((task) => task.task_id))
                            for (const taskId of this.taskSetIds) {
                                if (present.has(taskId)) continue
                                this.taskOutputFiles.delete(taskId)
                                const toolUseId = this.taskToolUse.get(taskId)
                                if (toolUseId) this.outputFileByToolUse.delete(toolUseId)
                                this.taskToolUse.delete(taskId)
                            }
                            this.taskSetIds = present

                            this.emit({
                                kind: 'backgroundTasks',
                                tasks: message.tasks.map((task) => ({
                                    id: task.task_id,
                                    type: task.task_type,
                                    description: task.description,
                                    isBackgrounded: true,
                                    isAmbient: task.ambient === true
                                }))
                            })
                            break
                        }

                        if (message.subtype === 'task_started') {
                            if (message.tool_use_id) {
                                this.taskToolUse.set(message.task_id, message.tool_use_id)
                            }
                            this.emit({
                                kind: 'backgroundTask',
                                id: message.task_id,
                                task: {
                                    id: message.task_id,
                                    type:
                                        message.task_type ??
                                        (message.subagent_type ? 'local_agent' : 'local_bash'),
                                    description: message.description,
                                    isBackgrounded: message.is_backgrounded === true,
                                    isAmbient: message.ambient === true
                                },
                                detail: {
                                    status: 'running',
                                    toolUseId: message.tool_use_id,
                                    subagentType: message.subagent_type,
                                    spawnDepth: message.spawn_depth,
                                    prompt: message.prompt
                                }
                            })
                            break
                        }

                        if (message.subtype === 'task_progress') {
                            this.emit({
                                kind: 'backgroundTask',
                                id: message.task_id,
                                detail: {
                                    status: 'running',
                                    toolUseId: message.tool_use_id,
                                    subagentType: message.subagent_type,
                                    lastTool: message.last_tool_name,
                                    summary: message.summary,
                                    totalTokens: message.usage.total_tokens,
                                    toolUses: message.usage.tool_uses,
                                    durationMs: message.usage.duration_ms
                                }
                            })
                            break
                        }

                        if (message.subtype === 'task_updated') {
                            const patch = message.patch
                            this.emit({
                                kind: 'backgroundTask',
                                id: message.task_id,
                                detail: {
                                    ...(patch.status ? { status: patch.status } : {}),
                                    ...(patch.error ? { error: patch.error } : {})
                                },
                                ...(patch.is_backgrounded === undefined
                                    ? {}
                                    : { isBackgrounded: patch.is_backgrounded })
                            })
                            break
                        }

                        if (message.subtype === 'task_notification') {
                            if (message.output_file) {
                                this.taskOutputFiles.set(message.task_id, message.output_file)
                            }
                            this.emit({
                                kind: 'backgroundTask',
                                id: message.task_id,
                                detail: {
                                    status: message.status,
                                    toolUseId: message.tool_use_id,
                                    summary: message.summary,
                                    outputFile: message.output_file,
                                    totalTokens: message.usage?.total_tokens,
                                    toolUses: message.usage?.tool_uses,
                                    durationMs: message.usage?.duration_ms
                                }
                            })
                            break
                        }

                        if (message.subtype === 'status') {
                            if (message.status === 'compacting') {
                                this.emit({ kind: 'compactStarted' })
                            } else if (message.compact_result === 'failed') {
                                this.emit({
                                    kind: 'compactEnded',
                                    error: message.compact_error ?? 'Compaction failed.'
                                })
                            }
                            break
                        }

                        if (message.subtype === 'compact_boundary') {
                            const meta = message.compact_metadata
                            this.emit({
                                kind: 'compactEnded',
                                trigger: meta.trigger,
                                preTokens: meta.pre_tokens,
                                postTokens: meta.post_tokens,
                                durationMs: meta.duration_ms
                            })
                            break
                        }

                        if (message.subtype === 'init') {
                            if (!this.hasInitialised) {
                                log('session.ready', { sessionId: message.session_id })
                                this.markInitialised()
                            }

                            this.sessionId = message.session_id
                            this.emit({
                                kind: 'ready',
                                sessionId: message.session_id,
                                model: message.model,
                                cwd: message.cwd,
                                toolCount: message.tools.length,
                                mcpServerCount: message.mcp_servers.length,
                                slashCommands: message.slash_commands ?? [],
                                terminalSlashCommands: message.terminal_slash_commands
                            })
                        }
                        break

                    case 'conversation_reset':
                        log('session.reset', {
                            from: message.session_id,
                            to: message.new_conversation_id
                        })
                        this.emit({ kind: 'conversationReset' })
                        break

                    case 'assistant': {
                        if (message.user_message_uuid && !message.parent_tool_use_id) {
                            this.emit({
                                kind: 'promptTaken',
                                promptUuid: message.user_message_uuid
                            })
                        }

                        const limit = limitMatcher()
                        if (message.error && limit.test(message.error)) this.noteApiLimit()

                        for (const block of message.message.content) {
                            if (block.type === 'thinking' && block.thinking.trim()) {
                                this.emit({
                                    kind: 'thinking',
                                    text: block.thinking,
                                    parentToolUseId: message.parent_tool_use_id ?? undefined
                                })
                            } else if (block.type === 'text' && block.text.trim()) {
                                if (
                                    message.message.model === '<synthetic>' &&
                                    limit.test(block.text)
                                ) {
                                    this.noteApiLimit()
                                }

                                this.emit({
                                    kind: 'assistantText',
                                    text: block.text,
                                    parentToolUseId: message.parent_tool_use_id ?? undefined
                                })
                            } else if (block.type === 'tool_use') {
                                this.emit({
                                    kind: 'toolUse',
                                    toolUseId: block.id,
                                    toolName: block.name,
                                    input: block.input as Record<string, unknown>,
                                    parentToolUseId: message.parent_tool_use_id ?? undefined
                                })
                            }
                        }
                        break
                    }

                    case 'user':

                        for (const block of toBlocks(message.message.content)) {
                            if (block.type !== 'tool_result' || !block.tool_use_id) continue

                            const split = splitToolResult(block.content)
                            const text = split.text
                            this.noteBackgroundOutput(block.tool_use_id, text)

                            this.emit({
                                kind: 'toolResult',
                                toolUseId: block.tool_use_id,
                                content: text,
                                isError: block.is_error === true,
                                images: split.images.length > 0 ? split.images : undefined,
                                diff: extractFileDiff(message.tool_use_result) ?? undefined,
                                planTaskId: extractPlanTaskId(message.tool_use_result),
                                parentToolUseId: message.parent_tool_use_id ?? undefined
                            })

                            this.abandonQuestionForTool(block.tool_use_id)
                        }
                        break

                    case 'tool_progress':
                        this.emit({
                            kind: 'toolProgress',
                            toolUseId: message.tool_use_id,
                            elapsedSeconds: message.elapsed_time_seconds
                        })
                        break

                    case 'result': {
                        this.setBusy(false)

                        const limit = limitMatcher()
                        if (
                            message.is_error &&
                            'errors' in message &&
                            message.errors.some((error) => limit.test(error))
                        ) {
                            this.noteApiLimit()
                        }

                        if (message.user_message_uuid) {
                            this.emit({
                                kind: 'promptTaken',
                                promptUuid: message.user_message_uuid
                            })
                        }

                        this.abandonOpenQuestions()

                        this.emit({
                            kind: 'turnComplete',
                            costUsd: message.total_cost_usd,
                            turnCount: message.num_turns,
                            queuedTurnCount: message.queued_turn_count
                        })

                        void this.requestAutoTitle()
                        break
                    }
                }
            }
        } catch (error) {
            if (this.isDisposed) return

            logError('session.streamFailed', error, { binary: this.claudeBinary })

            this.emit({
                kind: 'error',
                message: error instanceof Error ? error.message : String(error)
            })
        } finally {
            this.abandonOpenQuestions()
            this.setBusy(false)
            this.onEnded()
        }
    }
}
