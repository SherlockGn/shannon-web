import { t } from '@shared/i18n'
import { Loader, Tooltip } from '@mantine/core'
import { IconExclamationMark, IconMessageFilled, IconQuestionMark } from '@tabler/icons-react'
import type { LiveSession } from '@shared/session-events'
import classes from './Sidebar.module.css'

export function SessionProcess({ live }: { live: LiveSession | undefined }): React.JSX.Element {
    const mark = (): React.JSX.Element | null => {
        if (live?.isStopping) {
            return (
                <Tooltip label={t('Stopping Claude Code…')} openDelay={400} position="right">
                    <span className={`${classes.markStopping} ${classes.breathing}`} />
                </Tooltip>
            )
        }

        if (live && !live.isReady) {
            return (
                <Tooltip label={t('Starting Claude Code…')} openDelay={400} position="right">
                    <span className={`${classes.markLive} ${classes.breathing}`} />
                </Tooltip>
            )
        }

        if (live?.isReady) {
            return (
                <Tooltip label={t('Claude Code is running')} openDelay={400} position="right">
                    <span className={classes.markLive} />
                </Tooltip>
            )
        }

        return null
    }

    return <span className={classes.process}>{mark()}</span>
}

export function SessionAttention({
    live,
    isUnread
}: {
    live: LiveSession | undefined
    isUnread: boolean
}): React.JSX.Element | null {
    if (live?.waitingFor === 'permission') {
        return (
            <Tooltip label={t('Waiting for permission')} openDelay={400} position="right">
                <IconExclamationMark size={16} stroke={2.6} className={classes.markAttention} />
            </Tooltip>
        )
    }

    if (live?.waitingFor === 'question') {
        return (
            <Tooltip label={t('Waiting for an answer')} openDelay={400} position="right">
                <IconQuestionMark size={16} stroke={2.6} className={classes.markAttention} />
            </Tooltip>
        )
    }

    if (isUnread) {
        return (
            <Tooltip label={t('New reply')} openDelay={400} position="right">
                <IconMessageFilled size={13} className={classes.markAttention} />
            </Tooltip>
        )
    }

    if (live?.isBusy) return <Loader size={11} color="var(--shannon-muted-mark)" />

    return null
}
