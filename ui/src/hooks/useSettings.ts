import { useCallback, useEffect, useRef, useState } from 'react'
import {
    DEFAULT_PREFERENCES,
    DEFAULT_SETTINGS,
    type Preferences,
    type Settings
} from '@shared/settings'

export type SettingsPatch = { [K in keyof Settings]?: Partial<Settings[K]> }

export type Change<Stored, Patch> = Patch | ((current: Stored) => Patch)

const remembered = new WeakMap<object, unknown>()

function useStore<Stored, Patch>(
    fallback: Stored,
    channel: {
        read: () => Promise<Stored>
        update: (patch: Patch) => Promise<Stored>
        onChanged: (listener: (next: Stored) => void) => () => void
    },
    merge: (current: Stored, patch: Patch) => Stored
): { value: Stored; isLoaded: boolean; update: (change: Change<Stored, Patch>) => void } {
    const [value, setValue] = useState<Stored>(() => {
        const rememberedValue = remembered.get(channel)
        return (rememberedValue ?? fallback) as Stored
    })

    const [isLoaded, setIsLoaded] = useState(() => remembered.has(channel))

    const latest = useRef(value)

    const store = useCallback(
        (stored: Stored) => {
            remembered.set(channel, stored)
            latest.current = stored
            setValue(stored)
            setIsLoaded(true)
        },
        [channel]
    )

    useEffect(() => {
        let isStale = false
        void channel.read().then((stored) => {
            if (!isStale) store(stored)
        })

        const stopWatching = channel.onChanged(store)
        return () => {
            isStale = true
            stopWatching()
        }
    }, [store])

    const update = useCallback(
        (change: Change<Stored, Patch>) => {
            const patch =
                typeof change === 'function'
                    ? (change as (current: Stored) => Patch)(latest.current)
                    : change
            latest.current = merge(latest.current, patch)
            void channel.update(patch).then(store)
        },
        [channel, merge, store]
    )

    return { value, isLoaded, update }
}

const mergeSettings = (current: Settings, patch: SettingsPatch): Settings => ({
    appearance: { ...current.appearance, ...patch.appearance },
    sessions: { ...current.sessions, ...patch.sessions }
})

const mergePreferences = (current: Preferences, patch: Partial<Preferences>): Preferences => ({
    ...current,
    ...patch
})

export function useSettings(): {
    settings: Settings
    isLoaded: boolean
    update: (change: Change<Settings, SettingsPatch>) => void
} {
    const { value, isLoaded, update } = useStore(
        DEFAULT_SETTINGS,
        window.api.settings,
        mergeSettings
    )
    return { settings: value, isLoaded, update }
}

export function usePreferences(): {
    preferences: Preferences
    isLoaded: boolean
    update: (change: Change<Preferences, Partial<Preferences>>) => void
} {
    const { value, isLoaded, update } = useStore(
        DEFAULT_PREFERENCES,
        window.api.preferences,
        mergePreferences
    )
    return { preferences: value, isLoaded, update }
}
