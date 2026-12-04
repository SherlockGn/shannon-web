import type { HighlighterCore, ThemeRegistration } from 'shiki/core'


const GRAMMARS = {
    rust: () => import('@shikijs/langs/rust'),
    python: () => import('@shikijs/langs/python'),
    powershell: () => import('@shikijs/langs/powershell'),
    typescript: () => import('@shikijs/langs/typescript'),
    bash: () => import('@shikijs/langs/bash'),
    json: () => import('@shikijs/langs/json'),
    csharp: () => import('@shikijs/langs/csharp'),
    jsonc: () => import('@shikijs/langs/jsonc'),
    html: () => import('@shikijs/langs/html'),
    diff: () => import('@shikijs/langs/diff'),
    javascript: () => import('@shikijs/langs/javascript'),
    tsx: () => import('@shikijs/langs/tsx'),
    css: () => import('@shikijs/langs/css')
} as const

export type Grammar = keyof typeof GRAMMARS

const ALIASES: Record<string, Grammar> = {
    ts: 'typescript',
    js: 'javascript',
    jsx: 'tsx',
    sh: 'bash',
    shell: 'bash',
    ps1: 'powershell',
    'c#': 'csharp',
    cs: 'csharp',
    rs: 'rust',
    py: 'python',
    mjs: 'javascript',
    cjs: 'javascript',
    htm: 'html'
}

interface CodeTheme {
    label: string
    light: string
    dark: string
    load: () => Promise<{ default: ThemeRegistration }[]>
}

export const CODE_THEMES = {
    one: {
        label: 'One',
        light: 'one-light',
        dark: 'one-dark-pro',
        load: () =>
            Promise.all([
                import('@shikijs/themes/one-light'),
                import('@shikijs/themes/one-dark-pro')
            ])
    },
    github: {
        label: 'GitHub',
        light: 'github-light',
        dark: 'github-dark',
        load: () =>
            Promise.all([
                import('@shikijs/themes/github-light'),
                import('@shikijs/themes/github-dark')
            ])
    },
    catppuccin: {
        label: 'Catppuccin',
        light: 'catppuccin-latte',
        dark: 'catppuccin-mocha',
        load: () =>
            Promise.all([
                import('@shikijs/themes/catppuccin-latte'),
                import('@shikijs/themes/catppuccin-mocha')
            ])
    },
    material: {
        label: 'Material',
        light: 'material-theme-lighter',
        dark: 'material-theme-palenight',
        load: () =>
            Promise.all([
                import('@shikijs/themes/material-theme-lighter'),
                import('@shikijs/themes/material-theme-palenight')
            ])
    },
    ayu: {
        label: 'Ayu',
        light: 'ayu-light',
        dark: 'ayu-dark',
        load: () =>
            Promise.all([import('@shikijs/themes/ayu-light'), import('@shikijs/themes/ayu-dark')])
    },
    rosePine: {
        label: 'Rosé Pine',
        light: 'rose-pine-dawn',
        dark: 'rose-pine',
        load: () =>
            Promise.all([
                import('@shikijs/themes/rose-pine-dawn'),
                import('@shikijs/themes/rose-pine')
            ])
    },
    everforest: {
        label: 'Everforest',
        light: 'everforest-light',
        dark: 'everforest-dark',
        load: () =>
            Promise.all([
                import('@shikijs/themes/everforest-light'),
                import('@shikijs/themes/everforest-dark')
            ])
    },
    solarized: {
        label: 'Solarized',
        light: 'solarized-light',
        dark: 'solarized-dark',
        load: () =>
            Promise.all([
                import('@shikijs/themes/solarized-light'),
                import('@shikijs/themes/solarized-dark')
            ])
    },
    gruvbox: {
        label: 'Gruvbox',
        light: 'gruvbox-light-medium',
        dark: 'gruvbox-dark-medium',
        load: () =>
            Promise.all([
                import('@shikijs/themes/gruvbox-light-medium'),
                import('@shikijs/themes/gruvbox-dark-medium')
            ])
    },
    vitesse: {
        label: 'Vitesse',
        light: 'vitesse-light',
        dark: 'vitesse-dark',
        load: () =>
            Promise.all([
                import('@shikijs/themes/vitesse-light'),
                import('@shikijs/themes/vitesse-dark')
            ])
    },
    min: {
        label: 'Minimal',
        light: 'min-light',
        dark: 'min-dark',
        load: () =>
            Promise.all([import('@shikijs/themes/min-light'), import('@shikijs/themes/min-dark')])
    },
    vsCode: {
        label: 'VS Code',
        light: 'light-plus',
        dark: 'dark-plus',
        load: () =>
            Promise.all([import('@shikijs/themes/light-plus'), import('@shikijs/themes/dark-plus')])
    },
    kanagawa: {
        label: 'Kanagawa',
        light: 'kanagawa-lotus',
        dark: 'kanagawa-wave',
        load: () =>
            Promise.all([
                import('@shikijs/themes/kanagawa-lotus'),
                import('@shikijs/themes/kanagawa-wave')
            ])
    },
    nightOwl: {
        label: 'Night Owl',
        light: 'night-owl-light',
        dark: 'night-owl',
        load: () =>
            Promise.all([
                import('@shikijs/themes/night-owl-light'),
                import('@shikijs/themes/night-owl')
            ])
    },
    horizon: {
        label: 'Horizon',
        light: 'horizon-bright',
        dark: 'horizon',
        load: () =>
            Promise.all([
                import('@shikijs/themes/horizon-bright'),
                import('@shikijs/themes/horizon')
            ])
    },
    slack: {
        label: 'Slack',
        light: 'slack-ochin',
        dark: 'slack-dark',
        load: () =>
            Promise.all([
                import('@shikijs/themes/slack-ochin'),
                import('@shikijs/themes/slack-dark')
            ])
    }
} satisfies Record<string, CodeTheme>

export type CodeThemeId = keyof typeof CODE_THEMES

export const DEFAULT_CODE_THEME: CodeThemeId = 'one'

export function resolveCodeTheme(id: string): CodeThemeId {
    return id in CODE_THEMES ? (id as CodeThemeId) : DEFAULT_CODE_THEME
}

let core: Promise<HighlighterCore> | null = null
const loadedGrammars = new Set<Grammar>()
const loadedThemes = new Set<CodeThemeId>()

function getCore(): Promise<HighlighterCore> {
    if (!core) {
        core = Promise.all([import('shiki/core'), import('shiki/engine/javascript')]).then(
            ([shikiCore, engine]) =>
                shikiCore.createHighlighterCore({
                    themes: [],
                    langs: [],
                    engine: engine.createJavaScriptRegexEngine()
                })
        )
    }
    return core
}

export async function getHighlighterFor(
    grammar: Grammar,
    theme: CodeThemeId
): Promise<HighlighterCore> {
    const highlighter = await getCore()

    if (!loadedGrammars.has(grammar)) {
        const module = await GRAMMARS[grammar]()
        await highlighter.loadLanguage(module.default)
        loadedGrammars.add(grammar)
    }

    if (!loadedThemes.has(theme)) {
        const [light, dark] = await CODE_THEMES[theme].load()
        await Promise.all([
            highlighter.loadTheme(light.default),
            highlighter.loadTheme(dark.default)
        ])
        loadedThemes.add(theme)
    }

    return highlighter
}

export function resolveLanguage(tag: string | undefined): Grammar | null {
    if (!tag) return null

    const normalized = tag.toLowerCase().trim()
    const resolved = ALIASES[normalized] ?? normalized
    return resolved in GRAMMARS ? (resolved as Grammar) : null
}
