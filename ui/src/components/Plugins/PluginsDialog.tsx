import { t } from '@shared/i18n'
import { useState } from 'react'
import { Button, Group, Loader, Modal, Stack, Switch, Text } from '@mantine/core'
import type { PluginSettings } from '@shared/settings'
import { usePreferences, useSettings } from '@renderer/hooks/useSettings'
import { PluginConfigFields, type PluginConfigValues } from './PluginConfigFields'
import { pickPatch } from './picks'
import { usePluginList } from './usePluginList'

const NOT_SET: PluginSettings = { appliesTo: 'picked', config: {} }

/**
 * One session's plugins: whether each runs in this session, and its options, which are the
 * same for every session — the pattern auto-continue uses.
 */
export function PluginsDialog({
    sessionId,
    onClose
}: {
    sessionId: string
    onClose: () => void
}): React.JSX.Element {
    const { list } = usePluginList()
    const { preferences, update: updatePreferences } = usePreferences()
    const { settings, update: updateSettings } = useSettings()
    const [picked, setPicked] = useState<string[]>(
        () => preferences.sessionPlugins[sessionId] ?? []
    )
    const [configs, setConfigs] = useState<Record<string, PluginConfigValues>>(() =>
        Object.fromEntries(
            Object.entries(settings.sessions.plugins).map(([name, saved]) => [name, saved.config])
        )
    )

    const save = (): void => {
        updatePreferences((current) => {
            let next = current
            for (const plugin of list?.plugins ?? []) {
                next = {
                    ...next,
                    ...pickPatch(next, sessionId, plugin.name, picked.includes(plugin.name))
                }
            }
            return { sessionPlugins: next.sessionPlugins }
        })
        updateSettings((current) => ({
            sessions: {
                plugins: Object.fromEntries(
                    (list?.plugins ?? []).map((plugin) => {
                        const saved = current.sessions.plugins[plugin.name] ?? NOT_SET
                        return [
                            plugin.name,
                            { ...saved, config: configs[plugin.name] ?? saved.config }
                        ]
                    })
                )
            }
        }))
        onClose()
    }

    return (
        <Modal
            opened
            onClose={onClose}
            title={t('Plugins')}
            centered
            size={520}
            radius="var(--shannon-radius)"
            portalProps={{ target: '#root' }}
            lockScroll={false}
        >
            {!list ? (
                <Loader size="sm" />
            ) : (
                <Stack gap="lg">
                    {list.plugins.length === 0 && <Text size="sm">{t('No bundled plugins.')}</Text>}

                    {list.plugins.map((plugin) => {
                        const everywhere =
                            settings.sessions.plugins[plugin.name]?.appliesTo === 'all'
                        return (
                            <Stack key={plugin.name} gap="sm">
                                <Switch
                                    checked={everywhere || picked.includes(plugin.name)}
                                    disabled={everywhere}
                                    onChange={(event) => {
                                        const on = event.currentTarget.checked
                                        setPicked((current) =>
                                            on
                                                ? [
                                                      ...current.filter(
                                                          (name) => name !== plugin.name
                                                      ),
                                                      plugin.name
                                                  ]
                                                : current.filter((name) => name !== plugin.name)
                                        )
                                    }}
                                    label={plugin.displayName}
                                    description={
                                        everywhere
                                            ? t(
                                                  'Runs in every session. Change that on the Plugins page.'
                                              )
                                            : plugin.installedHash === null
                                              ? t(
                                                    'Not installed in Claude Code, so it does not run yet.'
                                                )
                                              : plugin.description
                                    }
                                />

                                {Object.keys(plugin.config).length > 0 && (
                                    <>
                                        <Text size="sm" fw={500}>
                                            {t('For all sessions')}
                                        </Text>
                                        <PluginConfigFields
                                            fields={plugin.config}
                                            values={configs[plugin.name] ?? {}}
                                            onChange={(next) =>
                                                setConfigs((current) => ({
                                                    ...current,
                                                    [plugin.name]: next
                                                }))
                                            }
                                        />
                                    </>
                                )}
                            </Stack>
                        )
                    })}

                    <Group justify="flex-end">
                        <Button onClick={save}>{t('Done')}</Button>
                    </Group>
                </Stack>
            )}
        </Modal>
    )
}
