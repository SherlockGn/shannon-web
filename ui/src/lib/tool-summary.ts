import { t } from '@shared/i18n'

export interface ToolSummary {
    icon: ToolIcon
    subject: string
    /** The whole path when `subject` is only its file name. */
    path?: string
}

export type ToolIcon =
    'edit' | 'write' | 'read' | 'search' | 'terminal' | 'web' | 'task' | 'question' | 'generic'

const ICONS: Record<string, ToolIcon> = {
    Edit: 'edit',
    MultiEdit: 'edit',
    NotebookEdit: 'edit',
    Write: 'write',
    Read: 'read',
    Grep: 'search',
    Glob: 'search',
    Bash: 'terminal',
    BashOutput: 'terminal',
    KillShell: 'terminal',
    WebFetch: 'web',
    WebSearch: 'web',
    Agent: 'task',
    Task: 'task',
    AskUserQuestion: 'question',
    TodoWrite: 'generic',
    TaskCreate: 'generic',
    TaskUpdate: 'generic',
    TaskGet: 'generic',
    TaskList: 'generic'
}

export function fileName(path: string): string {
    const segments = path.split(/[\\/]/).filter(Boolean)
    return segments.at(-1) ?? path
}

function firstStage(command: string): { executable: string; argument: string } {
    const stage = command.split(/&&|\|\||[;|]/)[0] ?? ''
    const words = stage.trim().split(/\s+/).filter(Boolean)

    const start = words.findIndex(
        (word) =>
            !/^[A-Za-z_][A-Za-z0-9_]*=/.test(word) &&
            word !== 'sudo' &&
            word !== 'command' &&
            word !== 'npx'
    )
    if (start === -1) return { executable: '', argument: '' }

    return {
        executable: fileName(words[start])
            .replace(/\.(exe|cmd|bat|ps1)$/i, '')
            .toLowerCase(),
        argument: (
            words.slice(start + 1).find((word) => /^[a-z][a-z0-9:_-]*$/i.test(word)) ?? ''
        ).toLowerCase()
    }
}

const SUBCOMMANDS: Record<string, string> = {
    'git status': 'Check Git status',
    'git diff': t('Review changes'),
    'git commit': 'Create a Git commit',
    'git push': 'Push to the remote',
    'git pull': 'Pull from the remote',
    'git log': 'Read Git history',
    'git checkout': 'Switch branches',
    'npm test': 'Run tests',
    'npm install': 'Install dependencies',
    'npm run': 'Run an npm script',
    'pnpm test': 'Run tests',
    'pnpm install': 'Install dependencies',
    'pnpm build': 'Build the project',
    'yarn test': 'Run tests',
    'cargo test': 'Run Rust tests',
    'cargo build': 'Build the Rust crate'
}

const EXECUTABLES: Record<string, string> = {
    npm: 'Run an npm command',
    pnpm: 'Run a pnpm command',
    yarn: 'Run a Yarn command',
    git: 'Run a Git command',
    cargo: 'Run a Cargo command',
    rg: 'Search files',
    grep: 'Search text',
    find: 'Find files',
    ls: 'List a directory',
    dir: 'List a directory',
    cat: 'Read a file',
    cp: 'Copy a file',
    copy: 'Copy a file',
    mv: 'Move a file',
    move: 'Move a file',
    rm: 'Delete a file',
    del: 'Delete a file',
    mkdir: 'Create a directory',
    node: 'Run a Node script',
    python: 'Run a Python script',
    curl: 'Make a request',
    docker: 'Run a Docker command'
}

export function summarizeCommand(command: string): string {
    const { executable, argument } = firstStage(command)
    if (!executable) return 'Run a command'

    return SUBCOMMANDS[`${executable} ${argument}`] ?? EXECUTABLES[executable] ?? 'Run a command'
}

export function summarizeTool(toolName: string, input: Record<string, unknown>): ToolSummary {
    const icon = ICONS[toolName] ?? 'generic'

    const described = input.description
    if (typeof described === 'string' && described.trim()) {
        return { icon, subject: described.trim() }
    }

    const subject = input.subject
    if (typeof subject === 'string' && subject.trim()) return { icon, subject: subject.trim() }

    const taskId = input.taskId
    if (typeof taskId === 'string' && taskId) {
        const status = typeof input.status === 'string' ? input.status : null
        return { icon, subject: status ? `#${taskId} → ${status}` : `#${taskId}` }
    }

    const path = input.file_path ?? input.path ?? input.notebook_path
    if (typeof path === 'string' && path) return { icon, subject: fileName(path), path }

    const command = input.command
    if (typeof command === 'string' && command) {
        return { icon, subject: summarizeCommand(command) }
    }

    const pattern = input.pattern ?? input.query ?? input.url
    if (typeof pattern === 'string' && pattern) return { icon, subject: pattern }

    const prompt = input.prompt
    if (typeof prompt === 'string' && prompt) {
        return { icon, subject: prompt.length > 60 ? `${prompt.slice(0, 60)}…` : prompt }
    }

    return { icon, subject: '' }
}

interface ActionWords {
    verb: string
    one: string
    many: string
}

const SUBAGENT: ActionWords = { verb: 'ran', one: 'subagent', many: 'subagents' }

const PLAN: ActionWords = { verb: 'updated', one: 'plan', many: 'plans' }

const ACTIONS: Record<string, ActionWords> = {
    Read: { verb: 'read', one: 'file', many: 'files' },
    NotebookEdit: { verb: 'edited', one: 'notebook', many: 'notebooks' },
    Edit: { verb: 'edited', one: 'file', many: 'files' },
    Write: { verb: 'wrote', one: 'file', many: 'files' },
    Bash: { verb: 'ran', one: 'shell command', many: 'shell commands' },
    BashOutput: { verb: 'checked', one: 'background job', many: 'background jobs' },
    Glob: { verb: 'listed', one: 'directory', many: 'directories' },
    Grep: { verb: 'ran', one: 'search', many: 'searches' },
    WebFetch: { verb: 'fetched', one: 'page', many: 'pages' },
    WebSearch: { verb: 'ran', one: 'web search', many: 'web searches' },
    Agent: SUBAGENT,
    Task: SUBAGENT,
    TodoWrite: PLAN,
    TaskCreate: PLAN,
    TaskUpdate: PLAN,
    TaskGet: PLAN,
    TaskList: PLAN
}

const OTHER: ActionWords = { verb: 'ran', one: 'tool', many: 'tools' }

export function summarizeActions(toolNames: string[]): string {
    if (toolNames.length === 0) return ''

    const counts = new Map<ActionWords, number>()
    const byWords = new Map<string, ActionWords>()

    for (const toolName of toolNames) {
        const words = ACTIONS[toolName] ?? OTHER
        const key = `${words.verb} ${words.one}`
        const merged = byWords.get(key) ?? words
        byWords.set(key, merged)
        counts.set(merged, (counts.get(merged) ?? 0) + 1)
    }

    const clauses = [...counts].map(
        ([words, count]) => `${words.verb} ${count} ${count === 1 ? words.one : words.many}`
    )

    return clauses.map((clause, index) => (index === 0 ? capitalise(clause) : clause)).join(', ')
}

function capitalise(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1)
}
