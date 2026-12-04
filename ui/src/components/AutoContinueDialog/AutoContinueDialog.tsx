import { t } from '@shared/i18n'
import { useState } from 'react'
import {
    ActionIcon,
    Button,
    Group,
    Modal,
    NumberInput,
    ScrollArea,
    Stack,
    Switch,
    Text,
    TextInput
} from '@mantine/core'
import { IconPlus, IconTrash } from '@tabler/icons-react'
import {
    DEFAULT_AUTO_CONTINUE,
    generateAutoContinueWindows,
    type AutoContinueSettings
} from '@shared/settings'
import { usePreferences } from '@renderer/hooks/useSettings'
import type { IndexedSession } from '@renderer/hooks/useSessionIndex'
import { sessionLabel } from '@renderer/components/Sidebar/grouping'
import { ImportConfigMenu } from '@renderer/components/ImportConfigMenu'

function timeValue(seconds: number): string {
    const pad = (value: number): string => String(value).padStart(2, '0')
    const hours = Math.floor(seconds / 3600)
    const minutes = Math.floor((seconds % 3600) / 60)
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds % 60)}`
}

function parseTime(value: string): number | null {
    const parts = value.split(':').map(Number)
    if (parts.length < 2 || parts.some((one) => !Number.isFinite(one))) return null
    const [hours, minutes, seconds = 0] = parts
    return hours * 3600 + minutes * 60 + seconds
}

function normalise(windows: number[]): number[] {
    return [...new Set(windows.map((one) => Math.min(86_399, Math.max(0, Math.round(one)))))].sort(
        (left, right) => left - right
    )
}

export function AutoContinueDialog({
    sessionId,
    sessions,
    onClose
}: {
    sessionId: string
    sessions: IndexedSession[]
    onClose: () => void
}): React.JSX.Element {
    const { preferences, update } = usePreferences()
    const [draft, setDraft] = useState<AutoContinueSettings>(() =>
        structuredClone(preferences.sessionAutoContinue[sessionId] ?? DEFAULT_AUTO_CONTINUE)
    )
    const [windowHours, setWindowHours] = useState<number | string>(5)
    const [offsetSeconds, setOffsetSeconds] = useState<number | string>(0)

    const patch = (next: Partial<AutoContinueSettings>): void => {
        setDraft((current) => ({ ...current, ...next }))
    }

    const save = (): void => {
        update((current) => ({
            sessionAutoContinue: {
                ...current.sessionAutoContinue,
                [sessionId]: structuredClone(draft)
            }
        }))
        onClose()
    }

    const importable = sessions.flatMap((session) => {
        if (session.id === sessionId) return []
        const source = preferences.sessionAutoContinue[session.id]
        if (!source) return []
        return [
            {
                id: session.id,
                label: sessionLabel(session),
                detail: t('{0} windows · {1}', {
                    0: source.windows.length,
                    1: source.enabled ? t('on') : t('off')
                })
            }
        ]
    })

    const importFrom = (id: string): void => {
        const source = preferences.sessionAutoContinue[id]
        if (source) setDraft(structuredClone(source))
    }

    const setWindow = (index: number, seconds: number): void => {
        const windows = [...draft.windows]
        windows[index] = seconds
        patch({ windows: normalise(windows) })
    }

    const removeWindow = (index: number): void => {
        patch({ windows: draft.windows.filter((_, at) => at !== index) })
    }

    const addWindow = (): void => {
        patch({ windows: normalise([...draft.windows, 0]) })
    }

    const generate = (): void => {
        const hours = typeof windowHours === 'number' ? windowHours : Number(windowHours)
        const offset = typeof offsetSeconds === 'number' ? offsetSeconds : Number(offsetSeconds)
        const windows = generateAutoContinueWindows(hours, offset)
        if (windows.length > 0) patch({ windows })
    }

    return (
        <Modal
            opened
            onClose={onClose}
            title={t('Auto-continue after API limit')}
            centered
            size={520}
            radius="var(--shannon-radius)"
            portalProps={{ target: '#root' }}
            lockScroll={false}
        >
            <Stack gap="md">
                <Switch
                    checked={draft.enabled}
                    onChange={(event) => patch({ enabled: event.currentTarget.checked })}
                    label={t('Retry automatically')}
                    description={t(
                        'When a turn ends because the API limit was reached, send this message at the next time window.'
                    )}
                />

                <ImportConfigMenu items={importable} onImport={importFrom} />

                <TextInput
                    label={t('Message')}
                    description={t('Empty sends “continue”.')}
                    placeholder="continue"
                    value={draft.message}
                    onChange={(event) => patch({ message: event.currentTarget.value })}
                />

                <TextInput
                    label={t('Error pattern (regex)')}
                    description={
                        'Case-insensitive. Invalid patterns fall back to: ' +
                        DEFAULT_AUTO_CONTINUE.errorPattern
                    }
                    spellCheck={false}
                    value={draft.errorPattern}
                    onChange={(event) => patch({ errorPattern: event.currentTarget.value })}
                />

                <div>
                    <Text size="sm" fw={500}>
                        {t('Time windows')}
                    </Text>
                    <Text size="xs" c="dimmed">
                        {t('Local times of day. An empty list makes retries impossible.')}
                    </Text>

                    <ScrollArea h={200} mt={8} type="auto" offsetScrollbars>
                        <Stack gap={6} pr="xs">
                            {draft.windows.length === 0 ? (
                                <Text size="xs" c="dimmed" ta="center" py="md">
                                    {t(
                                        'No time windows. Auto-continue will not schedule anything.'
                                    )}
                                </Text>
                            ) : (
                                draft.windows.map((seconds, index) => (
                                    <Group key={`${seconds}-${index}`} gap="xs" wrap="nowrap">
                                        <TextInput
                                            type="time"
                                            step={1}
                                            value={timeValue(seconds)}
                                            aria-label={t('Time window {0}', { 0: index + 1 })}
                                            onChange={(event) => {
                                                const parsed = parseTime(event.currentTarget.value)
                                                if (parsed !== null) setWindow(index, parsed)
                                            }}
                                        />
                                        <ActionIcon
                                            variant="subtle"
                                            color="neutral"
                                            onClick={() => removeWindow(index)}
                                            aria-label={t('Remove time window {0}', {
                                                0: index + 1
                                            })}
                                        >
                                            <IconTrash size={15} stroke={1.6} />
                                        </ActionIcon>
                                    </Group>
                                ))
                            )}
                        </Stack>
                    </ScrollArea>

                    <Button
                        variant="subtle"
                        size="compact-sm"
                        leftSection={<IconPlus size={14} stroke={1.8} />}
                        onClick={addWindow}
                        mt={6}
                    >
                        {t('Add window')}
                    </Button>
                </div>

                <Group align="flex-end" gap="xs" wrap="nowrap">
                    <NumberInput
                        label={t('API window (hours)')}
                        min={1}
                        max={24}
                        allowDecimal={false}
                        value={windowHours}
                        onChange={setWindowHours}
                    />
                    <NumberInput
                        label={t('Offset (seconds)')}
                        min={0}
                        max={3599}
                        allowDecimal={false}
                        value={offsetSeconds}
                        onChange={setOffsetSeconds}
                    />
                    <Button
                        variant="default"
                        onClick={generate}
                        style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                    >
                        {t('Generate windows')}
                    </Button>
                </Group>

                <Group justify="flex-end">
                    <Button onClick={save}>{t('Done')}</Button>
                </Group>
            </Stack>
        </Modal>
    )
}
