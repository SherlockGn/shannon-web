import { t } from '@shared/i18n'
import { useState } from 'react'
import { ActionIcon, Button, CopyButton, Text, Textarea, Tooltip } from '@mantine/core'
import { IconCheck, IconCopy, IconPencil } from '@tabler/icons-react'
import { clockTime } from '@renderer/lib/format'
import type { TranscriptEntry } from '@renderer/hooks/sessionReducer'
import { useEditPrompt } from './edit-context'
import { PromptText } from './PromptText'
import { canCopy } from '@renderer/lib/clipboard'
import classes from './Transcript.module.css'

type PromptBody = Extract<TranscriptEntry, { kind: 'prompt' }>

export function PromptEntry({
    entry
}: {
    entry: PromptBody & { id: number; at: number }
}): React.JSX.Element {
    const [draft, setDraft] = useState<string | null>(null)
    const isEditing = draft !== null

    const editPrompt = useEditPrompt()
    const promptUuid = entry.uuid
    const canEdit = editPrompt !== null && promptUuid !== undefined

    if (entry.command) {
        return (
            <div className={classes.promptRow}>
                <div className={classes.command}>
                    <span className={classes.commandName}>/{entry.command.name}</span>
                    {entry.command.args && (
                        <span className={classes.commandArgs}>{entry.command.args}</span>
                    )}
                </div>
            </div>
        )
    }

    if (isEditing) {
        const send = (): void => {
            const text = draft.trim()
            if (text && text !== entry.text && canEdit) editPrompt(promptUuid, entry.id, text)
            setDraft(null)
        }

        return (
            <div className={classes.promptRow} data-editing>
                <div className={classes.promptEdit}>
                    <Textarea
                        autoFocus
                        autosize
                        minRows={1}
                        maxRows={16}
                        variant="unstyled"
                        classNames={{ input: classes.promptEditInput }}
                        value={draft}
                        onChange={(event) => setDraft(event.currentTarget.value)}
                        onKeyDown={(event) => {
                            if (event.key === 'Escape') {
                                event.preventDefault()
                                event.stopPropagation()
                                setDraft(null)
                            }
                            if (event.key === 'Enter' && !event.shiftKey) {
                                event.preventDefault()
                                send()
                            }
                        }}
                    />

                    <div className={classes.promptEditActions}>
                        <Button
                            variant="default"
                            size="compact-xs"
                            radius="xl"
                            onClick={() => setDraft(null)}
                        >
                            {t('Cancel')}
                        </Button>
                        <Button
                            variant="filled"
                            color="neutral"
                            size="compact-xs"
                            radius="xl"
                            onClick={send}
                        >
                            {t('Send')}
                        </Button>
                    </div>
                </div>
            </div>
        )
    }

    return (
        <div className={classes.promptRow}>
            <div className={classes.prompt}>
                <PromptText text={entry.text} />
            </div>

            <div className={classes.promptMeta}>
                <Text component="span" size="sm" c="dimmed" className={classes.promptTime}>
                    {clockTime(entry.at)}
                </Text>

                {canCopy && (
                    <CopyButton value={entry.text} timeout={1200}>
                        {({ copied, copy }) => (
                            <Tooltip
                                label={copied ? t('Copied') : t('Copy')}
                                openDelay={500}
                                position="bottom"
                            >
                                <ActionIcon
                                    variant="transparent"
                                    color="neutral"
                                    size="md"
                                    radius="xl"
                                    className={classes.promptAction}
                                    onClick={copy}
                                    aria-label={t('Copy this message')}
                                >
                                    {copied ? (
                                        <IconCheck size={15} stroke={1.8} />
                                    ) : (
                                        <IconCopy size={15} stroke={1.6} />
                                    )}
                                </ActionIcon>
                            </Tooltip>
                        )}
                    </CopyButton>
                )}

                {canEdit && (
                    <Tooltip
                        label={t('Edit and re-run from here')}
                        openDelay={500}
                        position="bottom"
                    >
                        <ActionIcon
                            variant="transparent"
                            color="neutral"
                            size="md"
                            radius="xl"
                            className={classes.promptAction}
                            onClick={() => setDraft(entry.text)}
                            aria-label={t('Edit this message')}
                        >
                            <IconPencil size={15} stroke={1.6} />
                        </ActionIcon>
                    </Tooltip>
                )}
            </div>
        </div>
    )
}
