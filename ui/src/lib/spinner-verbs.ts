import verbs from '../../resources/spinner-verbs.json'

export const SPINNER_VERBS: readonly string[] = verbs

export const VERB_INTERVAL_MS = 60_000

const IRREGULAR: Record<string, string> = {
    Doing: 'Did',
    Thinking: 'Thought',
    Spinning: 'Spun'
}

export function pastTense(verb: string): string {
    const known = IRREGULAR[verb]
    if (known) return known

    if (!verb.endsWith('ing')) return verb
    const stem = verb.slice(0, -3)

    if (stem.endsWith('e')) return `${stem}d`
    if (/[^aeiou]y$/.test(stem)) return `${stem.slice(0, -1)}ied`
    return `${stem}ed`
}

export function verbFor(turnStartedAt: number, now: number): string {
    const minutes = Math.max(0, Math.floor((now - turnStartedAt) / VERB_INTERVAL_MS))
    const seed = Math.abs(Math.floor(turnStartedAt / VERB_INTERVAL_MS))

    return SPINNER_VERBS[(seed + minutes) % SPINNER_VERBS.length]
}
