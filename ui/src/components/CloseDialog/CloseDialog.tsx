import { t } from '@shared/i18n'
import { useEffect, useRef, useState } from 'react'
import { Button, Checkbox, Group, Modal, Stack, Text } from '@mantine/core'
import type { CloseAnswer } from '@shared/window-controls'
import classes from './CloseDialog.module.css'

export function CloseDialog(): React.JSX.Element {
    const [isOpen, setIsOpen] = useState(false)
    const [remember, setRemember] = useState(false)

    useEffect(() => window.api.window.onAskClose(() => setIsOpen(true)), [])

    const pending = useRef<CloseAnswer | null>(null)

    const answer = (action: CloseAnswer['action']): void => {
        pending.current = { action, remember }
        setIsOpen(false)
        setRemember(false)
    }

    const sendPending = (): void => {
        const reply = pending.current
        if (!reply) return
        pending.current = null
        window.api.window.answerClose(reply)
    }

    return (
        <Modal
            opened={isOpen}
            onClose={() => answer('cancel')}
            onExitTransitionEnd={sendPending}
            title={t('Close Shannon')}
            centered
            radius="var(--shannon-radius)"
            portalProps={{ target: '#root' }}
            lockScroll={false}
            classNames={{ title: classes.title, content: classes.content }}
        >
            <Stack gap="lg">
                <Text className={classes.body}>{t('Quitting ends every running session.')}</Text>

                <Checkbox
                    size="xs"
                    radius={4}
                    label={t('Always do this')}
                    checked={remember}
                    onChange={(event) => setRemember(event.currentTarget.checked)}
                    classNames={{ label: classes.rememberLabel }}
                />

                <Group justify="flex-end" gap="xs">
                    <Button
                        className={classes.quit}
                        variant="subtle"
                        onClick={() => answer('quit')}
                    >
                        {t('Quit Shannon')}
                    </Button>
                    <Button onClick={() => answer('tray')}>{t('Minimise to tray')}</Button>
                </Group>
            </Stack>
        </Modal>
    )
}
