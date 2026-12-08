export const UpdateChannel = {
    current: 'update:current',
    check: 'update:check',
    apply: 'update:apply'
} as const

export type UpdateState =
    | { phase: 'idle' }
    | { phase: 'checking' }
    /** The latest release, and when it came out; the running build is not behind it. */
    | { phase: 'current'; checkedAt: number; commit: string; publishedAt: string | null }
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
