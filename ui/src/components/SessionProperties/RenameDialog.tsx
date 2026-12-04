import { t } from '@shared/i18n'
import { useState } from 'react'
import { Button, Group, Modal, Text, TextInput } from '@mantine/core'
import type { IndexedSession } from '@renderer/hooks/useSessionIndex'
import { renameSession } from '@renderer/lib/api'
import classes from './SessionProperties.module.css'

export function RenameDialog({
    session,
    onClose
}: {
    session: IndexedSession
    onClose: () => void
}): React.JSX.Element {
    const [value, setValue] = useState(session.customTitle ?? '')
    const [isSaving, setIsSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const save = (): void => {
        setIsSaving(true)
        setError(null)
        void renameSession(session.id, session.cwd, value)
            .then(onClose)
            .catch((cause: unknown) => {
                setError(String(cause))
                setIsSaving(false)
            })
    }

    return (
        <Modal
            opened
            onClose={onClose}
            title={t('Rename session')}
            centered
            size={440}
            radius="var(--shannon-radius)"
            portalProps={{ target: '#root' }}
            lockScroll={false}
            classNames={{ title: classes.title, content: classes.content, body: classes.body }}
        >
            <TextInput
                data-autofocus
                label={t('Your name for it')}
                placeholder={session.title ?? t('Untitled session')}
                value={value}
                maxLength={200}
                onChange={(event) => setValue(event.currentTarget.value)}
                onKeyDown={(event) => {
                    if (event.key !== 'Enter') return
                    event.preventDefault()
                    if (!isSaving) save()
                }}
            />

            <Text className={classes.note}>
                {t(
                    'Shown in the list instead of the name Claude generated, which keeps changing as the work moves.'
                )}
            </Text>

            {error && (
                <Text className={classes.note}>
                    {t('Could not rename it.')} {error}
                </Text>
            )}

            <Group justify="flex-end" gap={8} mt={14}>
                <Button variant="default" size="xs" radius="xl" onClick={onClose}>
                    {t('Cancel')}
                </Button>
                <Button
                    size="xs"
                    radius="xl"
                    color="neutral"
                    loading={isSaving}
                    disabled={!value.trim() || value.trim() === (session.customTitle ?? '').trim()}
                    onClick={save}
                >
                    {t('Rename')}
                </Button>
            </Group>
        </Modal>
    )
}
