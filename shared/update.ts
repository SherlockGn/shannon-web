export const UpdateChannel = {
    current: 'update:current',
    check: 'update:check',
    apply: 'update:apply',
    cancel: 'update:cancel',
    progress: 'update:progress',
    ended: 'update:ended'
} as const

export type UpdateState =
    | { phase: 'idle' }
    | { phase: 'checking' }
    /** The latest release, and when it came out; the running build is not behind it. */
    | { phase: 'current'; checkedAt: number; commit: string; publishedAt: string | null }
    | { phase: 'available'; commit: string; publishedAt: string | null }
    | { phase: 'applying' }
    /** The update in progress was stopped on request. */
    | { phase: 'cancelled' }
    /** Nothing to compare: a build not made from a commit, or no release published. */
    | { phase: 'unavailable'; reason: string }
    | { phase: 'error'; message: string }

/** The build that is running, and the update being put in place over it. */
export interface CurrentBuild {
    /** Empty when the build was not made from a commit. */
    commit: string
    builtAt: number
    /** True while an update is being put in place. */
    applying: boolean
    /** How much of the download has arrived, when an update is running. */
    progress: UpdateProgress | null
}

/** How much of the download has arrived. */
export interface UpdateProgress {
    /** The bytes received so far. */
    received: number
    /** The size of the download, or 0 when the server did not say. */
    total: number
}

/** The update that was running has ended without a restart. */
export interface UpdateEnded {
    /** Why it ended. */
    reason: 'cancelled' | 'failed'
    /** What went wrong, when it failed. */
    message?: string
}
