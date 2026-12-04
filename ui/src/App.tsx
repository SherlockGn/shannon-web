import { t } from '@shared/i18n'
import { Activity, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { notifications } from '@mantine/notifications'
import { Alert, AppShell, Group, Splitter, Text, Tooltip } from '@mantine/core'
import { IconGitBranch, IconLink, IconPaperclip } from '@tabler/icons-react'
import { useElementSize, useMediaQuery, type UseSplitterReturnValue } from '@mantine/hooks'
import {
    useClaudeSession,
    type RetainedSession,
    type TranscriptEntry
} from '@renderer/hooks/useClaudeSession'
import type { BackgroundTask, LiveSession, McpServer, ScheduledSend } from '@shared/session-events'
import type { SessionReference } from '@shared/types'
import { useSessionIndex, type IndexedSession } from '@renderer/hooks/useSessionIndex'
import { useSessionNotices } from '@renderer/hooks/useSessionNotices'
import {
    ASIDE_WIDTH_RANGE,
    resolveSurfaceTint,
    SIDEBAR_WIDTH_RANGE,
    TAGS_PER_SESSION
} from '@shared/settings'
import { SessionTags } from '@renderer/components/SessionTags'
import { useGitBranch } from '@renderer/hooks/useGitBranch'
import { Sidebar } from '@renderer/components/Sidebar'
import { SessionSearch } from '@renderer/components/Sidebar/SessionSearch'
import { sessionLabel } from '@renderer/components/Sidebar/grouping'
import { fileName } from '@renderer/lib/tool-summary'
import { ProjectPicker } from '@renderer/components/ProjectPicker'
import { PlanShelf } from '@renderer/components/PlanShelf'
import { ChangesPane } from '@renderer/components/ChangesPane'
import { ProjectTree } from '@renderer/components/ProjectTree'
import { ArchivedPage } from '@renderer/components/ArchivedPage'
import { deleteSession } from '@renderer/lib/api'
import { Transcript } from '@renderer/components/Transcript'
import { TranscriptSkeleton } from '@renderer/components/Transcript/TranscriptSkeleton'
import { Composer } from '@renderer/components/Composer'
import { PermissionCard } from '@renderer/components/PermissionCard'
import { QuestionCard } from '@renderer/components/QuestionCard'
import { TitleBar } from '@renderer/components/TitleBar'
import { SettingsPage } from '@renderer/components/SettingsPage'
import { CloseDialog } from '@renderer/components/CloseDialog'
import { usePreferences, useSettings } from '@renderer/hooks/useSettings'
import { useLiveSessions } from '@renderer/hooks/useLiveSessions'
import {
    ContextPane,
    JobsPane,
    LinksPane,
    McpPane,
    isJobVisible,
    planFromEntries,
    planRetired,
    type PlanTask
} from '@renderer/components/StatusPanes'
import { useShortcuts } from '@renderer/hooks/useShortcuts'
import { useRestoreSessions } from '@renderer/hooks/useRestoreSessions'
import { RestoreDialog } from '@renderer/components/RestoreDialog'
import { useAttachments, withMentions } from '@renderer/hooks/useAttachments'
import { useContextUsage, useMcpStatus } from '@renderer/hooks/useSessionStatus'
import { THEME_SLOT, useThemeStyles } from '@renderer/hooks/useThemes'
import { useAutoRefresh } from '@renderer/hooks/useAutoRefresh'
import { useUpdateCheck } from '@renderer/hooks/useUpdateCheck'
import { MOBILE_MEDIA_QUERY, publishMobileFlag, publishViewportMetrics } from '@renderer/lib/mobile'
import classes from './App.module.css'

const TITLE_BAR_HEIGHT = 32

const NOMINAL_SCROLLBAR_WIDTH = 13

const EMPTY_CHILDREN: Record<string, TranscriptEntry[]> = {}
const EMPTY_TASKS: BackgroundTask[] = []
const EMPTY_REFERENCES: SessionReference[] = []
const EMPTY_ENTRIES: TranscriptEntry[] = []
const EMPTY_PLAN: PlanTask[] = []

const PLACEHOLDER_DELAY_MS = 450

type AsidePane = 'jobs' | 'mcp' | 'context' | 'links' | 'changes' | null

function summariseMcp(servers: McpServer[] | null): { status: string; label: string } {
    if (!servers || servers.length === 0) return { status: 'none', label: '—' }

    const connected = servers.filter((one) => one.status === 'connected').length
    const label =
        connected === servers.length ? String(connected) : `${connected}/${servers.length}`

    if (servers.some((one) => one.status === 'failed' || one.status === 'needs-auth')) {
        return { status: 'failed', label }
    }
    if (servers.some((one) => one.status === 'pending')) return { status: 'pending', label }
    return { status: connected > 0 ? 'connected' : 'none', label }
}

function isStartingUp(session: RetainedSession, live: LiveSession | undefined): boolean {
    return session.isThinking && !live?.isReady
}

export default function App(): React.JSX.Element {
    const splitterRef = useRef<UseSplitterReturnValue | null>(null)
    const isMobile = useMediaQuery(MOBILE_MEDIA_QUERY, false, {
        getInitialValueInEffect: false
    })
    const [isNavOpen, setIsNavOpen] = useState(false)
    const isNavShowing = isMobile && isNavOpen
    const [openPane, setOpenPane] = useState<AsidePane>(null)
    const [notice, setNotice] = useState<string | null>(null)
    const [isBrowsingProjects, setIsBrowsingProjects] = useState(false)
    const [isViewingSettings, setIsViewingSettings] = useState(false)
    const [isViewingArchive, setIsViewingArchive] = useState(false)
    const { settings, update: updateSettings } = useSettings()
    const {
        preferences,
        isLoaded: arePreferencesLoaded,
        update: updatePreferences
    } = usePreferences()
    const [selectingId, setSelectingId] = useState<string | null>(null)
    const index = useSessionIndex()
    const liveSessions = useLiveSessions()
    const {
        status,
        sessionId,
        isBlocked,
        openPermission,
        openQuestion,
        isThinking,
        retained,
        unreadKeys,
        awayKeys,
        loadEarlier,
        refresh,
        returnedPrompt,
        scheduled,
        open,
        create,
        send,
        editPrompt,
        answerPermission,
        answerQuestion,
        setPermissionMode,
        interrupt,
        background,
        canBackground
    } = useClaudeSession()

    useEffect(
        () =>
            window.api.session.onSubscriptionResult((result) => {
                if (result.ok) return
                notifications.show({
                    color: 'red',
                    title: t('Subscription delivery failed'),
                    message: `${result.target}: ${result.error ?? `HTTP ${result.status}`}`
                })
            }),
        []
    )

    useEffect(() => {
        publishMobileFlag(isMobile)
        publishViewportMetrics(isMobile)
    }, [isMobile])

    useEffect(() => {
        document.documentElement.dataset.nav = isNavShowing ? 'open' : 'closed'
    }, [isNavShowing])

    useThemeStyles(
        settings.appearance.proseLayout,
        THEME_SLOT,
        settings.appearance.sessionBackground
    )

    const {
        state: updateState,
        check: checkUpdate,
        download: downloadUpdate,
        apply: applyUpdate
    } = useUpdateCheck()

    useShortcuts({
        isThinking,
        onInterrupt: interrupt,
        onBackground: background,
        canBackground,
        onRefresh: refresh,
        hasSession: sessionId !== null
    })

    const current = retained.find((one) => one.isCurrent)
    const currentChildEntries = current?.childEntries ?? EMPTY_CHILDREN
    const backgroundJobs = (current?.backgroundTasks ?? EMPTY_TASKS).filter(isJobVisible)
    const runningJobs = backgroundJobs.filter(
        (one) => (one.detail?.status ?? 'running') === 'running'
    )
    const runningJobCount = runningJobs.length
    const runningJobLabel =
        runningJobCount === 1 ? t('1 task') : t('{0} tasks', { 0: runningJobCount })

    const plan = useMemo(() => {
        const entries = current?.entries ?? EMPTY_ENTRIES
        return planRetired(entries) ? EMPTY_PLAN : planFromEntries(entries)
    }, [current?.entries])

    const isSessionLive = sessionId !== null && liveSessions.get(sessionId)?.isReady === true

    useAutoRefresh({
        isEnabled: settings.sessions.autoRefresh,
        sessionId,
        isLive: sessionId !== null && liveSessions.has(sessionId),
        refresh
    })

    const mcpServers = useMcpStatus(sessionId, isSessionLive)
    const context = useContextUsage(sessionId, isSessionLive)
    const mcpSummary = summariseMcp(mcpServers)

    useEffect(() => {
        if (openPane === 'context') context.refresh()
    }, [openPane, context.refresh])

    const composerKey = sessionId ?? 'new'
    const {
        attachments,
        add: attach,
        remove: removeAttachment,
        clear: clearAttachments
    } = useAttachments(composerKey)

    const [isDropTarget, setIsDropTarget] = useState(false)

    useEffect(() => {
        const block = (event: DragEvent): void => event.preventDefault()
        document.addEventListener('dragover', block)
        document.addEventListener('drop', block)
        return () => {
            document.removeEventListener('dragover', block)
            document.removeEventListener('drop', block)
        }
    }, [])

    const dragDepth = useRef(0)

    const dropZone = {
        onDragEnter: (event: React.DragEvent): void => {
            if (!event.dataTransfer.types.includes('Files')) return
            dragDepth.current += 1
            setIsDropTarget(true)
        },
        onDragLeave: (): void => {
            dragDepth.current = Math.max(0, dragDepth.current - 1)
            if (dragDepth.current === 0) setIsDropTarget(false)
        },
        onDragOver: (event: React.DragEvent): void => {
            if (!event.dataTransfer.types.includes('Files')) return
            event.preventDefault()
            event.dataTransfer.dropEffect = 'copy'
        },
        onDrop: (event: React.DragEvent): void => {
            event.preventDefault()
            dragDepth.current = 0
            setIsDropTarget(false)

            const files = [...event.dataTransfer.files]
            if (files.length > 0) void attach(files)
        }
    }

    const sendWithAttachments = useCallback(
        (prompt: string): void => {
            send(withMentions(prompt, attachments))
            clearAttachments()
        },
        [send, attachments, clearAttachments]
    )

    const scheduleWithAttachments = useCallback(
        async (prompt: string, dueAt: number): Promise<ScheduledSend | null> => {
            const scheduled = await window.api.session.scheduleSend(
                withMentions(prompt, attachments),
                dueAt
            )
            if (scheduled) clearAttachments()
            return scheduled
        },
        [attachments, clearAttachments]
    )

    const cancelScheduled = useCallback((id: string) => {
        void window.api.session.cancelScheduledSend(id)
    }, [])

    const recentFolders = useMemo(() => {
        const byPath = new Map<string, { path: string; name: string; lastActive: number }>()
        for (const session of index.sessions) {
            if (!session.cwd) continue
            const at = session.endedAt ?? session.startedAt ?? 0
            const seen = byPath.get(session.cwd)
            if (!seen)
                byPath.set(session.cwd, {
                    path: session.cwd,
                    name: session.projectName,
                    lastActive: at
                })
            else if (at > seen.lastActive) seen.lastActive = at
        }
        return [...byPath.values()].sort((left, right) => right.lastActive - left.lastActive)
    }, [index.sessions])

    const [paneSession, setPaneSession] = useState(sessionId)
    if (paneSession !== sessionId) {
        setPaneSession(sessionId)
        setOpenPane(null)
    }

    const [seedPrompt, setSeedPrompt] = useState<string | null>(null)
    const hasSeeded = useRef(false)
    useEffect(() => window.api.session.onSeedPrompt(setSeedPrompt), [])
    useEffect(() => {
        if (seedPrompt === null || status === null || hasSeeded.current) return
        hasSeeded.current = true
        send(seedPrompt)
    }, [seedPrompt, status, send])

    const openSession = useCallback(
        async (session: IndexedSession) => {
            setNotice(null)
            setIsBrowsingProjects(false)
            setIsViewingSettings(false)
            setIsViewingArchive(false)
            setSelectingId(session.id)
            setIsNavOpen(false)

            const outcome = await open({
                projectId: session.projectId,
                sessionId: session.id,
                cwd: session.cwd ?? '',
                model: session.models.at(-1) ?? null
            })
            setSelectingId(null)
            if (outcome.ok) return

            setNotice(
                outcome.reason === 'missing'
                    ? t('That session no longer exists. It was deleted outside Shannon.')
                    : t('That session could not be read. {0}', { 0: outcome.message })
            )
            index.reload()
        },
        [open, index]
    )

    useSessionNotices({
        unreadKeys,
        awayKeys,
        liveSessions,
        currentKey: sessionId,
        sessions: index.sessions,
        onOpen: openSession,
        mode: settings.sessions.notifyOnFinish
    })

    const createSession = useCallback(() => {
        setNotice(null)
        setIsBrowsingProjects(false)
        setIsViewingSettings(false)
        setIsViewingArchive(false)
        setSelectingId(null)
        create('')
    }, [create])

    const togglePin = useCallback(
        (id: string) => {
            updatePreferences(({ pinnedSessions }) => ({
                pinnedSessions: pinnedSessions.includes(id)
                    ? pinnedSessions.filter((one) => one !== id)
                    : [...pinnedSessions, id]
            }))
        },
        [updatePreferences]
    )

    const archiveSession = useCallback(
        (id: string) =>
            updatePreferences(({ archivedSessions }) => ({
                archivedSessions: archivedSessions.includes(id)
                    ? archivedSessions
                    : [id, ...archivedSessions]
            })),
        [updatePreferences]
    )

    const unarchiveSession = useCallback(
        (id: string) =>
            updatePreferences(({ archivedSessions }) => ({
                archivedSessions: archivedSessions.filter((one) => one !== id)
            })),
        [updatePreferences]
    )

    const deleteSessionFiles = useCallback(
        async (session: IndexedSession) => {
            await deleteSession(session.id, session.cwd)

            updatePreferences(({ archivedSessions, pinnedSessions }) => ({
                archivedSessions: archivedSessions.filter((one) => one !== session.id),
                pinnedSessions: pinnedSessions.filter((one) => one !== session.id)
            }))
            index.reload()
        },
        [updatePreferences, index]
    )


    const reorderPins = useCallback(
        (pinnedSessions: string[]) => updatePreferences({ pinnedSessions }),
        [updatePreferences]
    )

    const onSidebarResize = useCallback(
        (_handleIndex: number, sizes: (string | number)[]) => {
            const patch: Parameters<typeof updatePreferences>[0] = {}

            const sidebar = Math.round(Number.parseFloat(String(sizes[0])))
            if (sidebar > 0) patch.sidebarWidth = `${sidebar}px`

            if (sizes.length > 2) {
                const aside = Math.round(Number.parseFloat(String(sizes[sizes.length - 1])))
                if (aside > 0) patch.asideWidth = `${aside}px`
            }

            if (Object.keys(patch).length > 0) updatePreferences(patch)
        },
        [updatePreferences]
    )

    const onSizeChange = useCallback(
        (sizes: (string | number)[]) => {
            if (splitterRef.current?.activeHandle !== -1) return
            onSidebarResize(-1, sizes)
        },
        [onSidebarResize]
    )

    const startProcess = useCallback((session: IndexedSession) => {
        void window.api.session.startProcess({
            projectId: session.projectId,
            sessionId: session.id,
            cwd: session.cwd ?? '',
            model: session.models.at(-1) ?? null
        })
    }, [])

    const restore = useRestoreSessions({
        mode: settings.sessions.restoreSessions,
        lastRunning: preferences.lastRunningSessions,
        sessions: index.sessions,
        isLoaded: arePreferencesLoaded && !index.isLoading,
        onStart: startProcess,
        onAnswered: () => updatePreferences({ lastRunningSessions: [] })
    })

    const stopProcess = useCallback((sessionId: string) => {
        void window.api.session.stopProcess(sessionId)
    }, [])

    const chooseDirectory = useCallback(async () => {
        const chosen = await window.api.session.pickDirectory()
        if (chosen) create(chosen)
    }, [create])

    const isOpening = selectingId !== null && selectingId !== sessionId

    const [showPlaceholder, setShowPlaceholder] = useState(false)

    useEffect(() => {
        if (!isOpening) return

        const timer = setTimeout(() => setShowPlaceholder(true), PLACEHOLDER_DELAY_MS)
        return () => {
            clearTimeout(timer)
            setShowPlaceholder(false)
        }
    }, [isOpening])

    const hasSession = status !== null

    const isUnstarted =
        hasSession &&
        sessionId === null &&
        (retained.find((one) => one.isCurrent)?.entries.length ?? 0) === 0
    const hasAside = openPane !== null

    const wasAsideOpen = useRef(false)
    useEffect(() => {
        if (hasAside === wasAsideOpen.current) return
        wasAsideOpen.current = hasAside
        if (!hasAside) return

        splitterRef.current?.setSizes([preferences.sidebarWidth, '100%', preferences.asideWidth])
    }, [hasAside, preferences.sidebarWidth, preferences.asideWidth])

    const indexedSession = index.sessions.find((one) => one.id === sessionId)

    const references = indexedSession?.references ?? EMPTY_REFERENCES
    const conversationTitle = (() => {
        if (indexedSession) return sessionLabel(indexedSession)
        const cwd = status?.cwd
        return cwd ? (fileName(cwd) ?? cwd) : t('New session')
    })()

    const branch = useGitBranch(status?.cwd, isThinking, status?.gitBranch ?? null)

    const tags = sessionId ? (preferences.sessionTags[sessionId] ?? []) : []

    const addTag = useCallback(
        (tag: string) => {
            if (!sessionId) return
            updatePreferences((current) => {
                const existing = current.sessionTags[sessionId] ?? []
                if (existing.some((one) => one.toLocaleLowerCase() === tag.toLocaleLowerCase())) {
                    return {}
                }
                return {
                    sessionTags: {
                        ...current.sessionTags,
                        [sessionId]: [...existing, tag].slice(0, TAGS_PER_SESSION)
                    }
                }
            })
        },
        [sessionId, updatePreferences]
    )

    const removeTag = useCallback(
        (tag: string) => {
            if (!sessionId) return
            updatePreferences((current) => {
                const kept = (current.sessionTags[sessionId] ?? []).filter((one) => one !== tag)
                const next = { ...current.sessionTags }
                if (kept.length > 0) next[sessionId] = kept
                else delete next[sessionId]
                return { sessionTags: next }
            })
        },
        [sessionId, updatePreferences]
    )
    const { ref: dockRef, height: dockHeight } = useElementSize()

    const [isMaximized, setIsMaximized] = useState(false)

    useEffect(() => {
        void window.api.window.isMaximized().then(setIsMaximized)
        return window.api.window.onMaximizeChange(setIsMaximized)
    }, [])

    useEffect(() => {
        document.body.dataset.maximized = String(isMaximized)
    }, [isMaximized])

    useEffect(() => {
        const style = document.documentElement.style
        style.setProperty('--shannon-ui-font-size', `${settings.appearance.interfaceFontSize}px`)
        style.setProperty('--shannon-session-font-size', `${settings.appearance.sessionFontSize}px`)
        style.setProperty('--shannon-content-max', `${settings.appearance.contentWidth}px`)

        const family = (name: string): string => (name ? `"${name.replace(/"/g, '')}",` : '')
        style.setProperty('--shannon-font', family(settings.appearance.fontFamily))
        style.setProperty('--shannon-code-font', family(settings.appearance.codeFontFamily))

        document.documentElement.toggleAttribute('data-wrap-code', settings.appearance.wrapCode)

        document.getElementById('root')?.setAttribute('data-prose', settings.appearance.proseStyle)

        document.documentElement.setAttribute(
            'data-surface-tint',
            resolveSurfaceTint(settings.appearance.surfaceTint)
        )
    }, [
        settings.appearance.interfaceFontSize,
        settings.appearance.sessionFontSize,
        settings.appearance.fontFamily,
        settings.appearance.codeFontFamily,
        settings.appearance.contentWidth,
        settings.appearance.wrapCode,
        settings.appearance.proseStyle,
        settings.appearance.surfaceTint
    ])

    useEffect(() => {
        let media: MediaQueryList | null = null

        const publish = (): void => {
            const ratio = window.devicePixelRatio || 1
            const snapped = Math.floor(NOMINAL_SCROLLBAR_WIDTH * ratio) / ratio
            const width = window.matchMedia(MOBILE_MEDIA_QUERY).matches ? 0 : snapped
            document.documentElement.style.setProperty('--shannon-scrollbar-width', `${width}px`)

            media?.removeEventListener('change', publish)
            media = window.matchMedia(`(resolution: ${ratio}dppx)`)
            media.addEventListener('change', publish)
        }

        publish()
        return () => media?.removeEventListener('change', publish)
    }, [])

    return (
        <AppShell
            padding={0}
            header={{ height: TITLE_BAR_HEIGHT }}
            className={classes.appShell}
        >
            <SessionSearch sessions={index.sessions} onOpen={openSession} />

            <CloseDialog />

            {restore.offer && (
                <RestoreDialog
                    sessions={restore.offer}
                    onDismiss={restore.dismiss}
                    onRestore={(chosen) => {
                        restore.dismiss()
                        for (const one of chosen) startProcess(one)
                    }}
                    onAlways={() => updateSettings({ sessions: { restoreSessions: 'all' } })}
                />
            )}

            {isNavShowing && <div className={classes.scrim} onClick={() => setIsNavOpen(false)} />}

            <AppShell.Header withBorder={false} className={classes.titleBar}>
                <TitleBar
                    isMaximized={isMaximized}
                    isViewingSettings={isViewingSettings}
                    isViewingArchive={isViewingArchive}
                    onToggleSidebar={() => {
                        if (isMobile) setIsNavOpen((open) => !open)
                        else splitterRef.current?.toggleCollapse(0)
                    }}
                    onOpenSettings={() => {
                        setIsViewingSettings(true)
                        setIsBrowsingProjects(false)
                        setIsViewingArchive(false)
                    }}
                    onOpenArchive={() => {
                        setIsViewingArchive(true)
                        setIsViewingSettings(false)
                        setIsBrowsingProjects(false)
                    }}
                    updateState={updateState}
                    onUpdateAction={() => {
                        if (updateState.phase === 'available') downloadUpdate()
                        else if (updateState.phase === 'ready') applyUpdate()
                        else if (updateState.phase === 'error') checkUpdate()
                    }}
                />
            </AppShell.Header>

            <AppShell.Main className={classes.main}>
                {arePreferencesLoaded && (
                    <Splitter
                        className={classes.splitter}
                        classNames={{ handle: classes.splitterHandle }}
                        splitterRef={splitterRef}
                        onResizeEnd={onSidebarResize}
                        onSizeChange={onSizeChange}
                        withHandle={false}
                        lineSize={0}
                        handleColor="transparent"
                    >
                        <Splitter.Pane
                            className={classes.sidebarPane}
                            defaultSize={preferences.sidebarWidth}
                            min={`${SIDEBAR_WIDTH_RANGE.min}px`}
                            max={`${SIDEBAR_WIDTH_RANGE.max}px`}
                            collapsible
                        >
                            <Sidebar
                                sessions={index.sessions}
                                isLoading={index.isLoading}
                                error={index.error}
                                activeSessionId={
                                    isBrowsingProjects ? null : (selectingId ?? sessionId)
                                }
                                isBrowsingProjects={isBrowsingProjects}
                                recentLimit={settings.sessions.recentSessions}
                                showRecap={settings.appearance.showRecap}
                                liveSessions={liveSessions}
                                unreadKeys={unreadKeys}
                                pinnedIds={preferences.pinnedSessions}
                                archivedIds={preferences.archivedSessions}
                                onOpen={openSession}
                                onCreate={createSession}
                                onTogglePin={togglePin}
                                onReorderPins={reorderPins}
                                onStartProcess={startProcess}
                                onStopProcess={stopProcess}
                                onArchive={archiveSession}
                                onBrowseProjects={() => {
                                    setIsBrowsingProjects(true)
                                    setIsViewingSettings(false)
                                    setIsViewingArchive(false)
                                    setSelectingId(null)
                                }}
                            />
                        </Splitter.Pane>

                        <Splitter.Pane defaultSize="100%" min="600px">
                            <div className={classes.shell} {...dropZone}>
                                {isDropTarget && (
                                    <div className={classes.dropOverlay}>
                                        <div className={classes.dropCard}>
                                            <IconPaperclip size={18} stroke={1.6} />
                                            {t('Drop to attach to this conversation')}
                                        </div>
                                    </div>
                                )}

                                {hasSession &&
                                    !isUnstarted &&
                                    !isBrowsingProjects &&
                                    !isViewingSettings &&
                                    !isViewingArchive && (
                                        <Group
                                            px={20}
                                            gap="md"
                                            wrap="nowrap"
                                            className={classes.statusBar}
                                        >
                                            <Text className={classes.sessionTitle} truncate>
                                                {conversationTitle}
                                            </Text>

                                            {branch && (
                                                <Tooltip
                                                    label={t('Uncommitted changes')}
                                                    openDelay={500}
                                                    position="bottom"
                                                >
                                                    <button
                                                        type="button"
                                                        className={classes.branch}
                                                        data-active={
                                                            openPane === 'changes' || undefined
                                                        }
                                                        onClick={() =>
                                                            setOpenPane((open) =>
                                                                open === 'changes'
                                                                    ? null
                                                                    : 'changes'
                                                            )
                                                        }
                                                        aria-label={t(
                                                            'On branch {0} — show uncommitted changes',
                                                            { 0: branch }
                                                        )}
                                                    >
                                                        <IconGitBranch
                                                            size={16}
                                                            stroke={1.6}
                                                            aria-hidden
                                                        />
                                                        <span className={classes.branchName}>
                                                            {branch}
                                                        </span>
                                                    </button>
                                                </Tooltip>
                                            )}

                                            {sessionId && (
                                                <SessionTags
                                                    tags={tags}
                                                    onAdd={addTag}
                                                    onRemove={removeTag}
                                                />
                                            )}

                                            <Group gap={4} wrap="nowrap" ml="auto">

                                                {runningJobs.length > 0 && (
                                                    <Text
                                                        component="button"
                                                        type="button"
                                                        className={classes.statusChip}
                                                        data-active={
                                                            openPane === 'jobs' || undefined
                                                        }
                                                        onClick={() =>
                                                            setOpenPane((open) =>
                                                                open === 'jobs' ? null : 'jobs'
                                                            )
                                                        }
                                                    >
                                                        <span
                                                            className={classes.chipDot}
                                                            data-status="working"
                                                            aria-hidden
                                                        />
                                                        {runningJobLabel}
                                                    </Text>
                                                )}

                                                {references.length > 0 && (
                                                    <Text
                                                        component="button"
                                                        type="button"
                                                        className={classes.statusChip}
                                                        data-active={
                                                            openPane === 'links' || undefined
                                                        }
                                                        onClick={() =>
                                                            setOpenPane((open) =>
                                                                open === 'links' ? null : 'links'
                                                            )
                                                        }
                                                    >
                                                        <IconLink
                                                            size={13}
                                                            stroke={1.6}
                                                            aria-hidden
                                                        />
                                                        {references.length}
                                                    </Text>
                                                )}

                                                {isSessionLive && (
                                                    <>
                                                        <Text
                                                            component="button"
                                                            type="button"
                                                            className={classes.statusChip}
                                                            data-active={
                                                                openPane === 'mcp' || undefined
                                                            }
                                                            onClick={() =>
                                                                setOpenPane((open) =>
                                                                    open === 'mcp' ? null : 'mcp'
                                                                )
                                                            }
                                                        >
                                                            <span
                                                                className={classes.chipDot}
                                                                data-status={mcpSummary.status}
                                                                aria-hidden
                                                            />
                                                            MCP {mcpSummary.label}
                                                        </Text>

                                                        <Text
                                                            component="button"
                                                            type="button"
                                                            className={classes.statusChip}
                                                            data-active={
                                                                openPane === 'context' || undefined
                                                            }
                                                            onClick={() =>
                                                                setOpenPane((open) =>
                                                                    open === 'context'
                                                                        ? null
                                                                        : 'context'
                                                                )
                                                            }
                                                        >
                                                            {t('Context')}
                                                        </Text>
                                                    </>
                                                )}
                                            </Group>
                                        </Group>
                                    )}

                                {notice && (
                                    <Alert
                                        variant="light"
                                        color="neutral"
                                        radius="md"
                                        withCloseButton
                                        onClose={() => setNotice(null)}
                                        className={classes.notice}
                                    >
                                        {notice}
                                    </Alert>
                                )}

                                {isViewingSettings ? (
                                    <SettingsPage
                                        settings={settings}
                                        closeAction={preferences.closeAction}
                                        onChange={updateSettings}
                                        onCloseActionChange={(closeAction) =>
                                            updatePreferences({ closeAction })
                                        }
                                        updateState={updateState}
                                        onCheckUpdate={checkUpdate}
                                        onDownloadUpdate={downloadUpdate}
                                        onApplyUpdate={applyUpdate}
                                    />
                                ) : isViewingArchive ? (
                                    <ArchivedPage
                                        sessions={index.sessions}
                                        archivedIds={preferences.archivedSessions}
                                        isLoading={index.isLoading}
                                        onRestore={unarchiveSession}
                                        onDelete={deleteSessionFiles}
                                    />
                                ) : showPlaceholder ? (
                                    <TranscriptSkeleton />
                                ) : isBrowsingProjects ? (
                                    <ProjectTree
                                        sessions={index.sessions}
                                        isLoading={index.isLoading}
                                        onOpen={openSession}
                                    />
                                ) : hasSession ? (
                                    <div
                                        className={classes.conversation}
                                        style={
                                            {
                                                '--shannon-dock-height': `${dockHeight}px`
                                            } as React.CSSProperties
                                        }
                                    >
                                        {retained.map((one) => (
                                            <Activity
                                                key={one.key}
                                                mode={one.isCurrent ? 'visible' : 'hidden'}
                                            >
                                                <Transcript
                                                    entries={one.entries}
                                                    queuedPrompts={one.queuedPrompts}
                                                    isThinking={
                                                        one.isThinking && !one.isWaitingForUser
                                                    }
                                                    isWaitingForUser={one.isWaitingForUser}
                                                    isStarting={isStartingUp(
                                                        one,
                                                        liveSessions.get(one.key)
                                                    )}
                                                    turnStartedAt={one.turnStartedAt}
                                                    isPartial={one.isPartial}
                                                    onLoadEarlier={loadEarlier}
                                                    isActive={one.isCurrent}
                                                    onEditPrompt={one.isCurrent ? editPrompt : null}
                                                />
                                            </Activity>
                                        ))}

                                        <div className={classes.dock} ref={dockRef}>
                                            <div className={classes.dockColumn}>
                                                <div
                                                    className={
                                                        isUnstarted || plan.length > 0
                                                            ? classes.dockTray
                                                            : undefined
                                                    }
                                                >
                                                    {isUnstarted && (
                                                        <ProjectPicker
                                                            cwd={status?.cwd ?? ''}
                                                            folders={recentFolders}
                                                            onChoose={create}
                                                            onBrowse={
                                                                window.api.isBrowser
                                                                    ? undefined
                                                                    : () => void chooseDirectory()
                                                            }
                                                        />
                                                    )}

                                                    {!isUnstarted && <PlanShelf tasks={plan} />}

                                                    <div className={classes.dockCard}>
                                                        {openPermission ? (
                                                            <PermissionCard
                                                                entry={openPermission}
                                                                onAnswer={answerPermission}
                                                            />
                                                        ) : openQuestion ? (
                                                            <QuestionCard
                                                                entry={openQuestion}
                                                                onAnswer={answerQuestion}
                                                            />
                                                        ) : (
                                                            <Composer
                                                                key={composerKey}
                                                                sessionKey={composerKey}
                                                                sessions={index.sessions}
                                                                onSend={sendWithAttachments}
                                                                onSchedule={scheduleWithAttachments}
                                                                onCancelScheduled={cancelScheduled}
                                                                canSchedule={sessionId !== null}
                                                                scheduled={scheduled}
                                                                attachments={attachments}
                                                                onAttach={attach}
                                                                onRemoveAttachment={
                                                                    removeAttachment
                                                                }
                                                                onInterrupt={interrupt}
                                                                onBackground={background}
                                                                canBackground={canBackground}
                                                                isThinking={isThinking}
                                                                isBlocked={isBlocked}
                                                                currentModel={status?.model ?? null}
                                                                permissionMode={
                                                                    status?.permissionMode ?? null
                                                                }
                                                                onPermissionMode={setPermissionMode}
                                                                returned={returnedPrompt}
                                                            />
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                ) : null}
                            </div>
                        </Splitter.Pane>

                        {hasAside && (
                            <Splitter.Pane
                                className={classes.aside}
                                defaultSize={preferences.asideWidth}
                                min={`${ASIDE_WIDTH_RANGE.min}px`}
                                max={`${ASIDE_WIDTH_RANGE.max}px`}
                            >
                                {openPane === 'changes' ? (
                                    <ChangesPane
                                        key={status?.cwd ?? ''}
                                        cwd={status?.cwd ?? null}
                                        onClose={() => setOpenPane(null)}
                                    />
                                ) : openPane === 'jobs' ? (
                                    <JobsPane
                                        tasks={backgroundJobs}
                                        childEntries={currentChildEntries}
                                        onStop={(taskId) =>
                                            void window.api.session.stopTask(taskId)
                                        }
                                        onClose={() => setOpenPane(null)}
                                    />
                                ) : openPane === 'links' ? (
                                    <LinksPane
                                        references={references}
                                        onClose={() => setOpenPane(null)}
                                    />
                                ) : openPane === 'mcp' ? (
                                    <McpPane
                                        servers={mcpServers}
                                        onClose={() => setOpenPane(null)}
                                        onReconnect={(name) =>
                                            void window.api.session.reconnectMcpServer(name)
                                        }
                                        onToggle={(name, enabled) =>
                                            void window.api.session.toggleMcpServer(name, enabled)
                                        }
                                    />
                                ) : openPane === 'context' ? (
                                    <ContextPane
                                        usage={context.usage}
                                        isLoading={context.isLoading}
                                        onRefresh={context.refresh}
                                        onClose={() => setOpenPane(null)}
                                    />
                                ) : null}
                            </Splitter.Pane>
                        )}
                    </Splitter>
                )}
            </AppShell.Main>
        </AppShell>
    )
}
