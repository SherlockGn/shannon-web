import { readFileSync, rmSync, writeFileSync } from 'fs'
import { randomUUID } from 'crypto'
import {
    CLOSE_ACTIONS,
    COLOR_SCHEMES,
    NOTIFY_MODES,
    RESTORE_MODES,
    SESSION_BACKGROUNDS,
    DEFAULT_AUTO_CONTINUE,
    DEFAULT_PREFERENCES,
    DEFAULT_SESSION_SUBSCRIPTIONS,
    DEFAULT_SETTINGS,
    FONT_SIZE_RANGE,
    SESSION_CHOICE_LIMIT,
    SESSION_TAG_LIMIT,
    TAGS_PER_SESSION,
    MAX_TAG_LENGTH,
    ASIDE_WIDTH_RANGE,
    SIDEBAR_WIDTH_RANGE,
    type AutoContinueSettings,
    type Preferences,
    type Settings,
    type SessionSubscriptions,
    type Subscription,
    type WeChatChatState,
    type WeChatCredentials,
    CONTENT_WIDTH_RANGE
} from '@shared/settings'
import { PERMISSION_MODES } from '@shared/session-events'
import { appFile, migrateFromInstallDirectory } from './app-directory'
import { logError, logWarn } from './log'


const SETTINGS_FILE = 'settings.json'
const PREFERENCES_FILE = 'preferences.json'

const PREVIOUS_SETTINGS_FILE = 'shannon-settings.json'

const PREVIOUS_FILES = ['shannon-settings.json', 'shannon.log'] as const

let currentSettings: Settings = structuredClone(DEFAULT_SETTINGS)
let currentPreferences: Preferences = structuredClone(DEFAULT_PREFERENCES)

export function loadSettings(): void {
    migrateFromInstallDirectory(PREVIOUS_FILES)

    const grouped = readJson(SETTINGS_FILE)
    const flat = grouped ? null : readJson(PREVIOUS_SETTINGS_FILE)
    const stored = grouped ?? flat
    if (stored) currentSettings = clamp(lift(stored))

    const storedPreferences = readJson(PREFERENCES_FILE)
    if (storedPreferences) currentPreferences = clampPreferences(storedPreferences)
    else if (flat && Array.isArray(flat.pinnedSessions)) {
        currentPreferences = clampPreferences(flat)
    }

    if (flat) {
        write(SETTINGS_FILE, currentSettings)
        writePreferences()
        try {
            rmSync(appFile(PREVIOUS_SETTINGS_FILE))
        } catch (error) {
            logWarn('settings.oldFileKept', { message: String(error) })
        }
    }
}

export function settings(): Settings {
    return currentSettings
}

let serverModeForced = false

export function forceServerMode(): void {
    serverModeForced = true
}

export function preferences(): Preferences {
    return currentPreferences
}

export function updateSettings(patch: DeepPartial<Settings>): Settings {
    currentSettings = clamp({
        appearance: { ...currentSettings.appearance, ...patch.appearance },
        sessions: { ...currentSettings.sessions, ...patch.sessions }
    })
    write(SETTINGS_FILE, currentSettings)
    return currentSettings
}

export function updatePreferences(patch: Partial<Preferences>): Preferences {
    currentPreferences = clampPreferences({ ...currentPreferences, ...patch })
    writePreferences()
    return currentPreferences
}

export type DeepPartial<T> = { [K in keyof T]?: Partial<T[K]> }


function readJson(name: string): Record<string, unknown> | null {
    const path = appFile(name)
    try {
        const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
        return typeof parsed === 'object' && parsed !== null
            ? (parsed as Record<string, unknown>)
            : null
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
            logError('settings.unreadable', error, { path })
        }
        return null
    }
}

function write(name: string, value: unknown): void {
    try {
        writeFileSync(appFile(name), `${JSON.stringify(value, null, 4)}\n`, 'utf8')
    } catch (error) {
        logError('settings.unwritable', error, { file: name })
    }
}

function writePreferences(): void {
    write(PREFERENCES_FILE, currentPreferences)
}

function lift(stored: Record<string, unknown>): Settings {
    if (isRecord(stored.appearance) || isRecord(stored.sessions)) {
        return {
            appearance: {
                ...DEFAULT_SETTINGS.appearance,
                ...(isRecord(stored.appearance) ? stored.appearance : {})
            },
            sessions: {
                ...DEFAULT_SETTINGS.sessions,
                ...(isRecord(stored.sessions) ? stored.sessions : {})
            }
        } as Settings
    }

    logWarn('settings.migrated', { from: 'flat' })
    const flat = stored as Partial<
        Settings['appearance'] & Settings['sessions'] & { pinnedSessions: unknown }
    >
    return {
        appearance: {
            ...DEFAULT_SETTINGS.appearance,
            interfaceFontSize:
                flat.interfaceFontSize ?? DEFAULT_SETTINGS.appearance.interfaceFontSize,
            sessionFontSize: flat.sessionFontSize ?? DEFAULT_SETTINGS.appearance.sessionFontSize,
            showRecap: flat.showRecap ?? DEFAULT_SETTINGS.appearance.showRecap
        },
        sessions: {
            recentSessions: flat.recentSessions ?? DEFAULT_SETTINGS.sessions.recentSessions,
            maxLiveSessions:
                flat.maxLiveSessions === undefined
                    ? DEFAULT_SETTINGS.sessions.maxLiveSessions
                    : flat.maxLiveSessions,
            newSessionDirectory:
                flat.newSessionDirectory ?? DEFAULT_SETTINGS.sessions.newSessionDirectory,
            notifyOnFinish: DEFAULT_SETTINGS.sessions.notifyOnFinish,
            restoreSessions: DEFAULT_SETTINGS.sessions.restoreSessions,
            autoRefresh: DEFAULT_SETTINGS.sessions.autoRefresh,
            serverMode: DEFAULT_SETTINGS.sessions.serverMode,
            autoContinue: { ...DEFAULT_AUTO_CONTINUE },
            subscriptionLibrary: [],
            wechatUsers: {},
            autoCheckUpdates: DEFAULT_SETTINGS.sessions.autoCheckUpdates
        }
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}


export function clamp(next: Settings): Settings {
    const recent = Math.round(next.sessions.recentSessions)
    return {
        appearance: {
            interfaceFontSize: clampFontSize(
                next.appearance.interfaceFontSize,
                DEFAULT_SETTINGS.appearance.interfaceFontSize
            ),
            sessionFontSize: clampFontSize(
                next.appearance.sessionFontSize,
                DEFAULT_SETTINGS.appearance.sessionFontSize
            ),
            showRecap:
                typeof next.appearance.showRecap === 'boolean'
                    ? next.appearance.showRecap
                    : DEFAULT_SETTINGS.appearance.showRecap,
            contentWidth: clampContentWidth(next.appearance.contentWidth),
            wrapCode:
                typeof next.appearance.wrapCode === 'boolean'
                    ? next.appearance.wrapCode
                    : DEFAULT_SETTINGS.appearance.wrapCode,
            expandDiffs:
                typeof next.appearance.expandDiffs === 'boolean'
                    ? next.appearance.expandDiffs
                    : DEFAULT_SETTINGS.appearance.expandDiffs,
            codeTheme:
                typeof next.appearance.codeTheme === 'string'
                    ? next.appearance.codeTheme
                    : DEFAULT_SETTINGS.appearance.codeTheme,
            proseStyle:
                typeof next.appearance.proseStyle === 'string'
                    ? next.appearance.proseStyle
                    : DEFAULT_SETTINGS.appearance.proseStyle,
            proseLayout:
                typeof next.appearance.proseLayout === 'string'
                    ? next.appearance.proseLayout
                    : DEFAULT_SETTINGS.appearance.proseLayout,
            fontFamily: familyName(next.appearance.fontFamily),
            codeFontFamily: familyName(next.appearance.codeFontFamily),
            colorScheme: COLOR_SCHEMES.includes(next.appearance.colorScheme)
                ? next.appearance.colorScheme
                : DEFAULT_SETTINGS.appearance.colorScheme,
            surfaceTint:
                typeof next.appearance.surfaceTint === 'string'
                    ? next.appearance.surfaceTint
                    : DEFAULT_SETTINGS.appearance.surfaceTint,
            sessionBackground: SESSION_BACKGROUNDS.includes(next.appearance.sessionBackground)
                ? next.appearance.sessionBackground
                : DEFAULT_SETTINGS.appearance.sessionBackground
        },
        sessions: {
            recentSessions: Number.isFinite(recent)
                ? Math.min(50, Math.max(1, recent))
                : DEFAULT_SETTINGS.sessions.recentSessions,
            maxLiveSessions: clampLiveSessions(next.sessions.maxLiveSessions),
            newSessionDirectory:
                typeof next.sessions.newSessionDirectory === 'string'
                    ? next.sessions.newSessionDirectory
                    : '',
            notifyOnFinish: NOTIFY_MODES.includes(next.sessions.notifyOnFinish)
                ? next.sessions.notifyOnFinish
                : DEFAULT_SETTINGS.sessions.notifyOnFinish,
            restoreSessions: RESTORE_MODES.includes(next.sessions.restoreSessions)
                ? next.sessions.restoreSessions
                : DEFAULT_SETTINGS.sessions.restoreSessions,
            autoCheckUpdates:
                typeof next.sessions.autoCheckUpdates === 'boolean'
                    ? next.sessions.autoCheckUpdates
                    : DEFAULT_SETTINGS.sessions.autoCheckUpdates,
            autoRefresh:
                typeof next.sessions.autoRefresh === 'boolean'
                    ? next.sessions.autoRefresh
                    : DEFAULT_SETTINGS.sessions.autoRefresh,
            serverMode: serverModeForced
                ? true
                : typeof next.sessions.serverMode === 'boolean'
                  ? next.sessions.serverMode
                  : DEFAULT_SETTINGS.sessions.serverMode,
            autoContinue: clampAutoContinue(next.sessions.autoContinue),
            subscriptionLibrary: clampSubscriptionLibrary(next.sessions.subscriptionLibrary),
            wechatUsers: clampWechatUsers(next.sessions.wechatUsers)
        }
    }
}

function clampAutoContinue(value: AutoContinueSettings | undefined): AutoContinueSettings {
    if (!isRecord(value)) return { ...DEFAULT_AUTO_CONTINUE }

    const raw = Array.isArray(value.windows) ? value.windows : []
    const windows = [
        ...new Set(
            raw
                .filter((one): one is number => typeof one === 'number' && Number.isFinite(one))
                .map((one) => Math.min(86_399, Math.max(0, Math.round(one))))
        )
    ]
        .sort((left, right) => left - right)
        .slice(0, 48)

    return {
        enabled: typeof value.enabled === 'boolean' ? value.enabled : false,
        message:
            typeof value.message === 'string'
                ? value.message.slice(0, 200)
                : DEFAULT_AUTO_CONTINUE.message,
        errorPattern:
            typeof value.errorPattern === 'string' && value.errorPattern.trim() !== ''
                ? value.errorPattern.slice(0, 500)
                : DEFAULT_AUTO_CONTINUE.errorPattern,
        windows
    }
}

function clampSubscriptionLibrary(value: Subscription[] | undefined): Subscription[] {
    if (!Array.isArray(value)) return []

    return value.slice(0, 50).flatMap((entry): Subscription[] => {
        if (!isRecord(entry)) return []

        const id = typeof entry.id === 'string' && entry.id.trim() !== '' ? entry.id : randomUUID()
        const name = typeof entry.name === 'string' ? entry.name.slice(0, 120) : ''

        switch (entry.kind) {
            case 'webhook':
                return [
                    {
                        id,
                        name,
                        kind: 'webhook',
                        url: typeof entry.url === 'string' ? entry.url.slice(0, 2000) : '',
                        body: typeof entry.body === 'string' ? entry.body.slice(0, 20_000) : ''
                    }
                ]
            case 'wechat':
                return [
                    {
                        id,
                        name,
                        kind: 'wechat',
                        ...(typeof entry.userId === 'string' && entry.userId.trim() !== ''
                            ? { userId: entry.userId.slice(0, 200) }
                            : {}),
                        ...(typeof entry.botId === 'string' && entry.botId.trim() !== ''
                            ? { botId: entry.botId }
                            : {})
                    }
                ]
            default:
                return []
        }
    })
}

function clampWechatUsers(value: unknown): Record<string, WeChatCredentials> {
    if (!isRecord(value)) return {}

    const entries: Array<[string, WeChatCredentials]> = []

    for (const [key, raw] of Object.entries(value).slice(0, 20)) {
        if (!isRecord(raw)) continue

        const botToken = typeof raw.botToken === 'string' ? raw.botToken.slice(0, 4000) : ''
        if (botToken === '') continue

        const userId =
            typeof raw.userId === 'string' && raw.userId.trim() !== ''
                ? raw.userId.slice(0, 200)
                : key.slice(0, 200)
        if (userId === '') continue

        entries.push([
            userId,
            {
                userId,
                botToken,
                ...(typeof raw.botId === 'string' && raw.botId !== ''
                    ? { botId: raw.botId.slice(0, 200) }
                    : {}),
                ...(typeof raw.baseUrl === 'string' && raw.baseUrl !== ''
                    ? { baseUrl: raw.baseUrl.slice(0, 2000) }
                    : {}),
                savedAt: typeof raw.savedAt === 'string' ? raw.savedAt.slice(0, 60) : ''
            }
        ])
    }

    return Object.fromEntries(entries)
}

function clampSessionSubscriptions(value: unknown): SessionSubscriptions {
    if (!isRecord(value)) return { ...DEFAULT_SESSION_SUBSCRIPTIONS, items: [] }

    const items = Array.isArray(value.items)
        ? [
              ...new Set(
                  value.items.filter((one): one is string => typeof one === 'string').slice(0, 50)
              )
          ]
        : []

    return {
        enabled:
            typeof value.enabled === 'boolean'
                ? value.enabled
                : DEFAULT_SESSION_SUBSCRIPTIONS.enabled,
        allMessages:
            typeof value.allMessages === 'boolean'
                ? value.allMessages
                : DEFAULT_SESSION_SUBSCRIPTIONS.allMessages,
        items
    }
}

function clampSessionAutoContinue(value: unknown): Record<string, AutoContinueSettings> {
    if (!isRecord(value)) return {}

    return Object.fromEntries(
        Object.entries(value)
            .slice(0, SESSION_CHOICE_LIMIT)
            .map(([id, config]) => [id, clampAutoContinue(config as AutoContinueSettings)] as const)
    )
}

function clampSessionSubscriptionsMap(value: unknown): Record<string, SessionSubscriptions> {
    if (!isRecord(value)) return {}

    return Object.fromEntries(
        Object.entries(value)
            .slice(0, SESSION_CHOICE_LIMIT)
            .map(([id, config]) => [id, clampSessionSubscriptions(config)] as const)
    )
}

function clampWechatChats(value: unknown): Record<string, WeChatChatState> {
    if (!isRecord(value)) return {}

    return Object.fromEntries(
        Object.entries(value)
            .slice(0, SESSION_CHOICE_LIMIT)
            .flatMap(([key, raw]): [string, WeChatChatState][] => {
                if (!isRecord(raw)) return []
                if (typeof raw.botId !== 'string' || typeof raw.userId !== 'string') return []

                return [
                    [
                        key,
                        {
                            botId: raw.botId,
                            userId: raw.userId,
                            contextToken:
                                typeof raw.contextToken === 'string' ? raw.contextToken : '',
                            updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
                            activeSessionId:
                                typeof raw.activeSessionId === 'string'
                                    ? raw.activeSessionId
                                    : null,
                            lastFailedContext:
                                typeof raw.lastFailedContext === 'string'
                                    ? raw.lastFailedContext
                                    : null
                        }
                    ]
                ]
            })
    )
}

function familyName(value: unknown): string {
    return typeof value === 'string' ? value.trim() : ''
}

function clampFontSize(value: unknown, fallback: number): number {
    const size = Math.round(Number(value))
    if (!Number.isFinite(size) || size < FONT_SIZE_RANGE.min || size > FONT_SIZE_RANGE.max) {
        return fallback
    }
    return size
}

function sessionIds(value: unknown): string[] {
    if (!Array.isArray(value)) return []

    return [...new Set(value.filter((one): one is string => typeof one === 'string' && one !== ''))]
}

function clampSessionChoices(
    next: Preferences['sessionChoices'] | undefined
): Preferences['sessionChoices'] {
    if (typeof next !== 'object' || next === null) return {}

    const kept: Preferences['sessionChoices'] = {}
    for (const [sessionId, choice] of Object.entries(next)) {
        if (typeof choice !== 'object' || choice === null) continue

        const model = typeof choice.model === 'string' && choice.model ? choice.model : undefined
        const permissionMode = PERMISSION_MODES.includes(
            choice.permissionMode as (typeof PERMISSION_MODES)[number]
        )
            ? choice.permissionMode
            : undefined
        if (!model && !permissionMode) continue

        kept[sessionId] = { ...(model && { model }), ...(permissionMode && { permissionMode }) }
    }

    const ids = Object.keys(kept)
    if (ids.length <= SESSION_CHOICE_LIMIT) return kept

    const trimmed: Preferences['sessionChoices'] = {}
    for (const sessionId of ids.slice(-SESSION_CHOICE_LIMIT)) trimmed[sessionId] = kept[sessionId]
    return trimmed
}

function clampSessionTags(
    next: Preferences['sessionTags'] | undefined
): Preferences['sessionTags'] {
    if (typeof next !== 'object' || next === null) return {}

    const kept: Preferences['sessionTags'] = {}
    for (const [sessionId, tags] of Object.entries(next)) {
        if (!Array.isArray(tags)) continue

        const seen = new Set<string>()
        const cleaned: string[] = []
        for (const tag of tags) {
            if (typeof tag !== 'string') continue
            const trimmed = tag.trim().slice(0, MAX_TAG_LENGTH)
            if (!trimmed) continue
            const key = trimmed.toLocaleLowerCase()
            if (seen.has(key)) continue
            seen.add(key)
            cleaned.push(trimmed)
            if (cleaned.length === TAGS_PER_SESSION) break
        }

        if (cleaned.length > 0) kept[sessionId] = cleaned
    }

    const ids = Object.keys(kept)
    if (ids.length <= SESSION_TAG_LIMIT) return kept

    const trimmed: Preferences['sessionTags'] = {}
    for (const sessionId of ids.slice(-SESSION_TAG_LIMIT)) trimmed[sessionId] = kept[sessionId]
    return trimmed
}

export function clampPreferences(next: Partial<Preferences>): Preferences {
    return {
        pinnedSessions: sessionIds(next.pinnedSessions),
        archivedSessions: sessionIds(next.archivedSessions),
        sessionChoices: clampSessionChoices(next.sessionChoices),
        sessionTags: clampSessionTags(next.sessionTags),
        sessionAutoContinue: clampSessionAutoContinue(next.sessionAutoContinue),
        sessionSubscriptions: clampSessionSubscriptionsMap(next.sessionSubscriptions),
        wechatChats: clampWechatChats(next.wechatChats),
        sidebarWidth: clampWidth(
            next.sidebarWidth,
            SIDEBAR_WIDTH_RANGE,
            DEFAULT_PREFERENCES.sidebarWidth
        ),
        asideWidth: clampWidth(next.asideWidth, ASIDE_WIDTH_RANGE, DEFAULT_PREFERENCES.asideWidth),
        closeAction: CLOSE_ACTIONS.includes(next.closeAction as (typeof CLOSE_ACTIONS)[number])
            ? (next.closeAction as Preferences['closeAction'])
            : DEFAULT_PREFERENCES.closeAction,
        lastRunningSessions: Array.isArray(next.lastRunningSessions)
            ? next.lastRunningSessions.filter((one): one is string => typeof one === 'string')
            : []
    }
}

function clampWidth(
    value: unknown,
    range: { min: number; max: number },
    fallback: `${number}px`
): `${number}px` {
    if (typeof value !== 'string') return fallback
    const pixels = Math.round(Number.parseFloat(value))
    if (!Number.isFinite(pixels)) return fallback
    return `${Math.min(range.max, Math.max(range.min, pixels))}px`
}

function clampContentWidth(value: unknown): number {
    const width = Math.round(Number(value))
    if (!Number.isFinite(width)) return DEFAULT_SETTINGS.appearance.contentWidth
    return Math.min(CONTENT_WIDTH_RANGE.max, Math.max(CONTENT_WIDTH_RANGE.min, width))
}

function clampLiveSessions(value: unknown): number | null {
    if (value === null || value === undefined) return null
    const count = Math.round(Number(value))
    if (!Number.isFinite(count) || count < 1) return null
    return Math.min(20, count)
}
