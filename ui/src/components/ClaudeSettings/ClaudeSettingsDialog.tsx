import { t } from '@shared/i18n'
import { useEffect, useMemo, useState } from 'react'
import { Loader, Modal, ScrollArea, Text, TextInput } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { MOBILE_MEDIA_QUERY } from '@renderer/lib/mobile'
import type { ClaudeResolvedSettings, ClaudeSettingSource } from '@shared/claude-settings'
import classes from './ClaudeSettingsDialog.module.css'
import { SettingValue } from './SettingValue'

const SOURCE_LABELS: Record<ClaudeSettingSource, string> = {
    user: 'User',
    project: 'Project',
    local: 'Local',
    managed: 'Managed',
    flag: 'Flag'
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
    const isMobile = useMediaQuery(MOBILE_MEDIA_QUERY)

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

    // Only what Claude Code itself resolved: the keys a settings file may hold change with its version.
    const keys = useMemo(() => {
        const search = query.trim().toLowerCase()
        return Object.keys(resolved?.effective ?? {})
            .filter((key) => key.toLowerCase().includes(search))
            .sort((a, b) => a.localeCompare(b))
    }, [query, resolved])

    return (
        <Modal.Root
            opened
            onClose={onClose}
            centered
            size={860}
            fullScreen={isMobile}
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
                    </div>

                    {failed && <Text c="red">{t('The settings could not be read.')}</Text>}

                    {!resolved && !failed && <Loader size="sm" />}

                    {resolved && (
                        <ScrollArea className={classes.list} type="auto" scrollbars="xy">
                            {keys.length === 0 && (
                                <Text className={classes.empty}>{t('No key matches.')}</Text>
                            )}

                            {keys.map((key) => {
                                const provenance = resolved.provenance[key]

                                return (
                                    <div key={key} className={classes.row}>
                                        <div className={classes.head}>
                                            <Text className={classes.key}>{key}</Text>
                                            {provenance && (
                                                <span className={classes.badge}>
                                                    {SOURCE_LABELS[provenance.source]}
                                                </span>
                                            )}
                                        </div>
                                        <div className={classes.value}>
                                            <SettingValue value={resolved.effective[key]} />
                                        </div>
                                    </div>
                                )
                            })}
                        </ScrollArea>
                    )}
                </Modal.Body>
            </Modal.Content>
        </Modal.Root>
    )
}
