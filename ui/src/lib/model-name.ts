export function humaniseModelId(id: string): string {
    const withoutDate = id.replace(/@\d+$/, '')

    const context = /\[(\d+)m\]$/i.exec(withoutDate)
    const bare = withoutDate.replace(/\[[^\]]*\]$/, '').replace(/^claude-/, '')

    const words = bare.split('-').filter(Boolean)
    if (words.length === 0) return id

    const named = words.filter((word) => !/^\d+$/.test(word))
    const version = words.filter((word) => /^\d+$/.test(word))

    const label = [
        named.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' '),
        version.join('.')
    ]
        .filter(Boolean)
        .join(' ')

    return context ? `${label} (${context[1]}M context)` : label
}
