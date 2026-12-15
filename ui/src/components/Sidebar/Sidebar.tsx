import { t } from '@shared/i18n'
import { useCallback, useMemo, useRef, useState } from 'react'
import { ActionIcon, Loader, Menu, NavLink, Text, Tooltip } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { spotlight } from '@mantine/spotlight'
import { RenameDialog, SessionProperties } from '@renderer/components/SessionProperties'
import {
    DragDropContext,
    Draggable,
    Droppable,
    type DroppableProvided,
    type DropResult
} from '@hello-pangea/dnd'
import {
    IconChevronDown,
    IconFolders,
    IconPencilPlus,
    IconPin,
    IconPinnedFilled,
    IconPlayerPlayFilled,
    IconPlayerStopFilled,
    IconSearch
} from '@tabler/icons-react'
import type { LiveSession } from '@shared/session-events'
import type { IndexedSession } from '@renderer/hooks/useSessionIndex'
import { relativeTime } from '@renderer/lib/format'
import { generateSessionTitle } from '@renderer/lib/api'
import { lastActive, sessionLabel, splitPinned } from './grouping'
import { SessionAttention, SessionProcess } from './SessionStatus'
import classes from './Sidebar.module.css'
import { useLongPress } from '@renderer/hooks/useLongPress'
import { SubscriptionDialog } from '@renderer/components/SubscriptionDialog'
import { PluginsDialog } from '@renderer/components/Plugins'
import { ClaudeSettingsDialog } from '@renderer/components/ClaudeSettings/ClaudeSettingsDialog'

const TITLE_FADE = 24

const TITLE_SCROLL_MS_PER_PX = 14
const TITLE_SCROLL_MIN_MS = 400

const TITLE_SCROLL_DELAY_MS = 500

interface SidebarProps {
    sessions: IndexedSession[]
    isLoading: boolean
    error: string | null
    activeSessionId: string | null
    isBrowsingProjects: boolean
    recentLimit: number
    showRecap: boolean
    liveSessions: Map<string, LiveSession>
    unreadKeys: string[]
    pinnedIds: string[]
    archivedIds: string[]
    onOpen: (session: IndexedSession) => void
    onCreate: () => void
    onBrowseProjects: () => void
    onTogglePin: (sessionId: string) => void
    onReorderPins: (ids: string[]) => void
    onStartProcess: (session: IndexedSession) => void
    onStopProcess: (sessionId: string) => void
    onArchive: (sessionId: string) => void
}

function SessionRow({
    session,
    isActive,
    live,
    isUnread,
    isPinned,
    showRecap,
    isDragging = false,
    hasMenu = false,
    onOpen,
    onTogglePin,
    onStartProcess,
    onStopProcess,
    onContextMenu
}: {
    session: IndexedSession
    isActive: boolean
    live: LiveSession | undefined
    isUnread: boolean
    isPinned: boolean
    showRecap: boolean
    isDragging?: boolean
    hasMenu?: boolean
    onOpen: (session: IndexedSession) => void
    onTogglePin: (sessionId: string) => void
    onStartProcess: (session: IndexedSession) => void
    onStopProcess: (sessionId: string) => void
    onContextMenu: (session: IndexedSession, at: { x: number; y: number }) => void
}): React.JSX.Element {
    const textRef = useRef<HTMLSpanElement>(null)
    const [shift, setShift] = useState(0)

    const [hasActed, setHasActed] = useState(false)

    const startScroll = useCallback(() => {
        setHasActed(false)
        const text = textRef.current
        const track = text?.parentElement
        if (!text || !track) return

        const overflow = text.offsetWidth - track.clientWidth
        if (overflow > 0) setShift(overflow + TITLE_FADE)
    }, [])

    const endScroll = useCallback(() => setShift(0), [])

    const longPress = useLongPress()

    const row = (
        <NavLink
            {...longPress}
            className={classes.session}
            active={isActive}
            data-acted={hasActed || undefined}
            leftSection={live ? <SessionProcess live={live} /> : undefined}
            onMouseEnter={startScroll}
            onMouseLeave={endScroll}
            onContextMenu={(clicked) => {
                clicked.preventDefault()
                onContextMenu(session, { x: clicked.clientX, y: clicked.clientY })
            }}
            label={
                <span className={classes.title}>
                    <span
                        ref={textRef}
                        className={classes.titleText}
                        style={{
                            transform: `translateX(-${shift}px)`,
                            transitionDuration: shift
                                ? `${Math.max(TITLE_SCROLL_MIN_MS, shift * TITLE_SCROLL_MS_PER_PX)}ms`
                                : '0ms',
                            transitionDelay: shift ? `${TITLE_SCROLL_DELAY_MS}ms` : '0ms'
                        }}
                    >
                        {sessionLabel(session)}
                    </span>
                </span>
            }
            rightSection={
                <span className={classes.trailing}>
                    <ActionIcon
                        component="span"
                        role="button"
                        tabIndex={0}
                        variant="subtle"
                        color="neutral"
                        size={20}
                        radius={6}
                        className={classes.power}
                        aria-label={live ? t('Stop Claude Code') : t('Start Claude Code')}
                        onClick={(clicked) => {
                            clicked.stopPropagation()
                            if (live) onStopProcess(session.id)
                            else onStartProcess(session)
                        }}
                        onKeyDown={(pressed) => {
                            if (pressed.key !== 'Enter' && pressed.key !== ' ') return
                            pressed.preventDefault()
                            pressed.stopPropagation()
                            if (live) onStopProcess(session.id)
                            else onStartProcess(session)
                        }}
                    >
                        {live ? (
                            <IconPlayerStopFilled size={11} />
                        ) : (
                            <IconPlayerPlayFilled size={11} />
                        )}
                    </ActionIcon>

                    <ActionIcon
                        component="span"
                        role="button"
                        tabIndex={0}
                        variant="subtle"
                        color="neutral"
                        size={20}
                        radius={6}
                        className={classes.pin}
                        aria-label={isPinned ? t('Unpin session') : t('Pin session')}
                        onClick={(clicked) => {
                            clicked.stopPropagation()
                            setHasActed(true)
                            onTogglePin(session.id)
                        }}
                        onKeyDown={(pressed) => {
                            if (pressed.key !== 'Enter' && pressed.key !== ' ') return
                            pressed.preventDefault()
                            pressed.stopPropagation()
                            onTogglePin(session.id)
                        }}
                    >
                        {isPinned ? (
                            <IconPinnedFilled size={13} />
                        ) : (
                            <IconPin size={14} stroke={1.6} />
                        )}
                    </ActionIcon>

                    <span className={classes.status}>
                        <SessionAttention live={live} isUnread={isUnread} />
                    </span>
                </span>
            }
            onClick={() => onOpen(session)}
        />
    )

    const recap = showRecap && session.recap ? session.recap : null
    const hover = (
        <>
            <span className={classes.recapWhere}>
                {session.cwd ?? session.projectName} · {relativeTime(lastActive(session))}
            </span>
            {recap && <span className={classes.recapText}>{recap}</span>}
        </>
    )

    const tooltip = (
        <Tooltip
            label={hover}
            classNames={{ tooltip: classes.recap }}
            position="right"
            offset={10}
            openDelay={500}
            multiline
            disabled={isDragging || hasMenu}
            transitionProps={{ transition: 'fade', duration: 120 }}
        >
            {row}
        </Tooltip>
    )

    return tooltip
}

function Section({
    title,
    role,
    isCollapsed,
    onToggle,
    dropRef,
    dropProps,
    placeholder,
    children
}: {
    title: string
    role: 'pinned' | 'recent'
    isCollapsed: boolean
    onToggle: () => void
    dropRef?: (element: HTMLElement | null) => void
    dropProps?: DroppableProvided['droppableProps']
    placeholder?: React.ReactNode
    children: React.ReactNode
}): React.JSX.Element {
    return (
        <div className={classes.section} data-role={role} data-collapsed={isCollapsed || undefined}>
            <div
                className={classes.sectionHeader}
                role="button"
                tabIndex={0}
                aria-expanded={!isCollapsed}
                onClick={onToggle}
                onKeyDown={(pressed) => {
                    if (pressed.key !== 'Enter' && pressed.key !== ' ') return
                    pressed.preventDefault()
                    onToggle()
                }}
            >
                <Text component="h2" className={classes.sectionLabel}>
                    {title}
                </Text>

                <span className={classes.sectionToggle} aria-hidden="true">
                    <IconChevronDown size={15} stroke={1.8} className={classes.chevron} />
                </span>
            </div>

            {!isCollapsed && (
                <div className={classes.sectionScroll}>
                    <div className={classes.rows} ref={dropRef} {...dropProps}>
                        {children}
                        {placeholder}
                    </div>
                </div>
            )}
        </div>
    )
}

export function Sidebar({
    sessions,
    isLoading,
    error,
    activeSessionId,
    isBrowsingProjects,
    recentLimit,
    showRecap,
    liveSessions,
    unreadKeys,
    pinnedIds,
    archivedIds,
    onOpen,
    onCreate,
    onBrowseProjects,
    onTogglePin,
    onReorderPins,
    onStartProcess,
    onStopProcess,
    onArchive
}: SidebarProps): React.JSX.Element {
    const { pinned, recent } = useMemo(
        () => splitPinned(sessions, pinnedIds, recentLimit, archivedIds),
        [sessions, pinnedIds, recentLimit, archivedIds]
    )
    const unread = useMemo(() => new Set(unreadKeys), [unreadKeys])

    const [menu, setMenu] = useState<{ session: IndexedSession; x: number; y: number } | null>(null)
    const closeMenu = useCallback(() => setMenu(null), [])
    const openMenu = useCallback(
        (session: IndexedSession, at: { x: number; y: number }) =>
            setMenu({ session, x: at.x, y: at.y }),
        []
    )
    const menuLive = menu ? liveSessions.get(menu.session.id) : undefined

    const [properties, setProperties] = useState<IndexedSession | null>(null)
    const [renaming, setRenaming] = useState<IndexedSession | null>(null)
    const [claudeSettings, setClaudeSettings] = useState<IndexedSession | null>(null)

    // The new name reaches the list through the index watcher.
    const generateName = (session: IndexedSession): void => {
        const id = `generate-name:${session.id}`
        notifications.show({ id, loading: true, message: t('Naming the session…'), autoClose: false })
        generateSessionTitle(session.projectId, session.id, session.cwd).then(
            () => notifications.hide(id),
            (error: unknown) =>
                notifications.update({
                    id,
                    loading: false,
                    color: 'red',
                    title: t('Could not generate a name'),
                    message: error instanceof Error ? error.message : String(error),
                    autoClose: 8000
                })
        )
    }
    const [subscribing, setSubscribing] = useState<IndexedSession | null>(null)
    const [choosingPlugins, setChoosingPlugins] = useState<IndexedSession | null>(null)

    const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())

    const toggle = (title: string): void =>
        setCollapsed((current) => {
            const next = new Set(current)
            if (!next.delete(title)) next.add(title)
            return next
        })

    const rows = (list: IndexedSession[], arePinned: boolean): React.JSX.Element[] =>
        list.map((session) => (
            <SessionRow
                key={session.id}
                session={session}
                isActive={session.id === activeSessionId}
                live={liveSessions.get(session.id)}
                isUnread={unread.has(session.id)}
                isPinned={arePinned}
                showRecap={showRecap}
                hasMenu={menu?.session.id === session.id}
                onOpen={onOpen}
                onTogglePin={onTogglePin}
                onStartProcess={onStartProcess}
                onStopProcess={onStopProcess}
                onContextMenu={openMenu}
            />
        ))

    const draggableRows = (list: IndexedSession[]): React.JSX.Element[] =>
        list.map((session, index) => (
            <Draggable key={session.id} draggableId={session.id} index={index}>
                {(provided, snapshot) => (
                    <div
                        ref={provided.innerRef}
                        className={classes.draggable}
                        data-dragging={snapshot.isDragging || undefined}
                        {...provided.draggableProps}
                        {...provided.dragHandleProps}
                    >
                        <SessionRow
                            session={session}
                            isActive={session.id === activeSessionId}
                            live={liveSessions.get(session.id)}
                            isUnread={unread.has(session.id)}
                            isPinned
                            showRecap={showRecap}
                            isDragging={snapshot.isDragging}
                            hasMenu={menu?.session.id === session.id}
                            onOpen={onOpen}
                            onTogglePin={onTogglePin}
                            onStartProcess={onStartProcess}
                            onStopProcess={onStopProcess}
                            onContextMenu={openMenu}
                        />
                    </div>
                )}
            </Draggable>
        ))

    const handleDragEnd = (result: DropResult): void => {
        const to = result.destination?.index
        if (to === undefined || to === result.source.index) return

        const order = pinned.map((session) => session.id)
        const [moved] = order.splice(result.source.index, 1)
        order.splice(to, 0, moved)

        const rendered = new Set(order)
        onReorderPins([...order, ...pinnedIds.filter((id) => !rendered.has(id))])
    }

    return (
        <div className={classes.panel}>
            <div className={classes.brand}>
                <Text className={classes.brandName}>Shannon Web</Text>
                <Tooltip label={t('Search sessions')} openDelay={500} position="bottom">
                    <ActionIcon
                        variant="subtle"
                        color="neutral"
                        size="md"
                        radius={8}
                        className={classes.brandAction}
                        onClick={() => spotlight.open()}
                        aria-label={t('Search sessions')}
                    >
                        <IconSearch size={17} stroke={1.6} />
                    </ActionIcon>
                </Tooltip>
            </div>

            <div className={classes.actions}>
                <NavLink
                    className={classes.action}
                    label={t('New session')}
                    leftSection={<IconPencilPlus size={17} stroke={1.6} />}
                    onClick={onCreate}
                />
                <NavLink
                    className={classes.action}
                    active={isBrowsingProjects}
                    label={t('Projects')}
                    leftSection={<IconFolders size={17} stroke={1.6} />}
                    onClick={onBrowseProjects}
                />
            </div>

            <div className={classes.lists}>
                {isLoading && (
                    <div className={classes.state}>
                        <Loader size="xs" color="var(--shannon-muted-mark)" />
                    </div>
                )}

                {error && (
                    <Text className={classes.state} size="xs" c="var(--shannon-error-text)">
                        {error}
                    </Text>
                )}

                {!isLoading && !error && recent.length === 0 && pinned.length === 0 && (
                    <Text className={classes.state} size="xs" c="dimmed">
                        {t('No sessions yet.')}
                    </Text>
                )}

                {pinned.length > 0 && (
                    <DragDropContext onDragEnd={handleDragEnd}>
                        <Droppable droppableId="pinned">
                            {(provided) => (
                                <Section
                                    title={t('Pinned')}
                                    role="pinned"
                                    isCollapsed={collapsed.has('Pinned')}
                                    onToggle={() => toggle('Pinned')}
                                    dropRef={provided.innerRef}
                                    dropProps={provided.droppableProps}
                                    placeholder={provided.placeholder}
                                >
                                    {draggableRows(pinned)}
                                </Section>
                            )}
                        </Droppable>
                    </DragDropContext>
                )}

                {recent.length > 0 && (
                    <Section
                        title={t('Recent')}
                        role="recent"
                        isCollapsed={collapsed.has('Recent')}
                        onToggle={() => toggle('Recent')}
                    >
                        {rows(recent, false)}
                    </Section>
                )}
            </div>

            <Menu
                opened={menu !== null}
                onClose={closeMenu}
                position="bottom-start"
                offset={2}
                withinPortal
                shadow="none"
                classNames={{
                    dropdown: classes.rowMenu,
                    item: classes.rowMenuItem,
                    divider: classes.rowMenuDivider
                }}
                transitionProps={{ duration: 0 }}
            >
                <Menu.Target>
                    <span
                        className={classes.rowMenuAnchor}
                        style={{ left: menu?.x ?? 0, top: menu?.y ?? 0 }}
                    />
                </Menu.Target>
                <Menu.Dropdown>
                    <Menu.Item
                        onClick={() => {
                            if (!menu) return
                            if (menuLive) onStopProcess(menu.session.id)
                            else onStartProcess(menu.session)
                        }}
                    >
                        {menuLive ? t('Stop Claude Code') : t('Start Claude Code')}
                    </Menu.Item>
                    <Menu.Divider />
                    <Menu.Item onClick={() => menu && setRenaming(menu.session)}>
                        {t('Rename')}
                    </Menu.Item>
                    <Menu.Item onClick={() => menu && generateName(menu.session)}>
                        {t('Generate name')}
                    </Menu.Item>
                    <Menu.Item
                        disabled={Boolean(menuLive)}
                        onClick={() => menu && onArchive(menu.session.id)}
                    >
                        {menuLive ? t('Archive — stop it first') : t('Archive')}
                    </Menu.Item>
                    <Menu.Item onClick={() => menu && setSubscribing(menu.session)}>
                        {t('Subscriptions…')}
                    </Menu.Item>
                    <Menu.Item onClick={() => menu && setChoosingPlugins(menu.session)}>
                        {t('Plugins…')}
                    </Menu.Item>
                    <Menu.Item onClick={() => menu && setProperties(menu.session)}>
                        {t('Properties')}
                    </Menu.Item>
                    <Menu.Item onClick={() => menu && setClaudeSettings(menu.session)}>
                        {t('Claude Code settings…')}
                    </Menu.Item>
                </Menu.Dropdown>
            </Menu>

            {properties && (
                <SessionProperties session={properties} onClose={() => setProperties(null)} />
            )}

            {renaming && <RenameDialog session={renaming} onClose={() => setRenaming(null)} />}

            {subscribing && (
                <SubscriptionDialog
                    sessionId={subscribing.id}
                    onClose={() => setSubscribing(null)}
                />
            )}

            {choosingPlugins && (
                <PluginsDialog
                    sessionId={choosingPlugins.id}
                    onClose={() => setChoosingPlugins(null)}
                />
            )}

            {claudeSettings && (
                <ClaudeSettingsDialog
                    cwd={claudeSettings.cwd}
                    onClose={() => setClaudeSettings(null)}
                />
            )}
        </div>
    )
}
