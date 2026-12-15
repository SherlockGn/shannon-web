export const ClaudeSettingsChannel = {
    resolve: 'claude-settings:resolve'
} as const

/** Where a value came from: a settings file, the policy tier, or a flag. */
export type ClaudeSettingSource = 'user' | 'project' | 'local' | 'managed' | 'flag'

/** Which policy sub-source supplied a managed value. */
export type ClaudePolicyOrigin =
    | 'helper'
    | 'remote'
    | 'plist'
    | 'hklm'
    | 'file'
    | 'parent'
    | 'hkcu'

export interface ClaudeSettingProvenance {
    source: ClaudeSettingSource
    /** The file it came from, for the file-backed sources. */
    path?: string
    /** Which policy sub-source supplied it, when the source is the policy tier. */
    policyOrigin?: ClaudePolicyOrigin
}

export interface ClaudeSettingFile {
    source: ClaudeSettingSource
    path?: string
    policyOrigin?: ClaudePolicyOrigin
    /** The settings this source brought, before any merging. */
    settings: Record<string, unknown>
}

export interface ClaudeResolvedSettings {
    /** The merged settings: what a session in that folder would run with. */
    effective: Record<string, unknown>
    /** Which source supplied each top-level key. */
    provenance: Record<string, ClaudeSettingProvenance>
    /** What each source brought, lowest precedence first. */
    sources: ClaudeSettingFile[]
    /** What became of the machine's own policy sources. */
    machinePolicy?: { didNotLoad: false | ('profile' | 'registry' | 'file')[] }
}
