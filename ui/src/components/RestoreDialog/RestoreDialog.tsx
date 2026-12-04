import { t } from '@shared/i18n'
import { useState } from 'react'
import { Button, Checkbox, Group, Modal, ScrollArea, Stack, Text } from '@mantine/core'
import { sessionLabel } from '@renderer/components/Sidebar/grouping'
import type { IndexedSession } from '@renderer/hooks/useSessionIndex'
import classes from './RestoreDialog.module.css'

export function RestoreDialog({
    sessions,
    onRestore,
    onDismiss,
    onAlways
}: {
    sessions: IndexedSession[]
    onRestore: (chosen: IndexedSession[]) => void
    onDismiss: () => void
    onAlways: () => void
}): React.JSX.Element {
    const [chosen, setChosen] = useState(() => new Set(sessions.map((one) => one.id)))
    const [always, setAlways] = useState(false)

    const toggle = (id: string): void =>
        setChosen((current) => {
            const next = new Set(current)
            if (!next.delete(id)) next.add(id)
            return next
        })

    const confirm = (): void => {
        if (always) onAlways()
        onRestore(sessions.filter((one) => chosen.has(one.id)))
    }

    const count = chosen.size

    return (
        <Modal
            opened
            onClose={onDismiss}
            title={t('Start where you left off')}
            centered
            radius="var(--shannon-radius)"
            trapFocus
            portalProps={{ target: '#root' }}
            lockScroll={false}
            classNames={{ title: classes.title, content: classes.content }}
        >
            <Stack gap="md">
                <Text className={classes.body}>
                    {sessions.length === 1
                        ? t('This conversation had Claude Code running when Shannon closed.')
                        : t('{0} conversations had Claude Code running when Shannon closed.', {
                              0: sessions.length
                          })}
                </Text>

                <ScrollArea.Autosize mah={240} type="auto">
                    <Stack gap={2} className={classes.list}>
                        {sessions.map((one) => (
                            <Checkbox
                                key={one.id}
                                size="xs"
                                radius={4}
                                checked={chosen.has(one.id)}
                                onChange={() => toggle(one.id)}
                                label={sessionLabel(one)}
                                classNames={{
                                    body: classes.row,
                                    labelWrapper: classes.rowWrapper,
                                    label: classes.rowLabel
                                }}
                            />
                        ))}
                    </Stack>
                </ScrollArea.Autosize>

                <Checkbox
                    size="xs"
                    radius={4}
                    label={t('Always start all without asking')}
                    checked={always}
                    onChange={(event) => setAlways(event.currentTarget.checked)}
                    classNames={{ label: classes.alwaysLabel }}
                />

                <Group justify="flex-end" gap="xs">
                    <Button variant="subtle" className={classes.notNow} onClick={onDismiss}>
                        {t('Not now')}
                    </Button>
                    <Button onClick={confirm} disabled={count === 0} data-autofocus>
                        {t('Start')}
                    </Button>
                </Group>
            </Stack>
        </Modal>
    )
}
