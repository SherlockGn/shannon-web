import { t } from '@shared/i18n'
import { memo } from 'react'
import { ActionIcon, Text, TextInput, UnstyledButton } from '@mantine/core'
import { IconChevronDown, IconChevronUp, IconSearch, IconX } from '@tabler/icons-react'
import { MIN_QUERY, type FindState } from './find'
import classes from './Transcript.module.css'

export const FindBar = memo(function FindBar({
    query,
    setQuery,
    count,
    index,
    isCapped,
    isPending,
    next,
    previous,
    close,
    inputRef,
    canLoadMore,
    loadMore
}: FindState): React.JSX.Element {
    const onKeyDown = (event: React.KeyboardEvent): void => {
        if (event.key === 'Escape') {
            event.preventDefault()
            close()
            return
        }
        if (event.key === 'Enter') {
            event.preventDefault()
            if (event.shiftKey) previous()
            else next()
        }
    }

    const tally =
        query === ''
            ? ''
            : query.length < MIN_QUERY
              ? t('Keep typing')
              : isPending
                ? count === 0
                    ? '…'
                    : t('{current} of {total}', { current: index + 1, total: count }) + '…'
                : count === 0
                  ? t('No matches')
                  : t('{current} of {total}', {
                        current: index + 1,
                        total: isCapped ? `${count}+` : count
                    })

    return (
        <div className={classes.findBar} data-find-bar>
            <TextInput
                ref={inputRef}
                autoFocus
                size="xs"
                variant="unstyled"
                placeholder={t('Find in conversation')}
                classNames={{ input: classes.findInput }}
                leftSection={<IconSearch size={14} stroke={1.6} />}
                leftSectionWidth={26}
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
                onKeyDown={onKeyDown}
            />

            <Text component="span" className={classes.findCount} data-empty={count === 0}>
                {tally}
            </Text>

            {canLoadMore && (
                <UnstyledButton
                    className={classes.findMore}
                    onClick={loadMore}
                    title={t('Read the earlier turns from disk and search those too')}
                >
                    {t('Earlier')}
                </UnstyledButton>
            )}

            <ActionIcon
                variant="subtle"
                size="sm"
                aria-label={t('Previous match')}
                disabled={count === 0}
                onClick={previous}
            >
                <IconChevronUp size={15} stroke={1.8} />
            </ActionIcon>
            <ActionIcon
                variant="subtle"
                size="sm"
                aria-label={t('Next match')}
                disabled={count === 0}
                onClick={next}
            >
                <IconChevronDown size={15} stroke={1.8} />
            </ActionIcon>
            <ActionIcon variant="subtle" size="sm" aria-label={t('Close find')} onClick={close}>
                <IconX size={15} stroke={1.8} />
            </ActionIcon>
        </div>
    )
})
