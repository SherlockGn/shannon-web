import { t } from '@shared/i18n'
import { useMemo } from 'react'
import { Spotlight, type SpotlightActionData } from '@mantine/spotlight'
import { IconSearch } from '@tabler/icons-react'
import type { IndexedSession } from '@renderer/hooks/useSessionIndex'
import { relativeTime } from '@renderer/lib/format'
import { lastActive, sessionLabel } from './grouping'
import classes from './SessionSearch.module.css'

export function SessionSearch({
    sessions,
    onOpen
}: {
    sessions: IndexedSession[]
    onOpen: (session: IndexedSession) => void
}): React.JSX.Element {
    const actions = useMemo<SpotlightActionData[]>(
        () =>
            sessions.map((session) => ({
                id: session.id,
                label: sessionLabel(session),
                description: `${session.projectName} · ${relativeTime(lastActive(session))}`,
                keywords: [session.projectName, session.cwd ?? ''],
                onClick: () => onOpen(session)
            })),
        [sessions, onOpen]
    )

    return (
        <Spotlight
            actions={actions}
            shortcut={['mod + K', 'mod + P']}
            nothingFound={t('No session matches.')}
            highlightQuery
            scrollable
            maxHeight={420}
            portalProps={{ target: '#root' }}
            lockScroll={false}
            classNames={{
                action: classes.action,
                actionDescription: classes.actionDescription
            }}
            searchProps={{
                leftSection: <IconSearch size={18} stroke={1.6} />,
                placeholder: t('Search sessions')
            }}
        />
    )
}
