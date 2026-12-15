import { t } from '@shared/i18n'
import { useEffect, useMemo, useState } from 'react'
import { Loader, Modal, ScrollArea, Switch, Text, TextInput } from '@mantine/core'
import type { ClaudeResolvedSettings, ClaudeSettingSource } from '@shared/claude-settings'
import { CLAUDE_SETTING_REFERENCE } from '@shared/claude-settings-reference'
import classes from './ClaudeSettingsDialog.module.css'

const SOURCE_LABELS: Record<ClaudeSettingSource, string> = {
    user: 'User',
    project: 'Project',
    local: 'Local',
    managed: 'Managed',
    flag: 'Flag'
}

const SCOPE_LABELS = {
    any: 'Any file',
    user: 'User or managed',
    managed: 'Managed only',
    global: 'Global config'
} as const

function valueText(value: unknown): string {
    if (typeof value === 'string') return value
    return JSON.stringify(value, null, 2) ?? String(value)
}

/** The settings a session in this folder runs with, and where each value came from. */
export function ClaudeSettingsDialog({
    cwd,
    onClose
}: {
    cwd: string | null
    onClose: () => void
}): React.JSX.Element {
    const [resolved, setResolved] = useState<ClaudeResolvedSettings | null>(null)
    const [failed, setFailed] = useState(false)
    const [query, setQuery] = useState('')
    const [onlySet, setOnlySet] = useState(false)

    useEffect(() => {
        let isCurrent = true

        void window.api.claudeSettings
            .resolve(cwd)
            .then((found) => {
                if (isCurrent) setResolved(found)
            })
            .catch(() => {
                if (isCurrent) setFailed(true)
            })

        return () => {
            isCurrent = false
        }
    }, [cwd])

    const effective = resolved?.effective ?? {}

    const rows = useMemo(() => {
        const search = query.trim().toLowerCase()

        return CLAUDE_SETTING_REFERENCE.filter((entry) => {
            if (onlySet && !(entry.key in effective)) return false
            if (!search) return true
            return (
                entry.key.toLowerCase().includes(search) ||
                entry.description.toLowerCase().includes(search)
            )
        })
    }, [query, onlySet, effective])

    const known = new Set(CLAUDE_SETTING_REFERENCE.map((entry) => entry.key))
    const unknown = Object.keys(effective).filter((key) => !known.has(key))

    return (
        <Modal.Root
            opened
            onClose={onClose}
            centered
            size={860}
            radius="var(--shannon-radius)"
            portalProps={{ target: '#root' }}
            lockScroll={false}
            classNames={{
                title: classes.title,
                content: classes.content,
                body: classes.body
            }}
        >
            <Modal.Overlay />
            <Modal.Content>
                <Modal.Header>
                    <Modal.Title>{t('Claude Code settings')}</Modal.Title>
                    <Modal.CloseButton />
                </Modal.Header>
                <Modal.Body>
                    <Text className={classes.cwd} title={cwd ?? undefined}>
                        {t('Working directory')}: {cwd ?? t('Unknown')}
                    </Text>

                    {resolved && (
                        <div className={classes.sources}>
                            {resolved.sources.length === 0 ? (
                                <Text className={classes.source}>{t('No settings file')}</Text>
                            ) : (
                                resolved.sources.map((source, at) => (
                                    <Text key={at} className={classes.source}>
                                        <span className={classes.sourceName}>
                                            {SOURCE_LABELS[source.source]}
                                        </span>
                                        {source.path ?? t('Built in')}
                                    </Text>
                                ))
                            )}
                            {resolved.machinePolicy && (
                                <Text className={classes.source}>
                                    <span className={classes.sourceName}>
                                        {t('Managed policy')}
                                    </span>
                                    {resolved.machinePolicy.didNotLoad === false
                                        ? t('None on this machine')
                                        : resolved.machinePolicy.didNotLoad.join(', ')}
                                </Text>
                            )}
                        </div>
                    )}

                    <div className={classes.controls}>
                        <TextInput
                            className={classes.search}
                            size="xs"
                            value={query}
                            placeholder={t('Search keys')}
                            onChange={(event) => setQuery(event.currentTarget.value)}
                            aria-label={t('Search keys')}
                        />
                        <Switch
                            size="xs"
                            checked={onlySet}
                            onChange={(event) => setOnlySet(event.currentTarget.checked)}
                            label={t('Only keys that are set')}
                        />
                    </div>

                    {failed && <Text c="red">{t('The settings could not be read.')}</Text>}

                    {!resolved && !failed && <Loader size="sm" />}

                    {resolved && (
                        <ScrollArea className={classes.list} type="auto">
                            {rows.length === 0 && (
                                <Text className={classes.empty}>{t('No key matches.')}</Text>
                            )}

                            {rows.map((entry) => {
                                const isSet = entry.key in effective
                                const provenance = resolved.provenance[entry.key]

                                return (
                                    <div key={entry.key} className={classes.row}>
                                        <div className={classes.head}>
                                            <Text className={classes.key}>{entry.key}</Text>
                                            <Text className={classes.topic}>{entry.topic}</Text>
                                        </div>

                                        <Text className={classes.description}>
                                            {entry.description}
                                        </Text>

                                        <div className={classes.meta}>
                                            <span className={classes.badge}>
                                                {SCOPE_LABELS[entry.scope]}
                                            </span>
                                            {provenance && (
                                                <span className={classes.badge} data-source>
                                                    {SOURCE_LABELS[provenance.source]}
                                                </span>
                                            )}
                                        </div>

                                        <pre className={classes.value} data-default={!isSet}>
                                            {isSet ? valueText(effective[entry.key]) : entry.def}
                                        </pre>
                                    </div>
                                )
                            })}

                            {unknown.map((key) => (
                                <div key={key} className={classes.row}>
                                    <div className={classes.head}>
                                        <Text className={classes.key}>{key}</Text>
                                        <Text className={classes.topic}>
                                            {t('Not in the reference')}
                                        </Text>
                                    </div>
                                    <pre className={classes.value}>{valueText(effective[key])}</pre>
                                </div>
                            ))}
                        </ScrollArea>
                    )}
                </Modal.Body>
            </Modal.Content>
        </Modal.Root>
    )
}
