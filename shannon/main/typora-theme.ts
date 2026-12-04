import postcss, { type ChildNode, type Rule } from 'postcss'


const CHROME = [
    'typora',
    '.codemirror',
    '.code-tooltip',
    '.md-tooltip',
    '.md-alert',
    '.md-footnote',
    '.md-hover-tip',
    '.md-search',
    '#toggle-sourceview',
    '.sidebar',
    '.pane-',
    '.file-list',
    '.file-node',
    '.dropdown-menu',
    '.context-menu',
    '.menu-item',
    '.megamenu',
    '#outline',
    '.outline-',
    '.export-',
    '#plugin-',
    '.ty-',
    '#footer',
    'footer',
    '#top-titlebar',
    '.cm-',
    '::-webkit-scrollbar',
    '.on-focus-mode',
    '.md-focus',
    '.md-end-block',
    '.md-meta',
    '.md-rawblock',
    '.md-table-resize',
    '.md-table-fig',
    '.md-grid-board',
    '.md-math',
    '.md-toc',
    '.md-pair-s',
    '.md-expand',
    '.md-image',
    '.md-diagram',
    '.md-htmlblock',
    '.md-def-',
    '.md-attr',
    '.md-comment',
    '.md-tag',
    '[md-inline]',
    'md-inline',
    ':host',
    'textarea',
    '#write-style',
    '.mac-seamless-mode',
    '.os-'
] as const

const CODEMIRROR_BODY = /(^|[\s>+~,])(?:\.(?:CodeMirror|cm-s-[\w-]+))+(?![\w-])/g

const FENCE = '%fence%'

const NESTED_FENCE = new RegExp(`${FENCE}\\s*[>\\s]\\s*${FENCE}`)

const FENCE_LINE = new RegExp(`${FENCE}\\s*[>\\s]\\s*pre\\b`)

const FENCE_PSEUDO = /(?:^|[\s>+~])pre[^\s>+~]*::?(?:before|after)\b[^\s>+~]*$/i

const RENAME: readonly (readonly [RegExp, string])[] = [
    [/\bpre\.md-fences\b/g, FENCE],
    [/\.md-fences\b/g, FENCE],
    [/\.md-hr\b/g, 'hr'],
    [/\bli\.md-task-list-item\b/g, 'li.task-list-item'],
    [/\.md-task-list-item\b/g, 'li.task-list-item'],
    [/\.task-list(?![\w-])/g, '.contains-task-list'],
    [/\.md-list-item\b/g, 'li'],
    [/\.md-table\b/g, 'table'],
    [/\.md-quote\b/g, 'blockquote'],
    [/\.md-blockquote\b/g, 'blockquote'],
    [/\.md-inline-code\b/g, 'code'],
    [/\.md-link\b/g, 'a'],
    [/\.md-plain\b/g, 'span']
]

const ROOT_LAYOUT_PROPS = new Set([
    'max-width',
    'min-width',
    'width',
    'margin',
    'margin-left',
    'margin-right',
    'margin-top',
    'margin-bottom',
    'padding',
    'padding-left',
    'padding-right',
    'padding-top',
    'padding-bottom',
    'background',
    'background-color',
    'background-image',
    'height',
    'min-height',
    'position',
    'top',
    'left',
    'right',
    'bottom'
])

const ROOT_TEXT_PROPS = new Set([
    'color',
    'font-family',
    'font-weight',
    'font-style',
    'line-height',
    'letter-spacing',
    'word-spacing',
    'text-rendering',
    '-webkit-font-smoothing'
])

const TASK_LIST_BASE: readonly (readonly [string, string])[] = [
    ['li.task-list-item', 'list-style-type: none;\n    position: relative;'],
    ['li.task-list-item > input', 'margin: 0;']
]

const DROPPED_AT_RULES = new Set(['media', 'include-when-export', 'page', 'import', 'font-face'])

const BACKGROUND_VARIABLE = '--bg-color'

export interface ConvertedTheme {
    css: string
    scheme: 'light' | 'dark' | 'unknown'
    background: { color: string; isDark: boolean } | null
    kept: number
    dropped: number
}

function parseColour(value: string): [number, number, number] | null {
    const text = value.trim()

    const hex = /^#([0-9a-f]{3,8})$/i.exec(text)
    if (hex) {
        const digits = hex[1]
        if (digits.length === 3 || digits.length === 4) {
            const [red, green, blue] = [...digits.slice(0, 3)].map((one) => parseInt(one + one, 16))
            return [red, green, blue]
        }
        if (digits.length === 6 || digits.length === 8) {
            return [0, 2, 4].map((at) => parseInt(digits.slice(at, at + 2), 16)) as [
                number,
                number,
                number
            ]
        }
        return null
    }

    const functional = /^rgba?\(([^)]+)\)$/i.exec(text)
    if (!functional) return null

    const parts = functional[1]
        .split(/[\s,/]+/)
        .filter(Boolean)
        .slice(0, 3)
        .map((one) => (one.endsWith('%') ? (parseFloat(one) * 255) / 100 : parseFloat(one)))

    if (parts.length < 3 || parts.some((one) => !Number.isFinite(one))) return null
    return parts as [number, number, number]
}

function isDarkColour([red, green, blue]: [number, number, number]): boolean {
    const channel = (value: number): number => {
        const ratio = Math.min(Math.max(value, 0), 255) / 255
        return ratio <= 0.03928 ? ratio / 12.92 : ((ratio + 0.055) / 1.055) ** 2.4
    }

    return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue) < 0.5
}

function resolveVariable(value: string, variables: Map<string, string>): string {
    let current = value.trim()

    for (let hop = 0; hop < 4; hop += 1) {
        const reference = /^var\(\s*(--[\w-]+)\s*(?:,([^)]*))?\)$/.exec(current)
        if (!reference) return current

        const next = variables.get(reference[1]) ?? reference[2]
        if (next === undefined) return current
        current = next.trim()
    }

    return current
}

function convertSelector(selector: string, scope: string): string | null {
    const trimmed = selector.trim()
    if (!trimmed) return null

    let mapped = trimmed.replace(CODEMIRROR_BODY, `$1${FENCE}`)

    const lower = mapped.toLowerCase()
    if (CHROME.some((fragment) => lower.includes(fragment))) return null

    mapped = mapped
        .replace(/^(:root|html|body)\s*,?\s*/i, '')
        .replace(/\s+(:root|html|body)\s+/gi, ' ')

    for (const [pattern, replacement] of RENAME) mapped = mapped.replace(pattern, replacement)

    while (NESTED_FENCE.test(mapped)) mapped = mapped.replace(NESTED_FENCE, FENCE)

    if (FENCE_LINE.test(mapped)) return null

    mapped = mapped.split(FENCE).join('pre')

    if (FENCE_PSEUDO.test(mapped)) return null

    if (/(^|[\s>+~])code$/.test(mapped) && !/\bpre\b/.test(mapped)) {
        mapped = mapped.replace(/code$/, ':not(pre) > code')
    }

    mapped = mapped.replace(/#write\b/g, '&').replace(/\.markdown-body\b/g, '&')

    if (!mapped.trim()) return null

    if (mapped.includes('&')) return mapped.replace(/&/g, scope).trim()
    return `${scope} ${mapped.trim()}`
}

function isRootish(selectors: string[]): boolean {
    return selectors.every((one) => /^\s*(:root|html|body)\s*$/i.test(one))
}

export function convertTyporaTheme(source: string, scope: string): ConvertedTheme {
    let scheme: ConvertedTheme['scheme'] = 'unknown'
    let kept = 0
    let dropped = 0

    let root: postcss.Root
    try {
        root = postcss.parse(source)
    } catch {
        return { css: '', scheme, background: null, kept: 0, dropped: 0 }
    }

    const out: string[] = []
    const variables: string[] = []
    const byName = new Map<string, string>()
    let declaredBackground: string | null = null
    const keyframes = new Map<string, string>()
    let hasRootFont = false

    const walk = (nodes: ChildNode[]): void => {
        for (const node of nodes) {
            if (node.type === 'atrule') {
                if (DROPPED_AT_RULES.has(node.name.toLowerCase())) {
                    dropped += 1
                    continue
                }
                if (node.name.toLowerCase() === 'keyframes') {
                    keyframes.set(node.params.trim(), node.toString())
                    continue
                }
                if (node.nodes) walk(node.nodes)
                continue
            }

            if (node.type !== 'rule') continue
            const rule = node as Rule

            if (isRootish(rule.selectors)) {
                for (const child of rule.nodes ?? []) {
                    if (child.type !== 'decl') continue
                    if (child.prop === 'color-scheme') {
                        const value = child.value.trim().toLowerCase()
                        if (value === 'light' || value === 'dark') scheme = value
                        continue
                    }
                    const prop = child.prop.toLowerCase()

                    if (prop === 'background-color' || prop === 'background') {
                        declaredBackground ??= child.value.trim()
                    }

                    if (!prop.startsWith('--') && !ROOT_TEXT_PROPS.has(prop)) continue
                    if (prop === 'font-family') hasRootFont = true
                    if (prop.startsWith('--')) byName.set(prop, child.value.trim())
                    variables.push(`    ${child.prop}: ${child.value};`)
                }
                kept += 1
                continue
            }

            const selectors = rule.selectors
                .map((one) => convertSelector(one, scope))
                .filter((one): one is string => one !== null)

            if (selectors.length === 0) {
                dropped += 1
                continue
            }

            const isRoot = selectors.some((one) => one === scope)
            const declarations = (rule.nodes ?? [])
                .filter((child) => child.type === 'decl')
                .filter((child) => !(isRoot && ROOT_LAYOUT_PROPS.has(child.prop.toLowerCase())))
                .map((child) => `    ${child.toString()};`)

            if (declarations.length === 0) {
                dropped += 1
                continue
            }

            out.push(`${selectors.join(',\n')} {\n${declarations.join('\n')}\n}`)
            kept += 1
        }
    }

    walk(root.nodes)

    const palette = variables.length > 0 ? `${scope} {\n${variables.join('\n')}\n}` : ''

    const headings = hasRootFont
        ? `${scope} :is(h1, h2, h3, h4, h5, h6) {\n    font-family: inherit;\n}`
        : ''

    const taskList = out.some((rule) => rule.includes('task-list'))
        ? TASK_LIST_BASE.map(
              ([selector, declarations]) => `${scope} ${selector} {\n    ${declarations}\n}`
          ).join('\n\n')
        : ''

    const body = [palette, headings, taskList, ...out].filter(Boolean).join('\n\n')

    const used = [...keyframes]
        .filter(([name]) => new RegExp(`\\b${name.replace(/[^\w-]/g, '')}\\b`).test(body))
        .map(([, css]) => css)

    dropped += keyframes.size - used.length
    kept += used.length

    const fill = byName.has(BACKGROUND_VARIABLE)
        ? resolveVariable(byName.get(BACKGROUND_VARIABLE) as string, byName)
        : declaredBackground && resolveVariable(declaredBackground, byName)
    const channels = fill ? parseColour(fill) : null

    return {
        css: [body, ...used].filter(Boolean).join('\n\n'),
        scheme,
        background: channels && fill ? { color: fill, isDark: isDarkColour(channels) } : null,
        kept,
        dropped
    }
}
