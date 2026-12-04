import type { ModelChoice } from '@shared/session-events'


function withoutContextSuffix(id: string): string {
    return id.replace(/\[[^\]]*\]$/, '')
}

export function launchableModel(
    models: ModelChoice[],
    model: string | null | undefined
): string | undefined {
    if (!model) return undefined
    const offered = models.some((known) => known.value === model || known.resolvedModel === model)
    return offered ? model : undefined
}

export function displayModel(
    models: ModelChoice[],
    recorded: string | null | undefined
): string | null {
    if (!recorded) return null
    if (launchableModel(models, recorded) !== undefined) return recorded

    const base = withoutContextSuffix(recorded)
    const sameBase = models.filter((known) => withoutContextSuffix(known.value) === base)
    if (sameBase.length === 1) return sameBase[0].value

    return models.find((known) => known.value === 'default')?.resolvedModel ?? recorded
}
