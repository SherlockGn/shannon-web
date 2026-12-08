import { t } from '@shared/i18n'
import { useEffect, useMemo, useState } from 'react'
import {
    ActionIcon,
    Anchor,
    Button,
    Group,
    Loader,
    ScrollArea,
    SegmentedControl,
    Select,
    Text,
    Tooltip
} from '@mantine/core'
import { IconX } from '@tabler/icons-react'
import type { PluginInfo } from '@shared/plugins'
import type { PluginSettings } from '@shared/settings'
import type { IndexedSession } from '@renderer/hooks/useSessionIndex'
import { usePreferences, useSettings } from '@renderer/hooks/useSettings'
import { sessionLabel } from '@renderer/components/Sidebar/grouping'
import { pluginPageUrl } from '@renderer/lib/web-bridge'
import { PluginConfigFields } from './PluginConfigFields'
import { pickPatch, pickedSessions } from './picks'
import { usePluginList } from './usePluginList'
import classes from './PluginsPage.module.css'

const NOT_SET: PluginSettings = { appliesTo: 'picked', config: {} }

export function PluginsPage({ sessions }: { sessions: IndexedSession[] }): React.JSX.Element {
    const { list, failure } = usePluginList()
    const [running, setRunning] = useState<string[]>([])
    const [busy, setBusy] = useState<string | null>(null)
    const [actionFailure, setActionFailure] = useState<string | null>(null)
    const [isReloading, setIsReloading] = useState(false)
    const [reloaded, setReloaded] = useState<string | null>(null)

    // Sessions load plugins when they start; this applies an install or update to running ones.
    const reloadSessions = async (): Promise<void> => {
        setIsReloading(true)
        setReloaded(null)
        try {
            const result = await window.api.plugins.reloadSessions()
            const parts = [
                result.reloaded > 0 && t('Reloaded in {0} sessions.', { 0: result.reloaded }),
                result.busy > 0 &&
                    t('Skipped {0} busy sessions; reload again when their turn ends.', {
                        0: result.busy
                    }),
                result.failed > 0 && t('Failed in {0} sessions.', { 0: result.failed })
            ].filter((part): part is string => typeof part === 'string')
            setReloaded(parts.length > 0 ? parts.join(' ') : t('No running sessions to reload.'))
        } catch (error) {
            setReloaded(error instanceof Error ? error.message : String(error))
        } finally {
            setIsReloading(false)
        }
    }

    // Read again with the list, which every install and enable reloads.
    useEffect(() => {
        window.api.plugins
            .runningSessions()
            .then(setRunning)
            .catch(() => setRunning([]))
    }, [list])

    const labels = useMemo(
        () => new Map(sessions.map((session) => [session.id, sessionLabel(session)])),
        [sessions]
    )

    const act = async (name: string, action: () => Promise<void>): Promise<void> => {
        setBusy(name)
        setActionFailure(null)
        try {
            await action()
        } catch (error) {
            setActionFailure(error instanceof Error ? error.message : String(error))
        } finally {
            setBusy(null)
        }
    }

    if (!list) {
        return (
            <div className={classes.state}>
                {failure ? (
                    <Text className={classes.failure}>{failure}</Text>
                ) : (
                    <Loader size="sm" />
                )}
            </div>
        )
    }

    return (
        <ScrollArea className={classes.viewport} type="hover" scrollbarSize={8}>
            <div className={classes.column}>
                <Group justify="space-between" align="center" wrap="nowrap">
                    <Text component="h1" className={classes.heading}>
                        {t('Plugins')}
                    </Text>
                    <Button
                        size="xs"
                        variant="default"
                        loading={isReloading}
                        onClick={() => void reloadSessions()}
                    >
                        {t('Reload plugins in running sessions')}
                    </Button>
                </Group>
                {reloaded && <Text className={classes.notice}>{reloaded}</Text>}
                <Text className={classes.lede}>
                    {list.isManaged
                        ? t('Managed mode: {0}.', { 0: list.modeReason })
                        : t('User mode: {0}.', { 0: list.modeReason })}
                </Text>

                {list.blocked && <Text className={classes.notice}>{list.blocked}</Text>}
                {list.error && <Text className={classes.failure}>{list.error}</Text>}
                {actionFailure && <Text className={classes.failure}>{actionFailure}</Text>}

                {list.plugins.length === 0 ? (
                    <Text className={classes.empty}>{t('No bundled plugins.')}</Text>
                ) : (
                    <div className={classes.list}>
                        {list.plugins.map((plugin) => (
                            <PluginCard
                                key={plugin.name}
                                plugin={plugin}
                                blocked={list.blocked}
                                isBusy={busy === plugin.name}
                                running={running}
                                labels={labels}
                                onAct={(action) => void act(plugin.name, action)}
                            />
                        ))}
                    </div>
                )}
            </div>
        </ScrollArea>
    )
}

function PluginCard({
    plugin,
    blocked,
    isBusy,
    running,
    labels,
    onAct
}: {
    plugin: PluginInfo
    blocked: string | null
    isBusy: boolean
    running: string[]
    labels: Map<string, string>
    onAct: (action: () => Promise<void>) => void
}): React.JSX.Element {
    const { settings, update: updateSettings } = useSettings()
    const { preferences, update: updatePreferences } = usePreferences()
    const saved = settings.sessions.plugins[plugin.name] ?? NOT_SET
    // Where it runs and its options, edited together and stored by Save.
    const [draft, setDraft] = useState<PluginSettings>(saved)

    // A change saved elsewhere, such as in a session's Plugins dialog, replaces the draft.
    const [lastSaved, setLastSaved] = useState(saved)
    if (lastSaved !== saved) {
        setLastSaved(saved)
        setDraft(saved)
    }

    const installed = plugin.installedHash !== null
    const outdated = plugin.outdated
    const picked = pickedSessions(preferences, plugin.name)
    const addable = running.filter((id) => !picked.includes(id))
    const hasOptions = Object.keys(plugin.config).length > 0
    const isEdited = JSON.stringify(draft) !== JSON.stringify(saved)

    const save = (): void => {
        updateSettings((current) => ({
            sessions: { plugins: { ...current.sessions.plugins, [plugin.name]: draft } }
        }))
    }

    const guarded = (
        label: string,
        onClick: () => Promise<void>,
        variant = 'default'
    ): React.JSX.Element => (
        <Tooltip label={blocked} disabled={!blocked} multiline w={280}>
            <span>
                <Button
                    size="xs"
                    variant={variant}
                    disabled={blocked !== null || isBusy}
                    onClick={() => onAct(onClick)}
                >
                    {label}
                </Button>
            </span>
        </Tooltip>
    )

    return (
        <section className={classes.card}>
            <Group justify="space-between" align="flex-start" wrap="nowrap">
                <div className={classes.identity}>
                    <Text component="h2" className={classes.name}>
                        {plugin.displayName}
                    </Text>
                    <Text className={classes.description}>{plugin.description}</Text>
                    <Text className={classes.facts}>
                        {plugin.name}
                        {' · '}
                        {t('Bundled {0}', { 0: plugin.bundledHash })}
                        {' · '}
                        {installed
                            ? t('Installed {0}', { 0: plugin.installedHash ?? '' })
                            : t('Not installed')}
                        {installed && ' · '}
                        {installed &&
                            (plugin.enabled
                                ? t('Enabled in Claude Code')
                                : t('Disabled in Claude Code'))}
                    </Text>
                </div>
                {plugin.hasPage && (
                    <Anchor
                        href={pluginPageUrl(plugin.name)}
                        target="_blank"
                        rel="noreferrer"
                        size="sm"
                        className={classes.pageLink}
                    >
                        {t('Open page')}
                    </Anchor>
                )}
            </Group>

            <Group gap="xs">
                {isBusy && <Loader size="xs" />}
                {(!installed || outdated) &&
                    guarded(
                        installed ? t('Update') : t('Install'),
                        () => window.api.plugins.install(plugin.name),
                        'filled'
                    )}
                {installed &&
                    guarded(t('Uninstall'), () => window.api.plugins.uninstall(plugin.name))}
                {installed &&
                    (plugin.enabled
                        ? guarded(t('Disable'), () =>
                              window.api.plugins.setEnabled(plugin.name, false)
                          )
                        : guarded(t('Enable'), () =>
                              window.api.plugins.setEnabled(plugin.name, true)
                          ))}
            </Group>

            <div className={classes.block}>
                <Text className={classes.label}>{t('Runs in')}</Text>
                <SegmentedControl
                    size="xs"
                    value={draft.appliesTo}
                    data={[
                        { value: 'picked', label: t('Picked sessions') },
                        { value: 'all', label: t('All sessions') }
                    ]}
                    onChange={(value) =>
                        setDraft({ ...draft, appliesTo: value === 'all' ? 'all' : 'picked' })
                    }
                />

                {draft.appliesTo === 'picked' && (
                    <>
                        {picked.length === 0 ? (
                            <Text className={classes.empty}>
                                {t(
                                    'No session picked it, so it runs nowhere. Pick it here or with Plugins… in a session’s menu.'
                                )}
                            </Text>
                        ) : (
                            <div className={classes.sessions}>
                                {picked.map((id) => (
                                    <Group
                                        key={id}
                                        gap="xs"
                                        wrap="nowrap"
                                        className={classes.sessionRow}
                                    >
                                        <Text className={classes.sessionName} title={id}>
                                            {labels.get(id) ?? id.slice(0, 8)}
                                        </Text>
                                        {running.includes(id) && (
                                            <Text className={classes.running}>{t('Running')}</Text>
                                        )}
                                        <ActionIcon
                                            variant="subtle"
                                            color="neutral"
                                            size="sm"
                                            aria-label={t('Remove')}
                                            onClick={() =>
                                                updatePreferences((current) =>
                                                    pickPatch(current, id, plugin.name, false)
                                                )
                                            }
                                        >
                                            <IconX size={14} />
                                        </ActionIcon>
                                    </Group>
                                ))}
                            </div>
                        )}
                        {addable.length > 0 && (
                            <Select
                                size="xs"
                                placeholder={t('Add a running session')}
                                value={null}
                                data={addable.map((id) => ({
                                    value: id,
                                    label: labels.get(id) ?? id.slice(0, 8)
                                }))}
                                onChange={(id) => {
                                    if (id)
                                        updatePreferences((current) =>
                                            pickPatch(current, id, plugin.name, true)
                                        )
                                }}
                            />
                        )}
                    </>
                )}
            </div>

            {hasOptions && (
                <div className={classes.block}>
                    <Text className={classes.label}>{t('For all sessions')}</Text>
                    <PluginConfigFields
                        fields={plugin.config}
                        values={draft.config}
                        onChange={(config) => setDraft({ ...draft, config })}
                    />
                </div>
            )}

            <Group justify="flex-end">
                <Button size="xs" disabled={!isEdited} onClick={save}>
                    {t('Save')}
                </Button>
            </Group>
        </section>
    )
}
