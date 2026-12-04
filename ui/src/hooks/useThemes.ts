import { useComputedColorScheme } from '@mantine/core'
import { useCallback, useEffect, useState } from 'react'
import { themeIdOf, type InstalledTheme, type SessionBackground } from '@shared/settings'


export function useThemeList(): {
    themes: InstalledTheme[]
    refresh: () => Promise<void>
} {
    const [themes, setThemes] = useState<InstalledTheme[]>([])

    const refresh = useCallback(async (): Promise<void> => {
        setThemes(await window.api.themes.list())
    }, [])

    useEffect(() => {
        let isStale = false
        void window.api.themes.list().then((next) => {
            if (!isStale) setThemes(next)
        })
        return () => {
            isStale = true
        }
    }, [])

    return { themes, refresh }
}

export const THEME_SLOT = 'shannon-theme'

const SURFACE_VARIABLE = '--shannon-session-surface'

export function useThemeStyles(
    proseLayout: string,
    slot = THEME_SLOT,
    sessionBackground: SessionBackground = 'tint'
): void {
    const id = themeIdOf(proseLayout)

    const colorScheme = useComputedColorScheme('light')

    const owns = slot === THEME_SLOT
    const paints = owns && sessionBackground === 'theme'

    useEffect(() => {
        const element = document.getElementById(slot) ?? createStyleElement(slot)
        const surface = document.documentElement.style

        if (owns && !paints) surface.removeProperty(SURFACE_VARIABLE)

        if (!id) {
            element.textContent = ''
            if (paints) surface.removeProperty(SURFACE_VARIABLE)
            return
        }

        let isStale = false
        void window.api.themes.read(id).then((theme) => {
            if (isStale) return
            element.textContent = theme?.css ?? ''
            if (!paints) return

            const fill = theme?.background
            if (fill && fill.isDark === (colorScheme === 'dark')) {
                surface.setProperty(SURFACE_VARIABLE, fill.color)
            } else {
                surface.removeProperty(SURFACE_VARIABLE)
            }
        })

        return () => {
            isStale = true
        }
    }, [id, slot, owns, paints, colorScheme])
}

export const PREVIEW_SLOT = 'shannon-theme-preview'

function createStyleElement(id: string): HTMLStyleElement {
    const element = document.createElement('style')
    element.id = id
    document.head.append(element)
    return element
}
