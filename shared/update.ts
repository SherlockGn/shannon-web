export const UpdateChannel = {
    current: 'update:current',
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

/** The build that is running. */
export interface CurrentBuild {
    /** Empty when the build was not made from a commit. */
    commit: string
    builtAt: number
}
