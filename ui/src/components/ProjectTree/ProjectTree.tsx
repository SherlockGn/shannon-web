import { t } from '@shared/i18n'
import { useMemo, useState } from 'react'
import { Loader, NavLink, ScrollArea, Text } from '@mantine/core'
import { IconChevronRight, IconFolder, IconMessage } from '@tabler/icons-react'
import type { IndexedSession } from '@renderer/hooks/useSessionIndex'
import { groupByProject, lastActive, sessionLabel } from '@renderer/components/Sidebar/grouping'
import { bytes, relativeTime, tokens } from '@renderer/lib/format'
import classes from './ProjectTree.module.css'

interface ProjectTreeProps {
    sessions: IndexedSession[]
    isLoading: boolean
    onOpen: (session: IndexedSession) => void
}

export function ProjectTree({ sessions, isLoading, onOpen }: ProjectTreeProps): React.JSX.Element {
    const projects = useMemo(() => groupByProject(sessions), [sessions])
    const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())

    const toggle = (name: string): void =>
        setExpanded((current) => {
            const next = new Set(current)
            if (!next.delete(name)) next.add(name)
            return next
        })

    if (isLoading) {
        return (
            <div className={classes.state}>
                <Loader size="sm" color="var(--shannon-muted-mark)" />
            </div>
        )
    }

    if (projects.length === 0) {
        return (
            <div className={classes.state}>
                <Text size="sm" c="dimmed">
                    {t('No projects yet.')}
                </Text>
            </div>
        )
    }

    return (
        <ScrollArea className={classes.viewport} type="hover" scrollbarSize={8}>
            <div className={classes.column}>
                <Text component="h1" className={classes.heading}>
                    {t('Projects')}
                </Text>

                {projects.map((project) => {
                    const isOpen = expanded.has(project.name)
                    return (
                        <div key={project.name} className={classes.project}>
                            <NavLink
                                className={classes.projectRow}
                                label={project.name}
                                description={`${project.sessions.length} ${
                                    project.sessions.length === 1 ? 'session' : 'sessions'
                                } · ${relativeTime(lastActive(project.sessions[0]))}`}
                                leftSection={<IconFolder size={18} stroke={1.6} />}
                                rightSection={
                                    <IconChevronRight
                                        size={15}
                                        stroke={1.8}
                                        className={classes.chevron}
                                        data-open={isOpen || undefined}
                                    />
                                }
                                onClick={() => toggle(project.name)}
                            />

                            {isOpen && (
                                <div className={classes.sessions}>
                                    {project.sessions.map((session) => (
                                        <SessionRow
                                            key={session.id}
                                            session={session}
                                            onOpen={onOpen}
                                        />
                                    ))}
                                </div>
                            )}
                        </div>
                    )
                })}
            </div>
        </ScrollArea>
    )
}

function SessionRow({
    session,
    onOpen
}: {
    session: IndexedSession
    onOpen: (session: IndexedSession) => void
}): React.JSX.Element {
    const totalTokens = session.usage.input + session.usage.output

    return (
        <button type="button" className={classes.sessionRow} onClick={() => onOpen(session)}>
            <IconMessage size={15} stroke={1.6} className={classes.sessionIcon} />
            <span className={classes.sessionTitle}>{sessionLabel(session)}</span>
            <span className={classes.sessionMeta}>
                {session.userMessages > 0 && (
                    <span>
                        {session.userMessages} {t('turns')}
                    </span>
                )}
                {totalTokens > 0 && <span>{t('{count} tok', { count: tokens(totalTokens) })}</span>}
                <span>{bytes(session.sizeBytes + session.sidecarBytes)}</span>
                <span className={classes.sessionWhen}>{relativeTime(lastActive(session))}</span>
            </span>
        </button>
    )
}
