import { t } from '@shared/i18n'
import { useMemo, useState } from 'react'
import { Button, Loader, Modal, ScrollArea, Text } from '@mantine/core'
import type { IndexedSession } from '@renderer/hooks/useSessionIndex'
import { lastActive, sessionLabel } from '@renderer/components/Sidebar/grouping'
import { bytes, relativeTime } from '@renderer/lib/format'
import classes from './ArchivedPage.module.css'

interface ArchivedPageProps {
    sessions: IndexedSession[]
    archivedIds: string[]
    isLoading: boolean
    onRestore: (sessionId: string) => void
    onDelete: (session: IndexedSession) => Promise<void>
}

export function ArchivedPage({
    sessions,
    archivedIds,
    isLoading,
    onRestore,
    onDelete
}: ArchivedPageProps): React.JSX.Element {
    const archived = useMemo(() => {
        const byId = new Map(sessions.map((session) => [session.id, session]))
        return archivedIds
            .map((id) => byId.get(id))
            .filter((session): session is IndexedSession => session !== undefined)
    }, [sessions, archivedIds])

    const [confirming, setConfirming] = useState<IndexedSession | null>(null)
    const [isDeleting, setIsDeleting] = useState(false)
    const [failure, setFailure] = useState<string | null>(null)

    const confirm = async (session: IndexedSession): Promise<void> => {
        setIsDeleting(true)
        setFailure(null)
        try {
            await onDelete(session)
            setConfirming(null)
        } catch (cause: unknown) {
            setFailure(cause instanceof Error ? cause.message : String(cause))
        } finally {
            setIsDeleting(false)
        }
    }

    if (isLoading) {
        return (
            <div className={classes.state}>
                <Loader size="sm" color="var(--shannon-muted-mark)" />
            </div>
        )
    }

    return (
        <ScrollArea className={classes.viewport} type="hover" scrollbarSize={8}>
            <div className={classes.column}>
                <Text component="h1" className={classes.heading}>
                    {t('Archived sessions')}
                </Text>

                {archived.length === 0 ? (
                    <Text className={classes.empty}>
                        {t('Nothing archived. Right-click a session in the list to put it here.')}
                    </Text>
                ) : (
                    <>
                        <Text className={classes.lede}>
                            {t(
                                'Hidden from the sidebar. The transcripts are still on disk and still open in Claude Code — deleting is the separate act below.'
                            )}
                        </Text>

                        <div className={classes.list}>
                            {archived.map((session) => (
                                <div key={session.id} className={classes.row}>
                                    <div className={classes.identity}>
                                        <Text component="span" className={classes.title}>
                                            {sessionLabel(session)}
                                        </Text>
                                        <span className={classes.where}>
                                            {session.cwd ?? session.projectName}
                                        </span>
                                        <span className={classes.facts}>
                                            <span>{relativeTime(lastActive(session))}</span>
                                            <span>
                                                {bytes(session.sizeBytes + session.sidecarBytes)}
                                            </span>
                                            <span className={classes.id}>{session.id}</span>
                                        </span>
                                    </div>

                                    <div className={classes.rowActions}>
                                        <Button
                                            variant="default"
                                            size="compact-sm"
                                            onClick={() => onRestore(session.id)}
                                        >
                                            {t('Restore')}
                                        </Button>
                                        <Button
                                            size="compact-sm"
                                            className={classes.delete}
                                            onClick={() => {
                                                setFailure(null)
                                                setConfirming(session)
                                            }}
                                        >
                                            {t('Delete')}
                                        </Button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </>
                )}
            </div>

            <Modal
                opened={confirming !== null}
                onClose={() => !isDeleting && setConfirming(null)}
                title={t('Delete session')}
                centered
                radius="var(--shannon-radius)"
                portalProps={{ target: '#root' }}
                lockScroll={false}
                classNames={{ title: classes.dialogTitle, content: classes.dialogContent }}
            >
                {confirming && (
                    <div className={classes.dialog}>
                        <Text className={classes.dialogBody}>
                            {t(
                                'This removes the transcript and its sub-agent files from disk. It cannot be undone.'
                            )}
                        </Text>

                        <div className={classes.dialogSession}>
                            <Text component="span" className={classes.title}>
                                {sessionLabel(confirming)}
                            </Text>
                            <span className={classes.where}>
                                {confirming.cwd ?? confirming.projectName}
                            </span>
                            <span className={classes.facts}>
                                <span>{relativeTime(lastActive(confirming))}</span>
                                <span>{bytes(confirming.sizeBytes + confirming.sidecarBytes)}</span>
                                <span className={classes.id}>{confirming.id}</span>
                            </span>
                        </div>

                        {failure && <Text className={classes.failure}>{failure}</Text>}

                        <div className={classes.dialogActions}>
                            <Button
                                variant="default"
                                disabled={isDeleting}
                                onClick={() => setConfirming(null)}
                            >
                                {t('Cancel')}
                            </Button>
                            <Button
                                className={classes.delete}
                                loading={isDeleting}
                                onClick={() => confirm(confirming)}
                            >
                                {t('Delete for good')}
                            </Button>
                        </div>
                    </div>
                )}
            </Modal>
        </ScrollArea>
    )
}
