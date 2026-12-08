
import type { PermissionMode } from './session-events'

export interface AppearanceSettings {
    interfaceFontSize: number

    sessionFontSize: number

    showRecap: boolean

    fontFamily: string

    codeFontFamily: string

    contentWidth: number

    wrapCode: boolean

    expandDiffs: boolean

    codeTheme: string

    proseStyle: string

    proseLayout: string

    colorScheme: ColorScheme

    surfaceTint: string

    sessionBackground: SessionBackground
}

export const COLOR_SCHEMES = ['system', 'light', 'dark'] as const

export type ColorScheme = (typeof COLOR_SCHEMES)[number]

export const SESSION_BACKGROUNDS = ['tint', 'theme'] as const

export type SessionBackground = (typeof SESSION_BACKGROUNDS)[number]

export interface SessionSettings {
    recentSessions: number

    maxLiveSessions: number | null

    newSessionDirectory: string

    notifyOnFinish: 'off' | 'app' | 'system'

    restoreSessions: 'off' | 'ask' | 'all'

    autoCheckUpdates: boolean

    /**
     * A proxy in front of GitHub, for a network that cannot reach it: the release
     * address is put behind this one. Empty means GitHub itself.
     */
    updateProxy: string

    autoRefresh: boolean

    autoContinue: AutoContinueSettings

    subscriptionLibrary: Subscription[]

    wechatUsers: Record<string, WeChatCredentials>

    /** Each bundled plugin's options and which sessions it runs in, by plugin name. */
    plugins: Record<string, PluginSettings>
}

/**
 * A plugin's options, shared by every session it runs in.
 *
 * `all`: it runs in every session. `picked`: only in the sessions that picked it
 * (`Preferences.sessionPlugins`); with none picked, it runs nowhere — the default.
 */
export interface PluginSettings {
    appliesTo: 'all' | 'picked'
    config: Record<string, string | number | boolean>
}

export const PLUGIN_APPLIES_TO = ['all', 'picked'] as const

export interface WeChatCredentials {
    userId: string
    botToken: string
    botId?: string
    baseUrl?: string
    savedAt: string
}

export type Subscription =
    | {
          id: string
          name: string
          kind: 'webhook'
          url: string
          body: string
      }
    | {
          id: string
          name: string
          kind: 'wechat'
          userId?: string
          botId?: string
      }

export interface SessionSubscriptions {
    enabled: boolean
    allMessages: boolean
    items: string[]
}

export const DEFAULT_SESSION_SUBSCRIPTIONS: SessionSubscriptions = {
    enabled: false,
    allMessages: false,
    items: []
}

export interface WeChatChatState {
    botId: string
    userId: string
    contextToken: string
    updatedAt: number
    activeSessionId: string | null
    lastFailedContext: string | null
}

export interface AutoContinueSettings {
    message: string
    errorPattern: string
    windows: number[]
}

export const DEFAULT_AUTO_CONTINUE: AutoContinueSettings = {
    message: 'continue',
    errorPattern: 'rate[ _-]?limit|429|usage limit|quota|too many requests|token plan',
    windows: [0, 5 * 3600, 10 * 3600, 15 * 3600, 20 * 3600]
}

export function generateAutoContinueWindows(windowHours: number, offsetSeconds: number): number[] {
    const step = Math.round(windowHours)
    if (!Number.isFinite(step) || step <= 0 || step > 24) return []

    const offset = Math.round(offsetSeconds)
    const windows: number[] = []
    for (let hour = 0; hour < 24; hour += step) {
        const seconds = (hour * 3600 + offset) % 86_400
        windows.push(seconds < 0 ? seconds + 86_400 : seconds)
    }

    return [...new Set(windows)].sort((left, right) => left - right)
}

export function nextAutoContinueTime(now: number, windows: readonly number[]): number | null {
    if (windows.length === 0) return null

    const at = new Date(now)
    const midnight = new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime()
    const secondOfDay = (now - midnight) / 1000
    const sorted = [...windows].sort((left, right) => left - right)
    const next = sorted.find((window) => window > secondOfDay)

    if (next !== undefined) return midnight + next * 1000

    const tomorrow = new Date(at.getFullYear(), at.getMonth(), at.getDate() + 1).getTime()
    return tomorrow + sorted[0] * 1000
}

/**
 * The proxy address, kept only when it looks like one: a scheme, and a host. A host
 * without a scheme gets https.
 */
export function normalizeProxy(value: unknown): string {
    if (typeof value !== 'string') return ''
    const address = value.trim().slice(0, 2000)
    if (address === '') return ''
    const withScheme = /^https?:\/\//i.test(address) ? address : `https://${address}`
    return withScheme.replace(/\/+$/, '')
}

export interface Settings {
    appearance: AppearanceSettings
    sessions: SessionSettings
}

export interface SessionChoice {
    model?: string
    permissionMode?: PermissionMode
}

export const SESSION_CHOICE_LIMIT = 200

export const SESSION_TAG_LIMIT = 200
export const TAGS_PER_SESSION = 8
export const MAX_TAG_LENGTH = 32

export interface Preferences {
    pinnedSessions: string[]

    archivedSessions: string[]

    sessionChoices: Record<string, SessionChoice>

    sessionTags: Record<string, string[]>

    sessionAutoContinue: Record<string, true>

    /** The plugins each session picked, by session id; see `PluginSettings`. */
    sessionPlugins: Record<string, string[]>

    sessionSubscriptions: Record<string, SessionSubscriptions>

    wechatChats: Record<string, WeChatChatState>

    sidebarWidth: `${number}px`

    asideWidth: `${number}px`

    closeAction: 'ask' | 'quit' | 'tray'

    lastRunningSessions: string[]
}

export const DEFAULT_SETTINGS: Settings = {
    appearance: {
        interfaceFontSize: 15,
        sessionFontSize: 15,
        showRecap: true,
        fontFamily: '',
        codeFontFamily: '',
        contentWidth: 1040,
        wrapCode: false,
        expandDiffs: true,
        codeTheme: 'one',
        proseStyle: 'plain',
        proseLayout: 'quiet',
        colorScheme: 'system',
        surfaceTint: 'default',
        sessionBackground: 'tint'
    },
    sessions: {
        recentSessions: 20,
        maxLiveSessions: null,
        newSessionDirectory: '',
        notifyOnFinish: 'app',
        restoreSessions: 'ask',
        autoCheckUpdates: false,
        updateProxy: '',
        autoRefresh: false,
        autoContinue: { ...DEFAULT_AUTO_CONTINUE },
        subscriptionLibrary: [],
        wechatUsers: {},
        plugins: {}
    }
}

export const DEFAULT_PREFERENCES: Preferences = {
    pinnedSessions: [],
    archivedSessions: [],
    sessionChoices: {},
    sessionTags: {},
    sessionAutoContinue: {},
    sessionPlugins: {},
    sessionSubscriptions: {},
    wechatChats: {},
    sidebarWidth: '272px',
    asideWidth: '340px',
    closeAction: 'ask',
    lastRunningSessions: []
}

export const CLOSE_ACTIONS = ['ask', 'quit', 'tray'] as const

export const NOTIFY_MODES = ['off', 'app', 'system'] as const

export const RESTORE_MODES = ['off', 'ask', 'all'] as const

export const SIDEBAR_WIDTH_RANGE = { min: 200, max: 480 } as const

export const ASIDE_WIDTH_RANGE = { min: 260, max: 720 } as const

export const FONT_SIZE_RANGE = { min: 11, max: 24 } as const

export const CONTENT_WIDTH_RANGE = { min: 600, max: 2400 } as const

export const PROSE_STYLES = [
    { value: 'plain', label: 'Plain', hint: 'Grey notation — no accent colour' },
    { value: 'violet', label: 'Violet', hint: 'Violet notation, blue links' },
    { value: 'ocean', label: 'Ocean', hint: 'Teal notation, blue links' },
    { value: 'rose', label: 'Rose', hint: 'Crimson notation, indigo links' },
    { value: 'forest', label: 'Forest', hint: 'Green notation, amber links' }
] as const

export function resolveProseStyle(id: string): string {
    return PROSE_STYLES.some((one) => one.value === id)
        ? id
        : DEFAULT_SETTINGS.appearance.proseStyle
}

export const SURFACE_TINTS = [
    { value: 'default', label: 'Default', hint: 'Neutral grey — the original' },
    { value: 'paper', label: 'Paper', hint: 'Warm ivory, like an unlit page' },
    { value: 'sage', label: 'Sage', hint: 'Pale green, coolest of the warm three' },
    { value: 'mist', label: 'Mist', hint: 'Cool blue-grey, the only cold one' },
    { value: 'clay', label: 'Clay', hint: 'Faint rose, warmest of the four' }
] as const

export function resolveSurfaceTint(id: string): string {
    return SURFACE_TINTS.some((one) => one.value === id)
        ? id
        : DEFAULT_SETTINGS.appearance.surfaceTint
}

export const PROSE_LAYOUTS = [
    { value: 'quiet', label: 'Quiet', hint: 'Plain headings, no rules — the original' },
    { value: 'compact', label: 'Compact', hint: 'Tighter throughout — more reply per screen' },
    { value: 'docs', label: 'Docs', hint: 'Ruled headings, striped tables, labelled code' },
    { value: 'editorial', label: 'Editorial', hint: 'Serif headings, roomier, quoted asides' },
    { value: 'book', label: 'Book', hint: 'Serif throughout, wide leading, lettered heads' },
    { value: 'terminal', label: 'Terminal', hint: 'Monospace headings, boxed, tight' }
] as const

export function resolveProseLayout(id: string): string {
    if (id.startsWith(THEME_PREFIX)) return id
    return PROSE_LAYOUTS.some((one) => one.value === id)
        ? id
        : DEFAULT_SETTINGS.appearance.proseLayout
}

export interface InstalledTheme {
    id: string
    label: string
    scheme: 'light' | 'dark' | 'unknown'
}

export interface ThemeStylesheet {
    css: string
    background: { color: string; isDark: boolean } | null
}

export const THEME_PREFIX = 'theme:'

export function themeIdOf(proseLayout: string): string | null {
    return proseLayout.startsWith(THEME_PREFIX) ? proseLayout.slice(THEME_PREFIX.length) : null
}

export const ThemeChannel = {
    list: 'theme:list',
    remove: 'theme:remove',
    read: 'theme:read'
} as const

export const SettingsChannel = {
    get: 'settings:get',
    update: 'settings:update',
    changed: 'settings:changed',
    getPreferences: 'preferences:get',
    updatePreferences: 'preferences:update',
    preferencesChanged: 'preferences:changed'
} as const
