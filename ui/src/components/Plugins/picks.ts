import type { Preferences } from '@shared/settings'

/** The `sessionPlugins` patch that picks or drops one plugin for one session. */
export function pickPatch(
    current: Preferences,
    sessionId: string,
    plugin: string,
    picked: boolean
): Pick<Preferences, 'sessionPlugins'> {
    const sessionPlugins = { ...current.sessionPlugins }
    const others = (sessionPlugins[sessionId] ?? []).filter((name) => name !== plugin)
    const names = picked ? [...others, plugin] : others
    if (names.length > 0) sessionPlugins[sessionId] = names
    else delete sessionPlugins[sessionId]
    return { sessionPlugins }
}

/** The sessions that picked a plugin. */
export function pickedSessions(preferences: Preferences, plugin: string): string[] {
    return Object.entries(preferences.sessionPlugins)
        .filter(([, names]) => names.includes(plugin))
        .map(([id]) => id)
}
