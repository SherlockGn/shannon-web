import { t } from '@shared/i18n'
import { useState } from 'react'
import { ActionIcon, Pill, TextInput, Tooltip } from '@mantine/core'
import { IconPlus } from '@tabler/icons-react'
import { MAX_TAG_LENGTH, TAGS_PER_SESSION } from '@shared/settings'
import classes from './SessionTags.module.css'


const TONES = 8

function toneOf(tag: string): number {
    let hash = 0
    for (const character of tag.toLocaleLowerCase()) {
        hash = (hash * 31 + character.charCodeAt(0)) | 0
    }
    return Math.abs(hash) % TONES
}

export function SessionTags({
    tags,
    onAdd,
    onRemove
}: {
    tags: string[]
    onAdd: (tag: string) => void
    onRemove: (tag: string) => void
}): React.JSX.Element {
    const [isOpen, setOpen] = useState(false)
    const [draft, setDraft] = useState('')

    const isFull = tags.length >= TAGS_PER_SESSION

    const commit = (): void => {
        const trimmed = draft.trim()
        if (trimmed) onAdd(trimmed)
        setDraft('')
        setOpen(false)
    }

    return (
        <Pill.Group gap={4} className={classes.tags}>
            {tags.map((tag) => (
                <Pill
                    key={tag}
                    size="sm"
                    withRemoveButton
                    onRemove={() => onRemove(tag)}
                    data-tone={toneOf(tag)}
                    classNames={{
                        root: classes.tag,
                        label: classes.tagLabel,
                        remove: classes.tagRemove
                    }}
                    removeButtonProps={{ 'aria-label': t('Remove tag {0}', { 0: tag }) }}
                >
                    {tag}
                </Pill>
            ))}

            {isOpen ? (
                <TextInput
                    autoFocus
                    size="xs"
                    variant="unstyled"
                    placeholder={t('Tag')}
                    maxLength={MAX_TAG_LENGTH}
                    classNames={{ root: classes.fieldRoot, input: classes.field }}
                    value={draft}
                    onChange={(event) => setDraft(event.currentTarget.value)}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                            event.preventDefault()
                            commit()
                        }
                        if (event.key === 'Escape') {
                            event.preventDefault()
                            event.stopPropagation()
                            setDraft('')
                            setOpen(false)
                        }
                    }}
                    onBlur={commit}
                />
            ) : (
                <Tooltip
                    label={isFull ? t('At most {0} tags', { 0: TAGS_PER_SESSION }) : t('Add a tag')}
                    openDelay={500}
                    position="bottom"
                >
                    <ActionIcon
                        variant="subtle"
                        color="neutral"
                        size="sm"
                        radius="xl"
                        className={classes.add}
                        data-tag-add
                        disabled={isFull}
                        onClick={() => setOpen(true)}
                        aria-label={t('Add a tag')}
                    >
                        <IconPlus size={14} stroke={1.6} />
                    </ActionIcon>
                </Tooltip>
            )}
        </Pill.Group>
    )
}
