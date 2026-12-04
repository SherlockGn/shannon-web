import { t } from '@shared/i18n'
import { Button, Menu, Text } from '@mantine/core'
import { IconChevronDown, IconHandStop } from '@tabler/icons-react'
import type { TranscriptEntry } from '@renderer/hooks/sessionReducer'
import { fileName } from '@renderer/lib/tool-summary'
import classes from './PermissionCard.module.css'

type PermissionEntry = Extract<TranscriptEntry, { kind: 'permission' }>

export function PermissionCard({
    entry,
    onAnswer
}: {
    entry: PermissionEntry
    onAnswer?: (requestId: string, choiceId: string) => void
}): React.JSX.Element {
    const { request, chosenId } = entry
    const isAnswered = chosenId !== null

    const allowOnce = request.choices.find((choice) => choice.id === 'allow')
    const deny = request.choices.find((choice) => choice.isDeny)
    const persistent = request.choices.filter((choice) => choice.isPersistent)

    const answer = (choiceId: string): void => onAnswer?.(request.requestId, choiceId)

    if (isAnswered) {
        const chosen = request.choices.find((choice) => choice.id === chosenId)
        return (
            <div className={classes.record}>
                <Text component="span" className={classes.recordAsk}>
                    {askLine(entry)}
                </Text>
                <Text component="span" className={classes.recordAnswer}>
                    {chosen?.label ?? chosenId}
                </Text>
            </div>
        )
    }

    return (
        <div className={classes.card}>
            <div className={classes.eyebrow}>
                <IconHandStop size={14} stroke={1.6} />
                <span>{t('Permission')}</span>
            </div>

            <div className={classes.body}>
                <div className={classes.headline}>
                    <Text component="p" className={classes.ask}>
                        {askLine(entry)}
                    </Text>

                    {(request.description ?? request.reason) && (
                        <Text component="p" className={classes.detail}>
                            {request.description ?? request.reason}
                        </Text>
                    )}
                </div>

                {typeof request.input.command === 'string' && (
                    <p className={classes.command}>{request.input.command}</p>
                )}
            </div>

            <div className={classes.actions}>
                <Button
                    size="sm"
                    radius="xl"
                    variant="default"
                    onClick={() => answer(deny?.id ?? 'deny')}
                >
                    {deny?.label ?? 'Deny'}
                </Button>

                <div className={classes.split}>
                    <Button
                        size="sm"
                        radius="xl"
                        color="neutral"
                        className={persistent.length > 0 ? classes.splitMain : undefined}
                        onClick={() => answer(allowOnce?.id ?? 'allow')}
                    >
                        {allowOnce?.label ?? 'Allow once'}
                    </Button>

                    {persistent.length > 0 && (
                        <Menu position="top-end" radius="md" shadow="md" withinPortal>
                            <Menu.Target>
                                <Button
                                    size="sm"
                                    radius="xl"
                                    color="neutral"
                                    className={classes.splitCaret}
                                    aria-label={t('Other ways to allow this')}
                                >
                                    <IconChevronDown size={14} stroke={2} />
                                </Button>
                            </Menu.Target>
                            <Menu.Dropdown>
                                {persistent.map((choice) => (
                                    <Menu.Item key={choice.id} onClick={() => answer(choice.id)}>
                                        <span className={classes.menuLabel}>{choice.label}</span>
                                        {choice.description && (
                                            <span className={classes.menuDescription}>
                                                {choice.description}
                                            </span>
                                        )}
                                    </Menu.Item>
                                ))}
                            </Menu.Dropdown>
                        </Menu>
                    )}
                </div>
            </div>
        </div>
    )
}

function askLine(entry: PermissionEntry): string {
    const { title, displayName, toolName, blockedPath } = entry.request
    if (title) return title

    const what = displayName ?? toolName
    return blockedPath
        ? t('Allow {0} on {1}?', { 0: what, 1: fileName(blockedPath) })
        : t('Allow {0}?', { 0: what })
}
