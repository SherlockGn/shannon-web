import { t } from '@shared/i18n'
import type { PermissionUpdate, PermissionUpdateDestination } from '@anthropic-ai/claude-agent-sdk'
import type { PermissionChoice } from '@shared/session-events'


const DESTINATIONS: Record<PermissionUpdateDestination, Parameters<typeof t>[0]> = {
    session: 'For the rest of this session.',
    localSettings: "Saved to this project's .claude/settings.local.json.",
    projectSettings: "Saved to this project's .claude/settings.json, which is shared.",
    userSettings: 'Saved to your settings, for every project.',
    cliArg: 'For this session only.'
}

function ruleNames(suggestion: PermissionUpdate): string {
    if (suggestion.type !== 'addRules' || suggestion.behavior !== 'allow') return ''
    return suggestion.rules
        .map((rule) => (rule.ruleContent ? `${rule.toolName}(${rule.ruleContent})` : rule.toolName))
        .join(', ')
}

function describeSuggestion(suggestion: PermissionUpdate): Omit<PermissionChoice, 'id'> | null {
    const where = t(DESTINATIONS[suggestion.destination])

    switch (suggestion.type) {
        case 'addRules': {
            const rules = ruleNames(suggestion)
            if (!rules) return null
            return {
                label: t('Always allow {rules}', { rules }),
                description: where,
                isPersistent: true
            }
        }

        case 'addDirectories': {
            if (suggestion.directories.length === 0) return null
            return {
                label: t('Allow anything in {directories}', {
                    directories: suggestion.directories.join(', ')
                }),
                description: where,
                isPersistent: true
            }
        }

        case 'setMode':
            return {
                label:
                    suggestion.mode === 'acceptEdits'
                        ? t('Accept all file edits without asking')
                        : t('Switch to {mode} mode', { mode: suggestion.mode }),
                description: where,
                isPersistent: true
            }

        default:
            return null
    }
}

function forThisSession(suggestion: PermissionUpdate): PermissionUpdate | null {
    if (suggestion.type !== 'addRules' || suggestion.behavior !== 'allow') return null
    if (suggestion.destination === 'session') return null
    return { ...suggestion, destination: 'session' }
}

function everyCallThisSession(toolName: string): PermissionUpdate {
    return {
        type: 'addRules',
        behavior: 'allow',
        destination: 'session',
        rules: [{ toolName }]
    }
}

export function buildChoices(suggestions: PermissionUpdate[] | undefined): PermissionChoice[] {
    const offered = suggestions ?? []

    const sessionScoped = offered.flatMap((suggestion, index) => {
        const twin = forThisSession(suggestion)
        const rules = twin ? ruleNames(twin) : ''
        return rules
            ? [
                  {
                      id: `session-${index}`,
                      label: t('Allow in this session'),
                      isPersistent: true
                  }
              ]
            : []
    })

    const persistent = offered.flatMap((suggestion, index) => {
        const described = describeSuggestion(suggestion)
        return described ? [{ id: `suggestion-${index}`, ...described }] : []
    })

    return [
        { id: 'allow', label: t('Allow once') },
        ...(sessionScoped.length > 0
            ? sessionScoped
            : [
                  {
                      id: 'session-tool',
                      label: t('Allow in this session'),
                      isPersistent: true
                  }
              ]),
        ...persistent,
        { id: 'deny', label: t('Deny'), isDeny: true }
    ]
}

export function updateFor(
    choiceId: string,
    suggestions: PermissionUpdate[],
    toolName: string
): PermissionUpdate | null {
    if (choiceId === 'session-tool') return everyCallThisSession(toolName)

    const session = /^session-(\d+)$/.exec(choiceId)
    if (session) {
        const suggestion = suggestions[Number(session[1])]
        return suggestion ? forThisSession(suggestion) : null
    }

    const match = /^suggestion-(\d+)$/.exec(choiceId)
    if (!match) return null
    return suggestions[Number(match[1])] ?? null
}
