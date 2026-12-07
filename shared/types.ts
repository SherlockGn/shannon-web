import type { FileDiff } from './session-events'


export const IndexChannel = {
    listProjects: 'projects:list',
    listSessions: 'sessions:list',
    deleteSession: 'sessions:delete',
    sessionCost: 'sessions:cost',
    renameSession: 'sessions:rename',
    generateTitle: 'sessions:generate-title',
    sessionPeerName: 'sessions:peer-name',
    gitBranch: 'git:branch',
    gitChanges: 'git:changes',
    listDirectories: 'fs:list-directories',
    changed: 'index:changed'
} as const

export interface DirectoryListing {
    path: string
    parent: string | null
    directories: { name: string; path: string }[]
    /** The drives on this machine, so another one can be reached without typing a path. */
    drives?: string[]
    /** Why `path` could not be listed; absent when it was. */
    error?: 'missing' | 'not-a-folder' | 'denied' | 'unreadable'
}

export interface Project {
    id: string
    path: string | null
    name: string
    sessionCount: number
    totalBytes: number
    transcriptBytes: number
    lastActive: number | null
}

export interface TokenUsage {
    input: number
    output: number
    cacheCreation: number
    cacheRead: number
}

export type ReferenceOrigin =
    | 'typed'
    | 'written'
    | 'seen'

export type ReferenceKind = 'jira' | 'confluence' | 'github'

export interface SessionReference {
    kind: ReferenceKind
    label: string
    url: string
    origin: ReferenceOrigin
    summary: string | null
    at: number
}

export interface Session {
    id: string
    projectId: string
    title: string | null
    recap: string | null
    customTitle: string | null
    firstPrompt: string | null
    cwd: string | null
    gitBranch: string | null
    models: string[]
    userMessages: number
    assistantMessages: number
    startedAt: number | null
    endedAt: number | null
    sizeBytes: number
    sidecarBytes: number
    subagentCount: number
    references: SessionReference[]
    usage: TokenUsage
}

export interface SessionCost {
    source: 'live' | 'transcript' | 'combined'
    totalCostUsd: number
    totalDurationMs: number
    apiDurationMs: number
    toolDurationMs: number
    linesAdded: number
    linesRemoved: number
    runCount: number
    hasUnknownModelCost: boolean
    byModel: { model: string; inputTokens: number; outputTokens: number; costUsd: number }[]
}

export type GitChangeStatus = 'added' | 'modified' | 'deleted' | 'renamed' | 'untracked'

export interface GitChange {
    path: string
    status: GitChangeStatus
    staged: boolean
    additions: number
    deletions: number
}

export interface GitChanges {
    files: GitChange[]
    diffs: Record<string, FileDiff>
    truncated: boolean
}
