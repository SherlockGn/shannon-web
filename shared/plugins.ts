export const PluginChannel = {
    list: 'plugins:list',
    install: 'plugins:install',
    uninstall: 'plugins:uninstall',
    setEnabled: 'plugins:set-enabled',
    runningSessions: 'plugins:running-sessions',
    reloadSessions: 'plugins:reload-sessions',
    changed: 'plugins:changed'
} as const

/** One option a plugin declares in `metadata.config`. */
export interface PluginConfigField {
    type: 'string' | 'number' | 'boolean'
    title?: string
    description?: string
    default?: string | number | boolean
}

export interface PluginInfo {
    name: string
    /** What the page calls it: metadata.displayName, else the name. */
    displayName: string
    description: string
    /** The first 8 hex digits of the bundled copy's content hash. */
    bundledHash: string
    /** The same for the installed copy; null when it is not installed. */
    installedHash: string | null
    /** Installed, but Install would change it: different content, or no matching version. */
    outdated: boolean
    /** Enabled in Claude Code (managed or user settings), which it needs to run at all. */
    enabled: boolean
    /** Has a page at `/p/<name>`. */
    hasPage: boolean
    config: Record<string, PluginConfigField>
}

export interface PluginList {
    /** Managed: plugins go to Program Files through managed settings, which needs admin rights. */
    isManaged: boolean
    modeReason: string
    /** Why Install, Uninstall, Enable and Disable are unavailable; null when they are available. */
    blocked: string | null
    plugins: PluginInfo[]
    /** Set when the list could not be read in full, such as when `claude` is missing. */
    error: string | null
}

/** How many of the sessions this server runs reloaded their plugins. */
export interface PluginReloadResult {
    reloaded: number
    /** Busy with a turn, so left alone. */
    busy: number
    failed: number
}
