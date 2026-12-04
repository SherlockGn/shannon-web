import type { TranscriptEntry } from '@renderer/hooks/sessionReducer'

export interface PlanTask {
    id: string
    subject: string
    description: string
    activeForm?: string
    status: 'pending' | 'in_progress' | 'completed'
}

const CREATED = /^Task #(\d+)\b/

function text(value: unknown): string {
    return typeof value === 'string' ? value.trim() : ''
}

function field(input: Record<string, unknown>, ...names: string[]): string {
    for (const name of names) {
        const value = text(input[name])
        if (value) return value
    }
    return ''
}

function isPlanTool(name: string): boolean {
    return name === 'TaskCreate' || name === 'TaskUpdate' || name === 'TodoWrite'
}

function apply(
    tasks: Map<string, PlanTask>,
    entry: Extract<TranscriptEntry, { kind: 'tool' }>
): void {
    if (entry.toolName === 'TodoWrite') {
        const todos = entry.input.todos
        if (!Array.isArray(todos)) return

        tasks.clear()
        for (const [index, todo] of todos.entries()) {
            if (typeof todo !== 'object' || todo === null) continue
            const item = todo as Record<string, unknown>
            const subject = text(item.content) || text(item.subject)
            if (!subject) continue

            const status = text(item.status)
            tasks.set(String(index + 1), {
                id: String(index + 1),
                subject,
                description: text(item.description),
                activeForm: field(item, 'activeForm', 'active_form') || undefined,
                status: status === 'in_progress' || status === 'completed' ? status : 'pending'
            })
        }
        return
    }

    if (entry.toolName === 'TaskCreate') {
        const subject = text(entry.input.subject)
        if (!subject) return

        const id =
            entry.planTaskId ??
            CREATED.exec(entry.result ?? '')?.[1] ??
            `pending:${entry.toolUseId}`
        tasks.set(id, {
            id,
            subject,
            description: text(entry.input.description),
            activeForm: field(entry.input, 'activeForm', 'active_form') || undefined,
            status: 'pending'
        })
        return
    }

    if (entry.toolName !== 'TaskUpdate') return

    if (entry.status !== 'done') return

    const task = tasks.get(field(entry.input, 'taskId', 'id', 'task_id'))
    if (!task) return

    const status = text(entry.input.status)
    if (status === 'deleted') {
        tasks.delete(task.id)
        return
    }

    if (status === 'pending' || status === 'in_progress' || status === 'completed') {
        task.status = status
    }
    const subject = text(entry.input.subject)
    if (subject) task.subject = subject
    const description = text(entry.input.description)
    if (description) task.description = description
    const activeForm = field(entry.input, 'activeForm', 'active_form')
    if (activeForm) task.activeForm = activeForm
}

export function planFromEntries(entries: TranscriptEntry[]): PlanTask[] {
    const tasks = new Map<string, PlanTask>()

    for (const entry of entries) {
        if (entry.kind !== 'tool' || !isPlanTool(entry.toolName)) continue
        apply(tasks, entry)
    }

    return [...tasks.values()]
}

export function planSnapshots(entries: TranscriptEntry[]): Map<number, PlanTask[]> {
    const tasks = new Map<string, PlanTask>()
    const snapshots = new Map<number, PlanTask[]>()

    for (const entry of entries) {
        if (entry.kind !== 'tool' || !isPlanTool(entry.toolName)) continue
        apply(tasks, entry)
        snapshots.set(
            entry.id,
            [...tasks.values()].map((task) => ({ ...task }))
        )
    }

    return snapshots
}

export function planProgress(tasks: PlanTask[]): {
    total: number
    completed: number
    remaining: number
    current: PlanTask | null
} {
    const completed = tasks.filter((task) => task.status === 'completed').length
    return {
        total: tasks.length,
        completed,
        remaining: tasks.length - completed,
        current: tasks.find((task) => task.status === 'in_progress') ?? null
    }
}

export function planRetired(entries: TranscriptEntry[]): boolean {
    let lastPlan = -1
    let lastPrompt = -1

    for (const [index, entry] of entries.entries()) {
        if (entry.kind === 'prompt') lastPrompt = index
        else if (entry.kind === 'tool' && isPlanTool(entry.toolName)) lastPlan = index
    }

    return lastPlan >= 0 && lastPrompt > lastPlan
}
