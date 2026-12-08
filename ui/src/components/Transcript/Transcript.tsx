import { t } from '@shared/i18n'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ActionIcon, Code, Group, Progress, ScrollArea, Text, Tooltip, Transition } from '@mantine/core'
import {
    IconArrowDown,
    IconBulb,
    IconChevronRight,
    IconDownload,
    IconFilePlus,
    IconFileText,
    IconHelpCircle,
    IconPencil,
    IconPointFilled,
    IconSearch,
    IconSubtask,
    IconTerminal2,
    IconWorld
} from '@tabler/icons-react'
import { StickToBottom, useStickToBottomContext } from 'use-stick-to-bottom'
import type { QueuedPrompt, TranscriptEntry } from '@renderer/hooks/useClaudeSession'
import { Markdown } from '@renderer/components/Markdown'
import { elapsed, invitation as pickInvitation, tokens } from '@renderer/lib/format'
import { pastTense, verbFor } from '@renderer/lib/spinner-verbs'
import { useSettings } from '@renderer/hooks/useSettings'
import { summarizeActions, summarizeTool, type ToolIcon } from '@renderer/lib/tool-summary'
import { DiffBody, DiffStat } from './DiffBody'
import { Disclosure } from './Disclosure'
import { PermissionCard } from '@renderer/components/PermissionCard'
import { QuestionCard } from '@renderer/components/QuestionCard'
import {
    groupTranscript,
    groupTurns,
    isPlanCall,
    type TranscriptNode,
    type TranscriptTurn
} from './grouping'
import { planSnapshots } from '@renderer/components/StatusPanes'
import { PlanEntry } from './PlanEntry'
import { PromptEntry } from './PromptEntry'
import { PromptText } from './PromptText'
import { PlanProvider } from './plan-context'
import { EditPromptProvider, type EditPrompt } from './edit-context'
import { PromptRail } from './PromptRail'
import { railPrompts, useActiveTurn } from './prompt-rail'
import { FindMatchProvider, useFind, useFindMatches } from './find'
import { FindBar } from './FindBar'
import { fileUrl, imageUrl } from '@renderer/lib/web-bridge'
import { SessionCwdContext, useFileLinks, useSessionCwd } from '@renderer/lib/file-links'
import classes from './Transcript.module.css'

const EMPTY_QUEUE: QueuedPrompt[] = []

export function Transcript({
    entries,
    queuedPrompts = EMPTY_QUEUE,
    isThinking,
    isWaitingForUser,
    isStarting,
    turnStartedAt,
    isPartial,
    onLoadEarlier,
    isActive,
    onEditPrompt = null,
    inPanel = false,
    cwd = null
}: {
    entries: TranscriptEntry[]
    queuedPrompts?: QueuedPrompt[]
    isThinking: boolean
    isWaitingForUser: boolean
    isStarting: boolean
    turnStartedAt: number | null
    isPartial: boolean
    onLoadEarlier: () => void
    isActive: boolean
    onEditPrompt?: EditPrompt
    inPanel?: boolean
    cwd?: string | null
}): React.JSX.Element {
    const nodes = useMemo(
        () => groupTranscript(entries, null),
        [entries]
    )

    const plan = useMemo(() => planSnapshots(entries), [entries])

    const [invitation] = useState(pickInvitation)

    const [limit, setLimit] = useState(FIRST_PAINT_NODES)

    useEffect(() => {
        const frame = requestAnimationFrame(() =>
            setLimit((current) => Math.max(current, VISIBLE_NODES))
        )
        return () => cancelAnimationFrame(frame)
    }, [])

    const visible = limit >= nodes.length ? nodes : nodes.slice(-limit)
    const hidden = nodes.length - visible.length
    const turns = useMemo(() => groupTurns(visible), [visible])

    const liveRun = useMemo(
        () => turns.at(-1)?.nodes.findLast((node) => node.kind === 'steps') ?? null,
        [turns]
    )
    const canGoBack = hidden > 0 || isPartial
    const goBack = useCallback((): void => {
        setLimit((current) => current + VISIBLE_NODES)
        if (hidden === 0) onLoadEarlier()
    }, [hidden, onLoadEarlier])

    const columnRef = useRef<HTMLDivElement>(null)

    const railMarks = useMemo(() => railPrompts(turns), [turns])
    const activeTurnId = useActiveTurn(columnRef, railMarks.length)

    const [isJumping, setIsJumping] = useState(false)
    const jumpTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

    useEffect(
        () => () => {
            if (jumpTimer.current) clearTimeout(jumpTimer.current)
        },
        []
    )

    const goToTurn = useCallback((turnId: number): void => {
        const row = columnRef.current?.querySelector(`[data-turn-id="${turnId}"]`)
        if (!row) return

        setIsJumping(true)
        if (jumpTimer.current) clearTimeout(jumpTimer.current)
        jumpTimer.current = setTimeout(() => setIsJumping(false), 900)

        row.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, [])

    const revealAll = useCallback((): void => {
        setLimit(Number.POSITIVE_INFINITY)
    }, [])

    const find = useFind({
        isActive,
        columnRef,
        entries,
        onRevealAll: revealAll,
        isPartial,
        onLoadEarlier,
        revision: entries.length
    })

    return (
        <FindMatchProvider value={find.matches}>
            <EditPromptProvider value={onEditPrompt}>
                <PlanProvider value={plan}>
                    <SessionCwdContext.Provider value={cwd}>
                        <div className={classes.finder}>
                            {find.isOpen && <FindBar {...find} />}
                            {!find.isOpen && (
                                <PromptRail
                                    prompts={railMarks}
                                    activeId={activeTurnId}
                                    onGo={goToTurn}
                                />
                            )}
                            <StickToBottom
                                className={classes.viewport}
                                resize="instant"
                                initial="instant"
                                data-transcript-viewport={isActive ? 'active' : 'background'}
                            >
                                <StickToBottom.Content className={classes.content}>
                                    <div
                                        className={classes.column}
                                        data-panel={inPanel || undefined}
                                        ref={columnRef}
                                    >
                                        {nodes.length === 0 ? (
                                            <Text className={classes.empty}>{invitation}</Text>
                                        ) : (
                                            <>
                                                <LoadEarlier
                                                    canLoad={
                                                        canGoBack &&
                                                        limit >= VISIBLE_NODES &&
                                                        !find.isOpen &&
                                                        !isJumping
                                                    }
                                                    onLoad={goBack}
                                                    grewTo={visible.length}
                                                />
                                                {turns.map((turn, index) => (
                                                    <div
                                                        key={turn.id}
                                                        className={classes.turn}
                                                        data-turn-id={turn.id}
                                                    >
                                                        {turn.nodes.map((node) => (
                                                            <div
                                                                key={
                                                                    node.kind === 'entry'
                                                                        ? node.entry.id
                                                                        : node.id
                                                                }
                                                                data-node-id={
                                                                    node.kind === 'entry'
                                                                        ? node.entry.id
                                                                        : node.id
                                                                }
                                                                className={classes.node}
                                                            >
                                                                {node.kind === 'entry' ? (
                                                                    <Entry entry={node.entry} />
                                                                ) : (
                                                                    <StepGroup
                                                                        node={node}
                                                                        isRunning={
                                                                            isThinking &&
                                                                            node === liveRun
                                                                        }
                                                                        isWaiting={
                                                                            isWaitingForUser &&
                                                                            node === liveRun
                                                                        }
                                                                    />
                                                                )}
                                                            </div>
                                                        ))}

                                                        {index === turns.length - 1 &&
                                                            (isThinking && turnStartedAt !== null ? (
                                                                <RunningStatus
                                                                    startedAt={turnStartedAt}
                                                                    isStarting={isStarting}
                                                                />
                                                            ) : (
                                                                <FinishedStatus turn={turn} />
                                                            ))}
                                                    </div>
                                                ))}
                                            </>
                                        )}

                                        {queuedPrompts.map((queued) => (
                                            <div key={queued.uuid} className={classes.promptRow}>
                                                <div className={classes.prompt} data-queued>
                                                    <PromptText text={queued.text} />
                                                    <span className={classes.queued}>
                                                        {t('Queued')}
                                                    </span>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </StickToBottom.Content>
                                <ScrollOnSend turnStartedAt={turnStartedAt} />
                                <JumpToLatest />
                            </StickToBottom>
                        </div>
                    </SessionCwdContext.Provider>
                </PlanProvider>
            </EditPromptProvider>
        </FindMatchProvider>
    )
}

function LoadEarlier({
    canLoad,
    onLoad,
    grewTo
}: {
    canLoad: boolean
    onLoad: () => void
    grewTo: number
}): React.JSX.Element {
    const { scrollRef } = useStickToBottomContext()
    const marker = useRef<HTMLDivElement>(null)
    const anchor = useRef<{ id: string; top: number } | null>(null)

    useEffect(() => {
        const root = scrollRef.current
        const target = marker.current
        if (!canLoad || !root || !target) return

        const observer = new IntersectionObserver(
            ([entry]) => {
                if (!entry.isIntersecting) return

                const firstRow = root.querySelector<HTMLElement>('[data-node-id]')
                anchor.current = firstRow?.dataset.nodeId
                    ? { id: firstRow.dataset.nodeId, top: firstRow.getBoundingClientRect().top }
                    : null

                onLoad()
            },
            { root, rootMargin: '300px 0px 0px 0px' }
        )

        observer.observe(target)
        return () => observer.disconnect()
    }, [canLoad, onLoad, scrollRef])

    useLayoutEffect(() => {
        const root = scrollRef.current
        const held = anchor.current
        if (!root || !held) return

        anchor.current = null

        const row = root.querySelector<HTMLElement>(`[data-node-id="${held.id}"]`)
        if (!row) return

        root.scrollTop += row.getBoundingClientRect().top - held.top
    }, [grewTo, scrollRef])

    return <div ref={marker} className={classes.loadMarker} aria-hidden />
}

function useElapsed(startedAt: number, endedAt: number, isRunning: boolean): number {
    const [now, setNow] = useState(() => Date.now())

    useEffect(() => {
        if (!isRunning) return

        let timer: ReturnType<typeof setTimeout>
        const untilNextSecond = (): number => {
            const spent = Date.now() - startedAt
            return spent < 0 ? -spent : 1000 - (spent % 1000)
        }
        const tick = (): void => {
            setNow(Date.now())
            timer = setTimeout(tick, untilNextSecond())
        }

        timer = setTimeout(tick, untilNextSecond())
        return () => clearTimeout(timer)
    }, [isRunning, startedAt])

    return isRunning ? now - startedAt : endedAt - startedAt
}

function toolNamesIn(entry: TranscriptEntry): string[] {
    return entry.kind === 'tool' ? [entry.toolName] : []
}

interface StepGroupProps {
    node: Extract<TranscriptNode, { kind: 'steps' }>
    isRunning: boolean
    isWaiting: boolean
}

const StepGroup = memo(function StepGroup({
    node,
    isRunning,
    isWaiting
}: StepGroupProps): React.JSX.Element {
    const spent = useElapsed(node.startedAt, node.endedAt, isRunning)
    const found = useFindMatches()
    const hasMatch = useMemo(
        () => found.size > 0 && node.entries.some((entry) => found.has(entry.id)),
        [found, node.entries]
    )

    const done = useMemo(
        () => summarizeActions(node.entries.flatMap((entry) => toolNamesIn(entry))),
        [node.entries]
    )

    const summary = isRunning
        ? t('Working · {0}', { 0: node.current ?? t('Thinking') })
        : isWaiting
          ? t('Waiting on you')
          : done ||
            (node.actions === 1
                ? t('Completed 1 action')
                : t('Completed {0} actions', { 0: node.actions }))

    return (
        <Disclosure
            isOpen={isRunning || isWaiting || hasMatch}
            classNames={{
                root: classes.steps,
                control: classes.stepsControl,
                label: classes.stepsLabel,
                content: classes.stepsContent
            }}
            header={(isOpen) => (
                <Group gap="xs" wrap="nowrap" align="center">
                    <IconChevronRight
                        size={13}
                        stroke={2}
                        className={classes.stepsMarker}
                        data-open={isOpen || undefined}
                    />
                    <Text component="span" className={classes.stepsLead}>
                        {summary}
                    </Text>
                    {elapsed(spent) && (
                        <Text component="span" className={classes.stepsTime}>
                            {elapsed(spent)}
                        </Text>
                    )}
                    {node.failures > 0 && (
                        <Text component="span" className={classes.stepsFailures}>
                            {node.failures} {t('failed')}
                        </Text>
                    )}
                </Group>
            )}
        >
            {node.entries.map((entry) => (
                <Entry key={entry.id} entry={entry} />
            ))}
        </Disclosure>
    )
}, isSameRun)

const RUN_FLAGS: Record<keyof Omit<StepGroupProps, 'node'>, true> = {
    isRunning: true,
    isWaiting: true
}

function isSameRun(before: StepGroupProps, after: StepGroupProps): boolean {
    for (const flag of Object.keys(RUN_FLAGS) as (keyof typeof RUN_FLAGS)[]) {
        if (before[flag] !== after[flag]) return false
    }

    const left = before.node
    const right = after.node
    if (
        left.startedAt !== right.startedAt ||
        left.endedAt !== right.endedAt ||
        left.entries.length !== right.entries.length
    ) {
        return false
    }

    return left.entries.every((entry, index) => entry === right.entries[index])
}

const VISIBLE_NODES = 30

const FIRST_PAINT_NODES = 10

function ScrollOnSend({ turnStartedAt }: { turnStartedAt: number | null }): null {
    const { scrollToBottom } = useStickToBottomContext()

    useEffect(() => {
        if (turnStartedAt !== null) void scrollToBottom()
    }, [turnStartedAt, scrollToBottom])

    return null
}

function JumpToLatest(): React.JSX.Element {
    const { isAtBottom, scrollToBottom, scrollRef } = useStickToBottomContext()
    const [isPastAScreen, setIsPastAScreen] = useState(false)

    useEffect(() => {
        const scroller = scrollRef.current
        const content = scroller?.firstElementChild
        if (!scroller || !content) return

        const measure = (): void => {
            const fromBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight
            setIsPastAScreen(fromBottom > scroller.clientHeight / 2)
        }

        measure()
        scroller.addEventListener('scroll', measure, { passive: true })
        const observer = new ResizeObserver(measure)
        observer.observe(content)

        return () => {
            scroller.removeEventListener('scroll', measure)
            observer.disconnect()
        }
    }, [scrollRef])

    return (
        <Transition
            mounted={!isAtBottom && isPastAScreen}
            transition="fade"
            duration={140}
            exitDuration={110}
        >
            {(style) => (
                <ActionIcon
                    variant="default"
                    radius="xl"
                    size={34}
                    style={style}
                    className={classes.jumpToLatest}
                    aria-label={t('Jump to the latest message')}
                    onClick={() => void scrollToBottom()}
                >
                    <IconArrowDown size={18} stroke={1.9} />
                </ActionIcon>
            )}
        </Transition>
    )
}

const Entry = memo(function Entry({ entry }: { entry: TranscriptEntry }): React.JSX.Element {
    switch (entry.kind) {
        case 'prompt':
            return <PromptEntry entry={entry} />

        case 'assistant':
            return <Markdown text={entry.text} />

        case 'thinking':
            return <ThinkingEntry text={entry.text} />

        case 'tool':
            return isPlanCall(entry) ? (
                <PlanEntry entryId={entry.id} />
            ) : (
                <ToolEntry entry={entry} />
            )

        case 'question':
            return entry.answers === null ? (
                <Text size="sm" c="dimmed">
                    {t('Waiting for your answer…')}
                </Text>
            ) : (
                <QuestionCard entry={entry} />
            )

        case 'permission':
            return entry.chosenId === null ? (
                <Text size="sm" c="dimmed">
                    {t('Waiting on you to allow')}{' '}
                    {entry.request.displayName ?? entry.request.toolName}…
                </Text>
            ) : (
                <PermissionCard entry={entry} />
            )

        case 'compact':
            return <CompactEntry entry={entry} />

        case 'notice':
            return (
                <Text size="xs" c="dimmed">
                    {entry.text}
                </Text>
            )

        case 'error':
            return <div className={classes.error}>{entry.message}</div>
    }
})

const ROW_CLASSNAMES = {
    root: classes.row,
    control: classes.rowControl,
    label: classes.rowLabel,
    content: classes.rowContent
}

function CompactEntry({
    entry
}: {
    entry: Extract<TranscriptEntry, { kind: 'compact' }>
}): React.JSX.Element {
    const isRunning = entry.status === 'running'

    const detail = [
        entry.preTokens !== undefined && entry.postTokens !== undefined
            ? t('{0} → {1} tokens', { 0: tokens(entry.preTokens), 1: tokens(entry.postTokens) })
            : entry.preTokens !== undefined
              ? t('from {0} tokens', { 0: tokens(entry.preTokens) })
              : null,
        entry.durationMs ? elapsed(entry.durationMs) : null,
        entry.trigger === 'manual' ? 'on request' : null
    ].filter((part): part is string => part !== null)

    const label = isRunning
        ? t('Compacting the conversation…')
        : entry.status === 'failed'
          ? (entry.error ?? 'Compaction failed')
          : t('Conversation compacted')

    return (
        <div className={classes.compact} data-status={entry.status}>
            <div className={classes.compactHeading}>
                <span className={classes.compactRule} aria-hidden />
                <Text component="span" className={classes.compactLabel}>
                    {label}
                </Text>
                <span className={classes.compactRule} aria-hidden />
            </div>

            {isRunning ? (
                <Progress
                    className={classes.compactProgress}
                    value={100}
                    size="xs"
                    radius="xl"
                    animated
                    aria-label={t('Compacting the conversation')}
                />
            ) : (
                detail.length > 0 && (
                    <Text component="span" className={classes.compactDetail}>
                        {detail.join(' · ')}
                    </Text>
                )
            )}
        </div>
    )
}

function ThinkingEntry({ text }: { text: string }): React.JSX.Element {
    const words = text.trim().split(/\s+/).length

    return (
        <Disclosure
            isOpen={false}
            classNames={ROW_CLASSNAMES}
            header={
                <Group gap="xs" wrap="nowrap" align="center">
                    <IconBulb size={14} stroke={1.8} className={classes.toolIcon} />
                    <Text component="span" className={classes.toolSubject}>
                        {t('Thought')}
                    </Text>
                    <Text component="span" className={classes.toolNote}>
                        {words} {t('words')}
                    </Text>
                </Group>
            }
        >
            <Text className={classes.thinkingBody} size="sm" c="dimmed">
                {text}
            </Text>
        </Disclosure>
    )
}

const FILE_TOOLS = new Set<ToolIcon>(['read', 'write', 'edit'])

function DownloadButton({ path }: { path: string }): React.JSX.Element | null {
    const cwd = useSessionCwd()
    const files = useFileLinks([path], cwd)
    const file = files.get(path)
    if (!file) return null

    return (
        <Tooltip label={file.resolved} withArrow={false} openDelay={300}>
            <a
                href={fileUrl(file.resolved)}
                download={file.name}
                className={classes.toolDownload}
                aria-label={t('Download {0}', { 0: file.name })}
            >
                <IconDownload size={13} stroke={1.7} />
            </a>
        </Tooltip>
    )
}

function ToolEntry({
    entry
}: {
    entry: Extract<TranscriptEntry, { kind: 'tool' }>
}): React.JSX.Element {
    const { icon, subject, path } = summarizeTool(entry.toolName, entry.input)
    const expandDiffs = useSettings().settings.appearance.expandDiffs
    const hasMatch = useFindMatches().has(entry.id)

    const header = (
        <Group gap={8} wrap="nowrap" align="center" className={classes.toolHeader}>
            <ToolIconGlyph icon={icon} status={entry.status} />
            <Text
                component="span"
                className={classes.toolSubject}
                data-status={entry.status}
                title={path}
            >
                {subject || entry.toolName}
            </Text>
            {path && FILE_TOOLS.has(icon) && <DownloadButton path={path} />}
            {entry.status === 'running' && (
                <Text component="span" className={classes.toolNote}>
                    {entry.elapsedSeconds ? `${Math.round(entry.elapsedSeconds)}s` : 'running'}
                </Text>
            )}
            {entry.status === 'failed' && (
                <Text component="span" className={classes.toolNote} data-status="failed">
                    {t('failed')}
                </Text>
            )}
            {entry.diff && (
                <DiffStat additions={entry.diff.additions} deletions={entry.diff.deletions} />
            )}
        </Group>
    )

    const command = typeof entry.input.command === 'string' ? entry.input.command : null
    const result = entry.result
    const images = entry.images ?? []
    const hasText = result !== undefined && result.trim() !== ''

    if (result === undefined && !command) {
        return <div className={classes.toolPending}>{header}</div>
    }

    return (
        <Disclosure
            isOpen={
                (entry.diff !== undefined && expandDiffs) || hasMatch || images.length > 0
            }
            classNames={ROW_CLASSNAMES}
            header={header}
        >
            <div className={classes.toolPanel}>
                {command && (
                    <section className={classes.toolSection}>
                        <h4 className={classes.toolSectionTitle}>{t('Command')}</h4>
                        <div className={classes.output}>
                            <Code block className={classes.outputBody}>
                                {command}
                            </Code>
                        </div>
                    </section>
                )}

                {images.length > 0 && (
                    <section className={classes.toolSection}>
                        <div className={classes.toolImages}>
                            {images.map((image, index) => (
                                <a
                                    key={index}
                                    href={imageUrl(image.id)}
                                    target="_blank"
                                    rel="noreferrer"
                                    className={classes.toolImageLink}
                                >
                                    <img
                                        className={classes.toolImage}
                                        src={imageUrl(image.id)}
                                        alt={t('Image')}
                                        loading="lazy"
                                    />
                                </a>
                            ))}
                        </div>
                    </section>
                )}

                {hasText && (
                    <section className={classes.toolSection}>
                        {command && <h4 className={classes.toolSectionTitle}>{t('Output')}</h4>}
                        <ScrollArea.Autosize
                            mah={340}
                            data-status={entry.status}
                            className={classes.output}
                        >
                            {entry.diff ? (
                                <DiffBody diff={entry.diff} />
                            ) : (
                                <Code
                                    block
                                    data-status={entry.status}
                                    className={classes.outputBody}
                                >
                                    {capOutput(result ?? '')}
                                </Code>
                            )}
                        </ScrollArea.Autosize>
                    </section>
                )}
            </div>
        </Disclosure>
    )
}

function ToolIconGlyph({
    icon,
    status
}: {
    icon: ToolIcon
    status: 'running' | 'done' | 'failed'
}): React.JSX.Element {
    const Glyph = TOOL_GLYPHS[icon]
    return <Glyph size={14} stroke={1.8} className={classes.toolIcon} data-status={status} />
}

const TOOL_GLYPHS: Record<ToolIcon, typeof IconPencil> = {
    edit: IconPencil,
    write: IconFilePlus,
    read: IconFileText,
    search: IconSearch,
    terminal: IconTerminal2,
    web: IconWorld,
    task: IconSubtask,
    question: IconHelpCircle,
    generic: IconPointFilled
}

const OUTPUT_LINE_LIMIT = 200

function capOutput(output: string): string {
    const lines = output.split('\n')
    if (lines.length <= OUTPUT_LINE_LIMIT) return output

    const hidden = lines.length - OUTPUT_LINE_LIMIT
    return `${lines.slice(0, OUTPUT_LINE_LIMIT).join('\n')}\n… ${hidden} more lines`
}

function RunningStatus({
    startedAt,
    isStarting
}: {
    startedAt: number
    isStarting: boolean
}): React.JSX.Element {
    const spent = useElapsed(startedAt, startedAt, true)

    return (
        <Text component="p" size="sm" c="dimmed" className={classes.thinkingHint}>
            <span className={classes.verb}>
                {isStarting
                    ? t('Starting Claude Code…')
                    : t('{activity}…', { activity: verbFor(startedAt, startedAt + spent) })}
            </span>
            {elapsed(spent) && ` ${elapsed(spent)}`}
        </Text>
    )
}

function FinishedStatus({ turn }: { turn: TranscriptTurn }): React.JSX.Element | null {
    const span = turnSpan(turn)
    if (span === null || span.endedAt - span.startedAt < 1000) return null

    const took = elapsed(span.endedAt - span.startedAt)
    const finished = new Date(span.endedAt).toLocaleTimeString(undefined, {
        hour: '2-digit',
        minute: '2-digit'
    })

    return (
        <Text component="p" size="sm" c="dimmed" className={classes.thinkingHint}>
            {t('{activity} for {duration} · {time}', {
                activity: pastTense(verbFor(span.startedAt, span.startedAt)),
                duration: took,
                time: finished
            })}
        </Text>
    )
}

function turnSpan(turn: TranscriptTurn): { startedAt: number; endedAt: number } | null {
    let startedAt = Infinity
    let endedAt = 0

    for (const node of turn.nodes) {
        const entries = node.kind === 'entry' ? [node.entry] : node.entries
        for (const entry of entries) {
            startedAt = Math.min(startedAt, entry.at)
            endedAt = Math.max(
                endedAt,
                entry.at,
                entry.kind === 'tool' ? (entry.completedAt ?? 0) : 0
            )
        }
    }

    return startedAt === Infinity ? null : { startedAt, endedAt }
}
