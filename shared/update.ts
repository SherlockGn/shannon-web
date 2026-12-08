export const UpdateChannel = {
    state: 'update:state',
    check: 'update:check',
    apply: 'update:apply',
    changed: 'update:changed'
} as const

export type UpdateState =
    | { phase: 'idle' }
    | { phase: 'checking' }
    | { phase: 'current'; checkedAt: number }
    | { phase: 'available'; commit: string; publishedAt: string | null }
    | { phase: 'applying' }
    /** Nothing to compare: a build not made from a commit, or no release published. */
    | { phase: 'unavailable'; reason: string }
    | { phase: 'error'; message: string }
