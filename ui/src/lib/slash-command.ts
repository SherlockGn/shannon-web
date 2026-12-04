
export interface CommandUse {
    name: string
    args: string
}

export function commandQuery(draft: string): string | null {
    if (!draft.startsWith('/')) return null

    const typed = draft.slice(1)
    return /\s/.test(typed) ? null : typed
}

export function parseCommandUse(text: string): CommandUse | null {
    const match = /^\/([A-Za-z0-9][\w:.-]*)(?:\s+([\s\S]*))?$/.exec(text.trim())
    if (!match) return null

    return { name: match[1], args: (match[2] ?? '').trim() }
}
